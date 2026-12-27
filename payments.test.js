import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import handler from "./store.cjs";
import { gatewayAction, gatewayConfig, processWebhook } from "./razorpay.mjs";
import { queueReceipt, sendReceipt } from "./payment-mail.mjs";
import { submitReceipt } from "./receipts.mjs";

const id = "97b07c8f-5399-4bcb-87ee-3128ae0d48bb";
const config = { key: "rzp_test_fake", secret: "local-api-test", webhook: "local-hook-test" };
const sign = (body, key) => createHmac("sha256", key).update(body).digest("hex");
const email = "customer@example.test";
const proof = { action: "gatewayVerify", id, razorpay_payment_id: "pay_1",
  razorpay_order_id: "order_1", razorpay_signature: sign("order_1|pay_1", config.secret) };

function fixture() {
  const order = { userId: "buyer", userEmail: email, paymentGateway: "razorpay", totalAmount: 150.75,
    paymentMethod: "UPI", paymentStatus: "Awaiting payment", status: "Pending" };
  const payment = { id: "pay_1", order_id: "order_1", currency: "INR", method: "upi",
    amount: 15075, captured: true, status: "captured", amount_refunded: 0 };
  const sent = [], requests = [];
  const rows = new Map([["orders/" + id, order]]);
  function ref(group, key) {
    const path = group + "/" + key;
    return { id: key, path, get: async () => ({ data: () => rows.get(path), exists: rows.has(path) }),
      collection: name => ({ doc: () => ref(path + "/" + name, "review") }) };
  }
  let last = Promise.resolve();
  const db = { runTransaction(fn) {
    const promise = last.then(async () => {
      const staged = new Map(rows);
      let wrote = false;
      const result = await fn({
        async get(r) { assert(!wrote); return r.get(); },
        set(r, value) { wrote = true; staged.set(r.path, value); },
        create(r, value) { assert(!staged.has(r.path)); this.set(r, value); },
        update(r, value) { assert(staged.has(r.path)); this.set(r, { ...staged.get(r.path), ...value }); },
        delete(r) { wrote = true; staged.delete(r.path); },
      });
      rows.clear();
      staged.forEach((v,k) => rows.set(k,v));
      return result;
    });
    last = promise.catch(() => {});
    return promise;
  } };
  const ctx = { config, db, ref, connect: async () => {}, stamp: Date.now,
    sender: async () => ({ user: "shop@example.test" }),
    auth: { getUser: async uid => { assert.equal(uid, "buyer"); return { email }; } },
    send: async (to, letter) => sent.push({ to, ...letter }),
    request: async (auth, path, body) => {
      assert.equal(auth, config);
      requests.push(path);
      if (path === "orders") return { ...body, status: "created", id: "order_1" };
      if (path === "orders/order_1/payments") return { items: [payment] };
      assert.equal(path, "payments/pay_1");
      return payment;
    },
  };
  const act = (data, uid = "buyer") => gatewayAction({ id, ...data }, uid, ctx);
  const start = () => act({ action: "gatewayStart", amount: 1 });
  const read = () => rows.get("orders/" + id);
  const raw = Buffer.from(JSON.stringify({event:"payment.captured",payload:{payment:{entity:{...payment,
    email:"attacker@example.test", notes:{ id:"other" }}}}}, null, 2));
  const hook = () => processWebhook(raw, sign(raw, config.webhook), ctx);
  return { act, start, read, raw, hook, ctx, sent, requests, payment, rows };
}

test("production excludes test credentials and incomplete configuration", () => {
  const env = { VERCEL:"1", RAZORPAY_KEY_ID:config.key,
    RAZORPAY_KEY_SECRET:config.secret, RAZORPAY_WEBHOOK_SECRET:config.webhook };
  assert.equal(gatewayConfig(env), null);
  env.RAZORPAY_KEY_ID = "rzp_live_fake";
  assert.equal(gatewayConfig(env).key, env.RAZORPAY_KEY_ID);
  delete env.RAZORPAY_WEBHOOK_SECRET;
  assert.equal(gatewayConfig(env), null);
});

test("checkout uses server amount, checks buyer and rejects manual proof and bad signatures", async () => {
  const f = fixture();
  await assert.rejects(f.act({ action:"gatewayStart" }, "other"));
  await assert.rejects(submitReceipt(f.ctx.db, f.ctx.ref, {id}, "buyer", Date.now));
  assert.deepEqual(await f.start(), { amount:15075, order_id:"order_1", currency:"INR", key:config.key });
  await assert.rejects(f.act({ ...proof, razorpay_signature:"0".repeat(64) }));
  await assert.rejects(f.act({ ...proof, razorpay_order_id:"order_2" }));
  await assert.rejects(f.act(proof, "other"));
  assert.equal(await processWebhook(f.raw, sign(f.raw, config.secret), f.ctx), 401);
  assert.equal(await processWebhook(Buffer.concat([f.raw, Buffer.from(" ")]), sign(f.raw,config.webhook), f.ctx), 401);
  assert.deepEqual(f.requests, ["orders"]);
  assert.equal(f.read().paymentStatus, "Awaiting payment");
});

