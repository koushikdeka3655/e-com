import {
  s,
  $,
  $$,
  esc,
  link,
  productURL,
  pic,
  icon,
  button,
  empty,
  section,
  modal,
  close,
  go,
  toast,
  save,
  product,
  money,
  formData,
  refresh,
  changed,
  input,
  busy,
  compressImageFile,
} from "./ui.js";
import { db, doc, setDoc, serverTimestamp, call, getDoc } from "./firebase.js";
import { price, methods, totals, fields, address, serves, choices } from "./commerce.js";
import { shelf } from "./catalog.js";

export const lines = () =>
  s.cart.map(({ productId, qty, variant = "", selection }) => ({
    productId,
    qty,
    variant,
    ...(selection ? { selection } : {}),
  }));
const subtotal = () =>
  Math.round(s.cart.reduce((n, item) => n + price(product(item.productId) || item) * item.qty, 0) * 100) / 100;
const used = (id) => s.cart.filter((i) => i.productId === id).reduce((n, i) => n + Number(i.qty), 0);
let writing = Promise.resolve();
export async function persist() {
  const uid = s.user?.uid,
    items = lines(),
    productIds = [...s.wishlist];
  s.coupon = null;
  changed();
  if (!uid) {
    save("bag", items);
    save("wishlist", productIds);
    return;
  }
  writing = writing
    .catch(() => {})
    .then(() =>
      Promise.all([
        setDoc(doc(db, "carts", uid), { items, updatedAt: serverTimestamp() }, { merge: true }),
        setDoc(doc(db, "wishlists", uid), { productIds, updatedAt: serverTimestamp() }, { merge: true }),
      ]),
    );
  await writing;
}
export async function wish(id) {
  s.wishlist = s.wishlist.includes(id) ? s.wishlist.filter((i) => i !== id) : [...s.wishlist, id];
  await persist();
  if (location.pathname === "/wishlist") refresh();
}
export async function add(p, qty, selection, buy = false) {
  if (!p || used(p.id) + qty > p.stock) return toast("Not enough stock for this quantity.");
  const variant = Object.values(selection).join(" / ");
  const line = s.cart.find((x) => x.productId === p.id && (x.variant || "") === variant);
  if (line) line.qty += qty;
  else s.cart.push({ productId: p.id, qty, selection, variant });
  await persist();
  if (buy) go("/checkout");
  else showBag();
}
function issues() {
  try {
    for (const item of s.cart) {
      const p = product(item.productId);
      if (!p || used(p.id) > p.stock || item.qty > 99 || item.qty < 1)
        return "An item is unavailable. Update the bag to continue.";
      choices(p, item);
    }
  } catch (e) {
    return e.message;
  }
  return "";
}
function estimate() {
  try {
    return totals(subtotal(), s.store, s.coupon, s.method);
  } catch {
    s.coupon = null;
    s.method = "standard";
    return totals(subtotal(), s.store, null);
  }
}
function summary(checkout = false) {
  const t = estimate(),
    threshold = Number(s.store.freeShippingThreshold);
  const row = (k, v) => `<div class="between"><span>${esc(k)}</span><span>${v}</span></div>`;
  const gap = threshold - t.subtotal;
  return `<div class="summary stack"><h2>Order summary</h2>
  ${checkout ? s.cart.map((i) => row((product(i.productId)?.title || "Unavailable") + " " + (i.variant || "") + " × " + i.qty, money(price(product(i.productId) || i) * i.qty))).join("") : ""}
  ${threshold > 0 && s.method === "standard" ? `<div><small>${gap > 0 ? money(gap) + " to complimentary shipping" : "Complimentary shipping unlocked"}</small><progress aria-label="Free shipping" max="${threshold}" value="${Math.min(threshold, t.subtotal)}"></progress></div>` : ""}
  ${s.coupon ? `<button class="under" data-remove-code>${esc(s.coupon.code)} ×</button>` : `<form id="coupon" class="row"><input aria-label="Coupon code" placeholder="Coupon code" name="code" maxlength="40" required><button class="under">Apply</button></form>`}
  ${row("Subtotal", money(t.subtotal))}${t.discount ? row("Discount", "−" + money(t.discount)) : ""}${row("Shipping", money(t.shipping))}${row("GST (" + Number(s.store.gstPercent ?? 18) + "%)", money(t.gst))}
  <strong>${row("Total", money(t.totalAmount))}</strong><small>${esc(issues() || "Final amount checked when you place the order.")}</small>
  ${checkout ? `<button type="submit" form="checkout-form" class="btn" ${issues() ? "disabled" : ""}>Place order · ${money(t.totalAmount)}</button>` : issues() ? "" : link("/checkout", "Proceed to Checkout →", "btn")}</div>`;
}
export function cart(drawer = false) {
  if (!s.cart.length) return empty("Your bag is empty", "Explore the collection to get started.");
  const html = `<div class="cart-layout"><div class="cart-list">${s.cart
    .map((item, i) => {
      const p = product(item.productId);
      return `<article class="cart-item" data-index="${i}">${pic(p || item)}
    <div class="stack"><div>${p ? link(productURL(p), p.title) : "Item unavailable"}<small>${esc(item.variant)}</small></div>
    <div class="between"><div class="quantity">${button("minus", "Decrease quantity", `data-step="-1" ${item.qty <= 1 ? "disabled" : ""}`)}<span>${Number(item.qty)}</span>${button("plus", "Increase quantity", `data-step="1" ${!p || used(p.id) >= p.stock ? "disabled" : ""}`)}</div>
    <strong>${money(price(p || item) * item.qty)}</strong></div>
    <div class="row"><button class="under" data-drop>Remove</button>${p ? '<button class="under" data-later>Save for later</button>' : ""}</div></div></article>`;
    })
    .join("")}</div>
    ${summary()}${drawer ? link("/cart", "View full bag", "under") : ""}</div>`;
  const cats = new Set(s.cart.map((i) => product(i.productId)?.categorySlug));
  return drawer
    ? html
    : section("Shopping bag", html) +
        shelf(
          "Complete your selection",
          s.products.filter((p) => !used(p.id) && cats.has(p.categorySlug)),
        );
}
export function showBag() {
  modal("Shopping bag", cart(true), "drawer bag-drawer");
  bindBag($("#overlay"));
}
export function redraw() {
  if ($(".bag-drawer[open]")) showBag();
  if (location.pathname === "/cart") refresh();
  if (location.pathname === "/checkout" && $("#order-cost")) {
    $("#order-cost").innerHTML = summary(true);
    bindCoupon($("#order-cost"));
  }
}
function bindCoupon(root) {
  const f = $("#coupon", root);
  if (f)
    f.onsubmit = (e) => {
      e.preventDefault();
      if (!s.user) return toast("Sign in to validate a coupon.");
      busy(f, async ({ code }) => {
        const result = await call("quote", { code, items: lines(), method: s.method });
        s.coupon = { ...result, active: true };
        redraw();
      });
    };
  const remove = $("[data-remove-code]", root);
  if (remove)
    remove.onclick = () => {
      s.coupon = null;
      redraw();
    };
}
export function bindBag(root) {
  bindCoupon(root);
  $$(".cart-item button", root).forEach(
    (b) =>
      (b.onclick = async () => {
        b.disabled = true;
        const i = Number(b.closest("article").dataset.index),
          line = s.cart[i];
        if (b.dataset.step) line.qty += Number(b.dataset.step);
        else {
          if (b.hasAttribute("data-later") && !s.wishlist.includes(line.productId))
            s.wishlist.push(line.productId);
          s.cart.splice(i, 1);
        }
        await persist();
        redraw();
      }),
  );
}
const labels = ["Full name", "Mobile number", "Street & apartment", "City", "State", "PIN code"];
export const addressForm = (data = {}, prefix = "") =>
  `<div class="fields">${fields.map((k, i) => input(prefix + k, labels[i], data[k], `required minlength="2" maxlength="180" autocomplete="${prefix ? "billing" : "shipping"} ${["name", "tel", "street-address", "address-level2", "address-level1", "postal-code"][i]}" ${k === "pincode" ? 'pattern="[1-9][0-9]{5}" inputmode="numeric"' : ""}`, k === "phone" ? "tel" : "text")).join("")}</div>`;
