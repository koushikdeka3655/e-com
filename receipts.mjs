import { getStorage } from "firebase-admin/storage";
import { HttpsError } from "firebase-functions/v2/https";
import { randomUUID, createHash } from "node:crypto";
import sharp from "sharp";
import { check } from "./commerce.js";

const maxBytes = 5 * 1024 * 1024;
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
  try {
    const image = sharp(bytes, { failOn: "warning", limitInputPixels: 25000000 });
    const meta = await image.metadata();
    check(["jpeg", "png", "webp"].includes(meta.format) && (meta.pages || 1) === 1, imageError);
    const webp = await image.rotate().flatten({ background: "#fff" }).webp({ quality: 94 }).toBuffer();
    check(webp.length <= 7 * 1024 * 1024, imageError);
    return webp;
  } catch {
    throw new RangeError(imageError);
  }
}

// Only the Admin SDK touches these objects. No signed URLs or download tokens.
function receiptFile(id, proofId) {
  return getStorage()
    .bucket()
    .file("payment-proofs/" + hash(id) + "/" + proofId + ".webp");
}
function canSubmit(order, uid) {
  check(
    order?.userId === uid &&
      order.paymentMethod === "UPI" &&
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
  const file = receiptFile(r.id, proofId);
  await file.save(bytes, {
    resumable: false,
    preconditionOpts: { ifGenerationMatch: 0 },
    metadata: { contentType: "image/webp", cacheControl: "private, no-store" },
  });
  try {
    // Storage is outside the transaction. Recheck ownership and version
    // after upload so a concurrent submit or cancellation cannot win twice.
    await db.runTransaction(async (tx) => {
      const order = (await tx.get(r)).data();
      canSubmit(order, uid);
      check(order.proofId === before.proofId, "Payment details changed. Reload the order.");
      if (claim) {
        const existing = (await tx.get(claim)).data();
        check(!existing || existing.id === r.id, "This payment reference has already been submitted.");
        tx.set(claim, { id: r.id });
      }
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
  } catch (error) {
    // A lost commit acknowledgement is ambiguous. Never remove an object
    // that may belong to a committed payment.
    if (error instanceof RangeError) await remove(file);
    throw error;
  }
  if (before.proofId) await remove(receiptFile(r.id, before.proofId));
  return { ok: true, proofId };
}
async function remove(file) {
  try {
    await file.delete({ ignoreNotFound: true });
  } catch (error) {
    console.error("Private proof cleanup failed", error.code);
  }
}
export async function readReceipt(ref, data, uid) {
  const order = (await ref("orders", data.id).get()).data();
  if (!order || (order.userId !== uid && (await ref("users", uid).get()).data()?.role !== "admin"))
    throw new HttpsError("permission-denied", "Receipt unavailable.");
  check(order.proofId && order.proofId === data.proofId, "Receipt changed. Reload the order.");
  const [bytes] = await receiptFile(data.id, order.proofId).download();
  return { image: "data:image/webp;base64," + bytes.toString("base64") };
}
