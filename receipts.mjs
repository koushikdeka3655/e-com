import { HttpsError } from "./api-errors.mjs";
import { randomUUID, createHash } from "node:crypto";
import { check } from "./commerce.js";
import { can } from "./admin-permissions.js";

// The browser compresses larger screenshots before base64 transport.
const maxBytes = 3 * 1024 * 1024;
const maxStoredBytes = 850_000;
const hash = (value) => createHash("sha256").update(value).digest("hex");
const imageError = "Choose a valid JPG, PNG or WEBP screenshot up to 5 MB and 25 megapixels.";

// Never persist an untrusted file or trust a browser MIME type. Decode all
// pixels, reject animation, apply orientation and strip metadata on export.
export async function normalizeReceipt(encoded) {
  check(
    typeof encoded === "string" && encoded.length > 0 && encoded.length <= 4 * Math.ceil(maxBytes / 3),
    imageError,
  );
  const bytes = Buffer.from(encoded, "base64");
  check(bytes.length <= maxBytes && bytes.toString("base64") === encoded, imageError);
  const signature = bytes.subarray(0, 12).toString("hex");
  check(
    signature.startsWith("ffd8ff") ||
      signature.startsWith("89504e470d0a1a0a") ||
      /^52494646.{8}57454250$/.test(signature),
    imageError,
  );
  // Loading platform-specific codecs must never block orders, COD, status
  // reads or QR generation. Sharp also tries its WASM backend when installed.
  let sharp;
  try {
    ({ default: sharp } = await import("sharp"));
    if (typeof sharp !== "function") throw new Error("Invalid image processor");
  } catch (error) {
    console.error("Receipt image processor unavailable", error.code || error.name);
    throw new HttpsError(
      "image-processor",
      "Screenshot processing is temporarily unavailable. Keep your receipt and try uploading later. Do not pay again.",
    );
  }
  try {
    const image = sharp(bytes, { failOn: "warning", limitInputPixels: 25000000 });
    const meta = await image.metadata();
    check(["jpeg", "png", "webp"].includes(meta.format) && (meta.pages || 1) === 1, imageError);
    // Keep text sharp on normal phone screenshots. Only retry at lower
    // resolutions for images that would exceed the Firestore document budget.
    for (const [side, quality] of [
      [3600, 92],
      [2600, 84],
      [1920, 76],
      [1280, 68],
    ]) {
      const webp = await image
        .clone()
        .rotate()
        .resize({ width: side, height: side, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#fff" })
        .webp({ quality })
        .toBuffer();
      if (webp.length < maxStoredBytes) return webp;
    }
  } catch {
    throw new RangeError(imageError);
  }
  throw new RangeError("Crop the image to the payment details and upload it again.");
}

function canSubmit(order, uid) {
  check(
    order?.userId === uid &&
      order.paymentMethod === "UPI" && !order.paymentGateway &&
      order.status === "Pending" &&
      ["Awaiting payment", "Rejected"].includes(order.paymentStatus),
    "This order is not awaiting a payment screenshot. Check your order status.",
  );
}
export async function submitReceipt(db, ref, data, uid, stamp) {
  const r = ref("orders", data.id);
  const before = (await r.get()).data();
  canSubmit(before, uid);
  const utrNumber = String(data.utr ?? "")
    .trim()
    .toUpperCase();
  check(!utrNumber || /^[A-Z0-9]{8,35}$/.test(utrNumber), "Check the transaction reference.");
  const claim = utrNumber && ref("_payments", hash(utrNumber));
  const bytes = await normalizeReceipt(data.image);
  const proofId = randomUUID();
  // Keep bytes off order listeners and overwrite the previous rejected
  // screenshot in the same transaction as the payment state and UTR claim.
  await db.runTransaction(async (tx) => {
    const order = (await tx.get(r)).data();
    canSubmit(order, uid);
    check(order.proofId === before.proofId, "Payment details changed. Reload the order.");
    if (claim) {
      const existing = (await tx.get(claim)).data();
      check(!existing || existing.id === r.id, "This payment reference has already been submitted.");
      tx.set(claim, { id: r.id });
    }
    tx.set(ref("_receipts", r.id), { proofId, userId: uid, bytes, submittedAt: stamp() });
    tx.update(r, {
      utrNumber,
      proofId,
      paymentSubmittedAt: stamp(),
      paymentStatus: "Pending Verification",
      rejectionReason: null,
      paymentReviewedAt: null,
      paymentReviewedBy: null,
      updatedAt: stamp(),
    });
  });
  return { ok: true, proofId };
}

export async function readReceipt(ref, data, uid) {
  const order = (await ref("orders", data.id).get()).data();
  if (!order || (order.userId !== uid && !can((await ref("users", uid).get()).data(), "payments")))
    throw new HttpsError("permission-denied", "Receipt unavailable.");
  check(order.proofId && order.proofId === data.proofId, "Receipt changed. Reload the order.");
  const receipt = (await ref("_receipts", data.id).get()).data();
  check(
    receipt?.proofId === order.proofId && receipt.userId === order.userId && Buffer.isBuffer(receipt.bytes),
    "Receipt unavailable. Reload the order.",
  );
  return { image: "data:image/webp;base64," + receipt.bytes.toString("base64") };
}