export const signIn = () =>
  empty(
    "Sign in to continue",
    "Your bag will be waiting for you.",
    "/login?next=" + encodeURIComponent(location.pathname + location.search),
    "Sign In / Register",
  );
export function checkout() {
  if (!s.cart.length) return cart();
  if (!s.user) return signIn();
  if (!s.profile)
    return empty(
      "Reconnect your account",
      "Please reload before placing your order.",
      "/account",
      "My account",
    );
  if (issues()) return empty("Review your bag", issues(), "/cart", "View bag");
  const saved = s.profile?.addresses || [];
  const defaultPayment = s.store.codEnabled !== false;
  return section(
    "Checkout",
    `<div class="cart-layout"><form id="checkout-form" class="stack">
    <h2>Shipping address</h2>${saved.length ? `<label>Saved addresses<select id="saved"><option value="">Enter another address</option>${saved.map((a, i) => `<option value="${i}">${esc(a.street)} · ${esc(a.pincode)}</option>`).join("")}</select></label>` : ""}
    ${addressForm({ fullName: s.profile?.name, phone: s.profile?.phone })}
    <label class="inline"><input type="checkbox" id="billing">Use a different billing address</label><div id="bill"></div>
    <h2>Delivery method</h2>${methods(s.store)
      .map(
        (m) =>
          `<label class="radio"><input type="radio" name="method" value="${m.id}" ${m.id === s.method ? "checked" : ""}>${m.title} · ${money(totals(subtotal(), s.store, null, m.id).shipping)}</label>`,
      )
      .join("")}
    <h2>Payment</h2>${defaultPayment ? '<label class="radio"><input type="radio" id="pay-opt-cod" name="paymentMethod" value="COD" checked>Cash on delivery</label>' : ""}
    ${s.store.upiId ? `<label class="radio"><input type="radio" id="pay-opt-upi" name="paymentMethod" value="UPI" ${defaultPayment ? "" : "checked"}>UPI · Pay after placing order</label>` : ""}
    ${!defaultPayment && !s.store.upiId ? "<p>No payment method is available.</p>" : ""}
    <p id="upi-note" ${defaultPayment ? "hidden" : ""}>Your order will be reserved before the QR code appears. Payment is verified manually.</p>
    </form><div id="order-cost">${summary(true)}</div></div>`,
    "01 Bag  /  02 Delivery & payment  /  03 Confirmation",
  );
}
export function bindCheckout() {
  const f = $("#checkout-form");
  if (!f) return;
  bindCoupon($("#order-cost"));
  f.onchange = (e) => {
    const el = e.target;
    if (el.id === "billing") $("#bill").innerHTML = el.checked ? addressForm({}, "bill") : "";
    if (el.id === "saved")
      fields.forEach((k) => (f.elements[k].value = s.profile.addresses[el.value]?.[k] || ""));
    if (el.name === "method") {
      s.method = el.value;
      redraw();
    }
    if (el.name === "paymentMethod") $("#upi-note").hidden = el.value !== "UPI";
  };
  f.onsubmit = (e) => {
    e.preventDefault();
    busy(f, async (d) => {
      const shippingAddress = address(d);
      if (!serves(s.store, d.pincode)) throw Error("Delivery unavailable for this PIN.");
      if (!d.paymentMethod) throw Error("No payment method available.");
      const billingAddress = d.billfullName
        ? address(Object.fromEntries(fields.map((k) => [k, d["bill" + k]])))
        : null;
      const payload = {
        items: lines(),
        shippingAddress,
        billingAddress,
        paymentMethod: d.paymentMethod,
        method: s.method,
        code: s.coupon?.code || "",
        expected: estimate().totalAmount,
      };
      const id = sessionStorage.getItem("velora-pending") || crypto.randomUUID();
      sessionStorage.setItem("velora-pending", id);
      const b = $('[form="checkout-form"]');
      b.disabled = true;
      b.textContent = "Placing order…";
      try {
        await writing;
        const order = await call("place", { ...payload, id });
        sessionStorage.removeItem("velora-pending");
        s.cart = [];
        s.coupon = null;
        s.method = "standard";
        changed();
        go("/order/" + encodeURIComponent(order.id) + "?placed=1");
      } catch (error) {
        redraw();
        throw Error(error.message + " Check your orders before retrying.");
      }
    });
  };
}
export function proof(o) {
  return `<section class="stack" id="upi-qr-panel"><h2>Pay with UPI</h2><p>Pay ${money(o.totalAmount)} to ${esc(o.upiId)} once. If you already paid, just submit the reference below.</p>
  <div id="upi-qr-canvas"></div><a class="under" id="upi-deeplink-btn">Open UPI app</a>
  <form class="stack" id="proof">${input("utr", "Transaction reference", "", "required minlength=8 maxlength=35")}${input("receipt", "Receipt image (optional)", "", 'accept="image/*"', "file")}
  <button type="submit" class="btn">Submit for verification</button></form></section>`;
}
export function bindProof(o) {
  const f = $("#proof");
  if (!f) return;
  renderUpiQr(o.totalAmount, o.upiId);
  f.onsubmit = (e) => {
    e.preventDefault();
    busy(f, async (d) => {
      const image = d.receipt.size ? await compressImageFile(d.receipt, 900, 0.72) : "";
      await call("proof", { id: o.id, utr: d.utr, image });
      refresh();
    });
  };
}
function renderUpiQr(amount, upiId) {
  const qrBox = document.getElementById("upi-qr-canvas");
  const amtEl = document.getElementById("upi-qr-amount");
  const deepLinkBtn = document.getElementById("upi-deeplink-btn");
  if (!qrBox) return;

  const storeName = s.store.storeName || "VELORA";
  const amtStr = Number(amount || 0).toFixed(2);
  const upiUri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(storeName)}&am=${amtStr}&cu=INR&tn=${encodeURIComponent(storeName + " Order Payment")}`;

  if (amtEl) amtEl.textContent = money(amount);
  if (deepLinkBtn) deepLinkBtn.href = upiUri;

  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-label", "Scan to pay via UPI");
  qrBox.replaceChildren(canvas);
  import("qrcode")
    .then(({ default: QRCode }) =>
      QRCode.toCanvas(canvas, upiUri, { margin: 3, width: 200, errorCorrectionLevel: "M" }),
    )
    .catch(() => {
      canvas.replaceWith("Use the UPI ID above to pay.");
    });
}
