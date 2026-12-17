import test from 'node:test';
import assert from 'node:assert/strict';
import { rulesAction, securityCases } from './firebase-rules-admin.mjs';

function fixture(role='super_admin') {
  const docs=new Map([['users/operator',{role}]]), calls=[];
  const ref=(group,id)=>{
    const key=group+'/'+id;
    return {key,get:async()=>({data:()=>docs.get(key)}),set:async(data,opt)=>docs.set(key,opt?.merge?{...docs.get(key),...data}:data)};
  };
  const db={runTransaction:async fn=>fn({get:r=>r.get(),set:(r,d)=>docs.set(r.key,d),create:(r,d)=>docs.set(r.key,d),delete:r=>docs.delete(r.key)}),
    collection:()=>({add:async d=>calls.push({audit:d})})};
  const prefix='projects/e-com-198fb/', versions=new Map([['old','original']]);
  let current='old', pass=true;
  const fetcher=async(url,options)=>{
    const path=url.split('/v1/')[1], body=options.body && JSON.parse(options.body);
    calls.push({path,method:options.method});
    const response=x=>Response.json(x);
    if(path===prefix.slice(0,-1)+':test') return response({testResults:securityCases().map(()=>({state:pass?'SUCCESS':'FAILURE'}))});
    if(path===prefix+'releases/cloud.firestore') {
      if(options.method==='PATCH') current=body.release.rulesetName.split('/').pop();
      return response({rulesetName:prefix+'rulesets/'+current});
    }
    if(path===prefix+'rulesets' && options.method==='POST') {
      const id='new';versions.set(id,body.source.files[0].content);return response({name:prefix+'rulesets/'+id});
    }
    const id=path.split('/').pop();
    return response({source:{files:[{content:versions.get(id)}]}});
  };
  const context={db,ref,stamp:()=>({seconds:1}),token:{auth_time:Math.floor(Date.now()/1000)},
    credential:{getAccessToken:async()=>({access_token:'test'})},fetcher};
  return {context,docs,calls,release:()=>prefix+'rulesets/'+current,setPass:v=>pass=v};
}

test('rules publishing requires super admin and recent authentication',async()=>{
  const f=fixture('admin');
  await assert.rejects(rulesAction({action:'rulesGet'},'operator',f.context),{code:'permission-denied'});
  assert.equal(f.calls.length,0);
  const s=fixture();s.context.token.auth_time=1;
  await assert.rejects(rulesAction({action:'rulesPublish',source:'draft',confirm:true,expectedRuleset:s.release()},'operator',s.context),{code:'failed-precondition'});
  assert.equal(s.calls.length,0);
});

test('permission errors identify the server account only after super admin authorization',async()=>{
  const f=fixture();
  f.context.clientEmail='server@example.iam.gserviceaccount.com';
  f.context.fetcher=async()=>new Response('',{status:403});
  await assert.rejects(rulesAction({action:'rulesGet'},'operator',f.context),/server@example\.iam\.gserviceaccount\.com/);
  const a=fixture('admin');
  await assert.rejects(rulesAction({action:'rulesGet'},'operator',{...f.context,ref:a.context.ref}),{code:'permission-denied'});
});

test('rules validation fails closed and stale releases cannot be published',async()=>{
  const f=fixture();f.setPass(false);
  await assert.rejects(rulesAction({action:'rulesPublish',source:'bad',confirm:true,expectedRuleset:f.release()},'operator',f.context),/failed validation/);
  assert.ok(!f.calls.some(c=>c.method==='PATCH'));
  assert.ok(!f.docs.has('_rulesLocks/firestore'));
  await assert.rejects(rulesAction({action:'rulesPublish',source:'draft',confirm:true,expectedRuleset:'projects/e-com-198fb/rulesets/stale'},'operator',f.context),/live rules changed/);
});

test('publish records previous version and rollback restores it',async()=>{
  const f=fixture(), original=f.release();
  const result=await rulesAction({action:'rulesPublish',source:'draft',confirm:true,expectedRuleset:original},'operator',f.context);
  assert.equal(result.ruleset,f.release());
  const [key,record]=[...f.docs].find(([k,v])=>k.startsWith('_rulesDeployments/') && v.state==='published');
  assert.equal(record.previousRuleset,original);
  await rulesAction({action:'rulesRollback',deploymentId:key.split('/')[1],confirm:true,expectedRuleset:f.release()},'operator',f.context);
  assert.equal(f.release(),original);
});
