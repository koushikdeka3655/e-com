export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
export const esc = (str = "") =>
  String(str ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
export const secure = (u) => (/^https:\/\/[^\s]+$/i.test(u || "") ? esc(u) : "");
export const img = (u) =>
  secure(u) ||
  (/^\/[^/\\]|^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,/i.test(u || "") ? esc(u) : "/placeholder.svg");
export const money = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const time = (t) =>
  t?.seconds
    ? new Date(t.seconds * 1000).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";
export const rows = (snap) => snap.docs.map((d) => ({ ...d.data(), id: d.id }));
export const link = (url, label, cls = "") => `<a href="${esc(url)}" class="${cls}">${esc(label)}</a>`;
export const path = (kind, id) => "/" + kind + "/" + encodeURIComponent(id);
export const read = (key, backup = []) => {
  try {
    return JSON.parse(localStorage.getItem("velora:" + key)) ?? backup;
  } catch {
    return backup;
  }
};
export function save(key, value) {
  try {
    localStorage.setItem("velora:" + key, JSON.stringify(value));
  } catch {
    toast("Local storage unavailable.");
  }
}
export const s = {
  store: {},
  products: [],
  categories: [],
  collections: [],
  reviews: [],
  cart: read("bag"),
  wishlist: read("wishlist"),
  recent: read("recent"),
  user: null,
  profile: null,
  ready: false,
  authReady: false,
  error: false,
  coupon: null,
  method: "standard",
};
export const product = (id) => s.products.find((p) => p.id === id);
export const productURL = (p) => path("product", p.slug || p.id);
export const pic = (p, cls = "") =>
  `<img class="${cls}" src="${img(p?.images?.[0] || p?.image)}" alt="${esc(p?.title || p?.name)}" loading="lazy">`;
const paths = {
  menu: "M2 6h20M2 12h20M2 18h16",
  search: "M17 17l5 5M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0",
  user: "M4 21a8 7 0 0 1 16 0M16.5 7a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0",
  heart: "M12 21 3.7 13C-2.5 6.4 6.4-1 12 5.8 17.6-1 26.5 6.4 20.3 13Z",
  bag: "M4.5 7.5h15l1 14h-17zM8 9V6a4 4 0 0 1 8 0v3",
  close: "M5 5l14 14M5 19 19 5",
  arrow: "M2 12h19m-7-7 7 7-7 7",
  home: "M3 10 12 2l9 8v11h-6v-7H9v7H3Z",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  list: "M3 5h18M3 12h18M3 19h18",
  eye: "M1 12Q12-4 23 12 12 28 1 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  truck:
    "M2 17V5h12v12H8m6-9h4l4 5v4h-2m-6 0h2M8 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0m12 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  moon: "M21 14A9.5 9.5 0 0 1 10 3a9.5 9.5 0 1 0 11 11Z",
  sun: "M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0",
  filter: "M2 7h4m4 0h12M2 17h12m4 0h4M10 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0m8 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  plus: "M3 12h18M12 3v18",
  minus: "M3 12h18",
  check: "m4 12 5 5L20 6",
  zoom: "M17 17l5 5M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0M7 10.5h7M10.5 7v7",
};
export const icon = (name) =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
export const button = (name, label, attr = "") =>
  `<button type="button" class="round" aria-label="${esc(label)}" title="${esc(label)}" ${attr}>${icon(name)}</button>`;
export const input = (key, label, value = "", extra = "", type = "text") =>
  `<label>${esc(label)}<input type="${type}" name="${key}" value="${esc(value)}" ${extra}></label>`;
export const select = (key, label, list, value, extra = "") =>
  `<label>${esc(label)}<select name="${key}" ${extra}>${list
    .map((o) => {
      const [v, t] = Array.isArray(o) ? o : [o, o];
      return `<option value="${esc(v)}" ${String(v) === String(value) ? "selected" : ""}>${esc(t)}</option>`;
    })
    .join("")}</select></label>`;
export const empty = (title, body = "", href = "/shop", cta = "Shop collection") =>
  `<div class="empty"><h2>${esc(title)}</h2><p>${esc(body)}</p>${cta ? link(href, cta, "btn") : ""}</div>`;
export const section = (title, body, tag = "") =>
  `<section class="wrap block">${tag ? `<span class="kicker">${esc(tag)}</span>` : ""}<h1>${esc(title)}</h1>${body}</section>`;
export const skeleton = () =>
  '<div class="grid wrap" aria-label="Loading" aria-busy="true">' +
  '<div class="shimmer"></div>'.repeat(4) +
  "</div>";
export function toast(message) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  const stack = $("#overlay[open] .alerts") || $("#toasts");
  stack.append(el);
  setTimeout(() => el.remove(), 4200);
}
export function modal(title, html, cls = "") {
  const el = $("#overlay");
  el.className = cls;
  el.innerHTML = `<div class="dialog-head"><h2 id="modal-title">${esc(title)}</h2>${button("close", "Close", "data-close")}</div><div class="alerts" role="status"></div><div class="dialog-body">${html}</div>`;
  if (!el.open) el.showModal();
  el.scrollTop = 0;
}
export function close() {
  const el = $("#overlay");
  el.close();
  el.replaceChildren();
}
$("#overlay").addEventListener("close", (e) => {
  if (!e.target.open) e.target.replaceChildren();
});
export const formData = (form) => Object.fromEntries(new FormData(form));
export async function busy(form, fn) {
  const b = $("button[type=submit], button:not([type])", form);
  if (form.dataset.busy) return;
  form.dataset.busy = "1";
  const error = $(".form-error", form);
  if (error) error.remove();
  if (b) b.disabled = true;
  try {
    await fn(formData(form));
  } catch (e) {
    form.insertAdjacentHTML("beforeend", `<p role="alert" class="form-error">${esc(e.message)}</p>`);
  } finally {
    if (b) b.disabled = false;
    delete form.dataset.busy;
  }
}
export const go = (url) => window.dispatchEvent(new CustomEvent("navigate", { detail: url }));
export const refresh = () => window.dispatchEvent(new Event("refreshview"));
export const changed = () => window.dispatchEvent(new Event("bagchange"));
export function delivery() {
  const t = s.store.freeShippingThreshold;
  return t == null
    ? ""
    : t > 0
      ? "Complimentary standard shipping on orders of " + money(t) + " or more"
      : "Complimentary standard shipping";
}
export const paymentOptions = () =>
  [s.store.codEnabled !== false ? "Cash on delivery" : "", s.store.upiId ? "UPI" : ""].filter(Boolean);
export function compressImageFile(file, maxWidth = 1200, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read selected image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image format."));
      img.onload = () => {
        const scale = Math.min(1, maxWidth / (Math.max(img.width, img.height) || maxWidth));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/webp", quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// Subscriptions and object URLs belong to one mounted route and account.
const cleanups = new Set();
export function watchPage(dispose) {
  cleanups.add(dispose);
}
export function clearPage() {
  for (const dispose of cleanups) dispose();
  cleanups.clear();
}
