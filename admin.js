import { backupPage } from "./studio-backup.js";
import {
  s,
  $,
  $$,
  esc,
  icon,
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
  collection,
  getDocs,
  call,
  onSnapshot,
  receiptUrl,
  uploadCatalog,
} from "./firebase.js";
import { can, isStaff } from "./admin-permissions.js";
import { dashboardView, staffView, bindStaff, auditView, customerDetails, customerAccess } from "./studio-extra.js";
import { fields, stages, defaultStoreId, productStore } from "./commerce.js";
import { campaignPage, bindCampaigns } from "./newsletter-admin.js";
import { securityPage } from "./studio-auth.js";
import { showInvoice, issueInvoice } from "./studio-invoice.js";
import { cmsPage, mediaPage } from "./studio-cms.js";
import { financePage } from "./studio-finance.js";
import { returnsPage, orderNotes } from "./studio-returns.js";
import { exportProducts, importProducts } from "./studio-bulk.js";
import { downloadCsv } from "./studio-csv.js";
import { variantFields, bindVariants, readVariants } from "./studio-product.js";
import { canAction } from "./admin-permissions.js";
import { analyticsPage, inventoryPage, rolesPage, notificationsPage, bindGlobalSearch } from "./studio-premium.js";
import { storePath, studioRoute } from "./studio-routes.js";
import { rulesPage } from "./studio-rules.js";
import "./admin.css";

const pages = {
  overview: "Overview",
  products: "Products",
  stores: "Store Names",
  "firebase-rules": "Firebase Rules",
  categories: "Categories",
  collections: "Collections",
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
  admins: "Admin accounts",
  audit: "Audit log",
  super: "Super Admin Overview",
  backup: "Database Backup & Export", security: "Security", cms: "Website Editor", media: "Media Library", finance: "Transactions", reports: "Reports", returns: "Returns & Refunds", analytics: "Analytics", inventory: "Inventory", notifications: "Notifications", roles: "Roles & Permissions",
};
const pagePermission = { overview:"dashboard", products:"products", categories:"categories", collections:"collections", orders:"orders",
  payments:"payments", customers:"customers", newsletter:"newsletter", campaigns:"campaigns", coupons:"coupons",
  reviews:"reviews", content:"content", settings:"settings", reset:"content",
  cms:"content",media:"media",finance:"finance",reports:"reports",returns:"returns",analytics:"dashboard",inventory:"inventory",notifications:"notifications" };
const superAdmin = () => s.profile?.role === "super_admin" && isStaff(s.profile);
const allowedPage = page => ["admins","audit","roles","security","backup","stores","firebase-rules"].includes(page) ? superAdmin()
  : can(s.profile,pagePermission[page]) && (page !== "reports" || can(s.profile,"finance")) && (page !== "reset" || (can(s.profile,"products") && can(s.profile,"categories") && can(s.profile,"collections")));
const write = (group, operation, id, data, extra = {}) => call("adminWrite", {group,operation,id,data,...extra});
const statuses = ["Pending", ...stages, "Cancelled", "Refunded"];
const tags = {
  featured: "Featured",
  bestSeller: "Best seller",
  trending: "Trending",
  limited: "Limited edition",
  curated: "Recommended",
  newArrival: "New arrival",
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
  `<div class="table-wrap"><table class="${cls}"><thead><tr>${heads.map((x) => `<th scope="col">${esc(x)}</th>`).join("")}</tr></thead><tbody>${data.map((r) => `<tr>${r.map((x,i) => `<td data-label="${esc(heads[i])}">${x}</td>`).join("")}</tr>`).join("")}</tbody></table>${!data.length ? "<p>No records in this view.</p>" : ""}</div>`;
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
    ...Object.fromEntries(Object.entries(tags).filter(([k])=>k !== "newArrival")),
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
    <h2>Hero slides</h2><p>Leave slides blank to use the default hero.</p>
    ${Array.from({length:Math.max(3,Math.min(8,st.heroSlides?.length || 0))},(_,i)=>{
      const slide = st.heroSlides?.[i] || {};
      return `<details><summary>Slide ${i+1}</summary><div class="stack">
        ${input("slideTitle"+i,"Headline",slide.title,"maxlength=150")}
        ${input("slideSubtitle"+i,"Supporting text",slide.subtitle,"maxlength=300")}
        ${input("slideImage"+i,"HTTPS image URL",slide.image,"","url")}</div></details>`;
    }).join("")}
    <h2>Search metadata</h2>
    ${input("seoTitle","Homepage SEO title",st.seoTitle,"maxlength=150")}
    ${area("seoDescription","Homepage SEO description",st.seoDescription)}
    ${area("story", "Brand story", st.story)}<h2>Visible sections</h2><div class="fields">${Object.entries(
      sections,
    )
      .map(([k, t]) => check("section-" + k, t, !st.hiddenSections?.includes(k)))
      .join("")}</div>`
      : `
    <h2>Business details</h2><div class="fields">${input("storeName","Store name",st.storeName || "VELORA")}
    ${input("gstin","GSTIN",st.gstin,'maxlength="15"')}
    ${input("businessState","Registered state or territory",st.businessState)}
    ${area("businessAddress","Registered business address",st.businessAddress)}
    ${check("maintenanceMode","Pause storefront checkout",!!st.maintenanceMode)}</div>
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
        d.heroSlides = [];
        for (let i=0;i<8;i++) {
          const slide = {title:d["slideTitle"+i] || "",subtitle:d["slideSubtitle"+i] || "",image:d["slideImage"+i] || ""};
          if (slide.title || slide.subtitle || slide.image) d.heroSlides.push(slide);
          for (const k of ["slideTitle","slideSubtitle","slideImage"]) delete d[k+i];
        }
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
        d.maintenanceMode=!!d.maintenanceMode;
        if(d.maintenanceMode && !s.store.maintenanceMode && !confirm("Pause checkout for customers?")) return;
        d.merchantName = d.merchantName.trim();
        if (d.upiId && !d.merchantName) throw Error("Enter the merchant name registered with UPI.");
        if (!d.codEnabled && !d.upiId) throw Error("Enable a payment method.");
        for (const k of ["shippingCharge", "freeShippingThreshold", "gstPercent", "expressCharge"])
          d[k] = d[k] === "" ? null : Number(d[k]);
      }
      await write("settings", "update", "store", d, {section: content ? "content" : "settings"});
      toast("Settings saved.");
    });
  };
}

