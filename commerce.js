// Shared by the storefront and Firebase. Only server-fetched inputs authorize an order.
export const stages = ["Confirmed", "Processing", "Shipped", "Out for delivery", "Delivered"];
export const fields = ["fullName", "phone", "street", "city", "state", "pincode"];
export function check(ok, message) {
  if (!ok) throw new RangeError(message);
}
export const validId = (id) =>
  typeof id === "string" && /^[^/\\\x00-\x1f]{1,140}$/.test(id) && ![".", ".."].includes(id);
export const options = (p) => ["variants", "sizes", "colors"].filter((key) => p[key]?.length);
export function choices(p, line) {
  const list = options(p);
  return list.map((key) => {
    const value = line.selection?.[key] ?? (key === "variants" ? line.variant : "");
    check(
      typeof value === "string" && p[key].includes(value),
      "Choose an available option for " + p.title + ".",
    );
    return [key, value];
  });
}
export function address(data) {
  const clean = {};
  fields.forEach((key) => {
    const text = data?.[key];
    check(
      typeof text === "string" && text.trim().length >= 2 && text.length <= 180,
      "Check the " + key + " field.",
    );
    clean[key] = text.trim();
  });
  check(/^(?:\+91[ -]?)?[6-9]\d{9}$/.test(clean.phone), "Enter a valid Indian mobile number.");
  check(/^[1-9]\d{5}$/.test(clean.pincode), "Enter a valid six-digit PIN.");
  return clean;
}
export function serves(store, pin) {
  return /^[1-9]\d{5}$/.test(pin) && (!store.pincodes?.length || store.pincodes.includes(pin));
}
export function price(p) {
  const n = Number(p.price),
    d = Number(p.discountPercent || 0);
  return d > 0 ? Math.round(n * (1 - d / 100)) : n;
}
export function methods(store) {
  const list = [{ id: "standard", title: "Standard delivery", fee: Number(store.shippingCharge ?? 99) }];
  if (store.expressCharge != null && store.expressCharge !== "")
    list.push({ id: "express", title: "Express delivery", fee: Number(store.expressCharge) });
  return list;
}
export function totals(subtotal, store, coupon, method = "standard") {
  const pct = Number(coupon?.discountPercent ?? 0),
    gstRate = Number(store.gstPercent ?? 18);
  const delivery = methods(store).find((x) => x.id === method);
  check(
    delivery && Number.isFinite(delivery.fee) && delivery.fee >= 0 && gstRate >= 0 && gstRate <= 100,
    "Delivery or tax settings unavailable.",
  );
  check(
    !coupon ||
      (coupon.active === true &&
        pct > 0 &&
        pct <= 100 &&
        subtotal >= Number(coupon.minimum || 0) &&
        (!coupon.expires || coupon.expires >= new Date(Date.now() + 19800000).toISOString().slice(0, 10))),
    "This code is inactive, expired or below its minimum spend.",
  );
  const discount = Math.round((subtotal * pct) / 100);
  const gst = Math.round(((subtotal - discount) * gstRate) / 100);
  const shipping =
    method === "standard" &&
    store.freeShippingThreshold != null &&
    subtotal >= Number(store.freeShippingThreshold)
      ? 0
      : delivery.fee;
  const totalAmount = Math.round((subtotal - discount + shipping + gst) * 100) / 100;
  check(Number.isFinite(totalAmount) && totalAmount >= 0 && totalAmount <= 1e8, "Invalid total.");
  return { subtotal, discount, gst, shipping, totalAmount };
}
export function quote(lines, products, store, coupon, method) {
  check(Array.isArray(lines) && lines.length > 0 && lines.length <= 60, "Check bag contents.");
  const inventory = new Map();
  const items = lines.map((line) => {
    const p = products.get(line?.productId);
    check(
      p && !p.archived && Number.isInteger(line.qty) && line.qty >= 1 && line.qty <= 99,
      "Check product and quantity.",
    );
    const count = (inventory.get(line.productId) || 0) + line.qty;
    check(
      Number.isInteger(Number(p.stock)) && count <= Number(p.stock),
      "Insufficient stock for " + p.title + ".",
    );
    inventory.set(line.productId, count);
    const unitPrice = price(p);
    check(
      unitPrice > 0 && Number(p.discountPercent || 0) >= 0 && Number(p.discountPercent || 0) < 100,
      "Invalid product price.",
    );
    const selection = Object.fromEntries(choices(p, line));
    return {
      productId: line.productId,
      title: p.title,
      selection,
      variant: Object.values(selection).join(" / "),
      qty: line.qty,
      unitPrice,
    };
  });
  const subtotal = Math.round(items.reduce((n, x) => n + x.unitPrice * x.qty, 0) * 100) / 100;
  return { items, inventory, ...totals(subtotal, store, coupon, method) };
}
