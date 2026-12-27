import { createHmac, timingSafeEqual } from "node:crypto";
import { check } from "./commerce.js";
import { HttpsError } from "./api-errors.mjs";
import { addHistory } from "./returns.mjs";
import { queueReceipt, sendReceipt } from "./payment-mail.mjs";

export function gatewayConfig(env = process.env) {
  const key = env.RAZORPAY_KEY_ID?.trim();
  const secret = env.RAZORPAY_KEY_SECRET?.trim();
  const webhook = env.RAZORPAY_WEBHOOK_SECRET?.trim();
  const local = !env.VERCEL && env.NODE_ENV !== "production" && !env.FIREBASE_SERVICE_ACCOUNT;
  if (!/^rzp_live_[A-Za-z0-9]+$/.test(key) && !(local && /^rzp_test_[A-Za-z0-9]+$/.test(key))) return null;
  return secret && webhook && secret !== webhook ? { key, secret, webhook } : null;
}

const orderIdOK = id => typeof id === "string" && /^order_[A-Za-z0-9]{1,48}$/.test(id);
const paymentIdOK = id => typeof id === "string" && /^pay_[A-Za-z0-9]{1,48}$/.test(id);
const paise = order => {
  const amount = Math.round(order.totalAmount * 100);
  check(Number.isSafeInteger(amount) && amount > 0, "Invalid order total.");
  return amount;
};
function signed(data, signature, secret) {
  if (typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const digest = createHmac("sha256", secret).update(data).digest();
  return timingSafeEqual(digest, Buffer.from(signature, "hex"));
}

export async function razorpayRequest(config, path, body) {
  try {
    const response = await fetch("https://api.razorpay.com/v1/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Basic " + Buffer.from(config.key + ":" + config.secret).toString("base64"),
        "Content-Type": "application/json",
      },
      redirect: "error", signal: AbortSignal.timeout(8000),
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.ok) return await response.json();
  } catch { /* Never log a payment response or authentication material. */ }
  throw new HttpsError("unavailable", "Payment service unavailable. Check the order before retrying.");
}

function validateOwner(order, uid) {
  check(order?.userId === uid && order.paymentGateway === "razorpay" && order.paymentMethod === "UPI",
    "Payment unavailable.");
}

async function prepare(ctx, r, uid, order) {
  if (order.gatewayOrderId) return order.gatewayOrderId;
  const amount = paise(order);
  const created = await ctx.request(ctx.config, "orders", {
    receipt: r.id, amount, currency: "INR", partial_payment: false,
  });
  check(orderIdOK(created.id) && created.amount === amount && created.currency === "INR" &&
    created.receipt === r.id && created.status === "created", "Unable to start payment.");
  // Never expose an unbound order ID to Checkout. Two simultaneous tabs can
  // create provider orders but only the winning ID may ever be used to pay.
  return ctx.db.runTransaction(async tx => {
    const fresh = (await tx.get(r)).data();
    validateOwner(fresh, uid);
    check(fresh.status === "Pending" && fresh.paymentStatus === "Awaiting payment" &&
      paise(fresh) === amount, "Order changed. Reload the order.");
    if (fresh.gatewayOrderId) return fresh.gatewayOrderId;
    tx.create(ctx.ref("_razorpayOrders", created.id), { id: r.id });
    tx.update(r, { gatewayOrderId: created.id, updatedAt: ctx.stamp() });
    return created.id;
  });
}

