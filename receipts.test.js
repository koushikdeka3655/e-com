import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { normalizeReceipt, readReceipt } from "./receipts.mjs";

const image = () => sharp({ create: { width: 20, height: 50, channels: 3, background: "#fff" } });
for (const format of ["jpeg", "png", "webp"]) {
  test("normalize " + format + " screenshots without metadata", async () => {
    const input = await image()
      .withExif({ IFD0: { Artist: "Private" } })
      .toFormat(format)
      .toBuffer();
    const result = await normalizeReceipt(input.toString("base64"));
    const info = await sharp(result).metadata();
    assert.equal(info.format, "webp");
    assert.equal(info.exif, undefined);
    assert.equal(info.width, 20);
    assert.equal(info.height, 50);
  });
}

test("reject unsupported, malformed, truncated, oversize and excessive pixel count files", async () => {
  const png = await image().png().toBuffer();
  const huge = await sharp({ create: { width: 5001, height: 5000, channels: 3, background: "#fff" } })
    .png()
    .toBuffer();
  for (const input of [
    await image().gif().toBuffer(),
    png.subarray(0, 50),
    Buffer.from("<svg/>"),
    Buffer.alloc(3 * 1024 * 1024 + 1),
    huge,
  ])
    await assert.rejects(normalizeReceipt(input.toString("base64")), /valid JPG/);
  await assert.rejects(normalizeReceipt(png.toString("base64") + "!!"), /valid JPG/);
});

test("high-detail receipts fit one private Firestore document", async () => {
  // Deterministic noise forces a quality retry yet keeps the PNG under the transport size cap.
  const raw = { width: 1000, height: 1000, channels: 3 };
  const pixels = createHash("shake256", { outputLength: 3_000_000 }).update("image").digest();
  const png = await sharp(pixels, { raw }).png().toBuffer();
  const result = await normalizeReceipt(png.toString("base64"));
  assert.ok(result.length < 850_000);
  const info = await sharp(result).metadata();
  assert.equal(info.format, "webp");
  assert.equal(info.width, 1000);
  assert.equal(info.height, 1000);
});

test("long screenshots shrink proportionally while keeping the receipt legible", async () => {
  const input = await sharp({ create: { width: 1200, height: 4800, channels: 3, background: "#fff" } })
    .png()
    .toBuffer();
  const result = await normalizeReceipt(input.toString("base64"));
  const info = await sharp(result).metadata();
  assert.equal(info.width, 900);
  assert.equal(info.height, 3600);
});

test("a changed proof or owner between Firestore reads cannot leak an image", async () => {
  const order = { userId: "customer", proofId: "current" };
  const data = { id: "order", proofId: "current" };
  for (const change of [{ userId: "other" }, { proofId: "replacement" }]) {
    const docs = { orders: order, _receipts: { ...order, ...change, bytes: Buffer.from("private") } };
    const ref = (name) => ({ get: async () => ({ data: () => docs[name] }) });
    await assert.rejects(readReceipt(ref, data, "customer"), /unavailable/);
  }
});
