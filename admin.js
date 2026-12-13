import {
  s,
  $,
  $$,
  esc,
  img,
  pic,
  secure,
  link,
  modal,
  close,
  toast,
  refresh,
  input,
  select,
  formData,
  busy,
  compressImageFile,
  rows,
  product,
  time,
  money,
  empty,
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
  uploadCatalog,
  runTransaction,
} from "./firebase.js";
import { fields, stages } from "./commerce.js";

const pages = {
  overview: "Overview",
  products: "Products",
  categories: "Categories",
  orders: "Orders",
  customers: "Customers",
  coupons: "Coupons",
  reviews: "Reviews",
  content: "Homepage",
  settings: "Store settings",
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
const area = (k, label, v) => `<label>${esc(label)}<textarea name="${k}" rows="4">${esc(v)}</textarea></label>`;
const submit = '<button class="btn" type="submit">Save changes</button>';
const edit = (id, label = "Edit") => `<button class="under" data-edit-prod="${esc(id)}">${label}</button>`;
const archive = (x) =>
  `<button class="under" data-archive="${esc(x.id)}">${x.archived ? "Restore" : "Archive"}</button>`;
const fetchAll = async (group) =>
  rows(await getDocs(collection(db, group))).sort(
    (a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0),
  );
const table = (heads, data) =>
  `<div class="table-wrap"><table><thead><tr>${heads.map((x) => `<th>${esc(x)}</th>`).join("")}</tr></thead><tbody>${data.map((r) => `<tr>${r.map((x) => `<td>${x}</td>`).join("")}</tr>`).join("")}</tbody></table>${!data.length ? "<p>No records in this view.</p>" : ""}</div>`;
const actual = (o) =>
  !["Cancelled", "Refunded"].includes(o.status) &&
  (o.paymentStatus === "Verified" ||
    o.paymentStatus === "Paid" ||
    (o.status === "Delivered" && o.paymentMethod === "COD"));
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
    <small>Revenue includes verified payments and delivered COD orders, excluding cancellations and refunds.</small>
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
          link("/admin/orders?q=" + encodeURIComponent(o.id), o.id, "under"),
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
    <h2>Payments & delivery</h2><div class="fields">${input("upiId", "Public UPI ID", st.upiId, 'pattern="[a-zA-Z0-9._\\-]+@[a-zA-Z0-9.\\-]+"')}
    ${check("codEnabled", "Cash on delivery", st.codEnabled !== false)}${number("shippingCharge", "Standard delivery (₹)", st.shippingCharge ?? 99)}
    ${input("expressCharge", "Express fee (blank to disable)", st.expressCharge, "min=0", "number")}
    ${number("freeShippingThreshold", "Free standard delivery from (₹)", st.freeShippingThreshold ?? 0)}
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
        if (!d.codEnabled && !d.upiId) throw Error("Enable a payment method.");
        for (const k of ["shippingCharge", "freeShippingThreshold", "gstPercent", "expressCharge"])
          d[k] = d[k] === "" ? null : Number(d[k]);
      }
      await setDoc(doc(db, "settings", "store"), d, { merge: true });
      toast("Settings saved.");
    });
  };
}
async function upload(file) {
  if (!file.type.startsWith("image/") || file.size > 12000000) throw Error("Choose an image under 12 MB.");
  return uploadCatalog(await compressImageFile(file, 1400, 0.82));
}
function editor(type, x = {}) {
  const isProduct = type === "products",
    isCat = type === "categories";
  const old = x.images || (x.image ? [x.image] : []);
  const media = `<div class="row">${old.map((u, i) => `<label class="inline"><img width="70" src="${img(u)}" alt="Image ${i + 1}">${check("keep" + i, "Keep", true)}</label>`).join("")}</div>
    ${area("urls", "Add HTTPS image URLs, one per line", "")}${input("files", "Upload images", "", 'multiple accept="image/*"', "file")}`;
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
        if (urls.some((u) => !secure(u))) throw Error("Only HTTPS image links are allowed.");
        const images = [...old.filter((_, i) => d["keep" + i]), ...urls];
        for (const file of form.elements.files.files) images.push(await upload(file));
        if (images.join("").length > 820000) throw Error("Use fewer images or enable Firebase Storage.");
        if (isProduct) {
          if (!d.categorySlug) throw Error("Add a category first.");
          data = {
            images,
            title: d.title.trim(),
            categorySlug: d.categorySlug,
            categoryName: s.categories.find((c) => c.slug === d.categorySlug)?.name || d.categorySlug,
            brand: d.brand.trim(),
            description: d.description,
            specifications: d.specifications,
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
function manage(o) {
  const checkPayment = o.paymentMethod === "UPI" && o.paymentStatus === "Pending Verification";
  modal(
    "Order " + o.id,
    `<div class="stack"><p>${esc(o.userEmail)}<br>${esc(fields.map((k) => o.shippingAddress?.[k]).join(", "))}</p>
    <p>Billing · ${esc(typeof o.billingAddress === "string" ? o.billingAddress : fields.map((k) => o.billingAddress?.[k]).join(", "))}</p>
    ${o.items.map((x) => `<div>${esc(x.title)} · ${esc(x.variant)} × ${Number(x.qty)}</div>`).join("")}
    <strong>${money(o.totalAmount)} · ${esc(o.shippingMethod)} · ${esc(o.paymentStatus || o.paymentMethod)}</strong>
    ${o.utrNumber ? `<p>UPI reference · ${esc(o.utrNumber)}</p>` : ""}
    ${o.paymentScreenshot ? `<img src="${img(o.paymentScreenshot)}" alt="Payment proof">` : ""}
    ${
      checkPayment
        ? `<form id="decision" class="stack">${select("decision", "Check the bank statement first", ["Verified", "Rejected"])}
    <label class="inline"><input type="checkbox" required>I checked the reference, amount and bank credit.</label><button type="submit" class="btn">Record decision</button></form>`
        : ""
    }
    ${
      ["Cancelled", "Refunded"].includes(o.status)
        ? ""
        : `<form id="shipment" class="stack">${select("status", "Order status", statuses, o.status)}
      ${input("carrier", "Carrier", o.carrier)}${input("trackingNumber", "Tracking number", o.trackingNumber)}
      ${input("eta", "Estimated delivery", o.eta, "", "date")}${input("invoiceUrl", "Protected invoice URL", o.invoiceUrl, "", "url")}${submit}</form>`
    }</div>`,
  );
  $$("#shipment,#decision").forEach(
    (f) =>
      (f.onsubmit = (e) => {
        e.preventDefault();
        busy(f, async (d) => {
          if (
            ["Cancelled", "Refunded"].includes(d.status) &&
            !confirm("Confirm closure? Refunds must be handled with the payment provider.")
          )
            return;
          await call("manage", { id: o.id, ...d });
          close();
          refresh();
          toast("Order updated.");
        });
      }),
  );
}
function records(page, data) {
  if (page === "products")
    return table(
      ["Product", "Category", "Price", "Stock", "Actions"],
      data.map((p) => [
        pic(p) + esc(p.title),
        esc(p.categoryName),
        money(p.price),
        Number(p.stock),
        edit(p.id) + " " + archive(p),
      ]),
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
        esc(o.id) + "<small>" + time(o.createdAt) + "</small>",
        esc(o.userEmail),
        money(o.totalAmount),
        esc(o.status) + "<small>" + esc(o.paymentStatus) + "</small>",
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
export async function admin(route) {
  if (s.profile?.role !== "admin") throw Error("Access restricted.");
  const page = route.split("/")[2] || "overview";
  if (!Object.hasOwn(pages, page)) return { html: empty("Page unavailable") };
  const group = page === "customers" ? "users" : page,
    form = ["settings", "content"].includes(page);
  let body,
    data = [],
    bind;
  if (page === "overview") {
    const [orders, users] = await Promise.all([fetchAll("orders"), fetchAll("users")]);
    body = overview(orders, users);
    bind = () => ($("#report").onclick = () => report(orders));
  } else if (form) {
    body = settings(page === "content");
    bind = () => bindSettings(page === "content");
  } else {
    data = s["all" + group] || (await fetchAll(group));
    const create = ["products", "categories", "coupons"].includes(page),
      archiveable = !["reviews", "coupons"].includes(page);
    const filter = page === "orders" ? statuses : page === "customers" ? ["admin", "customer"] : [];
    body = `<div class="row">${input("search", "Find", new URLSearchParams(location.search).get("q"), 'id="find"')}
      ${filter.length ? select("filter", "Filter", ["All", ...filter], "All", 'id="filter"') : ""}
      ${archiveable ? check("archive", "Archived", false) : ""}${create ? '<button class="btn" id="create">Add new</button>' : ""}
      ${["orders", "customers"].includes(page) ? '<button class="under" id="bulk">Archive filtered</button>' : ""}</div><div id="records"></div>`;
    bind = () => {
      let filtered;
      function draw() {
        const q = $("#find").value.toLowerCase(),
          filter = $("#filter")?.value;
        filtered = data.filter(
          (x) =>
            !!x.archived === !!$('[name="archive"]')?.checked &&
            (!filter || filter === "All" || [x.status, x.role].includes(filter)) &&
            [x.id, x.userEmail, x.name, x.title, x.categoryName, x.email, x.code, x.comment]
              .join(" ")
              .toLowerCase()
              .includes(q),
        );
        $("#records").innerHTML = `<p>${filtered.length} records</p>` + records(page, filtered);
      }
      $$("#find,#filter,[name=archive]").forEach((el) => (el.oninput = draw));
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
        const x = data.find((r) => r.id === (b.dataset.editProd || b.dataset.archive));
        if (b.dataset.archive) {
          if (page === "categories" && !x.archived && s.products.some((p) => p.categorySlug === x.slug))
            return toast("Move products to another category first.");
          await updateDoc(doc(db, group, x.id), { archived: !x.archived });
          refresh();
        } else if (create) editor(group, x);
        else if (page === "orders") manage(x);
        else if (page === "reviews") {
          await updateDoc(doc(db, group, x.id), { approved: !x.approved });
          refresh();
        }
      };
      draw();
    };
  }
  return {
    html: `<section class="wrap block admin"><nav class="admin-sidebar" aria-label="Management">${Object.entries(
      pages,
    )
      .map(([k, t]) =>
        link(k === "overview" ? "/admin" : "/admin/" + k, t, "admin-nav-link " + (k === page ? "active" : "")),
      )
      .join("")}</nav>
    <div class="stack"><span class="kicker">Velora / Studio</span><h1>${pages[page]}</h1>${body}</div></section>`,
    bind,
  };
}
