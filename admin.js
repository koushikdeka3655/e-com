import {
  s,
  $,
  $$,
  esc,
  img,
  pic,
  link,
  modal,
  close,
  toast,
  refresh,
  input,
  select,
  busy,
  compressImageFile,
  rows,
  product,
  time,
  money,
  empty,
  watchPage,
} from "./ui.js";
import {
  db,
  doc,
  collection,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  serverTimestamp,
  writeBatch,
  call,
  onSnapshot,
  receiptUrl,
  uploadCatalog,
  runTransaction,
} from "./firebase.js";
import { fields, stages } from "./commerce.js";
import { campaignPage, bindCampaigns } from "./newsletter-admin.js";
import "./admin.css";

const pages = {
  overview: "Overview",
  products: "Products",
  categories: "Categories",
  orders: "Orders",
  payments: "Payment Verification",
  customers: "Customers",
  newsletter: "VELORA Letters",
  campaigns: "Offer campaigns",
  coupons: "Coupons",
  reviews: "Reviews",
  content: "Homepage",
  settings: "Store settings",
  reset: "Reset website",
};
const statuses = ["Pending", ...stages, "Cancelled", "Refunded"];
const tags = {
  featured: "Featured",
  bestSeller: "Best seller",
  trending: "Trending",
  limited: "Limited edition",
  curated: "Recommended",
};
const escList = (a) => (a || []).join(", ");
const list = (t) => [
  ...new Set(
    t
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
  ),
];
const slug = (t) =>
  t
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{Letter}0-9]+/gu, "-")
    .replace(/^-|-$/g, "") || "item";
const number = (k, t, v = 0, max = 10000000, min = 0) =>
  input(k, t, v, `required min="${min}" max="${max}"`, "number");
const check = (k, label, checked) =>
  `<label class="inline"><input type="checkbox" name="${k}" ${checked ? "checked" : ""}>${esc(label)}</label>`;
const area = (k, label, v) =>
  `<label>${esc(label)}<textarea name="${k}" rows="4">${esc(v)}</textarea></label>`;
const submit = '<button class="btn" type="submit">Save changes</button>';
const edit = (id, label = "Edit") => `<button class="under" data-edit-prod="${esc(id)}">${label}</button>`;
const archive = (x) =>
  `<button class="under" data-archive="${esc(x.id)}">${x.archived ? "Restore" : "Archive"}</button>`;
const deleteOrderButton = (id) =>
  `<button type="button" class="under" data-delete-order="${esc(id)}">Delete</button>`;
const fetchAll = async (group) =>
  rows(await getDocs(collection(db, group))).sort(
    (a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0),
  );
const table = (heads, data, cls = "") =>
  `<div class="table-wrap"><table class="${cls}"><thead><tr>${heads.map((x) => `<th>${esc(x)}</th>`).join("")}</tr></thead><tbody>${data.map((r) => `<tr>${r.map((x) => `<td>${x}</td>`).join("")}</tr>`).join("")}</tbody></table>${!data.length ? "<p>No records in this view.</p>" : ""}</div>`;
const isClosed = (o) => ["Cancelled", "Refunded"].includes(o.status);
const actual = (o) => !isClosed(o) && ["Verified", "Payment Verified", "Paid"].includes(o.paymentStatus);
const needsReview = (o) =>
  o.status === "Pending" && o.paymentMethod === "UPI" && o.paymentStatus === "Pending Verification";
const canCollect = (o) =>
  o.paymentMethod === "COD" &&
  o.status === "Delivered" &&
  ["Cash on Delivery", "Unpaid – Cash on Delivery"].includes(o.paymentStatus);
const paymentStatus = (o) => {
  if (o.paymentStatus === "Verified") return "Payment Verified";
  if (o.paymentStatus === "Cash on Delivery") return "Unpaid – Cash on Delivery";
  return o.paymentStatus || "Unknown";
};
const paymentFilters = [
  "Pending Verification",
  "Rejected",
  "Payment Verified",
  "Awaiting payment",
  "Unpaid – Cash on Delivery",
  "Paid",
];
const submitted = (o) =>
  o.paymentSubmittedAt?.seconds
    ? new Date(o.paymentSubmittedAt.seconds * 1000).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        dateStyle: "medium",
        timeStyle: "short",
      }) + " IST"
    : "—";
