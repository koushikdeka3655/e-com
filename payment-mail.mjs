import { randomUUID } from "node:crypto";
import { readSender, deliverSystemMail } from "./newsletter.mjs";

// The outbox and payment transition commit together. A failed SMTP call must
// never undo a captured payment or require a second payment.
export function queueReceipt(tx, ref, id, stamp) {
  tx.create(ref("_paymentMail", id), { due: Date.now(), attempts: 0, createdAt: stamp() });
  return { receiptEmailStatus: "Queued" };
}

export function paymentLetter(id, order) {
  const amount = "INR " + order.totalAmount.toFixed(2);
  const method = order.paymentMethod === "COD" ? "Cash on delivery" : "UPI";
  return {
    subject: "VELORA · Payment received for order " + id.slice(0, 8),
    body: [
      "Thank you. We received your payment of " + amount + ".",
      "", "Order ID: " + id, "Payment method: " + method,
      ...(order.gatewayPaymentId ? ["Payment ID: " + order.gatewayPaymentId] : []),
      "", "Sign in to view your order:",
      "https://e-com-tau-beige.vercel.app/order/" + encodeURIComponent(id),
      "", "VELORA",
    ].join("\n"),
  };
}

export async function sendReceipt(id, { db, ref, stamp, secret, auth,
  sender = readSender, send = deliverSystemMail }) {
  const job = ref("_paymentMail", id), orderRef = ref("orders", id);
  const lease = randomUUID();
  try {
    const claim = await db.runTransaction(async tx => {
      const task = (await tx.get(job)).data();
      if (!task || !Number.isFinite(task.due) || task.due > Date.now()) return;
      const order = (await tx.get(orderRef)).data();
      if (!order || !["Payment Verified", "Paid"].includes(order.paymentStatus)) {
        tx.delete(job);
        return;
      }
      const attempts = task.attempts + 1;
      tx.update(job, { lease, attempts, due: Date.now() + 300_000 });
      return { order, attempts };
    });
    if (!claim) return;
    const { order, attempts } = claim;
    let status = "Delayed";
    try {
      const config = await sender(ref, secret);
      if (config) {
        // Only the address recorded from the Firebase ID token at checkout.
        // Never accept a recipient from the browser or payment provider.
        const to = order.userEmail;
        const user = await auth.getUser(order.userId);
        if (!user.disabled && typeof to === "string" && to.length <= 254 &&
            /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(to) &&
            user.email?.toLowerCase() === to.toLowerCase()) {
          await send(to, paymentLetter(id, order), config, "VELORA Payments");
          status = "Sent";
        } else status = "Unavailable";
      }
    } catch { /* No addresses, credentials or provider responses in logs. */ }
    if (status === "Delayed" && attempts >= 8) status = "Unavailable";
    await db.runTransaction(async tx => {
      if ((await tx.get(job)).data()?.lease !== lease) return;
      if ((await tx.get(orderRef)).exists) tx.update(orderRef, { receiptEmailStatus: status });
      if (status === "Delayed") tx.update(job, { due: Date.now() + 15 * 60_000 });
      else tx.delete(job);
    });
  } catch { console.warn("Receipt email deferred for retry"); }
}

export async function retryReceipts(ctx) {
  const due = await ctx.db.collection("_paymentMail").where("due", "<=", Date.now()).limit(5).get();
  await Promise.all(due.docs.map(doc => sendReceipt(doc.id, ctx)));
}
