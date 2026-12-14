import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { normalizeReceipt } from "./receipts.mjs";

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
    Buffer.alloc(5 * 1024 * 1024 + 1),
    huge,
  ])
    await assert.rejects(normalizeReceipt(input.toString("base64")), /valid JPG/);
  await assert.rejects(normalizeReceipt(png.toString("base64") + "!!"), /valid JPG/);
});