const sum = (orders) => orders.reduce((a, o) => a + Number(o.totalAmount || 0), 0);
function overview(orders, users) {
  const paid = orders.filter(actual),
    sold = new Map();
  paid.forEach((o) =>
    o.items?.forEach((i) => {
      const line = sold.get(i.productId) || { title: i.title, count: 0 };
      line.count += i.qty;
      sold.set(i.productId, line);
    }),
  );
  const stats = [
    ["Revenue", money(sum(paid))],
    ["Orders", orders.length],
    ["Customers", users.filter((u) => u.role === "customer").length],
    ["Products", s.products.length],
  ];
  const months = Array.from({ length: 6 }, (_, i) => {
    const now = new Date(),
      month = new Date(now.getFullYear(), now.getMonth() + i - 5, 1);
    const total = sum(
      paid.filter((o) => {
        const d = new Date(o.createdAt?.seconds * 1000);
        return d.getFullYear() === month.getFullYear() && d.getMonth() === month.getMonth();
      }),
    );
    return [month.toLocaleDateString("en-IN", { month: "short", year: "2-digit" }), total];
  });
  return `<div class="metrics">${stats.map(([t, n]) => `<div class="panel-box"><small>${t}</small><strong>${n}</strong></div>`).join("")}</div>
    <div class="between"><h2>Sales performance</h2><button id="report" class="btn outline">Export CSV</button></div>
    <small>Revenue includes verified payments and collected COD payments, excluding cancellations and refunds.</small>
    <div class="chart">${months.map(([m, total]) => `<div>${m}<progress aria-label="${m}" max="${Math.max(1, ...months.map((x) => x[1]))}" value="${total}"></progress>${money(total)}</div>`).join("")}</div>
    <div class="flexgrid"><div><h2>Low stock · 5 or fewer</h2>${table(
      ["Product", "Units"],
      s.products.filter((p) => p.stock <= 5).map((p) => [esc(p.title), Number(p.stock)]),
    )}</div>
    <div><h2>Best sellers</h2>${table(
      ["Product", "Sold"],
      [...sold.values()]
        .sort((a, b) => b.count - a.count)
        .slice(0, 6)
        .map((i) => [esc(i.title), i.count]),
    )}</div></div>
    <h2>Recent orders</h2>${table(
      ["Order ID", "Date", "Total", "Status"],
      orders
        .slice(0, 6)
        .map((o) => [
          `<div class="order-id-actions">${link("/admin/orders?q=" + encodeURIComponent(o.id), o.id, "under")}${deleteOrderButton(o.id)}</div>`,
          time(o.createdAt),
          money(o.totalAmount),
          esc(o.status),
        ]),
    )}`;
}
function report(orders) {
  const cell = (v) =>
    '"' +
    String(v ?? "")
      .replace(/^[\s=+\-@]/, "'$&")
      .replaceAll('"', '""') +
    '"';
  const csv = [
    ["ID", "Date", "Status", "Payment", "Amount", "Revenue"],
    ...orders.map((o) => [
      o.id,
      time(o.createdAt),
      o.status,
      o.paymentStatus,
      o.totalAmount,
      actual(o) ? o.totalAmount : 0,
    ]),
  ]
    .map((row) => row.map(cell).join(","))
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "velora-sales.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function settings(content) {
  const st = s.store;
  const urls = (keys) => keys.map((k) => input(k, k, st[k], "", "url")).join("");
  const inputs = (keys) => keys.map(([k, t]) => input(k, t, st[k])).join("");
  const text = (keys) => keys.map(([k, t]) => area(k, t, st[k])).join("");
  const sections = {
    ...tags,
    new: "New arrivals",
    categories: "Categories",
    story: "Our story",
    banner: "Promotion",
    reviews: "Reviews",
  };
  return `<form id="settings" class="stack">${
    content
      ? `
    <h2>Campaign</h2>${inputs([
      ["heroTitle", "Hero headline"],
      ["heroSubtitle", "Supporting text"],
      ["heroImage", "Hero image URL (blank for editorial default)"],
      ["bannerText", "Seasonal banner text"],
      ["bannerImage", "Seasonal image URL"],
      ["announcement", "Announcement (blank for shipping policy)"],
    ])}
    ${area("story", "Brand story", st.story)}<h2>Visible sections</h2><div class="fields">${Object.entries(
      sections,
    )
      .map(([k, t]) => check("section-" + k, t, !st.hiddenSections?.includes(k)))
      .join("")}</div>`
      : `
    <h2>Payments & delivery</h2><div class="fields">${input("upiId", "Public UPI ID", st.upiId, 'maxlength=100 pattern="[a-zA-Z0-9._\\-]+@[a-zA-Z0-9.\\-]+"')}
    ${input("merchantName", "Merchant name on UPI", st.merchantName || st.storeName || "VELORA", "maxlength=100")}
    ${check("codEnabled", "Cash on delivery", st.codEnabled !== false)}${number("shippingCharge", "Standard delivery (₹)", st.shippingCharge ?? 99)}
    ${input("expressCharge", "Express fee (blank to disable)", st.expressCharge, "min=0", "number")}
    ${input("freeShippingThreshold", "Free standard delivery from (₹, blank to disable)", st.freeShippingThreshold, "min=0 max=10000000", "number")}
    ${number("gstPercent", "GST (%)", st.gstPercent ?? 18, 100)}</div>
    ${area("pincodes", "Serviceable PIN codes, comma separated. Leave empty for unrestricted checkout.", escList(st.pincodes))}
    <h2>Customer care</h2><div class="fields">${input("email", "Support email", st.email, "", "email")}${input("phone", "Phone", st.phone)}
    ${urls(["Instagram", "Facebook", "Pinterest", "YouTube"])}</div>
    ${text([
      ["support", "Contact information"],
      ["shippingPolicy", "Shipping"],
      ["returnPolicy", "Return and refund policy"],
      ["privacy", "Privacy"],
      ["terms", "Terms"],
    ])}`
  }${submit}</form>`;
}
function bindSettings(content) {
  const f = $("#settings");
  f.onsubmit = (e) => {
    e.preventDefault();
    busy(f, async (d) => {
      if (content) {
        d.hiddenSections = $$('input[type="checkbox"]', f)
          .filter((x) => !x.checked)
          .map((x) => x.name.slice(8));
        Object.keys(d)
          .filter((k) => k.startsWith("section-"))
          .forEach((k) => delete d[k]);
      } else {
        d.pincodes = list(d.pincodes);
        if (d.pincodes.some((x) => !/^[1-9]\d{5}$/.test(x))) throw Error("Check your PIN codes.");
        d.codEnabled = !!d.codEnabled;
        d.merchantName = d.merchantName.trim();
        if (d.upiId && !d.merchantName) throw Error("Enter the merchant name registered with UPI.");
        if (!d.codEnabled && !d.upiId) throw Error("Enable a payment method.");
        for (const k of ["shippingCharge", "freeShippingThreshold", "gstPercent", "expressCharge"])
          d[k] = d[k] === "" ? null : Number(d[k]);
      }
      await setDoc(doc(db, "settings", "store"), d, { merge: true });
      toast("Settings saved.");
    });
  };
}

