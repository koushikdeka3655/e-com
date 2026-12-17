// Run after Vite. Build public, shareable catalog pages without any admin access.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { price } from "./commerce.js";
const site = new URL(process.env.SITE_URL || "https://e-com-tau-beige.vercel.app").origin;
const template = await readFile("dist/index.html", "utf8");
const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const endpoint = "https://firestore.googleapis.com/v1/projects/e-com-198fb/databases/(default)/documents/";
function scalar(v) {
  if (v.arrayValue) return (v.arrayValue.values || []).map(scalar);
  return v.stringValue ?? v.booleanValue ?? v.integerValue ?? v.doubleValue;
}
async function catalog(group) {
  if (process.env.SKIP_CATALOG === "1") return [];
  const result = [];
  let pageToken = "";
  do {
    const query = new URLSearchParams({ pageSize: 100, pageToken });
    for (const k of [
      "slug",
      "title",
      "name",
      "description",
      "images",
      "image",
      "price",
      "discountPercent",
      "stock",
      "categorySlug",
      "productIds",
      "archived",
      "seoTitle",
      "seoDescription",
    ])
      query.append("mask.fieldPaths", k);
    const res = await fetch(endpoint + group + "?" + query, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw Error("Catalog HTTP " + res.status);
    const page = await res.json();
    for (const row of page.documents || []) {
      const item = {id:row.name.split("/").pop(),...Object.fromEntries(Object.entries(row.fields || {}).map(([k, v]) => [k, scalar(v)]))};
      if (!item.archived && /^[\p{Letter}\d-][\p{Letter}\d_-]*$/u.test(item.slug)) result.push(item);
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  return result;
}
let products = [],
  categories = [], collections = [], homeMeta = {};
try {
  [products, categories] = await Promise.all([catalog("products"), catalog("categories")]);
} catch (e) {
  console.warn("Catalog metadata unavailable. Building core pages only.", e.message);
}
if (process.env.SKIP_CATALOG !== "1") {
  try { collections = await catalog("collections"); }
  catch (e) { console.warn("Collection metadata unavailable.", e.message); }
  try {
    const response = await fetch(endpoint + "settings/store?mask.fieldPaths=seoTitle&mask.fieldPaths=seoDescription", {signal:AbortSignal.timeout(12000)});
    if (response.ok) {
      const settings = await response.json();
      homeMeta = Object.fromEntries(Object.entries(settings.fields || {}).map(([k,v])=>[k,scalar(v)]));
    }
  } catch (e) { console.warn("Homepage metadata unavailable.", e.message); }
}
const urls = [];
async function page(path, title, description, photo, item, links = "") {
  const url = site + path,
    cover = /^https:\/\//i.test(photo) ? photo : site + "/season-arcade.webp";
  const nodes = [
    { "@type": "Organization", name: "VELORA", url: site },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: site },
        ...(path === "/" ? [] : [{ "@type": "ListItem", position: 2, name: title, item: url }]),
      ],
    },
  ];
  if (item)
    nodes.push({
      "@type": "Product",
      name: title,
      image: item.images?.filter((u) => /^https:/.test(u)),
      description,
      offers: {
        "@type": "Offer",
        url,
        priceCurrency: "INR",
        price: price(item),
        availability: "https://schema.org/" + (Number(item.stock) > 0 ? "InStock" : "OutOfStock"),
      },
    });
  const schema = JSON.stringify({ "@context": "https://schema.org", "@graph": nodes }).replaceAll(
    "<",
    "\\u003c",
  );
  const meta = `<title>${esc(title)} — VELORA</title>
    <meta name="description" content="${esc(description)}">
    <link rel="canonical" href="${esc(url)}">
    <meta property="og:title" content="${esc(title)} — VELORA">
    <meta property="og:description" content="${esc(description)}">
    <meta property="og:url" content="${esc(url)}">
    <meta property="og:type" content="${item ? "product" : "website"}">
    <meta property="og:image" content="${esc(cover)}">
    <meta name="twitter:card" content="summary_large_image">
    <script id="schema" type="application/ld+json">${schema}</script>`;
  const directory = path === "/" ? "dist" : "dist" + decodeURIComponent(path);
  await mkdir(directory, { recursive: true });
  const html = template
    .replace(/<title>.*?<\/title>\s*<meta name="description"[^>]*>/, () => meta)
    .replace(
      "</main>",
      () =>
        `<noscript><h2>${esc(title)}</h2><p>${esc(description)}</p>${item ? "₹" + price(item) : ""} ${links}</noscript></main>`,
    );
  await writeFile(directory + "/index.html", html);
  urls.push(url);
}
const link = (k, p) => `<a href="/${k}/${encodeURIComponent(p.slug)}">${esc(p.name || p.title)}</a>`;
const links = products.map((p) => link("product", p)).join(" ");
await page(
  "/",
  homeMeta.seoTitle || "Elegance in Every Detail",
  homeMeta.seoDescription || "Explore the VELORA collection. Discover new arrivals and thoughtful essentials for everyday living.",
  null,
  null,
  '<a href="/shop">Shop</a>',
);
await page(
  "/shop",
  "Shop",
  "Browse all products and categories at VELORA.",
  null,
  null,
  categories.map((c) => link("category", c)).join(" ") + links,
);
await page("/story", "Our story", "Discover the story behind the VELORA edit.");
for (const c of collections)
  await page("/collection/" + encodeURIComponent(c.slug),c.name,(c.description || "Explore " + c.name + " at VELORA.").slice(0,160),
    c.image,null,products.filter(p=>c.productIds?.includes(p.id)).map(p=>link("product",p)).join(" "));
for (const c of categories)
  await page(
    "/category/" + encodeURIComponent(c.slug),
    c.name,
    "Shop " + c.name + " at VELORA.",
    c.image,
    null,
    products
      .filter((p) => p.categorySlug === c.slug)
      .map((p) => link("product", p))
      .join(" "),
  );
for (const p of products)
  await page(
    "/product/" + encodeURIComponent(p.slug),
    p.title,
    (p.description || p.title).slice(0, 160),
    p.images?.[0],
    p,
  );
await writeFile(
  "dist/sitemap.xml",
  '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    urls.map((url) => "<url><loc>" + esc(url) + "</loc></url>").join("") +
    "</urlset>",
);
await writeFile(
  "dist/robots.txt",
  "User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /order/\nSitemap: " + site + "/sitemap.xml\n",
);
console.log("Generated", urls.length, "public pages.");