test("callback, webhook and status check race issue one payment receipt to the login address", async () => {
  const f = fixture();
  await f.start();
  const [verified, status, checked] = await Promise.all([
    f.act({ ...proof, email:"attacker@example.test" }), f.hook(), f.act({action:"gatewayCheck"}),
  ]);
  assert(verified.paid && checked.paid);
  assert.equal(status, 200);
  assert.equal(await f.hook(), 200);
  assert.equal(f.read().paymentStatus, "Payment Verified");
  assert.equal(f.read().status, "Processing");
  assert.equal(f.read().receiptEmailStatus, "Sent");
  assert.equal(f.read().history.length, 1);
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0].to, email);
  assert.match(f.sent[0].body, /INR 150\.75/);
  assert.match(f.sent[0].body, /pay_1/);
});

test("only a matching, captured, unrefunded INR UPI payment settles", async () => {
  for (const change of [{amount:1}, {currency:"USD"}, {order_id:"order_2"}, {method:"card"},
    {amount_refunded:1}, {id:"pay_2"}, {status:"authorized"}, {captured:false}]) {
    const f = fixture();
    await f.start();
    Object.assign(f.payment, change);
    const result = await f.act(proof).catch(e => { assert(e instanceof RangeError); return {}; });
    assert(!result.paid);
    assert.equal(f.read().status, "Pending");
    assert.equal(f.sent.length, 0);
  }
});

test("a webhook alone can confirm, but can never reopen a cancelled order", async () => {
  for (const cancelled of [true, false]) {
    const f = fixture();
    await f.start();
    if (cancelled) f.read().status = "Cancelled";
    assert.equal(await f.hook(), 200);
    assert.equal(f.read().status, cancelled ? "Cancelled" : "Processing");
    assert.equal(f.sent.length, cancelled ? 0 : 1);
    if (cancelled) assert.equal(f.read().paymentException, "pay_1");
  }
});

test("a provider lookup recovers after a closed tab or lost callback", async () => {
  const f = fixture();
  await f.start();
  f.payment.status = "authorized";
  assert.deepEqual(await f.start(), { paid:false, pending:true });
  f.payment.status = "captured";
  assert((await f.act({action:"gatewayCheck"})).paid);
  assert.equal(f.sent.length, 1);
});

test("SMTP failure preserves payment and concurrent retries claim one email", async () => {
  const f = fixture();
  await f.start();
  const send = f.ctx.send;
  f.ctx.send = async () => { throw Error("offline"); };
  assert.equal(await f.hook(), 200);
  assert.equal(f.read().paymentStatus, "Payment Verified");
  assert.equal(f.read().receiptEmailStatus, "Delayed");
  f.ctx.send = send;
  f.rows.get("_paymentMail/" + id).due = 0;
  await Promise.all([sendReceipt(id, f.ctx), sendReceipt(id, f.ctx)]);
  assert.equal(f.sent.length, 1);
  assert.equal(f.read().receiptEmailStatus, "Sent");
});

test("manual UPI and collected COD send only to an unchanged login address", async () => {
  for (const method of ["COD","UPI"]) for (const changed of [true,false]) {
    const f = fixture();
    Object.assign(f.read(), { paymentGateway:null, paymentMethod:method,
      paymentStatus:method === "COD" ? "Paid" : "Payment Verified" });
    await f.ctx.db.runTransaction(tx => queueReceipt(tx, f.ctx.ref, id, Date.now));
    if (changed) f.ctx.auth.getUser = async () => ({email:"other@example.test"});
    await sendReceipt(id, f.ctx);
    assert.equal(f.sent.length, changed ? 0 : 1);
    if (!changed) assert.equal(f.sent[0].to, email);
  }
});

test("HTTP webhook receives raw bytes and rejects unsigned requests before Firebase", async () => {
  process.env.RAZORPAY_KEY_ID = "rzp_live_fake";
  process.env.RAZORPAY_KEY_SECRET = config.secret;
  process.env.RAZORPAY_WEBHOOK_SECRET = config.webhook;
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    for (const path of ["/api/razorpay-webhook", "/store.cjs?razorpayWebhook=1"]) {
      const url = "http://127.0.0.1:" + server.address().port + path;
      assert.equal((await fetch(url)).status, 405);
      assert.equal((await fetch(url, { method:"POST", body:"{}" })).status, 401);
      const body = '{ "event" : "payment.failed" }';
      const headers = { "x-razorpay-signature": sign(body, config.webhook) };
      assert.equal((await fetch(url, {method:"POST",body,headers})).status, 200);
    }
  } finally {
    server.close();
    for (const k of ["RAZORPAY_KEY_ID","RAZORPAY_KEY_SECRET","RAZORPAY_WEBHOOK_SECRET"]) delete process.env[k];
  }
});