// Reset only the storefront catalog and homepage. Order, customer, payment and
// delivery records remain untouched. Archived listings can be restored in Studio.
const homepageDefaults = {
  heroTitle: "",
  heroSubtitle: "",
  heroImage: "",
  bannerText: "",
  bannerImage: "",
  announcement: "",
  story: "",
  hiddenSections: [],
};
function resetWebsite() {
  const uid = s.user?.uid;
  modal(
    "Reset website?",
    `<form id="reset-website" class="stack">
      <p>This removes all active products and categories from the storefront by archiving them, and restores the homepage content to its defaults.</p>
      <p>Orders, customers, payments and store settings stay unchanged. You can restore archived listings in Studio.</p>
      <div class="delete-actions"><button type="button" class="btn outline" data-close>Cancel</button>
      <button type="submit" class="btn">Reset website</button></div></form>`,
  );
  const form = $("#reset-website"), dialog = $("#overlay");
  form.onsubmit = (event) => {
    event.preventDefault();
    busy(form, async () => {
      const authorized = () => uid && s.user?.uid === uid && s.profile?.role === "admin";
      if (!authorized()) throw Error("Administrator access required.");
      const cancel = $("[data-close]", form), dismiss = $(".dialog-head [data-close]", dialog);
      cancel.disabled = true;
      if (dismiss) dismiss.disabled = true;
      dialog.oncancel = (e) => e.preventDefault();
      try {
        const groups = ["products", "categories"];
        const snapshots = await Promise.all(groups.map((group) => getDocs(collection(db, group))));
        const listings = snapshots.flatMap((snap, i) =>
          snap.docs.filter((row) => !row.data().archived).map((row) => doc(db, groups[i], row.id)),
        );
        for (let i = 0; i < listings.length; i += 400) {
          if (!authorized()) throw Error("Administrator access required.");
          const batch = writeBatch(db);
          listings.slice(i, i + 400).forEach((ref) => batch.update(ref, { archived: true }));
          await batch.commit();
        }
        if (!authorized()) throw Error("Administrator access required.");
        await setDoc(doc(db, "settings", "store"), homepageDefaults, { merge: true });
      } catch (error) {
        throw Error("Reset could not finish. Some listings may already be archived. Check the catalog and retry.");
      } finally {
        cancel.disabled = false;
        if (dismiss) dismiss.disabled = false;
        dialog.oncancel = null;
      }
      if (form.isConnected) close();
      toast("Website reset complete. Orders and customers were kept.");
    });
  };
}
async function upload(file) {
  if (!file.type.startsWith("image/") || file.size > 12000000) throw Error("Choose an image under 12 MB.");
  return uploadCatalog(await compressImageFile(file, 1400, 0.82));
}
async function checkImageLink(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw Error("Enter a valid HTTPS image link.");
  }
  if (
    url.protocol !== "https:" || url.username || url.password ||
    /(?:^|\/)aclk(?:\/|$)/i.test(url.pathname) || url.searchParams.has("adurl") ||
    (/(^|\.)google\.[a-z.]+$/i.test(url.hostname) && /^\/url\/?$/i.test(url.pathname))
  )
    throw Error("Use a direct image link instead of an ad or page link, or upload the image.");
  await new Promise((resolve, reject) => {
    const image = new Image();
    const finish = (ok) => {
      clearTimeout(timer);
      image.onload = image.onerror = null;
      if (ok) resolve();
      else {
        image.removeAttribute("src");
        reject(Error("This link could not load as an image. Use a direct image link or upload the file."));
      }
    };
    const timer = setTimeout(() => finish(false), 12000);
    image.onload = () => finish(image.naturalWidth > 0);
    image.onerror = () => finish(false);
    image.src = url.href;
  });
}
function editor(type, x = {}) {
  const isProduct = type === "products",
    isCat = type === "categories";
  const old = x.images || (x.image ? [x.image] : []);
  const media = `<div class="row">${old.map((u, i) => `<label class="inline"><img width="70" src="${img(u)}" alt="Image ${i + 1}">${check("keep" + i, "Keep", true)}</label>`).join("")}</div>
    ${area("urls", "Add direct HTTPS image URLs, one per line", "")}${input("files", "Upload images", "", 'multiple accept="image/*"', "file")}`;
  modal(
    pages[type],
    `<form id="prod-form" class="stack">${
      isProduct
        ? `
    ${input("title", "Title", x.title, "required maxlength=150")}<div class="fields">${input("brand", "Brand", x.brand)}
    ${select(
      "categorySlug",
      "Category",
      s.categories.map((c) => [c.slug, c.name]),
      x.categorySlug,
      "required",
    )}
    ${number("price", "Price (₹)", x.price, 10000000, 1)}${number("discountPercent", "Discount (%)", x.discountPercent, 99)}
    ${number("stock", "Stock", x.stock)}${["variants", "sizes", "colors"].map((k) => input(k, k + " (comma separated)", escList(x[k]))).join("")}</div>
    ${area("description", "Description", x.description)}${area("specifications", "Specifications", x.specifications)}
    ${area("care", "Material & care", x.care)}${area("sizeGuide", "Size guide", x.sizeGuide)}
    ${input("videoUrl", "Product video HTTPS URL (optional)", x.videoUrl, "", "url")}
    <div class="fields">${Object.entries(tags)
      .map(([k, t]) => check(k, t, x[k]))
      .join("")}</div>${media}`
        : isCat
          ? input("name", "Name", x.name, "required") + media
          : input("code", "Code", x.code, "required maxlength=40") +
            number("discountPercent", "Percentage", x.discountPercent ?? 10, 100, 1) +
            number("minimum", "Minimum spend", x.minimum) +
            input("expires", "Expiry (India)", x.expires, "", "date") +
            check("active", "Active", x.active ?? true)
    }${submit}</form>`,
  );
  const form = $("#prod-form");
  form.onsubmit = (e) => {
    e.preventDefault();
    busy(form, async (d) => {
      let data = {};
      if (isCat || isProduct) {
        const urls = d.urls
          .split("\n")
          .map((v) => v.trim())
          .filter(Boolean);
        await Promise.all(urls.map(checkImageLink));
        const images = [...old.filter((_, i) => d["keep" + i]), ...urls];
        for (const file of form.elements.files.files) images.push(await upload(file));
        if (images.join("").length > 820000) throw Error("Use fewer or smaller images, or paste HTTPS image links.");
        if (isProduct) {
          if (!d.categorySlug) throw Error("Add a category first.");
          if (d.videoUrl && !/^https:\/\/[^\s]+$/i.test(d.videoUrl.trim())) throw Error("Use an HTTPS video URL.");
          data = {
            images,
            title: d.title.trim(),
            categorySlug: d.categorySlug,
            categoryName: s.categories.find((c) => c.slug === d.categorySlug)?.name || d.categorySlug,
            brand: d.brand.trim(),
            description: d.description,
            specifications: d.specifications,
            care: d.care,
            sizeGuide: d.sizeGuide,
            videoUrl: d.videoUrl.trim(),
          };
          data.slug = x.slug || slug(data.title) + "-" + crypto.randomUUID().slice(0, 6);
          for (const k of ["price", "discountPercent", "stock"]) data[k] = Number(d[k]);
          for (const k of ["variants", "sizes", "colors"]) data[k] = list(d[k]);
          for (const k in tags) data[k] = !!d[k];
        } else {
          if (images.length > 1) throw Error("Use one image for a category.");
          data = { image: images[0] || "", name: d.name.trim(), slug: x.slug || slug(d.name) };
          if (s.allcategories.some((c) => c.id !== x.id && c.slug === data.slug))
            throw Error("This category already exists.");
        }
      } else {
        data = {
          ...d,
          code: d.code.trim().toUpperCase(),
          active: !!d.active,
          discountPercent: Number(d.discountPercent),
          minimum: Number(d.minimum),
        };
        if (!/^[\w-]{1,40}$/.test(data.code)) throw Error("Use letters, numbers, hyphens or underscores.");
        if ((await fetchAll(type)).some((c) => c.id !== x.id && c.code === data.code))
          throw Error("This coupon exists.");
      }
      data.updatedAt = serverTimestamp();
      if (x.id && isProduct) {
        const ref = doc(db, type, x.id);
        await runTransaction(db, async (tx) => {
          const snapshot = await tx.get(ref);
          if (!snapshot.exists() || snapshot.data().stock !== x.stock)
            throw Error("Stock changed. Reopen the product before saving.");
          tx.update(ref, data);
        });
      } else if (x.id) await updateDoc(doc(db, type, x.id), data);
      else await addDoc(collection(db, type), { ...data, createdAt: serverTimestamp() });
      close();
      refresh();
      toast("Saved.");
    });
  };
}
function confirmProductDeletion(p, onDone) {
  const uid = s.user?.uid;
  modal(
    "Delete product?",
    `<form class="stack" id="delete-product">
      <div class="product-identity">${pic(p)}<div><strong>${esc(p.title)}</strong>
        <small>${esc(p.categoryName)} · ${money(p.price)} · ${Number(p.stock)} in stock</small></div>
      </div>
      <p>This permanently removes the product from your store. Existing orders and payments will stay on record.
        ${p.archived ? "You won't be able to restore it." : "To hide it temporarily, use Archive instead."}</p>
      <div class="delete-actions">
        <button type="button" class="btn outline" data-close autofocus>Cancel</button>
        <button type="submit" class="btn">Delete product</button>
      </div>
    </form>`,
  );
  const form = $("#delete-product");
  form.onsubmit = (event) => {
    event.preventDefault();
    busy(form, async () => {
      if (!uid || s.user?.uid !== uid || s.profile?.role !== "admin") throw Error("Administrator access required.");
      const ref = doc(db, "products", p.id);
      const submit = $('button[type="submit"]', form);
      const dismiss = $$("#overlay [data-close]");
      dismiss.forEach((button) => (button.disabled = true));
      submit.textContent = "Deleting…";
      let result;
      try {
        // Never remove a listing that changed while the confirmation was open.
        result = await runTransaction(db, async (tx) => {
          const snapshot = await tx.get(ref);
          if (!snapshot.exists()) return "missing";
          const current = snapshot.data();
          if (
            ["title", "price", "stock", "archived", "slug"].some((k) => current[k] !== p[k]) ||
            current.updatedAt?.seconds !== p.updatedAt?.seconds ||
            current.updatedAt?.nanoseconds !== p.updatedAt?.nanoseconds
          )
            return "changed";
          tx.delete(ref);
          return "deleted";
        });
      } catch (error) {
        throw Error(
          error.code === "permission-denied"
            ? "Only administrators can delete products. Check your access."
            : "Could not confirm deletion. Reload Products and check before retrying.",
        );
      } finally {
        dismiss.forEach((button) => (button.disabled = false));
        submit.textContent = "Delete product";
      }
      if (s.user?.uid !== uid || s.profile?.role !== "admin") return;
      if (form.isConnected) close();
      if (result === "changed") {
        return toast("This product changed. Review it before deleting.");
      }
      onDone();
      toast(result === "deleted" ? "Product deleted." : "This product was already deleted.");
    });
  };
}
function paymentList(orders) {
  if (!orders.length) return '<p class="panel-box">No payments in this view.</p>';
  return `<div class="payment-list">${orders
    .map(
      (o) =>
        `<article class="panel-box payment-row">
      <div><strong>${esc(o.shippingAddress?.fullName || o.userEmail)}</strong>
        <small>${esc(o.id)}</small><small>${esc(o.shippingAddress?.phone)}</small>
      </div>
      <div><strong>${money(o.totalAmount)}</strong> · ${esc(o.paymentMethod)}
        <small>${esc(o.paymentMethod === "UPI" ? submitted(o) : o.status)}</small>
        ${o.utrNumber ? `<small>Ref. ${esc(o.utrNumber)}</small>` : ""}
      </div>
      <div><span class="${needsReview(o) || canCollect(o) ? "payment-due" : ""}">${esc(paymentStatus(o))}</span>
        ${isClosed(o) && o.paymentMethod !== "COD" ? `<small>${esc(o.status)}</small>` : ""}
      </div>
      ${edit(o.id, needsReview(o) ? "Review payment" : canCollect(o) ? "Record collection" : "View details")}
    </article>`,
    )
    .join("")}</div>`;
}

