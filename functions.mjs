import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { createHash } from "node:crypto";
import { address, check, serves, quote, stages, validId } from "./commerce.js";
import { submitReceipt, readReceipt } from "./receipts.mjs";

initializeApp();
const db = getFirestore();
const stamp = () => FieldValue.serverTimestamp();
const hash = (x) => createHash("sha256").update(x).digest("hex");
const ref = (group, id) => {
  check(validId(id), "Invalid reference.");
  return db.collection(group).doc(id);
};
async function limit(key, maximum) {
  const r = ref("_limits", hash(key));
  await db.runTransaction(async (tx) => {
    const row = (await tx.get(r)).data(),
      now = Date.now();
    const reset = !row || row.until <= now;
    if (!reset && row.count >= maximum)
      throw new HttpsError("resource-exhausted", "Please wait a minute before retrying.");
    tx.set(r, { count: reset ? 1 : row.count + 1, until: reset ? now + 60000 : row.until });
  });
}
async function checkout(data, uid, token) {
  const place = data.action === "place";
  const id = place ? data.id : null;
  if (place)
    check(
      typeof id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id),
      "Missing order reference.",
    );
  check(Array.isArray(data.items) && data.items.length > 0 && data.items.length <= 60, "Check bag contents.");
  const ids = [...new Set(data.items.map((x) => x?.productId))];
  check(ids.every(validId), "Check bag contents.");
  const code = String(data.code || "")
    .trim()
    .toUpperCase();
  check(!code || /^[\w-]{1,40}$/.test(code), "Invalid coupon.");
  const shippingAddress = place && address(data.shippingAddress);
  const billingAddress = place && data.billingAddress ? address(data.billingAddress) : "Same as shipping";
  const checkoutHash = place
    ? hash(
        JSON.stringify([
          uid,
          data.items.map((i) => [i.productId, i.qty, i.variant || ""]),
          code,
          data.paymentMethod,
          data.method || "standard",
          data.expected,
          shippingAddress,
          billingAddress,
        ]),
      )
    : null;
  return db.runTransaction(async (tx) => {
    const order = place ? ref("orders", id) : null;
    if (place) {
      const old = (await tx.get(order)).data();
      if (old) {
        check(old.userId === uid, "Order unavailable.");
        check(
          !old.checkoutHash || checkoutHash === old.checkoutHash,
          "Order reference already used. Review your orders.",
        );
        return { id, totalAmount: old.totalAmount };
      }
    }
    const settings = (await tx.get(ref("settings", "store"))).data();
    check(settings, "Store configuration unavailable.");
    const snaps = await tx.getAll(...ids.map((i) => ref("products", i)));
    const products = new Map(snaps.map((s) => [s.id, s.data()]));
    const coupon = code
      ? (await tx.get(db.collection("coupons").where("code", "==", code).limit(1))).docs[0]?.data()
      : null;
    check(!code || coupon, "Coupon not found.");
    const { items, inventory, ...amounts } = quote(data.items, products, settings, coupon, data.method);
    if (!place)
      return {
        ...amounts,
        code,
        discountPercent: coupon?.discountPercent || 0,
        minimum: coupon?.minimum || 0,
        expires: coupon?.expires || "",
      };
    check(serves(settings, shippingAddress.pincode), "Delivery is unavailable for this PIN.");
    const paymentMethod = data.paymentMethod,
      upi = paymentMethod === "UPI";
    check(
      upi
        ? /^[\w.-]+@[\w.-]+$/.test(settings.upiId || "") && amounts.totalAmount > 0
        : paymentMethod === "COD" && settings.codEnabled !== false,
      "Payment method unavailable.",
    );
    check(amounts.totalAmount === data.expected, "Your total has changed. Check the bag and try again.");
    const merchantName = String(settings.merchantName || settings.storeName || "VELORA").trim();
    if (upi)
      check(
        merchantName && merchantName.length <= 100 && settings.upiId.length <= 100,
        "Check merchant settings.",
      );
    const cart = ref("carts", uid);
    const saved = (await tx.get(cart)).data()?.items || [];
    const key = (rows) => JSON.stringify(rows.map((i) => [i.productId, i.qty, i.variant || ""]));
    check(key(saved) === key(items), "Your bag changed. Reopen the bag to review it.");
    for (const [pid, qty] of inventory)
      tx.update(ref("products", pid), { stock: Number(products.get(pid).stock) - qty });
    tx.create(order, {
      checkoutHash,
      userId: uid,
      userEmail: token.email || "",
      items,
      shippingAddress,
      billingAddress,
      ...amounts,
      shippingMethod: data.method || "standard",
      couponCode: code || null,
      paymentMethod,
      merchantName: upi ? merchantName : null,
      upiId: upi ? settings.upiId : null,
      status: "Pending",
      paymentStatus: upi ? "Awaiting payment" : "Unpaid – Cash on Delivery",
      createdAt: stamp(),
    });
    tx.set(cart, { items: [], updatedAt: stamp() }, { merge: true });
    return { id, totalAmount: amounts.totalAmount };
  });
}
async function orderAction(data, uid) {
  return db.runTransaction(async (tx) => {
    if (data.action === "manage" && (await tx.get(ref("users", uid))).data()?.role !== "admin")
      throw new HttpsError("permission-denied", "Administrator access required.");
    const r = ref("orders", data.id),
      order = (await tx.get(r)).data();
    check(order, "Order unavailable.");
    if (data.action === "review") {
      check(
        order.userId === uid &&
          order.status === "Delivered" &&
          order.items.some((i) => i.productId === data.productId),
        "Select a delivered purchase.",
      );
      const comment = String(data.comment || "").trim();
      check(
        Number.isInteger(data.rating) &&
          data.rating >= 1 &&
          data.rating <= 5 &&
          comment.length >= 2 &&
          comment.length <= 1000,
        "Check your review.",
      );
      const review = ref("reviews", hash(uid + ":" + data.productId));
      check(!(await tx.get(review)).exists, "You already reviewed this product.");
      tx.create(review, {
        productId: data.productId,
        userName: "Verified buyer",
        comment,
        rating: data.rating,
        verified: true,
        approved: false,
        createdAt: stamp(),
      });
    } else {
      const update = { updatedAt: stamp(), updatedBy: uid };
      if (data.decision) {
        const collect = data.decision === "Collected";
        if (collect) {
          check(
            order.paymentMethod === "COD" &&
              order.status === "Delivered" &&
              ["Cash on Delivery", "Unpaid – Cash on Delivery"].includes(order.paymentStatus),
            "Only delivered, unpaid COD orders can be collected.",
          );
          update.paymentStatus = "Paid";
          update.status = "Delivered";
        } else {
          check(
            order.paymentMethod === "UPI" &&
              order.status === "Pending" &&
              order.paymentStatus === "Pending Verification" &&
              (order.proofId || "") === (data.proofId || "") &&
              ["Verified", "Rejected"].includes(data.decision),
            "Payment changed or already reviewed. Reopen the order.",
          );
          if (data.decision === "Rejected") {
            const reason = typeof data.reason === "string" ? data.reason.trim() : "";
            check(
              reason.length >= 1 && reason.length <= 500,
              "Enter a rejection reason (up to 500 characters).",
            );
            if (order.utrNumber) {
              const claim = ref("_payments", hash(order.utrNumber));
              if ((await tx.get(claim)).data()?.id === r.id) tx.delete(claim);
            }
            update.rejectionReason = reason;
            update.paymentStatus = "Rejected";
            update.status = "Pending";
          } else {
            update.paymentStatus = "Payment Verified";
            update.status = "Processing";
          }
        }
        update.paymentReviewedBy = uid;
        update.paymentReviewedAt = stamp();
        tx.create(r.collection("paymentReviews").doc(), {
          decision: data.decision,
          reviewedAt: stamp(),
          reviewedBy: uid,
          proofId: order.proofId || null,
          reason: update.rejectionReason || null,
        });
      } else {
        check(["Pending", ...stages, "Cancelled", "Refunded"].includes(data.status), "Invalid order state.");
        check(
          order.paymentMethod !== "UPI" ||
            ["Verified", "Payment Verified"].includes(order.paymentStatus) ||
            ["Pending", "Cancelled"].includes(data.status),
          "Check the bank credit before dispatch.",
        );
        update.status = data.status;
        for (const k of ["carrier", "trackingNumber", "eta", "invoiceUrl"]) {
          const v = String(data[k] || "").trim();
          check(
            v.length <= 500 && (!v || k !== "invoiceUrl" || /^https:\/\/[^/\s]+\/\S+$/i.test(v)),
            "Check shipment details.",
          );
          update[k] = v;
        }
      }
      check(
        !["Cancelled", "Refunded"].includes(order.status) &&
          (order.status !== "Delivered" || ["Delivered", "Refunded"].includes(update.status)),
        "This order is closed.",
      );
      if (update.status === "Cancelled") {
        const counts = new Map();
        for (const x of order.items) counts.set(x.productId, (counts.get(x.productId) || 0) + Number(x.qty));
        const rows = await tx.getAll(...[...counts.keys()].map((id) => ref("products", id)));
        for (const row of rows)
          if (row.exists) tx.update(row.ref, { stock: FieldValue.increment(counts.get(row.id)) });
      }
      tx.update(r, update);
    }
    return { ok: true };
  });
}
export const storeAction = onCall(
  { region: "asia-south1", maxInstances: 10, memory: "1GiB", concurrency: 2, timeoutSeconds: 120 },
  async (req) => {
    const d = req.data || {},
      uid = req.auth?.uid;
    try {
      check(
        ["quote", "place", "proof", "receipt", "review", "manage", "subscribe"].includes(d.action),
        "Invalid request.",
      );
      if (d.action === "subscribe") {
        await limit("email:" + req.rawRequest.ip, 5);
        const email = String(d.email || "")
          .trim()
          .toLowerCase();
        check(email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "Check email address.");
        await ref("subscribers", hash(email)).set({ email, createdAt: stamp() }, { merge: true });
        return { ok: true };
      }
      if (!uid) throw new HttpsError("unauthenticated", "Sign in to continue.");
      await limit(uid + ":" + d.action, d.action === "place" ? 6 : d.action === "proof" ? 10 : 30);
      if (d.action === "proof") return await submitReceipt(db, ref, d, uid, stamp);
      if (d.action === "receipt") return await readReceipt(ref, d, uid);
      return await (["quote", "place"].includes(d.action)
        ? checkout(d, uid, req.auth.token)
        : orderAction(d, uid));
    } catch (error) {
      if (error instanceof RangeError) throw new HttpsError("failed-precondition", error.message);
      if (error instanceof HttpsError) throw error;
      console.error("Store action failed", d.action, error.code);
      throw new HttpsError("internal", "Could not complete your request. Please retry.");
    }
  },
);
