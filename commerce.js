// Shared by the storefront and Firebase. Only server-fetched inputs authorize an order.
import { variantFor } from "./stock.js";
export const stages = ["Confirmed", "Processing", "Packed", "Shipped", "Out for delivery", "Delivered"];
export const fields = ["fullName", "phone", "street", "city", "state", "pincode"];
export const defaultStoreId = 'velora';
export const productStore = product => product?.storeId || defaultStoreId;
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
export function totals(subtotal, store, coupon, method = "standard", eligible = subtotal) {
  const gstRate = Number(store.gstPercent ?? 18);
  const delivery = methods(store).find((x) => x.id === method);
  check(delivery && Number.isFinite(delivery.fee) && delivery.fee >= 0 && gstRate >= 0 && gstRate <= 100,
    "Delivery or tax settings unavailable.");
  const type=coupon?.type || "percentage", pct=Number(coupon?.discountPercent ?? 0), amount=Number(coupon?.amount ?? 0);
  check(!coupon || (coupon.active===true && ["percentage","fixed","freeShipping"].includes(type) &&
    (type==="percentage" ? pct>0 && pct<=100 : type==="fixed" ? amount>0 : true) &&
    subtotal>=Number(coupon.minimum || 0) && eligible>0 &&
    (!coupon.expires || coupon.expires>=new Date(Date.now()+19800000).toISOString().slice(0,10))),
    "This code is inactive, expired or below its minimum spend.");
  const discount = !coupon || type==="freeShipping" ? 0 : Math.min(eligible,
    type==="fixed" ? amount : Math.round(eligible*pct)/100);
  const gst = Math.round(((subtotal-discount)*gstRate)/100);
  const shipping = coupon && type==="freeShipping" || method==="standard" && store.freeShippingThreshold!=null &&
    subtotal>=Number(store.freeShippingThreshold) ? 0 : delivery.fee;
  const totalAmount = Math.round((subtotal-discount+shipping+gst)*100)/100;
  check(Number.isFinite(totalAmount) && totalAmount>=0 && totalAmount<=1e8,"Invalid total.");
  return {subtotal,discount,gst,shipping,totalAmount};
}
export function quote(lines, products, store, coupon, method) {
  check(Array.isArray(lines) && lines.length > 0 && lines.length <= 60, "Check bag contents.");
  const inventory = new Map(), variantCounts = new Map();
  const items = lines.map((line) => {
    const p = products.get(line?.productId);
    check(
      p && !p.archived && p.publicationStatus !== "draft" && Number.isInteger(line.qty) && line.qty >= 1 && line.qty <= 99,
      "Check product and quantity.",
    );
    const count = (inventory.get(line.productId) || 0) + line.qty;
    check(
      Number.isInteger(Number(p.stock)) && count <= Number(p.stock),
      "Insufficient stock for " + p.title + ".",
    );
    inventory.set(line.productId, count);
    const selection = Object.fromEntries(choices(p, line));
    const variant = variantFor(p, selection);
    if (variant) {
      const key = line.productId + ":" + variant.id;
      const qty = (variantCounts.get(key) || 0) + line.qty;
      check(qty <= variant.stock, "Insufficient variant stock for " + p.title + ".");
      variantCounts.set(key, qty);
    }
    const unitPrice = price({ ...p, price: variant?.price ?? p.price });
    check(
      unitPrice > 0 && Number(p.discountPercent || 0) >= 0 && Number(p.discountPercent || 0) < 100,
      "Invalid product price.",
    );
    return {
      ...(variant ? {stockVariantId:variant.id} : {}),
      categoryName:p.categoryName || "",
      hsn:p.hsn || "",
      productId: line.productId,
      title: p.title,
      selection,
      variant: Object.values(selection).join(" / "),
      qty: line.qty,
      unitPrice,
    };
  });
  const subtotal = Math.round(items.reduce((n, x) => n + x.unitPrice * x.qty, 0) * 100) / 100;
  const eligibleLine = i => !coupon || ((!coupon.productIds?.length || coupon.productIds.includes(i.productId)) &&
    (!coupon.categorySlugs?.length || coupon.categorySlugs.includes(products.get(i.productId).categorySlug)));
  const eligible=items.filter(eligibleLine).reduce((n,i)=>n+i.unitPrice*i.qty,0);
  const amounts=totals(subtotal,store,coupon,method,eligible);
  // Allocate the coupon across lines in paise before applying configured tax rates.
  let remaining=Math.round(amounts.discount*100), eligibleLeft=Math.round(eligible*100);
  const explicit=[...products.values()].some(p=>Number.isFinite(p?.gstPercent));
  for (let i=0;i<items.length;i++) {
    const line=items[i], p=products.get(line.productId), value=Math.round(line.unitPrice*line.qty*100);
    const applies=eligibleLine(line);
    const share=applies ? Math.min(value,remaining,Math.round(remaining*value/(eligibleLeft || 1))) : 0;
    if(applies) eligibleLeft-=value;
    remaining-=share;
    line.taxableValue=(value-share)/100;
    line.gstPercent=Number.isFinite(p.gstPercent) ? p.gstPercent : Number(store.gstPercent ?? 18);
    check(line.gstPercent>=0 && line.gstPercent<=100,'Invalid product tax rate.');
  }
  if(explicit) {
    for(const line of items) line.taxAmount=Math.round(line.taxableValue*line.gstPercent)/100;
    amounts.gst=Math.round(items.reduce((n,i)=>n+i.taxAmount,0)*100)/100;
    amounts.totalAmount=Math.round((subtotal-amounts.discount+amounts.shipping+amounts.gst)*100)/100;
  } else {
    let taxLeft=Math.round(amounts.gst*100);
    const taxable=subtotal-amounts.discount;
    for(let i=0;i<items.length;i++) {
      const line=items[i], tax=i===items.length-1?taxLeft:Math.min(taxLeft,Math.round(amounts.gst*100*line.taxableValue/(taxable || 1)));
      line.taxAmount=tax/100;taxLeft-=tax;
    }
  }
  return {items,inventory,...amounts};
}