async function previewReceipt(o, pane) {
  pane.innerHTML = '<p role="status">Loading screenshot…</p>';
  try {
    const url = await receiptUrl(o);
    if (!pane.isConnected) return;
    pane.innerHTML = `<div class="between">
        <button class="under" id="receipt-zoom" aria-pressed="false" aria-controls="receipt-window">Enlarge</button>
        <a class="under" id="receipt-download">Download screenshot</a>
      </div>
      <div id="receipt-window" tabindex="0" role="region" aria-label="Payment screenshot">
        <img id="receipt-preview" alt="UPI payment screenshot">
      </div>`;
    const image = $("#receipt-preview", pane);
    image.src = url;
    await image.decode();
    const download = $("#receipt-download", pane);
    download.href = url;
    download.download = "payment-" + o.id + "." + url.slice("data:image/".length, url.indexOf(";"));
    $("#receipt-zoom", pane).onclick = (e) => {
      const zoomed = $("#receipt-window", pane).classList.toggle("zoomed");
      e.target.setAttribute("aria-pressed", String(zoomed));
      e.target.textContent = zoomed ? "Fit to screen" : "Enlarge";
    };
  } catch {
    pane.innerHTML = '<p role="alert">Could not load the screenshot.</p><button class="under">Retry</button>';
    $("button", pane).onclick = () => previewReceipt(o, pane);
  }
}

