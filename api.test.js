import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import handler from "./functions.mjs";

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
    }
  } finally {
    server.close();
  }
});
