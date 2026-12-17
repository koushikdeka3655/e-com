import {
  s,
  $,
  $$,
  esc,
  img,
  secure,
  link,
  productURL,
  pic,
  icon,
  button,
  empty,
  section,
  skeleton,
  modal,
  close,
  go,
  toast,
  save,
  product,
  money,
  path,
  delivery,
  paymentOptions,
  formData,
  refresh,
} from "./ui.js";
import { price, options, serves } from "./commerce.js";

const groups = {
  featured: "Featured collection",
  bestSeller: "Best sellers",
  trending: "Trending now",
  limited: "Limited editions",
  curated: "Selected for you",
  newArrival: "New arrivals",
};
const inCollection = (p,k) => k === "newArrival" ? (p.newArrival ?? (Date.now() - (p.createdAt?.seconds || 0)*1000 < 30*86400000)) : !!p[k];
const reviewsFor = (p) => s.reviews.filter((r) => r.productId === p.id && r.rating >= 1 && r.rating <= 5);
const rating = (p) => {
  const list = reviewsFor(p);
  return list.length ? list.reduce((sum, r) => sum + Number(r.rating), 0) / list.length : 0;
};
const newest = (list) => list.slice().sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
const recent = () => s.recent.map(product).filter(Boolean);
const priceHTML = (p) =>
  `<div class="price">${money(price(p))} ${price(p) < p.price ? `<del>${money(p.price)}</del> <small>${esc(p.discountPercent)}% off</small>` : ""}</div>`;
const colorHex = {
  ivory: "#f3eddd", white: "#ffffff", black: "#171717", beige: "#d5c3a5",
  cream: "#eee5d2", brown: "#75513a", navy: "#26364c", blue: "#527ca4",
  red: "#ad3432", green: "#53694a", grey: "#888888", gray: "#888888",
  pink: "#d49ca5", gold: "#b89b72", taupe: "#92877a",
};
const swatches = (colors) => `<small class="color-options" aria-label="Available colours">${colors.slice(0, 5).map((c) => {
  const hex = colorHex[String(c).trim().toLowerCase()];
  return `<span>${hex ? `<i style="--swatch:${hex}" aria-hidden="true"></i>` : ""}${esc(c)}</span>`;
}).join("")}</small>`;
export function heart(p) {
  const on = s.wishlist.includes(p.id);
  return button(
    "heart",
    on ? "Remove from wishlist" : "Save to wishlist",
    `data-wish="${esc(p.id)}" aria-pressed="${on}"`,
  );
}
export function card(p) {
  const url = productURL(p),
    id = esc(p.id),
    stars = rating(p);
  const created = Number(p.createdAt?.seconds || 0) * 1000;
  const badge = p.stock <= 0 ? "Sold out" : p.limited ? "Limited edition" : p.bestSeller ? "Bestseller" :
    created && Date.now() >= created && Date.now() - created < 30 * 86400000 ? "New arrival" : "";
  return `<article class="product-card">
    <div class="media"><a href="${url}" aria-label="View ${esc(p.title)}">${pic(p)}${p.images?.[1] ? `<img class="swap" loading="lazy" src="${img(p.images[1])}" alt="">` : ""}</a>
    ${badge ? `<span class="flag">${badge}</span>` : ""}${heart(p)}
    <div class="quick">${button("eye", "Quick view", `data-quick="${id}"`)}
    ${p.stock > 0 ? `<button aria-label="Quick add to bag" data-quick-add="${id}">${icon("plus")}<span>Quick add</span></button>` : ""}</div></div>
    <div class="caption"><small>${esc(p.brand || p.categoryName)}${stars ? " · ★ " + stars.toFixed(1) : ""}</small>
    <a class="product-title" href="${url}">${esc(p.title)}</a>${priceHTML(p)}
    ${p.colors?.length ? swatches(p.colors) : ""}</div></article>`;
}
export const grid = (list, mode = "") => `<div class="grid ${mode}">${list.map(card).join("")}</div>`;
export function collectionPage(c) {
  if (!s.ready) return skeleton();
  if (!c) return empty("Collection unavailable");
  const products = (c.productIds || []).map(product).filter(Boolean);
  return section(c.name, `<p>${esc(c.description || "")}</p>${products.length ? grid(products) : empty("No pieces available", "Explore our other collections.")}`, "VELORA / Collection");
}
export function shelf(title, list, more = "", count = 4) {
  if (!list.length) return "";
  return `<section class="wrap block reveal"><div class="between"><h2>${esc(title)}</h2>${more ? link(more, "View all →", "under") : ""}</div>${grid(list.slice(0, count))}</section>`;
}
const storyText = () =>
  s.store.story ||
  "At VELORA, we start with a simple question. Which pieces will you reach for again and again? Our edit brings together the details we love, from quiet textures to considered shapes.";