function decisionForm(o) {
  if (canCollect(o))
    return `<form id="collect" class="stack">
    <label class="inline"><input type="checkbox" id="cash-collected" required>
      <span>I received ${money(o.totalAmount)} on delivery.</span></label>
    <button type="submit" class="btn">Mark as collected</button></form>`;
  if (!needsReview(o)) return "";
  return `<form id="decision" class="stack">
      <p>Check the bank statement for the amount, payee and transaction reference. A screenshot alone cannot confirm payment.</p>
      <label class="inline"><input type="checkbox" id="bank-credit" required>
        <span>I independently verified the credit of ${money(o.totalAmount)}.</span></label>
      <div class="payment-actions">
        <button type="submit" class="btn">Approve Payment</button>
        <button type="button" class="btn outline" id="reject">Reject Payment</button>
      </div>
    </form>
    <form id="rejection" class="stack" hidden>
      <label>Rejection reason<textarea name="reason" maxlength="500" required></textarea></label>
      <p>The customer will see this reason and can upload a replacement screenshot for this order.</p>
      <div class="payment-actions">
        <button type="submit" class="btn">Request re-upload</button>
        <button type="button" class="btn outline" id="cancel-rejection">Cancel</button>
      </div>
    </form>`;
}

function bindManageForm(o, form, decision) {
  if (!form) return;
  form.onsubmit = (e) => {
    e.preventDefault();
    busy(form, async (data) => {
      if (decision === "Rejected" && !data.reason.trim()) throw Error("Enter the reason for rejection.");
      if (
        !decision &&
        isClosed(data) &&
        !confirm("Confirm closure? Refunds must be handled with the payment provider.")
      )
        return;
      const payload = !decision
        ? data
        : decision === "Collected"
          ? { decision }
          : { decision, proofId: o.proofId || "", reason: data.reason?.trim() || "" };
      const submit = $("button[type=submit]", form);
      const original = submit.textContent;
      submit.textContent = "Saving…";
      const alternatives = $$("button:not(:disabled)", form.closest("[data-managing]"));
      alternatives.forEach((b) => (b.disabled = true));
      try {
        await call("manage", { id: o.id, ...payload });
        if (form.isConnected) {
          close();
          toast(
            {
              Verified: "Payment verified.",
              Rejected: "Screenshot re-upload requested.",
              Collected: "COD payment collected.",
            }[decision] || "Order updated.",
          );
        }
      } finally {
        submit.textContent = original;
        alternatives.forEach((b) => (b.disabled = false));
      }
    });
  };
}

