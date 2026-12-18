import test from "node:test";
import assert from "node:assert/strict";
import { ruleDateCutoffs, validCronAuthorization, checkRulesExpiry } from "./rules-expiry.mjs";

test("detects only valid direct upper date bounds and ignores comments and strings", () => {
  const source = `
    // request.time < timestamp.date(2027, 1, 2)
    /* request.time < timestamp.date(2027, 1, 3) */
    let s = "request.time < timestamp.date(2027, 1, 4)";
    request.time < timestamp.date(2027, 1, 5) ||
    timestamp.date(2027, 1, 5) >= request.time ||
    timestamp.date(2028, 2, 29) > request.time ||
    request.time < timestamp.date(2027, 2, 29) ||
    request.time > timestamp.date(2027, 1, 6)`;
  assert.deepEqual(ruleDateCutoffs(source), [Date.UTC(2027,0,5), Date.UTC(2028,1,29)]);
  assert.throws(() => ruleDateCutoffs(null));
});

test("schedule requires an exact bearer secret and fails closed", () => {
  const secret = "a".repeat(64);
  assert.equal(validCronAuthorization("Bearer " + secret, secret), true);
  for (const header of [undefined, secret, "Bearer wrong", "Bearer " + secret + " "])
    assert.equal(validCronAuthorization(header, secret), false);
  assert.equal(validCronAuthorization("Bearer short", "short"), false);
});

function fixture(source) {
  const docs = new Map(), sent = [];
  const ref = (group,id) => {
    const key = group + "/" + id;
    return {key, get:async()=>({data:()=>docs.get(key)})};
  };
  const db = {
    collection:()=>({where:()=>({get:async()=>({docs:[
      {id:"root",data:()=>({role:"super_admin"})},
      {id:"archived",data:()=>({archived:true})},
      {id:"unverified",data:()=>({role:"super_admin"})},
    ]})})}),
    runTransaction:async fn=>fn({
      get:r=>r.get(),
      set:(r,data,opt)=>docs.set(r.key,opt?.merge?{...docs.get(r.key),...data}:data),
    }),
  };
  const ctx = {db,ref,stamp:()=>1,secret:"test",now:Date.UTC(2027,0,2,0,15),
    credential:{getAccessToken:async()=>({access_token:"test"})},
    auth:{getUsers:async ids=>({users:ids.map(({uid})=>({uid,email:uid+"@example.com",
      emailVerified:uid==="root",disabled:false}))})},
    fetcher:async url=>Response.json(url.endsWith("/releases/cloud.firestore")
      ? {rulesetName:"projects/e-com-198fb/rulesets/test"}
      : {source:{files:[{content:source}]}}),
    senderReader:async()=>({user:"sender@example.com"}),
    sendMail:async(to,letter)=>sent.push({to,letter}),
  };
  return {ctx,docs,sent};
}

test("sends once to verified active super admins within 72 hours", async () => {
  const f=fixture("request.time < timestamp.date(2027, 1, 5)");
  assert.deepEqual(await checkRulesExpiry(f.ctx),{checked:true,due:1,sent:1});
  assert.equal(f.sent[0].to,"root@example.com");
  assert.match(f.sent[0].letter.subject,/3 days/);
  assert.equal((await checkRulesExpiry(f.ctx)).sent,0);
  assert.equal(f.sent.length,1);
});

test("no alert for absent, expired or distant cutoffs", async () => {
  for (const source of ["allow read: if true;", "request.time < timestamp.date(2027, 1, 2)",
    "request.time < timestamp.date(2027, 1, 6)"]) {
    const f=fixture(source);
    assert.equal((await checkRulesExpiry(f.ctx)).sent,0);
    assert.equal(f.sent.length,0);
  }
});

test("delivery failures can retry and unexpected API releases fail closed", async () => {
  const f=fixture("request.time < timestamp.date(2027, 1, 5)");
  const send=f.ctx.sendMail;
  f.ctx.sendMail=async()=>{throw Error("SMTP failure");};
  await assert.rejects(checkRulesExpiry(f.ctx),/deliveries failed/);
  f.ctx.sendMail=send;
  assert.equal((await checkRulesExpiry(f.ctx)).sent,1);
  f.ctx.fetcher=async()=>Response.json({rulesetName:"projects/other/rulesets/test"});
  await assert.rejects(checkRulesExpiry(f.ctx),/Invalid rules release/);
});