export const story = () =>
  `<section class="story reveal"><img src="/atelier.webp" alt="" loading="lazy"><div><span class="kicker">Our story</span><h2>Life, thoughtfully <em>edited.</em></h2><p>${esc(storyText())}</p>${link("/shop", "Shop the collection →", "under")}</div></section>`;
const unavailable = () =>
  s.error
    ? `<div class="empty"><h2>Collection unavailable</h2><p>Please check your connection.</p><button class="btn" data-reload>Try again</button></div>`
    : !s.ready
      ? skeleton()
      : "";
let heroSlide = 0;
function renderHero(animate = false) {
  const hero = $(".hero"), store = s.store;
  if (!hero) return;
  const slides = Array.isArray(store.heroSlides) ? store.heroSlides : [];
  if (slides.length && heroSlide >= slides.length) heroSlide = 0;
  const slide = slides[heroSlide];
  const custom = slide?.image || (store.heroImage && !/photo-1441986300917-64674bd600d8|^\/store.jpg$/.test(store.heroImage) ? store.heroImage : "");
  if (custom && !slides.length) heroSlide = 0;
  const picture = $("picture", hero);
  const key = custom || String(heroSlide);
  if (picture.dataset.slide !== key) {
    picture.innerHTML = custom
      ? `<img src="${img(custom)}" alt="" fetchpriority="high">`
      : heroSlide === 0
        ? '<source media="(max-width:700px)" srcset="/season-arcade-mobile.webp"><img src="/season-arcade.webp" fetchpriority="high" width="1536" height="1024" alt="">'
        : '<source media="(max-width:700px)" srcset="/portrait.webp"><img src="/campaign.webp" width="1942" height="809" alt="">';
    picture.dataset.slide = key;
  }
  const defaultTitle = !store.heroTitle || store.heroTitle === "Timeless Essentials, Thoughtfully Crafted.";
  $("h1", hero).innerHTML = slide?.title ? esc(slide.title) : heroSlide && !slides.length ? "A Study in <em>Style.</em>" : defaultTitle ? "Elegance in Every <em>Detail.</em>" : esc(store.heroTitle);
  $(".copy p", hero).textContent = slide?.subtitle || (heroSlide && !slides.length ? "Discover the latest pieces in the VELORA collection." :
    !store.heroSubtitle || store.heroSubtitle.startsWith("Discover small-batch")
      ? "Timeless pieces. Thoughtfully crafted. Effortlessly yours." : store.heroSubtitle);
  $(".copy .eyebrow", hero).textContent = heroSlide ? "The VELORA campaign" : "The VELORA collection";
  const index = $(".hero-index", hero);
  const count = slides.length || 2;
  if (index.dataset.count !== String(count)) {
    index.innerHTML = Array.from({length:count},(_,i)=>`<button type="button" data-hero-slide="${i}" aria-label="${String(i+1).padStart(2,"0")} ${slides.length ? "Hero slide" : i ? "Campaign slide" : "Collection slide"}">${String(i+1).padStart(2,"0")}</button>`).join("<i></i>");
    index.dataset.count = String(count);
  }
  index.hidden = slides.length ? count < 2 : Boolean(custom);
  $$("[data-hero-slide]", hero).forEach((b) => b.setAttribute("aria-pressed", Number(b.dataset.heroSlide) === heroSlide));
  if (animate && !matchMedia("(prefers-reduced-motion: reduce)").matches)
    $(".copy", hero).animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 450, easing: "ease-out" });
}
export function home() {
  const n = $("#home-sections"), store = s.store;
  if (!n) return;
  renderHero();
  const enabled = (k) => !store.hiddenSections?.includes(k);
  const active = s.categories.filter((c) => s.products.some((p) => p.categorySlug === c.slug));
  const cats = active.length && enabled("categories")
    ? `<section class="wrap block reveal"><div class="section-heading"><div><span class="kicker">The collections</span><h2>Shop by category</h2></div>${link("/shop", "Explore all →", "under")}</div><div class="categories">${active.map((c) => `<a href="${path("category", c.slug)}">${pic({ image: c.image || s.products.find((p) => p.categorySlug === c.slug)?.images?.[0], name: c.name })}<span>${esc(c.name)} ${icon("arrow")}</span></a>`).join("")}</div></section>` : "";
  const opinions = s.reviews.filter((r) => product(r.productId) && r.comment && r.verified).slice(0, 3);
  const feedback = opinions.length && enabled("reviews")
    ? `<section class="wrap block reveal"><div class="section-heading"><div><span class="kicker">The community</span><h2>From our customers</h2></div></div><div class="flexgrid">${opinions.map((r) => `<blockquote>“${esc(r.comment)}”<small>Verified buyer · ${link(productURL(product(r.productId)), product(r.productId).title)}</small></blockquote>`).join("")}</div></section>` : "";
  const seen = new Set();
  function collection(k, title, items, href) {
    if (!enabled(k)) return "";
    const list = items.filter((p) => !seen.has(p.id)).slice(0, 4);
    list.forEach((p) => seen.add(p.id));
    return shelf(title, list, href);
  }
  const group = (k, title) => collection(k, title || groups[k], s.products.filter((p) => inCollection(p,k)), "/shop?edit=" + k);
  const season = collection("new", "The New Season", newest(s.products.filter((p) => inCollection(p,"newArrival"))), "/shop?edit=newArrival&sort=new");
  const trending = group("trending", "Trending Now"), best = group("bestSeller", "Bestsellers");
  const campaign = enabled("banner") ? `<section class="campaign reveal">
    <img src="${img(store.bannerImage || "/campaign.webp")}" alt="" loading="lazy">
    <div><span class="eyebrow">The VELORA campaign</span><h2>${esc(store.bannerText || "A Study in Style")}</h2>
    ${link("/shop?sort=new", "Discover the collection →", "under")}</div></section>` : "";
  const curated = group("curated", "The VELORA Edit"), limited = group("limited", "Limited Editions"), featured = group("featured", "Featured Pieces");
  const look = enabled("shopLook") && s.products.length ? `<section class="look wrap block reveal">
    <img src="/portrait.webp" alt="" loading="lazy"><div><span class="kicker">The styling room</span><h2>Shop the Look</h2>
    <p>Explore the pieces in the VELORA collection.</p>${link("/shop", "Browse available pieces →", "under")}</div></section>` : "";
  const benefits = [[delivery(), "truck", "/shipping"], [paymentOptions().join(" · "), "bag", "/payments"],
    ["Track your order", "search", "/track-order"]].filter((x) => x[0]);
  const sections={categories:cats,new:season,trending,bestSeller:best,banner:campaign,curated,limited,featured,
    story:enabled("story") ? story() : "",shopLook:look,reviews:feedback};
  const order=store.cms?.sections || ["categories","new","trending","bestSeller","banner","curated","limited","featured","story","shopLook","reviews"];
  n.innerHTML = unavailable() + order.map(k=>sections[k] || "").join("") + shelf("Recently viewed", recent()) +
    `<aside class="benefits wrap">${benefits.map(([txt, i, url]) => `<a href="${url}">${icon(i)}${esc(txt)}</a>`).join("")}</aside>`;
}


