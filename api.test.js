import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { generateKeyPairSync } from "node:crypto";
import handler from "./store.cjs";

// Some serverless runtimes disable require(ESM). jwks-rsa 4.1 calls require("jose"),
// so package.json scopes the dual-format jose release to this consumer. Exercise
// the actual key conversion, not just the import, when upgrading either package.
test("Firebase Admin's JWKS dependency reads RSA signing keys in a CommonJS runtime", async () => {
  const requireFromAdmin = createRequire(import.meta.resolve("firebase-admin/auth"));
  const { JwksClient } = requireFromAdmin("jwks-rsa");
  const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), alg: "RS256", use: "sig", kid: "local" };
  const client = new JwksClient({
    jwksUri: "https://example.invalid/keys",
    fetcher: async () => ({ keys: [jwk] }),
    cache: false,
  });
  const key = await client.getSigningKey("local");
  assert.equal(key.getPublicKey().trim(), publicKey.export({ type: "spki", format: "pem" }).trim());
  await assert.rejects(client.getSigningKey("missing"), /Unable to find a signing key/);
});

test("store API rejects malformed and misconfigured requests without exposing credentials", async () => {
  // Use only local invalid configuration, even on machines with real credentials.
  process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"wrong","private_key":"never-expose"}';
  process.env.VERCEL = "1";
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = "http://127.0.0.1:" + server.address().port + "/api/store";
  try {
    for (const [body, expected] of [
      [undefined, 503],
      ["{}", 400],
      ["{", 400],
      [JSON.stringify({ data: { action: "place" } }), 503],
    ]) {
      const response = await fetch(url, {
        method: body ? "POST" : "GET",
        headers: { "Content-Type": "application/json" },
        body,
      });
      assert.equal(response.status, expected);
      assert.match(response.headers.get("cache-control"), /no-store/);
      const text = await response.text();
      assert.doesNotMatch(text, /never-expose/);
      assert.ok(JSON.parse(text).error.message);
      if (expected === 503) assert.equal(JSON.parse(text).error.status, "FIREBASE_CONFIG");
    }
  } finally {
    server.close();
  }
});

test("Vercel entry loads Firebase and exposes no stack trace on a cold anonymous request", async () => {
  // A disposable local key for testing the parser. No database access or external token exchange.
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({
    project_id: "e-com-198fb",
    client_email: "isolated@example.test",
    private_key: privateKey.export({ format: "pem", type: "pkcs8" }).replaceAll("\n", "\\n"),
  });
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const url = "http://127.0.0.1:" + server.address().port + "/api/store";
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data: { action: "quote" } }),
        });
        assert.equal(response.status, 401);
        assert.deepEqual(await response.json(), {
          error: { status: "UNAUTHENTICATED", message: "Sign in to continue." },
        });
      }),
    );
  } finally {
    server.close();
    delete process.env.FIREBASE_SERVICE_ACCOUNT;
    delete process.env.VERCEL;
  }
});