function paymentDetails(o) {
  const hasImage = o.proofId || o.paymentScreenshot;
  const details = [
    ["Order ID", o.id],
    ["Order status", o.status],
    ["Customer", o.shippingAddress?.fullName],
    ["Mobile", o.shippingAddress?.phone],
    ["Email", o.userEmail],
    ...(o.paymentMethod === "UPI"
      ? [
          ["Payee", [o.merchantName, o.upiId].filter(Boolean).join(" · ")],
          ["Transaction reference", o.utrNumber],
          ["Submitted", submitted(o)],
        ]
      : []),
    ...(o.rejectionReason ? [["Rejection reason", o.rejectionReason]] : []),
  ];
  modal(
    "Payment details",
    `<div class="payment-detail ${hasImage ? "with-receipt" : ""}" data-managing="${esc(o.id)}">
    ${hasImage ? '<div id="admin-receipt"></div>' : ""}
    <div class="stack">
      <div><h2>${money(o.totalAmount)} · ${esc(o.paymentMethod)}</h2><strong>${esc(paymentStatus(o))}</strong></div>
      <dl>${details.map(([key, value]) => `<div><dt>${esc(key)}</dt><dd>${esc(value || "—")}</dd></div>`).join("")}</dl>
      ${o.paymentMethod === "UPI" && !hasImage ? "<small>No screenshot submitted.</small>" : ""}
      ${decisionForm(o)}
      <button class="under" id="open-order">Manage order</button>
    </div>
  </div>`,
    hasImage ? "wide" : "",
  );
  if (hasImage) previewReceipt(o, $("#admin-receipt"));
  $("#open-order").onclick = () => manage(o);
  if ($("#reject")) {
    $("#reject").onclick = () => {
      $("#decision").hidden = true;
      $("#rejection").hidden = false;
      $("#rejection textarea").focus();
    };
    $("#cancel-rejection").onclick = () => {
      $("#rejection").hidden = true;
      $("#decision").hidden = false;
      $("#reject").focus();
    };
  }
  bindManageForm(o, $("#decision"), "Verified");
  bindManageForm(o, $("#rejection"), "Rejected");
  bindManageForm(o, $("#collect"), "Collected");
}