export function suggestions(text) {
  const q = text.trim().toLowerCase();
  const matches = s.products
    .filter((p) => [p.title, p.brand, p.categoryName].join(" ").toLowerCase().includes(q))
    .slice(0, 5);
  $("#matches").innerHTML =
    matches
      .map((p) => `<a href="${productURL(p)}">${pic(p)}${esc(p.title)}<small>${money(price(p))}</small></a>`)
      .join("") +
    (matches.length
      ? link("/shop?q=" + encodeURIComponent(text), "See all results →", "under")
      : "<p>No matching pieces. Try a different name or category.</p>");
}
export function shop(slug) {
  if (unavailable()) return unavailable();
  const q = new URLSearchParams(location.search);
  if (slug && !s.categories.some((c) => c.slug === slug)) return empty("Category unavailable");
  const max = s.products.reduce((m, p) => Math.max(m, Math.ceil(price(p))), 1);
  const edit = Object.hasOwn(groups, q.get("edit")) ? q.get("edit") : "";
  const opts = (list, val) =>
    list
      .map(([k, v]) => `<option value="${esc(k)}" ${val === k ? "selected" : ""}>${esc(v)}</option>`)
      .join("");
  const filters = `<label>Search<input type="search" id="shop-search" name="q" value="${esc(q.get("q"))}" placeholder="Search the collection"></label>
  <label>Category<select id="shop-category" name="category">${opts([["", "All categories"], ...s.categories.map((c) => [c.slug, c.name])], slug || q.get("category"))}</select></label>
  <label>Brand<select name="brand">${opts([["", "All brands"], ...[...new Set(s.products.map((p) => p.brand).filter(Boolean))].map((v) => [v, v])], q.get("brand"))}</select></label>
  <label>Collection<select name="edit">${opts([["", "All collections"], ...Object.entries(groups).filter(([k]) => s.products.some((p) => inCollection(p,k)))], edit)}</select></label>
  <label>Colour<select name="color">${opts([["", "All colours"], ...[...new Set(s.products.flatMap((p) => p.colors || []))].map((v) => [v, v])], q.get("color"))}</select></label>
  <label>Size<select name="size">${opts([["", "All sizes"], ...[...new Set(s.products.flatMap((p) => p.sizes || []))].map((v) => [v, v])], q.get("size"))}</select></label>
  <div class="range"><label>Maximum price<input type="number" id="shop-max-price" name="price" min="0" max="${max}" value="${esc(q.get("price") || max)}"></label>
  <input aria-label="Maximum price slider" id="range" type="range" min="0" max="${max}" value="${esc(q.get("price") || max)}"></div>
  <label>Rating<select name="rating">${opts(
    [
      ["", "All ratings"],
      ["4", "4 stars & above"],
      ["3", "3 stars & above"],
      ["2", "2 stars & above"],
    ],
    q.get("rating"),
  )}</select></label>
  <label class="inline"><input type="checkbox" name="stock" ${q.has("stock") ? "checked" : ""}>In stock only</label>`;
  const title = groups[edit] ||
      s.categories.find((c) => c.slug === slug)?.name ||
      (q.get("sort") === "new" ? "New arrivals" : "The collection");
  return `<section class="collection-hero"><img src="/season-arcade.webp" alt=""><div><span class="kicker">VELORA / Shop</span><h1>${esc(title)}</h1></div></section>
  <section class="wrap block collection-body"><div class="shop-tools between"><button class="outline btn" data-filter>${icon("filter")} Filters</button>
  <span id="count" role="status"></span><select id="sort" aria-label="Sort by">${opts(
    [
      ["", "Recommended"],
      ["new", "Newest first"],
      ["asc", "Price low to high"],
      ["desc", "Price high to low"],
      ["rating", "Highest rated"],
    ],
    q.get("sort"),
  )}</select>
  ${button("grid", "Grid view", 'data-layout="grid"')}${button("list", "List view", 'data-layout="list"')}</div>
  <div id="chips"></div><div class="browse"><form id="filter-options" class="stack">${filters}<button class="under" type="reset">Clear all filters</button><button data-done type="button" class="btn">Show results</button></form><div id="results"></div></div></section>`;
}
export function bindShop() {
  const f = $("#filter-options");
  if (!f) return;
  let page = 1,
    mode = "grid";
  function draw() {
    const d = formData(f),
      sort = $("#sort").value;
    const list = s.products.filter(
      (p) =>
        (!d.category || p.categorySlug === d.category) &&
        (!d.brand || p.brand === d.brand) &&
        (!d.color || p.colors?.includes(d.color)) &&
        (!d.size || p.sizes?.includes(d.size)) &&
        (!d.edit || inCollection(p,d.edit)) &&
        (!d.stock || p.stock > 0) &&
        (!d.rating || rating(p) >= Number(d.rating)) &&
        (d.price === "" || price(p) <= Number(d.price)) &&
        [p.title, p.categoryName, p.brand].join(" ").toLowerCase().includes(d.q.trim().toLowerCase()),
    );
    const order = {
      asc: (a, b) => price(a) - price(b),
      desc: (a, b) => price(b) - price(a),
      rating: (a, b) => rating(b) - rating(a),
      new: (a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0),
    };
    if (sort) list.sort(order[sort]);
    const pages = Math.ceil(list.length / 8);
    page = Math.min(page, pages || 1);
    $("#count").textContent = list.length + " product" + (list.length === 1 ? "" : "s");
    const active = Object.entries(d).filter(([k, v]) => v && !(k === "price" && v === $("#range").max));
    $("#chips").innerHTML =
      active
        .map(
          ([k, v]) =>
            `<button data-remove="${k}">${esc({ stock: "In stock", price: "≤ " + money(v), rating: v + "★ & up", edit: groups[v] }[k] || v)} ×</button>`,
        )
        .join("") + (active.length ? '<button data-clear class="under">Clear all</button>' : "");
    $("#results").innerHTML = list.length
      ? grid(list.slice((page - 1) * 8, page * 8), mode) +
        (pages > 1
          ? `<div class="pager"><button data-page="-1" ${page === 1 ? "disabled" : ""}>← Previous</button> ${page} / ${pages} <button data-page="1" ${page === pages ? "disabled" : ""}>Next →</button></div>`
          : "")
      : `<div class="empty"><h2>${s.products.length ? "No matches" : "The collection is being prepared"}</h2>${s.products.length ? '<button data-clear class="under">Clear all filters</button>' : link("/story", "Discover Velora", "under")}</div>`;
    $$("[data-layout]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.layout === mode));
    const q = new URLSearchParams(active);
    if (sort) q.set("sort", sort);
    if (location.pathname.startsWith("/category/") && path("category", d.category) === location.pathname)
      q.delete("category");
    const url =
      location.pathname.startsWith("/category/") && path("category", d.category) !== location.pathname
        ? "/shop"
        : location.pathname;
    history.replaceState(null, "", url + (q.size ? "?" + q : ""));
    $("#app h1").textContent =
      groups[d.edit] ||
      s.categories.find((c) => c.slug === d.category)?.name ||
      (sort === "new" ? "New arrivals" : "The collection");
  }
  f.oninput = (e) => {
    if (e.target.id === "range") $("#shop-max-price").value = e.target.value;
    else $("#range").value = $("#shop-max-price").value;
    page = 1;
    draw();
  };
  f.onsubmit = (e) => {
    e.preventDefault();
    finish();
  };
  f.onreset = (e) => {
    e.preventDefault();
    for (const el of f.elements) {
      if (el.type === "checkbox") el.checked = false;
      else if (el.max) el.value = el.max;
      else el.value = "";
    }
    page = 1;
    draw();
  };
  $("#sort").onchange = () => {
    page = 1;
    draw();
  };
  const browse = $(".browse");
  function finish() {
    if (f.closest("dialog")) close();
  }
  $("[data-filter]").onclick = () => {
    if (matchMedia("(min-width: 901px)").matches) {
      browse.classList.toggle("collapsed");
      return;
    }
    modal("Filters", "", "left drawer");
    $(".dialog-body").append(f);
    $("#overlay").addEventListener("close", () => browse.prepend(f), { once: true });
  };
  $("[data-done]").onclick = finish;
  $(".shop-tools").parentNode.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-clear")) f.reset();
    if (b.dataset.remove) {
      const el = f.elements[b.dataset.remove];
      if (el.type === "checkbox") el.checked = false;
      else el.value = el.max || "";
      $("#range").value = $("#shop-max-price").value;
      page = 1;
      draw();
    }
    if (b.dataset.page) {
      page += Number(b.dataset.page);
      draw();
      $(".shop-tools").scrollIntoView();
    }
    if (b.dataset.layout) {
      mode = b.dataset.layout;
      draw();
    }
  };
  draw();
}
export function detail(p, quick = false) {
  if (!p) return unavailable() || empty("Product unavailable");
  if (!quick) {
    s.recent = [p.id, ...s.recent.filter((id) => id !== p.id)].slice(0, 12);
    save("recent", s.recent);
  }
  const images = p.images?.length ? p.images : ["/placeholder.svg"],
    reviews = reviewsFor(p);
  const gallery = `<div class="gallery"><button data-zoom aria-label="Enlarge image"><img id="pd-main-img" src="${img(images[0])}" alt="${esc(p.title)}">${icon("zoom")}</button>
  ${images.length > 1 ? `<div class="pd-thumbs">${images.map((u, i) => `<button data-thumb="${img(u)}" aria-label="Image ${i + 1}"><img src="${img(u)}" alt=""></button>`).join("")}</div>` : ""}</div>`;
  const choices = options(p)
    .map(
      (k) =>
        `<fieldset><legend>${{ variants: "Variant", sizes: "Size", colors: "Colour" }[k]}</legend>${p[k].map((v, i) => `<button type="button" name="${k}" data-variant="${esc(v)}" class="chip" aria-pressed="${i === 0}">${esc(v)}</button>`).join("")}</fieldset>`,
    )
    .join("");
  const html = `<div class="detail" data-pid="${esc(p.id)}">${gallery}
  <div class="info stack"><span class="kicker">${esc(p.brand || p.categoryName)}</span><h1>${esc(p.title)}</h1>${priceHTML(p)}
  <small>${p.stock > 0 ? "In stock" : "Out of stock"}${reviews.length ? ` · ★ ${rating(p).toFixed(1)} (${reviews.length})` : ""}</small>
  <p class="pre">${esc(p.description)}</p>${choices}
  ${p.sizes?.length || p.sizeGuide ? '<button type="button" class="under" data-size-guide>Size guide</button>' : ""}
  <div class="row"><div class="quantity">${button("minus", "Decrease quantity", 'data-qty="-1"')}<input aria-label="Quantity" type="number" min="1" max="${Math.min(p.stock, 99)}" value="1" id="pd-qty" required>${button("plus", "Increase quantity", 'data-qty="1"')}</div>${heart(p)}</div>
  <div class="buy"><button class="btn" id="pd-add-btn" ${p.stock > 0 ? "" : "disabled"}>Add to bag ${icon("bag")}</button><button class="btn outline" data-buy ${p.stock > 0 ? "" : "disabled"}>Buy now</button></div>
  ${
    quick
      ? link(productURL(p), "View product details →", "under")
      : `
    ${secure(p.videoUrl) ? `<video class="product-video" controls preload="none" src="${secure(p.videoUrl)}" aria-label="Product video"></video>` : ""}
    <details open><summary>Delivery & returns</summary><p>${esc(s.store.shippingPolicy || delivery())}</p>
    <p>${esc(s.store.returnPolicy || "Return terms have not yet been published.")}</p>
    <form id="pin" class="row"><input aria-label="Delivery PIN code" name="pin" placeholder="PIN code" inputmode="numeric" required pattern="[1-9][0-9]{5}"><button class="under">Check</button></form><output id="delivery"></output></details>
    <details><summary>Specifications</summary><p class="pre">${esc([p.categoryName, p.brand, p.specifications].filter(Boolean).join("\n")) || "No additional specifications."}</p></details>
    ${p.care ? `<details><summary>Material & care</summary><p class="pre">${esc(p.care)}</p></details>` : ""}
    <details><summary>Customer reviews (${reviews.length})</summary>${reviews.map((r) => `<blockquote>★ ${Number(r.rating)} ${r.verified ? "· Verified buyer" : ""}<p>${esc(r.comment)}</p></blockquote>`).join("") || "<p>No published reviews yet.</p>"}${link("/orders", "Review a delivered purchase →", "under")}</details>`
  }
  </div></div>`;
  return quick
    ? html
    : `<section class="wrap block"><nav class="crumbs">${link("/shop", "Shop")} / ${esc(p.categoryName)}</nav>${html}</section>` +
        shelf(
          "You may also like",
          s.products.filter((x) => x.id !== p.id && x.categorySlug === p.categorySlug),
        ) +
        shelf("Recently viewed", recent().slice(1));
}
export function quickView(p) {
  modal("Quick view", detail(p, true), "wide");
}
export async function catalogClick(b, add) {
  const box = b.closest(".detail"),
    d = b.dataset;
  if ("heroSlide" in d) {
    const count = s.store.heroSlides?.length || 2;
    heroSlide = Math.max(0,Math.min(count-1,Number(d.heroSlide) || 0));
    renderHero(true);
    return;
  }
  if (d.quick) quickView(product(d.quick));
  if (d.quickAdd) {
    const p = product(d.quickAdd);
    if (options(p).length) quickView(p);
    else await add(p, 1, {});
  }
  if (!box) return;
  const p = product(box.dataset.pid),
    qty = $("#pd-qty", box);
  if ("sizeGuide" in d) {
    modal("Size guide", `<p class="pre">${esc(p.sizeGuide || "Available sizes for this piece.")}</p>${p.sizes?.length ? `<div class="row">${p.sizes.map((v) => `<span class="chip">${esc(v)}</span>`).join("")}</div>` : ""}`);
    return;
  }
  if (d.thumb) $("#pd-main-img", box).src = d.thumb;
  if ("zoom" in d) {
    const returnToQuick = !!box.closest("dialog"),
      previous = location.href;
    const images = p.images?.length ? p.images : ["/placeholder.svg"];
    let index = Math.max(0, images.findIndex((u) => img(u) === $("#pd-main-img", box).getAttribute("src")));
    modal(
      p.title,
      `<div class="viewer"><button class="enlarged" aria-label="Toggle zoom"><img src="${img(images[index])}" alt="${esc(p.title)}"></button>
      ${images.length > 1 ? '<div class="viewer-controls"><button data-view-step="-1">← Previous</button><span></span><button data-view-step="1">Next →</button></div>' : ""}</div>`,
      "full",
    );
    if (returnToQuick)
      $("#overlay").addEventListener(
        "close",
        () => {
          if (previous === location.href && !$("#overlay").open) quickView(p);
        },
        { once: true },
      );
    $(".enlarged").onclick = (e) => e.currentTarget.classList.toggle("zoomed");
    const viewer = $(".viewer");
    const update = () => {
      $(".enlarged img", viewer).src = img(images[index]);
      $(".enlarged", viewer).classList.remove("zoomed");
      if ($(".viewer-controls span", viewer)) $(".viewer-controls span", viewer).textContent = (index + 1) + " / " + images.length;
    };
    viewer.onclick = (e) => {
      const step = e.target.closest("[data-view-step]");
      if (!step) return;
      e.stopPropagation();
      index = (index + Number(step.dataset.viewStep) + images.length) % images.length;
      update();
    };
    update();
  }
  if (d.qty) qty.value = Math.min(+qty.max, Math.max(1, +qty.value + Number(d.qty)));
  if ("variant" in d) $$(".chip", b.parentNode).forEach((c) => c.setAttribute("aria-pressed", c === b));
  if (b.id === "pd-add-btn" || "buy" in d) {
    if (!qty.reportValidity()) return;
    const selection = Object.fromEntries(
      $$("[data-variant][aria-pressed=true]", box).map((x) => [x.name, x.dataset.variant]),
    );
    await add(p, +qty.value, selection, "buy" in d);
  }
}
export function bindPin() {
  const f = $("#pin");
  if (f)
    f.onsubmit = (e) => {
      e.preventDefault();
      $("#delivery").textContent = !s.store.pincodes?.length
        ? "PIN coverage is not published. Please confirm with the store."
        : serves(s.store, formData(f).pin)
          ? "Delivery available."
          : "Outside our delivery area.";
    };
}
