import { HttpsError } from "./api-errors.mjs";
import { check, validId } from "./commerce.js";
import { stockChange } from "./stock.js";
import { requirePermission, audit as recordAudit } from "./admin-access.mjs";

// Keep a private audit copy and payment evidence when removing an order from
// customer and admin views. No refund is issued by this operation.
export async function deleteOrder(db, ref, data, uid, stamp, increment) {
  const orderRef = ref("orders", data.id);
  const auditRef = ref("_deletedOrders", data.id);
  return db.runTransaction(async (tx) => {
    requirePermission((await tx.get(ref("users", uid))).data(), "orders", "delete");
    const order = (await tx.get(orderRef)).data();
    const audit = (await tx.get(auditRef)).data();
    if (!order) {
      check(audit, "Order unavailable.");
      return { ok: true };
    }
    check(!audit, "This order was already removed.");
    check(
      order.status === data.status && order.paymentStatus === data.paymentStatus,
      "Order changed. Reload it before deleting.",
    );
    // Orders cancelled earlier already had their stock returned. Shipped and
    // delivered orders require a physical return before restocking.
    const restock = ["Pending", "Confirmed", "Processing"].includes(order.status);
    let products = [], counts = new Map();
    if (restock) {
      check(Array.isArray(order.items) && order.items.length <= 60, "Invalid order items.");
      for (const item of order.items) {
        check(validId(item.productId) && Number.isInteger(item.qty) && item.qty > 0 && item.qty <= 99, "Invalid order items.");
        counts.set(item.productId, (counts.get(item.productId) || 0) + item.qty);
      }
      if (counts.size) products = await tx.getAll(...[...counts.keys()].map((id) => ref("products", id)));
    }
    for (const product of products) if (product.exists) {
      const p=product.data(), change=stockChange(p,order.items.filter(i=>i.productId===product.id),1);
      tx.update(product.ref,change);
      tx.create(db.collection("_stockMovements").doc(),{productId:product.id,title:p.title,before:p.stock,after:change.stock,
        delta:counts.get(product.id),reason:"Order removed",orderId:data.id,createdAt:stamp()});
    }
    tx.create(auditRef, { order, deletedBy: uid, deletedAt: stamp(), restocked: restock });
    tx.delete(orderRef);
    recordAudit(tx, db, stamp, uid, "order.delete", data.id);
    return { ok: true };
  });
}
