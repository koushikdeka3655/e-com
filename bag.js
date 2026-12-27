import {
  s,
  $,
  $$,
  esc,
  link,
  productURL,
  pic,
  button,
  empty,
  section,
  modal,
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
} from "./ui.js";
import { db, doc, setDoc, serverTimestamp, call, submitProof, checkCheckoutBackend } from "./firebase.js";
import QRCode from "qrcode";
import { gatewayPanel, bindGateway } from "./gateway-checkout.js";
import { price, methods, totals, quote, fields, address, serves, choices } from "./commerce.js";
import { shelf } from "./catalog.js";
import { variantFor } from "./stock.js";
import "./customer.css";

export const lines = () =>
  s.cart.map(({ productId, qty, variant = "", selection }) => ({
    productId,
    qty,
    variant,
    ...(selection ? { selection } : {}),
  }));
// Keep unavailable items removable without counting a stale or missing price.
const lineAmount = (item) => {
  const p = product(item.productId);
  if(!p)return 0;
  try { const v=variantFor(p,item.selection || {});return price({...p,price:v?.price ?? p.price})*item.qty; }
  catch {return 0;}
};
const subtotal = () => Math.round(s.cart.reduce((n, item) => n + lineAmount(item), 0) * 100) / 100;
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
  if (!s.cart.length) return "Your bag is empty.";
  try {
    if(s.cart.length) quote(lines(),new Map(s.products.map(p=>[p.id,p])),s.store,s.coupon,s.method);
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
    if(s.cart.length) return quote(lines(),new Map(s.products.map(p=>[p.id,p])),s.store,s.coupon,s.method);
    return totals(0,s.store,s.coupon,s.method);
  } catch {
    s.coupon = null;
    s.method = "standard";
    if(s.cart.length) {
      try { return quote(lines(),new Map(s.products.map(p=>[p.id,p])),s.store,null,s.method); } catch {}
    }
    return totals(subtotal(), s.store, null);
  }
}
function summary(checkout = false) {
  const t = estimate(),
    threshold = Number(s.store.freeShippingThreshold);
  const row = (k, v) => `<div class="between"><span>${esc(k)}</span><span>${v}</span></div>`;
  const gap = threshold - t.subtotal;
  return `<div class="summary stack"><h2>Order summary</h2>
  ${checkout ? s.cart.map((i) => row((product(i.productId)?.title || "Unavailable") + " " + (i.variant || "") + " × " + i.qty, product(i.productId) ? money(lineAmount(i)) : "—")).join("") : ""}
  ${threshold > 0 && s.method === "standard" ? `<div><small>${gap > 0 ? money(gap) + " to complimentary shipping" : "Complimentary shipping unlocked"}</small><progress aria-label="Free shipping" max="${threshold}" value="${Math.min(threshold, t.subtotal)}"></progress></div>` : ""}
  ${s.coupon ? `<button class="under" data-remove-code>${esc(s.coupon.code)} ×</button>` : `<form id="coupon" class="row"><input aria-label="Coupon code" placeholder="Coupon code" name="code" maxlength="40" required><button class="under">Apply</button></form>`}
  ${row("Subtotal", money(t.subtotal))}${t.discount ? row("Discount", "−" + money(t.discount)) : ""}${row("Shipping", money(t.shipping))}${row("GST", money(t.gst))}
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
    <strong>${p ? money(lineAmount(item)) : "—"}</strong></div>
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
  if (location.pathname === "/checkout" && $("#order-cost") && !$("#checkout-form").dataset.busy) {
    $("#order-cost").innerHTML = summary(true);
    bindCoupon($("#order-cost"));
    updateCheckout();
  }
}
function bindCoupon(root) {
  const f = $("#coupon", root);
  if (f)
    f.onsubmit = (e) => {
      e.preventDefault();
      if (!s.user) return toast("Sign in to validate a coupon.");
      busy(f, async ({ code }) => {
        const submit = $('[form="checkout-form"]');
        if (submit) submit.disabled = true;
        let result;
        try {
          result = await call("quote", { code, items: lines(), method: s.method });
        } finally {
          if (submit?.isConnected) updateCheckout();
        }
        if (!f.isConnected) return;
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
  return section(
    "Checkout",
    `<div class="cart-layout"><form id="checkout-form" class="stack">
    <h2>Shipping address</h2>${saved.length ? `<label>Saved addresses<select id="saved"><option value="">Enter another address</option>${saved.map((a, i) => `<option value="${i}">${esc(a.street)} · ${esc(a.pincode)}</option>`).join("")}</select></label>` : ""}
    ${addressForm({ fullName: s.profile?.name, phone: s.profile?.phone })}
    <label class="inline"><input type="checkbox" id="billing">Use a different billing address</label><div id="bill"></div>
    <h2>Delivery method</h2><div class="stack" id="delivery-options"></div>
    <h2>Payment</h2><div class="stack" id="payment-options"></div>
    <div id="checkout-readiness" role="status">Checking checkout availability…</div>
    <button type="button" class="under" id="retry-checkout" hidden>Retry connection</button>
    <p id="upi-note" hidden></p>
    <small id="payment-email-note" hidden>Once payment is confirmed, we’ll email your receipt to ${esc(s.user.email)}.</small>
    </form><div id="order-cost" aria-live="polite">${summary(true)}</div></div>`,
    "01 Bag  /  02 Delivery & payment  /  03 Confirmation",
  );
}
function updateCheckout() {
  const t = estimate();
  const chosen = $("#payment-options :checked")?.value;
  const cod = s.store.codEnabled !== false;
  const upi = t.totalAmount > 0 && ($("#checkout-form").dataset.gateway === "yes" || /^[\w.-]+@[\w.-]+$/.test(s.store.upiId || ""));
  const payOnline = upi && (!cod || chosen === "UPI");
  $("#delivery-options").innerHTML = methods(s.store)
    .map(
      (m) =>
        `<label class="radio"><input type="radio" name="method" value="${m.id}" ${m.id === s.method ? "checked" : ""}>${m.title} · ${money(totals(t.subtotal, s.store, null, m.id).shipping)}</label>`,
    )
    .join("");
  $("#payment-options").innerHTML =
    (cod
      ? `<label class="radio"><input type="radio" id="pay-opt-cod" name="paymentMethod" value="COD" ${payOnline ? "" : "checked"}>Cash on delivery</label>`
      : "") +
    (upi
      ? `<label class="radio"><input type="radio" id="pay-opt-upi" name="paymentMethod" value="UPI" ${payOnline ? "checked" : ""}>UPI · Online payment</label>`
      : "") +
    (cod || upi ? "" : "<p>No payment method is available for this order.</p>");
  const b = $('[form="checkout-form"]');
  b.disabled = Boolean(issues()) || !(cod || upi) || $("#checkout-form").dataset.backend !== "ready";
  updatePaymentLabel();
}
function updatePaymentLabel() {
  const upi = $("#pay-opt-upi")?.checked;
  const automatic = $("#checkout-form").dataset.gateway === "yes";
  $("#upi-note").textContent = automatic
    ? "Pay by UPI with Razorpay after placing your order. Payment is verified automatically."
    : "Place your order to see the QR code for the final amount. After paying, upload a screenshot for manual verification.";
  $("#upi-note").hidden = !upi;
  $('[form="checkout-form"]').textContent =
    (upi ? automatic ? "Place order & pay" : "Place order & show QR" : "Place order") + " · " + money(estimate().totalAmount);
}

// Retry a lost response using the same ID, without storing contact details.
async function pendingOrderId(uid, payload) {
  const bytes = new TextEncoder().encode(JSON.stringify([uid, payload]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const signature = btoa(String.fromCharCode(...new Uint8Array(digest)));
  const [previous, id] = (sessionStorage.getItem("velora-pending") || "").split(":");
  if (signature === previous && id) return id;
  const next = crypto.randomUUID();
  sessionStorage.setItem("velora-pending", signature + ":" + next);
  return next;
}
export function bindCheckout() {
  const f = $("#checkout-form");
  if (!f) return;
  bindCoupon($("#order-cost"));
  updateCheckout();
  const retry = $("#retry-checkout");
  async function checkBackend() {
    f.dataset.backend = "checking";
    retry.hidden = true;
    $("#checkout-readiness").textContent = "Checking checkout availability…";
    updateCheckout();
    try {
      const methods = await checkCheckoutBackend();
      if (!f.isConnected) return;
      f.dataset.gateway = methods?.automaticUpi ? "yes" : "no";
      $("#payment-email-note").hidden = !methods?.receiptEmail || !s.user.email;
      f.dataset.backend = "ready";
      $("#checkout-readiness").textContent = "";
    } catch (error) {
      if (!f.isConnected) return;
      f.dataset.backend = "unavailable";
      const code = /^[A-Z0-9_]+$/.test(error.message) ? " (" + error.message + ")" : "";
      $("#checkout-readiness").textContent = "Checkout is temporarily unavailable" + code + ". Please try again.";
      retry.hidden = false;
    }
    if (f.isConnected) updateCheckout();
  }
  retry.onclick = checkBackend;
  checkBackend();
  f.onchange = (e) => {
    const el = e.target;
    if (el.id === "billing") $("#bill").innerHTML = el.checked ? addressForm({}, "bill") : "";
    if (el.id === "saved")
      fields.forEach((k) => (f.elements[k].value = s.profile.addresses[el.value]?.[k] || ""));
    if (el.name === "method") {
      s.method = el.value;
      redraw();
    }
    if (el.name === "paymentMethod") updatePaymentLabel();
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = $('[form="checkout-form"]');
    if (f.dataset.busy || b.disabled) return;
    $("#order-cost .form-error")?.remove();
    const d = formData(f);
    const uid = s.user.uid;
    f.dataset.busy = "1";
    const controls = $$("input,select,button", f.parentElement);
    controls.forEach((el) => (el.disabled = true));
    b.textContent = "Placing order…";
    let sent = false;
    try {
      const shippingAddress = address(d);
      if (!serves(s.store, shippingAddress.pincode)) throw Error("Delivery unavailable for this PIN.");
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
      const id = await pendingOrderId(uid, payload);
      await writing;
      if (!f.isConnected || uid !== s.user?.uid) return;
      sent = true;
      const order = await call("place", { ...payload, id });
      if (uid !== s.user?.uid) return;
      sessionStorage.removeItem("velora-pending");
      if (JSON.stringify(lines()) === JSON.stringify(payload.items)) s.cart = [];
      s.coupon = null;
      s.method = "standard";
      changed();
      if (f.isConnected) go("/order/" + encodeURIComponent(order.id) + "?placed=1");
      else toast("Order placed. Open your order history for details.");
    } catch (error) {
      if (!f.isConnected) return;
      delete f.dataset.busy;
      controls.forEach((el) => (el.disabled = false));
      redraw();
      $('[form="checkout-form"]').insertAdjacentHTML(
        "beforebegin",
        `<p role="alert" class="form-error">${esc(error.message)}${sent ? ' Check your <a class="under" href="/orders">order history</a> before retrying.' : ""}</p>`,
      );
    }
  };
}

const merchant = (o) => o.merchantName || s.store.merchantName || s.store.storeName || "VELORA";
export function proof(o) {
  if (o.paymentGateway === "razorpay") return gatewayPanel(o);
  const retry = o.paymentStatus === "Rejected";
  const pay = `<div class="stack panel-box upi-pay">
    <div><span class="kicker">01 / Pay once</span><h2>Pay ${money(o.totalAmount)} via UPI</h2></div>
    <div><strong>${esc(merchant(o))}</strong><small>${esc(o.upiId)}</small></div>
    <div id="upi-qr-canvas" role="status"></div>
    <div class="row"><a class="btn" id="upi-deeplink-btn">Open UPI app</a>
    <button type="button" class="under" id="refresh-qr">Refresh QR</button></div>
    <p>Scan with Google Pay, PhonePe, Paytm, BHIM or another UPI app. Check the payee and amount before paying.</p>
  </div>`;
  const rejection = `<div class="stack panel-box"><div><span class="kicker">Action needed</span>
    <h2>We couldn’t verify this payment</h2></div>
    <p id="rejection-reason">${esc(o.rejectionReason || "Please send a clearer screenshot.")}</p>
    <strong>Already paid? Please don’t pay again.</strong>
    <p>Upload a new screenshot of the payment of ${money(o.totalAmount)} to ${esc(o.upiId)}. Contact customer care if you need help.</p></div>`;
  return `<section id="upi-qr-panel">${retry ? rejection : pay}
    <form class="stack panel-box" id="proof">
    <div><span class="kicker">${retry ? "Resubmit" : "02 / After payment"}</span>
    <h2>${retry ? "Replace screenshot" : "Upload payment screenshot"}</h2></div>
    <p>Include the amount, recipient and transaction reference. Hide unrelated details and never share your PIN.</p>
    <fieldset class="stack">
      <label id="proof-picker">Payment screenshot
        <input type="file" name="receipt" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" required aria-describedby="proof-help">
        <small id="proof-help">JPG, JPEG, PNG or WEBP · Up to 5 MB</small>
      </label>
      <div id="proof-selection" hidden>
        <img id="proof-preview" alt="Payment screenshot preview">
        <small id="proof-file"></small>
        <div class="row"><button type="button" class="under" id="replace-proof">Replace</button>
          <button type="button" class="under" id="remove-proof">Remove</button></div>
      </div>
      <p id="proof-error" role="alert" hidden></p>
      ${input("utr", "UPI transaction reference (optional)", "", 'maxlength="35" autocomplete="off" aria-describedby="utr-help"')}
      <small id="utr-help">8–35 letters or digits</small>
    </fieldset>
    <div id="proof-upload" hidden><small role="status"></small>
      <progress id="proof-progress" max="100" aria-label="Screenshot upload"></progress></div>
    <button type="submit" class="btn" disabled>Submit for verification</button>
    <small>We’ll check your payment against our bank records. You can follow its status here.</small>
  </form></section>`;
}
export function bindProof(o) {
  if (o.paymentGateway === "razorpay" && $("#gateway-pay")) return bindGateway(o);
  const f = $("#proof");
  if (!f) return;
  if ($("#upi-qr-canvas")) bindQr(o);
  const picker = $("#proof-picker");
  const input = f.elements.receipt;
  const preview = $("#proof-preview");
  const selection = $("#proof-selection");
  const error = $("#proof-error");
  const submit = $('button[type="submit"]', f);
  let url;
  const dispose = () => {
    if (url) URL.revokeObjectURL(url);
    url = null;
  };
  function clear(message = "") {
    dispose();
    preview.removeAttribute("src");
    selection.hidden = true;
    submit.disabled = true;
    picker.hidden = false;
    error.textContent = message;
    error.hidden = !message;
    $(".form-error", f)?.remove();
    if (message) input.value = "";
  }
  $("#remove-proof").onclick = () => {
    clear();
    input.value = "";
    input.focus();
  };
  $("#replace-proof").onclick = () => input.click();
  input.onchange = async () => {
    clear();
    const file = input.files[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
      return clear("Choose a JPG, JPEG, PNG or WEBP screenshot.");
    if (file.size > 5 * 1024 * 1024) return clear("Choose a screenshot of 5 MB or less.");
    const src = URL.createObjectURL(file);
    url = src;
    const test = new Image();
    test.src = src;
    try {
      await test.decode();
    } catch {
      if (url === src) clear("We couldn’t read this image. Choose another screenshot.");
      return;
    }
    if (url !== src) return;
    if (test.naturalWidth * test.naturalHeight > 25_000_000)
      return clear("Choose a screenshot smaller than 25 megapixels.");
    preview.src = src;
    $("#proof-file", f).textContent = file.name;
    picker.hidden = true;
    selection.hidden = false;
    submit.disabled = false;
  };
  f.onsubmit = (e) => {
    e.preventDefault();
    if (submit.disabled) return;
    busy(f, async ({ receipt, utr }) => {
      if (utr.trim() && !/^[a-zA-Z0-9]{8,35}$/.test(utr.trim()))
        throw Error("Enter 8–35 letters or digits, or leave the reference empty.");
      const upload = $("#proof-upload", f);
      const progress = $("#proof-progress", f);
      const label = $("small", upload);
      const fields = $("fieldset", f);
      fields.disabled = true;
      upload.hidden = false;
      progress.removeAttribute("value");
      label.textContent = "Preparing screenshot…";
      submit.textContent = "Submitting…";
      try {
        await submitProof(o.id, receipt, utr.trim(), (percent) => {
          progress.value = percent;
          label.textContent = percent >= 100 ? "Saving screenshot…" : `Uploading · ${percent}%`;
        });
        if (f.isConnected) {
          // Firestore may still be reconnecting after a successful upload.
          // Remove both payment controls immediately to avoid paying twice.
          dispose();
          $("#payment-status").textContent = "Pending Verification";
          f.closest("#upi-qr-panel").replaceChildren("Screenshot submitted. Waiting for the latest status…");
        }
      } finally {
        upload.hidden = true;
        fields.disabled = false;
        submit.textContent = "Submit for verification";
      }
    });
  };
  return dispose;
}

function bindQr(o) {
  const box = $("#upi-qr-canvas");
  const refreshButton = $("#refresh-qr");
  const params = {
    pa: o.upiId,
    pn: merchant(o),
    tr: o.id,
    am: Number(o.totalAmount).toFixed(2),
    cu: "INR",
    tn: "Order " + o.id,
  };
  const uri =
    "upi://pay?" +
    Object.entries(params)
      .map(([key, value]) => key + "=" + encodeURIComponent(value))
      .join("&");
  $("#upi-deeplink-btn").href = uri;
  async function render() {
    refreshButton.disabled = true;
    box.textContent = "Generating QR code…";
    try {
      const options = { margin: 4, width: 200, errorCorrectionLevel: "M" };
      const label = "Scan to pay " + money(o.totalAmount) + " via UPI";
      try {
        const canvas = document.createElement("canvas");
        canvas.setAttribute("aria-label", label);
        await QRCode.toCanvas(canvas, uri, options);
        box.replaceChildren(canvas);
      } catch {
        // Some mobile browsers cannot render canvas. Generate a local SVG.
        const svg = await QRCode.toString(uri, { ...options, type: "svg" });
        const image = document.createElement("img");
        image.alt = label;
        image.width = image.height = 200;
        image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
        box.replaceChildren(image);
      }
    } catch {
      box.textContent = "QR code unavailable. Refresh or use the UPI app link.";
    } finally {
      refreshButton.disabled = false;
    }
  }
  refreshButton.onclick = async () => {
    await render();
    if (box.isConnected && $("canvas", box)) toast("QR refreshed for the same order.");
  };
  render();
}
