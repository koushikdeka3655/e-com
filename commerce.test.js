import test from "node:test";
import assert from "node:assert/strict";
import { quote, totals, address, serves } from "./commerce.js";
const products = new Map([
  ["a", { title: "Test", price: 800, discountPercent: 10, stock: 3, variants: ["S", "M"] }],
]);
const line = { productId: "a", qty: 2, variant: "M", unitPrice: 1 };
const store = { shippingCharge: 99, gstPercent: 18, freeShippingThreshold: 1000 };
test("authoritative price, threshold and GST", () => {
  const result = quote([line], products, store);
  assert.equal(result.totalAmount, 1699);
  assert.equal(result.shipping, 0);
  assert.equal(result.items[0].unitPrice, 720);
  assert.equal(totals(999, store).shipping, 99);
  assert.equal(totals(1000, store).shipping, 0);
});
test("inventory is shared across variants", () => {
  assert.throws(() => quote([line, { ...line, variant: "S" }], products, store), /Insufficient/);
});
test("reject invalid quantity, missing product, unknown variant or shipping method", () => {
  for (const change of [
    { qty: -1 },
    { qty: 0 },
    { qty: 1.5 },
    { qty: "1" },
    { productId: "missing" },
    { variant: "XXL" },
  ])
    assert.throws(() => quote([{ ...line, ...change }], products, store));
  assert.throws(() => quote([line], products, store, null, "express"));
});
test("coupon restrictions and amount", () => {
  const c = { active: true, discountPercent: 10 };
  assert.equal(totals(1000, store, c).totalAmount, 1062);
  for (const rule of [
    { expires: "2001-01-01" },
    { minimum: 1500 },
    { active: false },
    { discountPercent: 120 },
  ])
    assert.throws(() => totals(1000, store, { ...c, ...rule }));
});
test("address and PIN handling", () => {
  assert.throws(() => address({ phone: "23" }));
  assert.equal(serves({ pincodes: ["700001"] }, "700002"), false);
  assert.equal(serves({}, "123"), false);
});