function manage(o) {
  const statusOptions =
    o.paymentMethod === "UPI" && !actual(o)
      ? ["Pending", "Cancelled"]
      : o.status === "Delivered"
        ? ["Delivered", "Refunded"]
        : statuses;
  modal(
    "Manage order",
    `<div class="stack" data-managing="${esc(o.id)}"><strong>Order ${esc(o.id)}</strong>
    <p>${esc(o.userEmail)}<br>${esc(fields.map((k) => o.shippingAddress?.[k]).join(", "))}</p>
    <p>Billing · ${esc(typeof o.billingAddress === "string" ? o.billingAddress : fields.map((k) => o.billingAddress?.[k]).join(", "))}</p>
    ${(o.items || []).map((x) => `<div>${esc(x.title)} · ${esc(x.variant)} × ${Number(x.qty)}</div>`).join("")}
    <div><strong>${money(o.totalAmount)} · ${esc(o.shippingMethod)} · ${esc(o.paymentMethod)} · ${esc(paymentStatus(o))}</strong>
    <br><button class="under" id="open-payment">${needsReview(o) ? "Review payment" : canCollect(o) ? "Record COD collection" : "View payment"}</button></div>
    ${
      isClosed(o)
        ? ""
        : `<form id="shipment" class="stack">${select("status", "Order status", statusOptions, o.status)}
      ${input("carrier", "Carrier", o.carrier)}${input("trackingNumber", "Tracking number", o.trackingNumber)}
      ${input("eta", "Estimated delivery", o.eta, "", "date")}${input("invoiceUrl", "Protected invoice URL", o.invoiceUrl, "", "url")}${submit}</form>`
    }
    </div>`,
  );
  $("#open-payment").onclick = () => paymentDetails(o);
  bindManageForm(o, $("#shipment"));
}
function confirmOrderDeletion(order) {
  const uid = s.user?.uid;
  const restock = ["Pending", "Confirmed", "Processing"].includes(order.status);
  modal(
    "Delete order?",
    `<form id="delete-order" class="stack">
      <p>Order <strong>${esc(order.id)}</strong> · ${money(order.totalAmount)}</p>
      <p>This removes the order from customer and admin views. A private audit copy and payment evidence are retained. No refund is issued.</p>
      <p>${restock ? "Reserved stock will be returned to available inventory." : "Stock will not be changed. Restock shipped items only after a physical return."}</p>
      <div class="delete-actions"><button type="button" class="btn outline" data-close autofocus>Cancel</button>
      <button type="submit" class="btn">Delete order</button></div></form>`,
  );
  const form = $("#delete-order");
  form.onsubmit = (event) => {
    event.preventDefault();
    busy(form, async () => {
      if (!uid || s.user?.uid !== uid || s.profile?.role !== "admin") throw Error("Administrator access required.");
      await call("deleteOrder", { id: order.id, status: order.status, paymentStatus: order.paymentStatus });
      if (form.isConnected) close();
      toast("Order deleted. Payment records were retained.");
    });
  };
}
function records(page, data) {
  if (page === "payments") return paymentList(data);
  if (page === "products")
    return table(
      ["Product", "Category", "Price", "Stock", "Actions"],
      data.map((p) => [
        `<div class="product-identity">${pic(p)}<strong>${esc(p.title)}</strong></div>`,
        esc(p.categoryName),
        money(p.price),
        Number(p.stock),
        `<div class="product-actions">${edit(p.id)}${archive(p)}
          <button type="button" class="under" data-delete-product="${esc(p.id)}">Delete</button></div>`,
      ]),
      "product-table",
    );
  if (page === "categories")
    return table(
      ["Category", "Actions"],
      data.map((x) => [pic(x) + esc(x.name), edit(x.id) + " " + archive(x)]),
    );
  if (page === "orders")
    return table(
      ["Order", "Customer", "Total", "Status", "Actions"],
      data.map((o) => [
        `<div class="order-id-actions"><span>${esc(o.id)}</span>
          ${deleteOrderButton(o.id)}</div><small>${time(o.createdAt)}</small>`,
        esc(o.userEmail),
        money(o.totalAmount),
        esc(o.status) + "<small>" + esc(o.paymentMethod) + " · " + esc(paymentStatus(o)) + "</small>",
        edit(o.id, "Manage") + " " + archive(o),
      ]),
    );
  if (page === "customers")
    return table(
      ["Name", "Email", "Role", "Actions"],
      data.map((x) => [esc(x.name), esc(x.email), esc(x.role), x.role === "customer" ? archive(x) : ""]),
    );
  if (page === "coupons")
    return table(
      ["Code", "Discount", "Expires", "Active", "Actions"],
      data.map((x) => [
        esc(x.code),
        Number(x.discountPercent) + "%",
        esc(x.expires),
        x.active ? "Yes" : "No",
        edit(x.id),
      ]),
    );
  return table(
    ["Product", "Rating", "Comment", "Moderation"],
    data.map((x) => [
      esc(product(x.productId)?.title || x.productId),
      Number(x.rating),
      esc(x.comment),
      edit(x.id, x.approved ? "Unpublish" : "Publish"),
    ]),
  );
}
function watchOrders(target, draw) {
  target.innerHTML = '<p role="status">Loading orders…</p>';
  watchPage(
    onSnapshot(
      collection(db, "orders"),
      (snapshot) => {
        if (!target.isConnected) return;
        const active = $("#overlay [data-managing]");
        if (
          active &&
          !$("[data-busy]", active) &&
          snapshot.docChanges?.().some((change) => change.doc.id === active.dataset.managing)
        ) {
          close();
          toast("This order changed. Open it again to see the latest details.");
        }
        draw(rows(snapshot).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)));
      },
      () => {
        if (!target.isConnected) return;
        if ($("#overlay [data-managing]")) close();
        target.innerHTML =
          '<p role="alert">Order updates are unavailable. <button class="under" data-reload>Reload</button></p>';
        $$(".admin input, .admin select, #bulk").forEach((el) => (el.disabled = true));
      },
    ),
  );
}
function watchNewsletter() {
  const target = $("#letter-records"), search = $("#letter-search");
  let entries = [], page = 0;
  const perPage = 25;
  function draw() {
    const q = search.value.trim().toLowerCase();
    const filtered = entries.filter((x) => String(x.email || "").toLowerCase().includes(q));
    const pages = Math.max(1, Math.ceil(filtered.length / perPage));
    page = Math.min(page, pages - 1);
    const date = (t) => t?.seconds
      ? new Date(t.seconds * 1000).toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short",
        }) + " IST"
      : "—";
    target.innerHTML = `<p role="status">${filtered.length} subscriber${filtered.length === 1 ? "" : "s"}</p>` +
      table(["Email address", "Subscribed"], filtered.slice(page * perPage, (page + 1) * perPage)
        .map((x) => [esc(x.email), esc(date(x.createdAt))])) +
      (pages > 1 ? `<div class="pager row"><button class="under" data-letter-page="-1" ${page === 0 ? "disabled" : ""}>Previous</button>
        <span>${page + 1} / ${pages}</span><button class="under" data-letter-page="1" ${page === pages - 1 ? "disabled" : ""}>Next</button></div>` : "");
  }
  search.oninput = () => { page = 0; draw(); };
  target.onclick = (event) => {
    const step = event.target.closest("[data-letter-page]");
    if (step) { page += Number(step.dataset.letterPage); draw(); }
  };
  watchPage(onSnapshot(collection(db, "subscribers"), (snapshot) => {
    if (!target.isConnected) return;
    entries = rows(snapshot).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    draw();
  }, () => {
    if (target.isConnected) target.innerHTML = '<p role="alert">Subscriber list unavailable. <button class="under" data-reload>Reload</button></p>';
  }));
}
export async function admin(route) {
  if (s.profile?.role !== "admin") throw Error("Access restricted.");
  const page = route.split("/")[2] || "overview";
  if (!Object.hasOwn(pages, page)) return { html: empty("Page unavailable") };
  const group = page === "customers" ? "users" : page === "payments" ? "orders" : page,
    form = ["settings", "content"].includes(page);
  let body,
    data = [],
    bind;
  if (page === "overview") {
    const users = await fetchAll("users");
    body = '<div id="overview" class="stack"></div>';
    bind = () =>
      watchOrders($("#overview"), (orders) => {
        $("#overview").innerHTML = overview(orders, users);
        $("#report").onclick = () => report(orders);
        $("#overview").onclick = (event) => {
          const id = event.target.closest("[data-delete-order]")?.dataset.deleteOrder;
          const order = orders.find((item) => item.id === id);
          if (order) confirmOrderDeletion(order);
        };
      });
  } else if (page === "campaigns") {
    body = campaignPage();
    bind = bindCampaigns;
  } else if (page === "newsletter") {
    body = `<p>View email addresses subscribed to VELORA Letters.</p>
      ${link("/admin/campaigns", "Write and send offer emails →", "under")}
      ${link("/admin/campaigns?connect=gmail", "Connect Gmail →", "under")}
      ${input("letterSearch", "Search email", "", 'id="letter-search" placeholder="Search subscribers"', "search")}
      <div id="letter-records" aria-live="polite"><p role="status">Loading subscribers…</p></div>`;
    bind = watchNewsletter;
  } else if (page === "reset") {
    body = `<p>Reset the storefront catalog and homepage. Orders and customers will be kept.</p>
      <button type="button" class="btn" id="reset-website-open">Reset website</button>`;
    bind = () => { $("#reset-website-open").onclick = resetWebsite; };
  } else if (form) {
    body = settings(page === "content");
    bind = () => bindSettings(page === "content");
  } else {
    if (group !== "orders") data = s["all" + group] || (await fetchAll(group));
    const create = ["products", "categories", "coupons"].includes(page),
      archiveable = !["reviews", "coupons"].includes(page);
    const filter =
      page === "orders"
        ? statuses
        : page === "payments"
          ? paymentFilters
          : page === "customers"
            ? ["admin", "customer"]
            : [];
    body = `<div class="row">${input("search", "Find", new URLSearchParams(location.search).get("q"), 'id="find"')}
      ${filter.length ? select("filter", "Filter", ["All", ...filter], "All", 'id="filter"') : ""}
      ${archiveable ? check("archive", "Archived", false) : ""}${create ? '<button class="btn" id="create">Add new</button>' : ""}
      ${["orders", "customers"].includes(page) ? '<button class="under" id="bulk">Archive filtered</button>' : ""}</div><div id="records"></div>`;
    bind = () => {
      let filtered = [];
      function draw() {
        const q = $("#find").value.toLowerCase(),
          filter = $("#filter")?.value;
        filtered = data.filter(
          (x) =>
            !!x.archived === !!$('[name="archive"]')?.checked &&
            (!filter ||
              filter === "All" ||
              (page === "payments" ? paymentStatus(x) === filter : [x.status, x.role].includes(filter))) &&
            [
              x.id,
              x.userEmail,
              x.name,
              x.title,
              x.categoryName,
              x.email,
              x.code,
              x.comment,
              x.shippingAddress?.fullName,
              x.shippingAddress?.phone,
              x.utrNumber,
              x.paymentMethod,
            ]
              .join(" ")
              .toLowerCase()
              .includes(q),
        );
        $("#records").innerHTML = `<p role="status">${filtered.length} records</p>` + records(page, filtered);
      }
      $$("#find,#filter,[name=archive]").forEach((el) => (el.oninput = draw));
      if (page === "products") {
        // Reuse the storefront subscription, retaining the active search and archive filter.
        const sync = () => {
          data = s.allproducts;
          draw();
        };
        window.addEventListener("productschange", sync);
        watchPage(() => window.removeEventListener("productschange", sync));
      }
      if (create) $("#create").onclick = () => editor(group);
      if ($("#bulk"))
        $("#bulk").onclick = async () => {
          const target = filtered.filter((x) => !x.archived && x.role !== "admin");
          if (!target.length) return toast("No active records selected.");
          if (!confirm("Archive " + target.length + " records? You can restore these later.")) return;
          for (let i = 0; i < target.length; i += 400) {
            const batch = writeBatch(db);
            target.slice(i, i + 400).forEach((x) => batch.update(doc(db, group, x.id), { archived: true }));
            await batch.commit();
          }
          refresh();
        };
      $("#records").onclick = async (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        const x = data.find((r) => r.id === (b.dataset.editProd || b.dataset.archive || b.dataset.deleteProduct || b.dataset.deleteOrder));
        if (!x) return;
        if (page === "orders" && b.dataset.deleteOrder) return confirmOrderDeletion(x);
        if (page === "products" && b.dataset.deleteProduct) {
          return confirmProductDeletion(x, () => {
            if (!b.isConnected) return;
            data = data.filter((row) => row.id !== x.id);
            draw();
          });
        }
        if (b.dataset.archive) {
          if (page === "categories" && !x.archived && s.products.some((p) => p.categorySlug === x.slug))
            return toast("Move products to another category first.");
          await updateDoc(doc(db, group, x.id), { archived: !x.archived });
          refresh();
        } else if (create) editor(group, x);
        else if (page === "payments") paymentDetails(x);
        else if (page === "orders") manage(x);
        else if (page === "reviews") {
          await updateDoc(doc(db, group, x.id), { approved: !x.approved });
          refresh();
        }
      };
      if (group === "orders")
        watchOrders($("#records"), (orders) => {
          data =
            page === "payments"
              ? orders.sort(
                  (a, b) =>
                    Number(needsReview(b)) - Number(needsReview(a)) ||
                    (b.paymentSubmittedAt?.seconds || b.createdAt?.seconds || 0) -
                      (a.paymentSubmittedAt?.seconds || a.createdAt?.seconds || 0),
                )
              : orders;
          draw();
        });
      else draw();
    };
  }
  return {
    html: `<section class="wrap block admin"><nav class="admin-sidebar" aria-label="Management">${Object.entries(
      pages,
    )
      .map(([k, t]) =>
        link(
          k === "overview" ? "/admin" : "/admin/" + k,
          t,
          "admin-nav-link " + (k === page ? "active" : ""),
        ),
      )
      .join("")}</nav>
    <div class="stack"><span class="kicker">Velora / Studio</span><h1>${pages[page]}</h1>${body}</div></section>`,
    bind,
  };
}
