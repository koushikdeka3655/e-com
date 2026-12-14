// Start only on loopback, under the Firebase demo emulators. No live credentials.
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import handler from "./functions.mjs";
assert.equal(process.env.GCLOUD_PROJECT, "demo-velora");
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:9099");
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:8180");
const server = createServer(handler);
await new Promise((resolve) => server.listen(5199, "127.0.0.1", resolve));
try {
  for (const args of [["check-backend.mjs", "--emulator"], ["emulator.test.js"], ["journey.test.js"]]) {
    const child = spawn(process.execPath, args, { stdio: "inherit" });
    const code = await new Promise((resolve, reject) => child.once("error", reject).once("exit", resolve));
    assert.equal(code, 0, args[0] + " failed");
  }
} finally {
  server.close();
}
