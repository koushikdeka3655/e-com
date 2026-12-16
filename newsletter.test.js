import test from "node:test";
import assert from "node:assert/strict";
import { unsubscribeToken, verifyUnsubscribe, validateLetter, offerInput, templateDraft, newsletterAction,
  gmailCredentials, encryptGmail, decryptGmail } from "./newsletter.mjs";

test("unsubscribe links authenticate the subscriber ID", () => {
  const id = "a".repeat(64), token = unsubscribeToken(id, "secret");
  assert.equal(verifyUnsubscribe(token, "secret"), id);
  assert.equal(verifyUnsubscribe(token, "different"), null);
  assert.equal(verifyUnsubscribe("b" + token.slice(1), "secret"), null);
  assert.equal(verifyUnsubscribe("invalid", "secret"), null);
});
test("offer drafts require real input and reject header injection", () => {
  assert.throws(() => validateLetter("Hello\r\nBcc: other", "message"));
  assert.throws(() => validateLetter("Hello", ""));
  assert.throws(() => offerInput("", "10%"));
  const draft = templateDraft(offerInput("Winter", "10% off selected items until Friday."));
  assert.match(draft.body, /10% off selected items until Friday/);
});
test("AI drafting returns an actionable editable fallback on provider errors", async () => {
  const oldKey = process.env.OPENAI_API_KEY, oldFetch = globalThis.fetch;
  process.env.OPENAI_API_KEY = "test-key";
  const input = { title: "Winter", details: "10% off selected pieces." };
  try {
    for (const [status, message] of [[401, /key or its permissions/], [429, /quota or rate limit/], [404, /model is unavailable/], [503, /temporarily unavailable/]]) {
      globalThis.fetch = async () => new Response("{}", { status });
      const result = await newsletterAction("newsletterDraft", input, {});
      assert.equal(result.source, "template");
      assert.match(result.warning, message);
      assert.match(result.body, /10% off/);
    }
    globalThis.fetch = async () => { throw Error("network"); };
    assert.match((await newsletterAction("newsletterDraft", input, {})).warning, /connectivity/);
    globalThis.fetch = async () => Response.json({ output: [{ content: [
      { type: "output_text", text: JSON.stringify({ subject: "Winter at VELORA", body: "10% off selected pieces." }) },
    ] }] });
    const result = await newsletterAction("newsletterDraft", input, {});
    assert.equal(result.source, "ai");
    assert.equal(result.subject, "Winter at VELORA");
  } finally {
    globalThis.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = oldKey;
  }
});
function database() {
  const docs = new Map();
  const ref = (group, id) => {
    const key = group + "/" + id;
    return { id, key, get: async () => ({ data: () => docs.get(key) }),
      set: async (value) => docs.set(key, value),
      delete: async () => docs.delete(key) };
  };
  const collection = (group) => ({
    limit: () => ({ get: async () => {
      const rows = [...docs].filter(([k]) => k.startsWith(group + "/"))
        .map(([k, value]) => ({ id: k.split("/")[1], data: () => value }));
      return { docs: rows, size: rows.length };
    } }),
  });
  const db = { collection, runTransaction: async (fn) => fn({
    get: (r) => r.get(), set: (r, value) => docs.set(r.key, value),
    update: (r, value) => docs.set(r.key, { ...docs.get(r.key), ...value }),
  }) };
  return { db, ref, docs, stamp: () => ({ seconds: 1 }), secret: "test" };
}
test("Gmail connection verifies before storing encrypted credentials", async () => {
  const store = database(), credentials = gmailCredentials("Owner@gmail.com", "abcd efgh ijkl mnop");
  const encrypted = encryptGmail(credentials, "server-secret");
  assert.equal(JSON.stringify(encrypted).includes(credentials.password), false);
  assert.deepEqual(decryptGmail(encrypted, "server-secret"), credentials);
  assert.throws(() => decryptGmail(encrypted, "wrong-secret"));
  assert.throws(() => gmailCredentials("owner@gmail.com", "normal-password"));
  const ctx = { ...store, verifyMail: async (value) => assert.deepEqual(value, credentials) };
  await newsletterAction("newsletterConnect", credentials, ctx);
  assert.equal(JSON.stringify([...store.docs.values()]).includes(credentials.password), false);
  const status = await newsletterAction("newsletterStatus", {}, ctx);
  assert.equal(status.sender, "owner@gmail.com");
  assert.equal(status.sendingConfigured, true);
  assert.equal(JSON.stringify(status).includes(credentials.password), false);
  await assert.rejects(newsletterAction("newsletterDisconnect", {}, ctx));
  await newsletterAction("newsletterDisconnect", { confirmed: true }, ctx);
  assert.equal((await newsletterAction("newsletterStatus", {}, ctx)).sendingConfigured, false);
  await assert.rejects(newsletterAction("newsletterConnect", credentials, {
    ...store, verifyMail: async () => { throw Error("invalid"); },
  }));
  assert.equal((await newsletterAction("newsletterStatus", {}, ctx)).sendingConfigured, false);
});
test("campaign sends only to subscribed recipients and records uncertain delivery", async () => {
  const store = database(), id = "a".repeat(64), calls = [];
  store.docs.set("subscribers/" + id, { email: "reader@example.com" });
  const oldUser = process.env.GMAIL_USER, oldPass = process.env.GMAIL_APP_PASSWORD;
  process.env.GMAIL_USER = "owner@gmail.com"; process.env.GMAIL_APP_PASSWORD = "test-password";
  try {
    const ctx = { ...store, sendMail: async (to, letter, token) => {
      calls.push({ to, token }); throw Error("connection lost");
    } };
    const saved = await newsletterAction("newsletterSave", { title: "Offer", subject: "Offer", body: "Details" }, ctx);
    await assert.rejects(newsletterAction("newsletterStart", { id: saved.id }, ctx));
    await newsletterAction("newsletterStart", { id: saved.id, confirmed: true }, ctx);
    const step = await newsletterAction("newsletterStep", { id: saved.id }, ctx);
    assert.equal(step.state, "complete"); assert.equal(step.uncertain, 1);
    assert.equal(step.deliveryUncertain, true); assert.equal(calls.length, 1);
    await newsletterAction("newsletterStep", { id: saved.id }, ctx);
    assert.equal(calls.length, 1);
    await newsletterAction("unsubscribe", { token: calls[0].token }, ctx);
    assert.equal(store.docs.has("subscribers/" + id), false);
  } finally {
    if (oldUser === undefined) delete process.env.GMAIL_USER; else process.env.GMAIL_USER = oldUser;
    if (oldPass === undefined) delete process.env.GMAIL_APP_PASSWORD; else process.env.GMAIL_APP_PASSWORD = oldPass;
  }
});