async function settle(ctx, r, gatewayOrderId, payment) {
  const { db, ref, stamp } = ctx;
  check(orderIdOK(gatewayOrderId) && paymentIdOK(payment?.id) && payment.order_id === gatewayOrderId,
    "Payment reference mismatch.");
  if (payment.status !== "captured" || payment.captured !== true) return { paid: false };
  const result = await db.runTransaction(async tx => {
    const order = (await tx.get(r)).data();
    if (!order || order.status === "Cancelled") {
      // Funds captured after a cancellation need human reconciliation.
      tx.set(ref("_paymentExceptions", payment.id), { orderId: r.id, gatewayOrderId, at: stamp() });
      if (order) tx.update(r, { paymentException: payment.id });
      return { paid: false, review: true };
    }
    check(order.paymentGateway === "razorpay" && order.paymentMethod === "UPI" &&
      order.gatewayOrderId === gatewayOrderId && payment.method === "upi" &&
      payment.currency === "INR" && payment.amount === paise(order) &&
      payment.amount_refunded === 0, "Payment details do not match the order.");
    if (order.gatewayPaymentId === payment.id) return { paid: order.paymentStatus === "Payment Verified" };
    check(order.status === "Pending" && order.paymentStatus === "Awaiting payment" && !order.gatewayPaymentId,
      "Payment already reviewed.");
    const claim = ref("_razorpayPayments", payment.id);
    check(!(await tx.get(claim)).exists, "Payment already used.");
    tx.create(claim, { orderId: r.id, gatewayOrderId, verifiedAt: stamp() });
    tx.create(r.collection("paymentReviews").doc(), {
      decision: "Verified", reviewedAt: stamp(), reviewedBy: "razorpay", paymentId: payment.id,
    });
    tx.update(r, {
      status: "Processing", paymentStatus: "Payment Verified", gatewayPaymentId: payment.id,
      paymentReviewedAt: stamp(), paymentReviewedBy: "razorpay", updatedAt: stamp(),
      history: addHistory(order, "Processing"), ...queueReceipt(tx, ref, r.id, stamp),
    });
    return { paid: true, changed: true };
  });
  if (result.changed) await sendReceipt(r.id, ctx);
  return result;
}

export async function gatewayAction(data, uid, ctx) {
  if (!ctx.config) throw new HttpsError("unavailable", "Payment service unavailable.");
  const r = ctx.ref("orders", data.id);
  const order = (await r.get()).data();
  validateOwner(order, uid);
  if (order.paymentStatus === "Payment Verified") return { paid: true };
  check(order.status === "Pending" && order.paymentStatus === "Awaiting payment", "Order closed.");
  const gid = order.gatewayOrderId;
  if (data.action === "gatewayVerify") {
    const { razorpay_payment_id: pid, razorpay_order_id: oid, razorpay_signature: signature } = data;
    check(orderIdOK(gid) && oid === gid && paymentIdOK(pid) &&
      signed(gid + "|" + pid, signature, ctx.config.secret), "Invalid payment confirmation.");
    const payment = await ctx.request(ctx.config, "payments/" + pid);
    check(payment.id === pid, "Payment reference mismatch.");
    return settle(ctx, r, gid, payment);
  }
  if (gid) {
    check(orderIdOK(gid), "Invalid payment order.");
    const result = await ctx.request(ctx.config, "orders/" + gid + "/payments");
    check(Array.isArray(result.items), "Payment status unavailable.");
    const captured = result.items.find(p => p.status === "captured");
    if (captured) return settle(ctx, r, gid, captured);
    if (result.items.some(p => p.status !== "failed")) return { paid: false, pending: true };
  }
  if (data.action !== "gatewayStart") return { paid: false };
  const order_id = await prepare(ctx, r, uid, order);
  return { key: ctx.config.key, order_id, amount: paise(order), currency: "INR" };
}

// Only signed events may trigger an independent payment lookup. Never use
// webhook notes, customer email or a browser-supplied amount for attribution.
export async function processWebhook(raw, signature, ctx) {
  if (!ctx.config) return 503;
  if (!signed(raw, signature, ctx.config.webhook)) return 401;
  let event;
  try { event = JSON.parse(raw.toString("utf8")); } catch { return 400; }
  if (!["payment.captured", "order.paid"].includes(event?.event)) return 200;
  const entity = event.payload?.payment?.entity;
  if (!orderIdOK(entity?.order_id) || !paymentIdOK(entity.id)) return 400;
  await ctx.connect();
  const link = (await ctx.ref("_razorpayOrders", entity.order_id).get()).data();
  if (!link) return 200;
  const payment = await ctx.request(ctx.config, "payments/" + entity.id);
  if (payment.id !== entity.id) return 503;
  const result = await settle(ctx, ctx.ref("orders", link.id), entity.order_id, payment);
  return result.paid || result.review || payment.status === "refunded" ? 200 : 503;
}