// Reset only the storefront catalog and homepage. Order, customer, payment and
// delivery records remain untouched. Archived listings can be restored in Studio.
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
      const authorized = () => uid && s.user?.uid === uid && allowedPage("reset");
      if (!authorized()) throw Error("Administrator access required.");
      const cancel = $("[data-close]", form), dismiss = $(".dialog-head [data-close]", dialog);
      cancel.disabled = true;
      if (dismiss) dismiss.disabled = true;
      dialog.oncancel = (e) => e.preventDefault();
      try {
        await call("adminReset", {confirm:true});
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
async function editor(type, x = {}, draft = null, selectedStore = defaultStoreId) {
  let stores = [];
  if (type === "products" && superAdmin()) {
    try { stores = await call("adminListStores"); }
    catch (e) { toast(e.message); return; }
  }
  if (type === "products" && x.id && !draft && !Object.hasOwn(x,"costPrice")) {
    try { x={...x,...await call("adminProductCost",{id:x.id})}; }
    catch(e) { toast(e.message); return; }
  }
  const isProduct = type === "products",
    isCat = type === "categories", isCollection = type === "collections";
  const old = x.images || (x.image ? [x.image] : []);
  const media = `<div class="row">${old.map((u, i) => `<label class="inline"><img width="70" src="${img(u)}" alt="Image ${i + 1}">${check("keep" + i, "Keep", true)}</label>`).join("")}</div>
    ${area("urls", "Add direct HTTPS image URLs, one per line", "")}${input("files", "Upload images", "", 'multiple accept="image/*"', "file")}`;
  modal(
    pages[type],
    `<form id="prod-form" class="stack">${
      isProduct
        ? `
    ${input("title", "Title", x.title, "required maxlength=150")}<div class="fields">
    ${superAdmin() ? select("storeId", "Store Name", stores.map(t=>[t.id,t.name]), x.storeId || (x.id ? defaultStoreId : selectedStore), "required") : ""}
    ${input("brand", "Brand", x.brand)}
    ${select(
      "categorySlug",
      "Category",
      s.categories.map((c) => [c.slug, c.name]),
      x.categorySlug,
      "required",
    )}
    ${number("price", "MRP / list price (₹)", x.price, 10000000, 1)}${number("discountPercent", "Discount (%)", x.discountPercent, 99)}
    ${input("sellingPreview","Selling price (₹)", "", "readonly", "number")}
    ${input("costPrice","Private unit cost (₹)",x.costPrice ?? "",'min="0" step="0.01"',"number")}
    ${input("sku","SKU",x.sku,'maxlength="100"')}${input("barcode","Barcode",x.barcode,'maxlength="100"')}
    ${input("hsn","HSN code",x.hsn,'maxlength="20"')}${input("gstPercent","GST % (blank uses store rate)",x.gstPercent ?? "",'min="0" max="100" step="0.01"',"number")}
    ${number("lowStockThreshold","Low-stock threshold",x.lowStockThreshold ?? 5)}
    ${number("stock", "Stock", x.stock)}${["variants", "sizes", "colors"].map((k) => input(k, k + " (comma separated)", escList(x[k]))).join("")}</div>
    ${variantFields(x)}
    ${input("seoTitle","SEO title",x.seoTitle,'maxlength="150"')}${area("seoDescription","SEO description",x.seoDescription)}
    ${area("description", "Description", x.description)}${area("specifications", "Specifications", x.specifications)}
    ${area("care", "Material & care", x.care)}${area("sizeGuide", "Size guide", x.sizeGuide)}
    ${input("videoUrl", "Product video HTTPS URL (optional)", x.videoUrl, "", "url")}
    <div class="fields">${Object.entries(tags)
      .map(([k, t]) => check(k, t, k === "newArrival" ? (x[k] ?? (!x.id || Date.now() - (x.createdAt?.seconds || 0)*1000 < 30*86400000)) : x[k]))
      .join("")}</div>${media}`
        : isCollection
          ? `${input("name","Collection name",x.name,"required maxlength=150")}
          ${area("description","Description",x.description)}
          ${input("image","Cover image URL",x.image)}
          <fieldset><legend>Products</legend><div class="fields">${s.products.map(p=>check("item-"+p.id,p.title,x.productIds?.includes(p.id))).join("")}</div></fieldset>`
        : isCat
          ? input("name", "Name", x.name, "required") + media
          : input("code", "Code", x.code, "required maxlength=40") +
            number("discountPercent", "Percentage", x.discountPercent ?? 10, 100, 1) +
            number("minimum", "Minimum spend", x.minimum) +
            select("type","Discount type",[["percentage","Percentage"],["fixed","Fixed amount"],["freeShipping","Free shipping"]],x.type || "percentage") +
            input("amount","Fixed amount (₹)",x.amount ?? 0,'min="0" step="0.01"',"number") +
            number("usageLimit","Usage limit (0 means unlimited)",x.usageLimit || 0) +
            check("firstOrderOnly","First order only",x.firstOrderOnly) +
            input("productIds","Eligible product IDs, comma separated",escList(x.productIds)) +
            input("categorySlugs","Eligible category slugs, comma separated",escList(x.categorySlugs)) +
            input("expires", "Expiry (India)", x.expires, "", "date") +
            check("active", "Active", x.active ?? true)
    }${isProduct ? '<button type="submit" class="btn outline" data-draft>Save draft</button>' : ''}${submit}</form>`,
  );
  const form = $("#prod-form");
  if (isProduct) bindVariants(form);
  form.onsubmit = (e) => {
    e.preventDefault();
    const saveDraft=!!e.submitter?.hasAttribute("data-draft");
    busy(form, async (d) => {
      let data = {};
      if (isCollection) {
        data = {name:d.name.trim(),slug:x.slug || slug(d.name)+"-"+crypto.randomUUID().slice(0,6),
          description:d.description,image:d.image.trim(),productIds:s.products.filter(p=>d["item-"+p.id]).map(p=>p.id)};
      } else if (isCat || isProduct) {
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
          if (superAdmin()) data.storeId=d.storeId;
          data.slug = x.slug || slug(data.title) + "-" + crypto.randomUUID().slice(0, 6);
          for (const k of ["price", "discountPercent", "stock"]) data[k] = Number(d[k]);
          for (const k of ["variants", "sizes", "colors"]) data[k] = list(d[k]);
          for (const k of ["sku","barcode","hsn","seoTitle","seoDescription"]) data[k]=d[k].trim();
          data.gstPercent=d.gstPercent==="" ? null : Number(d.gstPercent); data.lowStockThreshold=Number(d.lowStockThreshold);
          data.costPrice=d.costPrice==="" ? null : Number(d.costPrice);
          data.stockVariants=readVariants(form,data);
          if (data.stockVariants.length) data.stock=data.stockVariants.reduce((n,v)=>n+v.stock,0);
          for (const k in tags) data[k] = !!d[k];
        } else {
          if (images.length > 1) throw Error("Use one image for a category.");
          data = { image: images[0] || "", name: d.name.trim(), slug: x.slug || slug(d.name) };
          if (s.allcategories.some((c) => c.id !== x.id && c.slug === data.slug))
            throw Error("This category already exists.");
        }
      } else {
        data = {
          code: d.code.trim().toUpperCase(),active:!!d.active,type:d.type,amount:Number(d.amount),
          firstOrderOnly:!!d.firstOrderOnly,usageLimit:Number(d.usageLimit),
          productIds:list(d.productIds),categorySlugs:list(d.categorySlugs),expires:d.expires,
          discountPercent:Number(d.discountPercent),minimum:Number(d.minimum),
        };
        if (!/^[\w-]{1,40}$/.test(data.code)) throw Error("Use letters, numbers, hyphens or underscores.");
        if ((await fetchAll(type)).some((c) => c.id !== x.id && c.code === data.code))
          throw Error("This coupon exists.");
      }
      if (isProduct && saveDraft) {
        if (!confirm("Save this product as a private draft?")) return;
        await call("adminDraftSave",{id:draft?.id,productId:x.id,data,expectedStock:draft ? draft.expectedStock : x.stock,confirm:true});
      } else if (isProduct && draft) {
        if (!confirm("Publish these changes to the storefront?")) return;
        const saved=await call("adminDraftSave",{id:draft.id,productId:x.id,data,expectedStock:draft ? draft.expectedStock : x.stock,confirm:true});
        await call("adminDraftPublish",{id:saved.id,confirm:true});
      } else await write(type, x.id ? "update" : "create", x.id, data,
        x.id && isProduct ? {expected:{stock:x.stock}} : {});
      close();
      refresh();
      toast("Saved.");
    });
  };
}
function storeEditor(store = {}) {
  modal(store.id ? "Edit store name" : "Create store", `<form id="store-form" class="stack">
    ${input("name", "Store Name", store.name, 'required minlength="2" maxlength="100"')}
    ${submit}</form>`);
  const form = $("#store-form");
  form.onsubmit = event => {
    event.preventDefault();
    busy(form, async d => {
      await call("adminStoreWrite", {id:store.id, name:d.name.trim()});
      close(); toast("Store saved."); refresh();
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
      if (!uid || s.user?.uid !== uid || !can(s.profile,"products")) throw Error("Administrator access required.");
      const submit = $('button[type="submit"]', form);
      const dismiss = $$("#overlay [data-close]");
      dismiss.forEach((button) => (button.disabled = true));
      submit.textContent = "Deleting…";
      let result;
      try {
        // Never remove a listing that changed while the confirmation was open.
        const expected = Object.fromEntries(["title","price","stock","archived","slug"]
          .filter(k => p[k] !== undefined).map(k => [k,p[k]]));
        await write("products","delete",p.id,undefined,{confirm:true,expected});
        result = "deleted";
      } catch (error) {
        if (/record changed/i.test(error.message)) {
          if (form.isConnected) close();
          toast("This product changed. Review it before deleting.");
          return;
        }
        throw Error(
          error.code === "permission-denied"
            ? "Only administrators can delete products. Check your access."
            : "Could not confirm deletion. Reload Products and check before retrying.",
        );
      } finally {
        dismiss.forEach((button) => (button.disabled = false));
        submit.textContent = "Delete product";
      }
      if (s.user?.uid !== uid || !can(s.profile,"products")) return;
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
      ${can(s.profile,"orders") ? '<button class="under" id="order-notes">Internal notes</button>' : ""}
    <div class="row"><button class="under" id="view-invoice">View tax invoice</button>
      ${canAction(s.profile,"finance","create") ? '<button class="under" id="issue-invoice">Issue tax invoice</button>' : ""}</div>
    ${o.history?.length ? '<h3>Order timeline</h3>'+o.history.map(h=>'<p>'+esc(h.status)+' · '+esc(time({seconds:Math.floor(h.at/1000)}))+'</p>').join("") : ""}
    <div><strong>${money(o.totalAmount)}</strong> · ${esc(o.paymentMethod)}
        <small>${esc(o.paymentMethod === "UPI" ? submitted(o) : o.status)}</small>
        ${o.utrNumber ? `<small>Ref. ${esc(o.utrNumber)}</small>` : ""}
        ${o.paymentGateway ? `<small>Razorpay · ${esc(o.gatewayPaymentId || o.gatewayOrderId || "Awaiting checkout")}</small>` : ""}
        ${o.paymentException ? '<strong class="payment-due">Check payment after cancellation</strong>' : ""}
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
      let payload = !decision
        ? data
        : decision === "Collected"
          ? { decision }
          : { decision, proofId: o.proofId || "", reason: data.reason?.trim() || "" };
      if (!decision && data.status === "Refunded") {
        const reason = prompt("Enter the refund reason after issuing the refund with your payment provider.");
        if (!reason?.trim()) return;
        if (!confirm("Confirm the external refund has been issued.")) return;
        payload = {...payload,refundConfirmed:true,refundReason:reason.trim()};
      }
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
          ["Transaction reference", o.gatewayPaymentId || o.utrNumber],
          ...(o.paymentGateway ? [["Razorpay order", o.gatewayOrderId]] : [["Submitted", submitted(o)]]),
          ...(o.paymentException ? [["Reconcile after cancellation", o.paymentException]] : []),
        ]
      : []),
    ...(o.receiptEmailStatus ? [["Receipt email", o.receiptEmailStatus]] : []),
    ...(o.rejectionReason ? [["Rejection reason", o.rejectionReason]] : []),
  ];
  modal(
    "Payment details",
    `<div class="payment-detail ${hasImage ? "with-receipt" : ""}" data-managing="${esc(o.id)}">
    ${hasImage ? '<div id="admin-receipt"></div>' : ""}
    <div class="stack">
      <div><h2>${money(o.totalAmount)} · ${esc(o.paymentMethod)}</h2><strong>${esc(paymentStatus(o))}</strong></div>
      <dl>${details.map(([key, value]) => `<div><dt>${esc(key)}</dt><dd>${esc(value || "—")}</dd></div>`).join("")}</dl>
      ${o.paymentMethod === "UPI" && !o.paymentGateway && !hasImage ? "<small>No screenshot submitted.</small>" : ""}
      ${decisionForm(o)}
      ${can(s.profile,"orders") ? '<button class="under" id="open-order">Manage order</button>' : ""}
    </div>
  </div>`,
    hasImage ? "wide" : "",
  );
  if (hasImage) previewReceipt(o, $("#admin-receipt"));
  if ($("#open-order")) $("#open-order").onclick = () => manage(o);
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
  const possible =
    o.paymentMethod === "UPI" && !actual(o)
      ? ["Pending", "Cancelled"]
      : o.status === "Delivered"
        ? ["Delivered", "Refunded"]
        : o.status === "Return Requested" ? [o.status] : o.status === "Returned" ? [o.status,"Refunded"] : statuses;
  const progression = ["Pending",...stages];
  const statusOptions = possible.filter(status => status === o.status ||
    (status === "Refunded" && actual(o) && canAction(s.profile,"payments","edit")) ||
    (status === "Cancelled" && !actual(o) && ["Pending","Confirmed","Processing"].includes(o.status)) ||
    (progression.includes(status) && progression.indexOf(status) === progression.indexOf(o.status)+1));
  if (!statusOptions.includes(o.status)) statusOptions.unshift(o.status);
  modal(
    "Manage order",
    `<div class="stack" data-managing="${esc(o.id)}"><strong>Order ${esc(o.id)}</strong>
    <p>${esc(o.userEmail)}<br>${esc(fields.map((k) => o.shippingAddress?.[k]).join(", "))}</p>
    <p>Billing · ${esc(typeof o.billingAddress === "string" ? o.billingAddress : fields.map((k) => o.billingAddress?.[k]).join(", "))}</p>
    ${(o.items || []).map((x) => `<div>${esc(x.title)} · ${esc(x.variant)} × ${Number(x.qty)}</div>`).join("")}
    ${can(s.profile,"orders") ? '<button class="under" id="order-notes">Internal notes</button>' : ""}
    <div class="row"><button class="under" id="view-invoice">View tax invoice</button>
      ${canAction(s.profile,"finance","create") ? '<button class="under" id="issue-invoice">Issue tax invoice</button>' : ""}</div>
    ${o.history?.length ? '<h3>Order timeline</h3>'+o.history.map(h=>'<p>'+esc(h.status)+' · '+esc(time({seconds:Math.floor(h.at/1000)}))+'</p>').join("") : ""}
    <div><strong>${money(o.totalAmount)} · ${esc(o.shippingMethod)} · ${esc(o.paymentMethod)} · ${esc(paymentStatus(o))}</strong>
    ${can(s.profile,"payments") ? `<br><button class="under" id="open-payment">${needsReview(o) ? "Review payment" : canCollect(o) ? "Record COD collection" : "View payment"}</button>` : ""}</div>
    ${
      isClosed(o) || o.status==="Return Requested" || !canAction(s.profile,"orders","edit")
        ? ""
        : `<form id="shipment" class="stack">${select("status", "Order status", statusOptions, o.status)}
      ${input("carrier", "Carrier", o.carrier)}${input("trackingNumber", "Tracking number", o.trackingNumber)}
      ${input("eta", "Estimated delivery", o.eta, "", "date")}${input("invoiceUrl", "Protected invoice URL", o.invoiceUrl, "", "url")}${submit}</form>`
    }
    </div>`,
  );
  if ($("#open-payment")) $("#open-payment").onclick = () => paymentDetails(o);
  if ($("#view-invoice")) $("#view-invoice").onclick=()=>showInvoice(o.id);
  if ($("#issue-invoice")) $("#issue-invoice").onclick=()=>issueInvoice(o);
  if ($("#order-notes")) $("#order-notes").onclick=()=>orderNotes(o.id,canAction(s.profile,"orders","edit"));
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
      if (!uid || s.user?.uid !== uid || !can(s.profile,"orders")) throw Error("Administrator access required.");
      await call("deleteOrder", { id: order.id, status: order.status, paymentStatus: order.paymentStatus });
      if (form.isConnected) close();
      toast("Order deleted. Payment records were retained.");
    });
  };
}
function records(page, data, stores = []) {
  if (page === "payments") return paymentList(data);
  if (page === "products")
    return table(
      ["Product", "Store Name", "Category", "Price", "Stock", "Actions"],
      data.map((p) => [
        `<div class="product-identity">${pic(p)}<strong>${esc(p.title)}</strong></div>`,
        esc(stores.find(t=>t.id===productStore(p))?.name || productStore(p)),
        esc(p.categoryName),
        money(p.price),
        Number(p.stock),
        `<div class="product-actions">${canAction(s.profile,"products","edit") ? edit(p.id)+archive(p) : ""}
          ${canAction(s.profile,"products","create") && canAction(s.profile,"products","edit") ? `<button type="button" class="under" data-duplicate="${esc(p.id)}">Duplicate</button>` : ""}
          ${canAction(s.profile,"products","delete") ? `<button type="button" class="under" data-delete-product="${esc(p.id)}">Delete</button>` : ""}</div>`,
      ]),
      "product-table",
    );
  if (page === "categories")
    return table(
      ["Category", "Actions"],
      data.map((x) => [pic(x) + esc(x.name), canAction(s.profile,"categories","edit") ? edit(x.id) + " " + archive(x) : "—"]),
    );
  if (page === "collections")
    return table(["Collection","Products","Actions"],data.map(x=>[esc(x.name),Number(x.productIds?.length || 0),canAction(s.profile,"collections","edit") ? edit(x.id)+" "+archive(x) : "—"]));
  if (page === "orders")
    return table(
      ["Order", "Customer", "Total", "Status", "Actions"],
      data.map((o) => [
        `<div class="order-id-actions"><span>${esc(o.id)}</span>
          ${canAction(s.profile,"orders","delete") ? deleteOrderButton(o.id) : ""}</div><small>${time(o.createdAt)}</small>`,
        esc(o.userEmail),
        money(o.totalAmount),
        esc(o.status) + "<small>" + esc(o.paymentMethod) + " · " + esc(paymentStatus(o)) + "</small>",
        canAction(s.profile,"orders","edit") ? edit(o.id, "Manage") + " " + archive(o) : "—",
      ]),
    );
  if (page === "customers")
    return table(
      ["Name", "Email", "Segment", "Actions"],
      data.map((x) => [esc(x.name), esc(x.email), esc(x.segment || 'No orders'),
        `<button class="under" data-customer="${esc(x.id)}">History</button> ${canAction(s.profile,"customers","edit") ? archive(x) : ""}`]),
    );
  if (page === "coupons")
    return table(
      ["Code", "Discount", "Expires", "Active", "Actions"],
      data.map((x) => [
        esc(x.code),
        x.type==="fixed" ? money(x.amount) : x.type==="freeShipping" ? "Free shipping" : Number(x.discountPercent) + "%",
        esc(x.expires),
        x.active ? "Yes" : "No",
        canAction(s.profile,"coupons","edit") ? edit(x.id) : "—",
      ]),
    );
  return table(
    ["Product", "Rating", "Comment", "Moderation"],
    data.map((x) => [
      esc(product(x.productId)?.title || x.productId),
      Number(x.rating),
      esc(x.comment),
      canAction(s.profile,"reviews","edit") ? edit(x.id, x.approved ? "Unpublish" : "Publish") : "—",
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
  if (!isStaff(s.profile)) throw Error("Access restricted.");
  const destination = studioRoute(route, s.profile.role);
  if (!destination) return { html: '<section class="empty"><h2>Access restricted</h2><p>Your account does not have permission to view this page.</p></section>' };
  let { page, area } = destination;
  if (s.profile.role === "admin" && /^\/admin\/?$/.test(route) && !allowedPage("overview"))
    page = Object.keys(pages).find(k => !["super", "admins", "audit"].includes(k) && allowedPage(k)) || "overview";
  if (!Object.hasOwn(pages, page)) return { html: empty("Page unavailable") };
  if (page !== "super" && !allowedPage(page))
    return studioShell(page, '<p role="alert">Your account does not have permission to view this page.</p>', null, area);
  const group = page === "customers" ? "users" : page === "payments" ? "orders" : page,
    form = ["settings", "content"].includes(page);
  let body,
    data = [],
    bind;
  if (page === "super" || page === "analytics") {
    const result = await analyticsPage(s.profile.role);
    body = result.body; bind = result.bind;
  } else if (page === "firebase-rules") { const result=await rulesPage(); body=result.body; bind=result.bind;
  } else if (page === "backup") { const result=backupPage(); body=result.body; bind=result.bind;
  } else if (page === "cms" || page === "media") {
    const result=await (page === "cms" ? cmsPage(s.profile) : mediaPage(s.profile)); body=result.body; bind=result.bind;
  } else if (page === "finance" || page === "reports") {
    const result=await financePage(s.profile); body=result.body; bind=result.bind;
  } else if (page === "returns") {
    const result=await returnsPage(); body=result.body; bind=result.bind;
  } else if (page === "inventory") {
    const result = await inventoryPage(); body = result.body; bind = result.bind;
  } else if (page === "security") {
    const result=await securityPage(); body=result.body; bind=result.bind;
  } else if (page === "roles") {
    const result = await rolesPage(); body = result.body; bind = result.bind;
  } else if (page === "notifications") {
    const result = await notificationsPage(s.profile.role); body = result.body; bind = result.bind;
  } else if (page === "overview") {
    let dashboard = await call("adminDashboard");
    const view = d => dashboardView(d, { manageOrders: can(s.profile, "orders") });
    body = `<div id="overview" class="stack">${view(dashboard)}</div>`;
    bind = () => {
      const target = $("#overview");
      target.onclick = async event => {
        const id = event.target.closest("[data-delete-order]")?.dataset.deleteOrder;
        const order = dashboard.recent.find(o=>o.id===id);
        if (order) confirmOrderDeletion(order);
        if (event.target.closest("#export-sales")) {
          try { report(await call("adminExport")); } catch(e) { toast(e.message); }
        }
      };
      if (can(s.profile,"orders") || can(s.profile,"payments")) {
        let request = 0;
        watchPage(onSnapshot(collection(db,"orders"), async () => {
          const n = ++request;
          try {
            const next = await call("adminDashboard");
            if (target.isConnected && n === request) { dashboard = next; target.innerHTML = view(next); }
          } catch { if (target.isConnected) toast("Dashboard updates are temporarily unavailable."); }
        }, () => {}));
      }
    };
  } else if (page === "admins") {
    const [staff,roles] = await Promise.all([call("adminListStaff"),call("studioRoles")]);
    body = staffView(staff);
    bind = () => bindStaff(staff,roles);
  } else if (page === "stores") {
    const stores = await call("adminListStores");
    body = `<p>Create store names and manage each store's products.</p>
      <button class="btn" id="create-store">Add store</button><div id="store-list">${table(["Store Name","Actions"],
        stores.map(t=>[esc(t.name), `${edit(t.id)} ${link(storePath("products",s.profile.role)+"?store="+encodeURIComponent(t.id),"View products","under")}`]))}</div>`;
    bind = () => {
      $("#create-store").onclick = () => storeEditor();
      $("#store-list").onclick = event => {
        const store = stores.find(t=>t.id===event.target.closest("[data-edit-prod]")?.dataset.editProd);
        if (store) storeEditor(store);
      };
    };
  } else if (page === "audit") {
    body = auditView(await call("adminAudit"));
  } else if (page === "campaigns") {
    body = campaignPage();
    bind = bindCampaigns;
  } else if (page === "newsletter") {
    body = `<p>View email addresses subscribed to VELORA Letters.</p>
      ${link(storePath("campaigns", s.profile.role), "Write and send offer emails →", "under")}
      ${link(storePath("campaigns", s.profile.role) + "?connect=gmail", "Connect Gmail →", "under")}
      ${input("letterSearch", "Search email", "", 'id="letter-search" placeholder="Search subscribers"', "search")}
      <div id="letter-records" aria-live="polite"><p role="status">Loading subscribers…</p></div>`;
    bind = watchNewsletter;
  } else if (page === "reset") {
    body = `<p>Reset the storefront catalog and homepage. Orders and customers will be kept.</p>
      <button type="button" class="btn" id="reset-website-open">Reset website</button>`;
    bind = () => { $("#reset-website-open").onclick = resetWebsite; };
  } else if (form) {
    body = settings(page === "content");
    const editable=canAction(s.profile,page,"edit");
    bind = () => {if(editable) bindSettings(page === "content"); else $("#settings").querySelectorAll("input,textarea,select,button").forEach(el=>el.disabled=true);};
  } else {
    const stores = page === "products" ? await call("adminListStores") : [];
    const requestedStore = new URLSearchParams(location.search).get("store");
    const initialStore = stores.some(t=>t.id===requestedStore) ? requestedStore : "";
    if (page === "customers") data = await call("adminCustomers");
    else if (group !== "orders") data = s["all" + group] || (await fetchAll(group));
    const drafts = page === "products" && (canAction(s.profile,"products","edit") || canAction(s.profile,"products","create")) ? await call("adminDraftList") : [];
    const create = ["products", "categories", "collections", "coupons"].includes(page) && canAction(s.profile,page,"create"),
      archiveable = !["reviews", "coupons", "customers"].includes(page);
    const filter =
      page === "orders"
        ? statuses
        : page === "payments"
          ? paymentFilters
          : page === "customers"
            ? ["Active", "Inactive", "Returning", "New buyer", "No orders"]
            : [];
    body = `<div class="row">${input("search", "Find", new URLSearchParams(location.search).get("q"), 'id="find"')}
      ${page === "products" ? select("storeFilter", "Store Name", [["","All stores"], ...stores.map(t=>[t.id,t.name])], initialStore, 'id="store-filter"') : ""}
      ${filter.length ? select("filter", "Filter", ["All", ...filter], "All", 'id="filter"') : ""}
      ${archiveable ? check("archive", "Archived", false) : ""}${create ? '<button class="btn" id="create">Add new</button>' : ""}
      ${page === "products" && (canAction(s.profile,"products","create") || canAction(s.profile,"products","edit")) ? '<button class="btn outline" id="import-products">Import CSV</button>' : ""}
      ${page === "products" && canAction(s.profile,"products","export") ? '<button class="btn outline" id="export-products">Export CSV</button>' : ""}
      ${page === "customers" && canAction(s.profile,"customers","export") ? '<button class="btn outline" id="export-customers">Export CSV</button>' : ""}
      ${page === "orders" && canAction(s.profile,"orders","export") ? '<button class="btn outline" id="export-orders">Export CSV</button>' : ""}
      ${page === "products" ? select("sort-products","Sort",["Default","Name A–Z","Price low to high","Price high to low","Stock low to high"],"Default",'id="sort-products"') : ""}
      ${page === "orders" && canAction(s.profile,"orders","edit") ? '<button class="under" id="bulk">Archive filtered</button>' : ""}</div><div id="records"></div>
      ${drafts.length ? `<h2>Private product drafts</h2><div class="stack">${drafts.map(d=>`<div class="panel-box"><strong>${esc(d.data.title)}</strong>
        <button class="under" data-draft="${esc(d.id)}">Edit draft</button></div>`).join("")}</div>` : ""}`;
    bind = () => {
      let filtered = [], recordPage=0;
      function draw() {
        const q = $("#find").value.toLowerCase(),
          filter = $("#filter")?.value;
        filtered = data.filter(
          (x) =>
            (page==="customers" || !!x.archived === !!$('[name="archive"]')?.checked) &&
            (page !== "products" || !$("#store-filter")?.value || productStore(x)===$("#store-filter").value) &&
            (!filter ||
              filter === "All" ||
              (page === "payments" ? paymentStatus(x) === filter : page==="customers" ?
                (filter==="Active" ? !x.archived : filter==="Inactive" ? !!x.archived : x.segment===filter) : [x.status, x.role].includes(filter))) &&
            [
              x.id,
              x.userEmail,
              x.name,
              x.title,
              x.categoryName,
              x.email,
              x.code,
              x.sku,
              x.barcode,
              x.comment,
              x.shippingAddress?.fullName,
              x.shippingAddress?.phone,
              x.utrNumber,
              x.gatewayOrderId, x.gatewayPaymentId, x.paymentException,
              x.paymentMethod,
            ]
              .join(" ")
              .toLowerCase()
              .includes(q),
        );
        const sort=$("#sort-products")?.value;
        if(sort==="Name A–Z") filtered.sort((a,b)=>String(a.title).localeCompare(b.title));
        if(sort==="Price low to high") filtered.sort((a,b)=>a.price-b.price);
        if(sort==="Price high to low") filtered.sort((a,b)=>b.price-a.price);
        if(sort==="Stock low to high") filtered.sort((a,b)=>a.stock-b.stock);
        const size=25, pages=Math.max(1,Math.ceil(filtered.length/size));
        recordPage=Math.min(recordPage,pages-1);
        $("#records").innerHTML = `<p role="status">${filtered.length} records</p>` + records(page,filtered.slice(recordPage*size,(recordPage+1)*size),stores) +
          (pages>1 ? `<div class="pager row"><button class="under" data-record-page="-1" ${recordPage===0?"disabled":""}>Previous</button>
          <span>${recordPage+1} / ${pages}</span><button class="under" data-record-page="1" ${recordPage===pages-1?"disabled":""}>Next</button></div>` : "");
      }
      $$("#find,#filter,#sort-products,#store-filter,[name=archive]").forEach(el=>el.oninput=()=>{recordPage=0;draw();});
      if (page === "products") {
        // Reuse the storefront subscription, retaining the active search and archive filter.
        const sync = () => {
          data = s.allproducts;
          draw();
        };
        window.addEventListener("productschange", sync);
        watchPage(() => window.removeEventListener("productschange", sync));
      }
      if ($("#import-products")) $("#import-products").onclick=()=>importProducts(s.allproducts || data);
      if ($("#export-products")) $("#export-products").onclick=exportProducts;
      if ($("#export-customers")) $("#export-customers").onclick=async()=>{try {
        const users=await call("adminCustomerExport");
        downloadCsv("velora-customers",[["Name","Email","Phone","Orders","Lifetime value","Last order","Segment"],
          ...users.map(u=>[u.name,u.email,u.phone,u.orders,u.spent,time(u.lastOrder),u.segment])]);
      } catch(e){toast(e.message);}};
      if ($("#export-orders")) $("#export-orders").onclick=async()=>{try {
        const orders=await call("adminExport");
        downloadCsv("velora-orders",[["id","date","status","paymentStatus","totalAmount"],...orders.map(o=>[o.id,time(o.createdAt),o.status,o.paymentStatus,o.totalAmount])]);
      } catch(e){toast(e.message);}};
      if (create) $("#create").onclick = () => editor(group,{},null,$("#store-filter")?.value || defaultStoreId);
      $$("[data-draft]").forEach(b=>b.onclick=()=>{
        const draft=drafts.find(d=>d.id===b.dataset.draft);
        editor("products",{...draft.data,id:draft.productId || undefined,stock:draft.data.stock,costPrice:draft.costPrice},draft);
      });
      if ($("#bulk"))
        $("#bulk").onclick = async () => {
          const target = filtered.filter((x) => !x.archived && x.role !== "admin");
          if (!target.length) return toast("No active records selected.");
          if (!confirm("Archive " + target.length + " records? You can restore these later.")) return;
          try { for (const x of target) await write(group,"update",x.id,{archived:true}); }
          catch(e) { toast(e.message); }
          refresh();
        };
      $("#records").onclick = async (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        if(b.dataset.recordPage){recordPage+=Number(b.dataset.recordPage);draw();return;}
        const x = data.find((r) => r.id === (b.dataset.editProd || b.dataset.archive || b.dataset.deleteProduct || b.dataset.duplicate || b.dataset.deleteOrder || b.dataset.customer));
        if (!x) return;
        if (page === "products" && b.dataset.duplicate) {
          try {
            const cost=await call("adminProductCost",{id:x.id});
            return editor("products",{...x,...cost,id:undefined,slug:undefined,title:x.title+" (copy)"});
          } catch(error) { return toast(error.message); }
        }
        if (page === "customers" && b.dataset.customer) return customerDetails(x.id);
        if (page === "customers" && b.dataset.archive) return customerAccess(x);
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
          try { await write(group,"update",x.id,{archived:!x.archived}); }
          catch(e) { return toast(e.message); }
          refresh();
        } else if (["products","categories","collections","coupons"].includes(page) && canAction(s.profile,page,"edit")) editor(group, x);
        else if (page === "payments") paymentDetails(x);
        else if (page === "orders") manage(x);
        else if (page === "reviews") {
          try { await write(group,"update",x.id,{approved:!x.approved}); }
          catch(e) { return toast(e.message); }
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
  return studioShell(page,body,bind,area);
}
function studioShell(page,body,bind,area = "store") {
  const role = s.profile.role, superAdmin = role === "super_admin";
  const groups = [
    ["Overview", [[superAdmin?"super":"overview","Dashboard"],["analytics","Analytics"],["audit","Activity Logs"]]],
    ["Store management", [["products","Products"],["stores","Store Names"],["categories","Categories"],["collections","Collections"],["inventory","Inventory"],["orders","Orders"],["payments","Payment Verification"],["returns","Returns & Refunds"],["customers","Customers"]]],
    ["Marketing", [["coupons","Coupons & Discounts"],["campaigns","Offers & Promotions"],["reviews","Reviews & Ratings"],["notifications","Notifications"],["newsletter","Subscribers"]]],
    ["Website management", [["cms","Website Editor"],["content","Homepage & SEO"],["media","Media Library"],["settings","Store Settings"]]],
    ["Finance", [["finance","Transactions"],["reports","Reports"]]],
    ["Administration", [["admins","Admin Users"],["roles","Roles & Permissions"],["security","Security"],["firebase-rules","Firebase Rules"],["backup","Database Backup & Export"],["reset","Reset Website"]]]
  ];
  const pathFor = k => k === "super" ? "/admin" : ["admins","audit","roles","security","backup","stores","firebase-rules"].includes(k) ? "/admin/"+k : storePath(k,role);
  const visible = k => k === "super" ? superAdmin : allowedPage(k);
  const nav = groups.map(([label,items])=>{
    const links=items.filter(([k])=>visible(k));
    return links.length ? '<div class="studio-nav-group"><span>'+esc(label)+'</span>'+links.map(([k,title])=>
      link(pathFor(k),title,"admin-nav-link "+(k===page?"active":""))).join("")+'</div>' : "";
  }).join("");
  return {
    html: `<section class="wrap block admin premium-studio"><nav class="admin-sidebar" aria-label="Studio navigation">
      <button type="button" class="studio-collapse" aria-label="Collapse sidebar" title="Collapse sidebar">${icon("menu")}</button>
      <button type="button" class="studio-nav-toggle" aria-expanded="false" aria-controls="studio-links">${icon("menu")} Studio menu</button>
      <div class="studio-nav-links" id="studio-links">${nav}<button type="button" class="admin-nav-link" data-logout>Sign out</button></div></nav>
    <div class="stack"><div class="studio-top"><span class="kicker">Velora / ${superAdmin?"Super Admin":"Store workspace"}</span>
      <form id="studio-search" class="studio-search"><label class="sr-only" for="studio-query">Search store</label><input id="studio-query" name="q" type="search" placeholder="Search products, orders, customers" minlength="2" maxlength="100" required><button class="btn outline">Search</button></form></div>
      <h1>${pages[page]}</h1>${body}</div></section>`,
    bind: () => {
      const toggle = $(".studio-nav-toggle"), nav = $(".admin-sidebar"), shell=$(".premium-studio");
      const collapse=$(".studio-collapse");
      const setCollapsed=value=>{shell.classList.toggle("sidebar-collapsed",value);collapse.setAttribute("aria-label",value?"Expand sidebar":"Collapse sidebar");};
      try{setCollapsed(localStorage.getItem("velora:sidebar-collapsed")==="1");}catch{}
      collapse.onclick=()=>{const value=!shell.classList.contains("sidebar-collapsed");setCollapsed(value);
        try{localStorage.setItem("velora:sidebar-collapsed",value?"1":"0");}catch{}};
      if(can(s.profile,"notifications")) {
        const badge=async()=>{try{const data=await call("studioNotifications");if(!nav.isConnected)return;
          const anchor=$('a[href="'+pathFor("notifications")+'"]',nav);if(!anchor)return;
          let count=$(".notification-count",anchor);if(!count){count=document.createElement("span");count.className="notification-count";anchor.append(count);}
          const n=data.events.filter(x=>!x.read).length;count.textContent=n?" "+n:"";
        }catch{}};
        badge();const timer=setInterval(()=>{if(!document.hidden)badge();},60000);watchPage(()=>clearInterval(timer));
      }
      toggle.onclick = () => {const open=nav.toggleAttribute("data-open");toggle.setAttribute("aria-expanded",String(open));};
      nav.onkeydown = e => {if(e.key==="Escape" && nav.hasAttribute("data-open")) {
        nav.removeAttribute("data-open");toggle.setAttribute("aria-expanded","false");toggle.focus();
      }};
      bindGlobalSearch(role); bind?.();
    }
  };
}
