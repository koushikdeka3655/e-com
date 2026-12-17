import {
  auth,
  db,
  onAuthStateChanged,
  signOut,
  collection,
  doc,
  getDoc,
  setDoc,
  query,
  where,
  serverTimestamp,
  onSnapshot,
  call,
} from "./firebase.js";
import { isStaff } from "./admin-permissions.js";
import {
  s,
  $,
  $$,
  esc,
  link,
  img,
  secure,
  productURL,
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
  read,
  product,
  path,
  delivery,
  paymentOptions,
  clearPage,
  busy,
  rows,
} from "./ui.js";
import {
  heart,
  grid,
  collectionPage,
  home,
  shop,
  story,
  detail,
  bindShop,
  catalogClick,
  suggestions,
  bindPin,
} from "./catalog.js";
import { cart, checkout, bindBag, bindCheckout, showBag, redraw, persist, wish, add } from "./bag.js";
import { price } from "./commerce.js";

const mount = $("#app"),
  initialHero = $(".hero")?.outerHTML;
const account = () => import("./account.js");
const theme = () => document.documentElement.dataset.theme === "dark";
const navIcon = (url, name, label, extra = "") =>
  `<a href="${url}" class="round" aria-label="${label}" title="${label}">${icon(name)}${extra}</a>`;
const themeToggle = () =>
  button(theme() ? "sun" : "moon", theme() ? "Light mode" : "Dark mode", "data-theme-toggle");
const header = () => {
  $("#compact").innerHTML =
    button("menu", "Open menu", 'id="open-drawer-btn"') +
    button("search", "Search", 'data-open="search" aria-controls="search" aria-expanded="false"');
  $(".tools").innerHTML =
    button("search", "Search", 'data-open="search" aria-controls="search" aria-expanded="false"') +
    button("user", "Account", 'data-open="user" aria-controls="user" aria-expanded="false"') +
    navIcon("/wishlist", "heart", "Wishlist", '<span class="badge" id="wishlist-badge"></span>') +
    `<button class="round" data-bag aria-label="Shopping bag" title="Shopping bag">${icon("bag")}<span class="badge" id="cart-badge"></span></button>` +
    themeToggle();
  $("#bottom").innerHTML = [
    ["/", "home", "Home"],
    ["/shop", "grid", "Shop"],
    ["/wishlist", "heart", "Wishlist"],
    ["/cart", "bag", "Bag"],
    ["/account", "user", "Account"],
  ]
    .map(
      ([url, i, t]) =>
        `<a href="${url}">${icon(i)}${t}${i === "bag" || i === "heart" ? `<span class="badge" data-count="${i}"></span>` : ""}</a>`,
    )
    .join("");
  counts();
};
function counts() {
  const qty = s.cart.reduce((sum, x) => sum + Number(x.qty), 0);
  const saved = s.ready ? s.wishlist.filter(product).length : s.wishlist.length;
  $$('#cart-badge,[data-count="bag"]').forEach((el) => (el.textContent = qty || ""));
  $$('#wishlist-badge,[data-count="heart"]').forEach((el) => (el.textContent = saved || ""));
  $$("[data-wish]").forEach((el) => {
    const p = product(el.dataset.wish);
    if (p && s.wishlist.includes(p.id) !== (el.getAttribute("aria-pressed") === "true"))
      el.outerHTML = heart(p);
  });
  $$("#bottom a,.desktop-nav a").forEach((a) => {
    a.classList.toggle(
      "active",
      a.pathname === location.pathname && (!a.search || a.search === location.search),
    );
  });
}
const categoryLinks = () => s.categories.map((c) => link(path("category", c.slug), c.name)).join("") +
  s.collections.map(c=>link(path("collection",c.slug),c.name)).join("");
const support = () =>
  [
    s.store.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.store.email)
      ? link("mailto:" + s.store.email, s.store.email)
      : "",
    s.store.phone ? link("tel:" + s.store.phone.replace(/[^\d+]/g, ""), s.store.phone) : "",
  ].join("");
function menus() {
  const a = s.store.announcement;
  $("#store-announcement").innerHTML =
    a && !a.startsWith("Complimentary Express Shipping")
      ? esc(a)
      : delivery()
        ? icon("truck") + esc(delivery())
        : "Welcome to VELORA";
  $("#menu").innerHTML =
    `<div class="wrap mega"><div><span class="kicker">Collections</span>${link("/shop", "Shop All")}${link("/shop?sort=new", "New Arrivals")}${categoryLinks()}</div>${s.categories
      .slice(0, 3)
      .map(
        (c) =>
          `<a href="${path("category", c.slug)}"><img src="${img(c.image || s.products.find((p) => p.categorySlug === c.slug)?.images?.[0])}" alt="" loading="lazy">${esc(c.name)}</a>`,
      )
      .join("")}</div>`;
  const cms=s.store.cms;
  const nav=$(".desktop-nav");
  if(cms?.navigation) {
    const shop=nav.querySelector("[data-open=menu]").outerHTML;
    nav.innerHTML=shop+cms.navigation.map(n=>link(n.path,n.label)).join("");
  }
  const brand=$(".header-inner .brand");
  brand.innerHTML=cms?.logo ? `<img class="store-logo" src="${img(cms.logo)}" alt="VELORA">` : "VELORA";
  const favicon=$('link[rel="icon"]');
  if(favicon) favicon.href=cms?.favicon ? img(cms.favicon) : "/favicon.svg";
  $("#user").innerHTML =
    (s.user
      ? link("/account", "My Account") + link("/orders", "Orders") + "<button data-logout>Sign out</button>"
      : link("/login", "Sign in") + link("/register", "Create account")) + link("/track-order", "Track order");
  const email = $("#newsletter input")?.value;
  const socials = ["Instagram", "Facebook", "Pinterest", "YouTube"]
    .filter((k) => secure(s.store[k]))
    .map((k) => link(s.store[k], k))
    .join("");
  $("footer").innerHTML = `<section class="newsletter-band"><div class="wrap">
    <div><span class="kicker">The VELORA journal</span><h2>Velora letters</h2><p>Receive collection news and offers by email.</p></div>
    <form id="newsletter" class="row"><input type="email" required name="email" aria-label="Email for newsletter" placeholder="Email address" autocomplete="email">${button("arrow", "Subscribe").replace('type="button"', 'type="submit"')}</form>
    </div></section><div class="wrap">
    <div class="footer-main"><div><a href="/" class="brand">${cms?.logo ? `<img class="store-logo" src="${img(cms.logo)}" alt="VELORA">` : "VELORA"}</a><p>${esc(cms?.footer || "A considered edit for everyday living.")}</p><div class="row">${socials}</div></div>
    <div><h2>Shop</h2>${link("/shop", "All products")}${link("/shop?sort=new", "New arrivals")}${categoryLinks()}${link("/story", "Our story")}</div>
    <div><h2>Customer care</h2>${link("/account", "My Account")}${link("/track-order", "Track Order")}${link("/orders", "Order history")}${link("/support", "Contact & help")}${support()}</div>
    <div><h2>Information</h2>${link("/shipping", "Shipping")}${link("/returns", "Returns & refunds")}${link("/payments", "Payment methods")}${(cms?.pages || []).map(p=>link("/page/"+p.slug,p.title)).join("")}</div></div>
    <div class="legal row"><span>© ${new Date().getFullYear()} VELORA</span>${[
      ["privacy", "Privacy"],
      ["terms", "Terms"],
      ["shipping", "Shipping"],
      ["returns", "Returns & refunds"],
    ]
      .map(([url, t]) => link("/" + url, t))
      .join("")}
    <a href="/payments">${
      paymentOptions()
        .map((m) => `<span class="payment">${esc(m)}</span>`)
        .join("") || "Payments"
    }</a></div></div>`;
  if (email) $("#newsletter input").value = email;
  $("#newsletter").onsubmit = (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    busy(form, async (d) => {
      await call("subscribe", d);
      form.reset();
      toast("You’re on the list.");
    });
  };
  counts();
}
function panels(id) {
  $$("header .panel").forEach((el) => (el.hidden = el.id !== id));
  $$("[data-open]").forEach((b) => b.setAttribute("aria-expanded", b.dataset.open === id));
  if (id === "search") {
    $("#search-input").focus();
    suggestions($("#search-input").value);
  }
}
const info = {
  shipping: ["Shipping", "shippingPolicy"],
  returns: ["Returns & refunds", "returnPolicy"],
  terms: ["Terms & conditions", "terms"],
  privacy: ["Privacy policy", "privacy"],
  support: ["Customer care", "support"],
  payments: ["Payment methods", "payments"],
};
const titles = {
  "/": "Elegance in Every Detail",
  "/shop": "Shop",
  "/story": "Our story",
  "/cart": "Shopping bag",
  "/checkout": "Checkout",
  "/orders": "Your orders",
  "/track-order": "Track order",
  "/wishlist": "Wishlist",
  "/account": "My account",
  "/login": "Sign in",
  "/register": "Register",
};
function meta(route, item, category) {
  const title =
    item?.seoTitle || item?.title ||
    category?.name ||
    (route === "/" && s.store.seoTitle) ||
    titles[route] ||
    info[route.slice(1)]?.[0] ||
    (route.startsWith("/admin")
      ? "Studio"
      : route.startsWith("/order/")
        ? "Order details"
        : "Page unavailable");
  const description = String(
    item?.seoDescription || item?.description || (route === "/" && s.store.seoDescription) ||
      "Explore the VELORA collection. Discover new arrivals and thoughtful essentials for everyday living.",
  ).slice(0, 160);
  const url = location.origin + route;
  document.title = title + " — VELORA";
  const set = (tag, key, v, attr, value) => {
    let el = $(tag + "[" + key + '="' + v + '"]', document.head);
    if (!el) {
      el = document.createElement(tag);
      el.setAttribute(key, v);
      document.head.append(el);
    }
    el.setAttribute(attr, value);
  };
  set("link", "rel", "canonical", "href", url);
  set("meta", "name", "description", "content", description);
  set(
    "meta",
    "name",
    "robots",
    "content",
    item || category || ["/", "/shop", "/story"].includes(route) ? "index,follow" : "noindex,follow",
  );
  for (const [k, v] of Object.entries({
    title: document.title,
    url,
    description,
    type: item ? "product" : "website",
    image: /^https:/.test(item?.images?.[0]) ? item.images[0] : location.origin + "/season-arcade.webp",
  }))
    set("meta", "property", "og:" + k, "content", v);
  const schema = $("#schema") || document.createElement("script");
  schema.id = "schema";
  schema.type = "application/ld+json";
  const nodes = [
    { "@type": "Organization", name: "VELORA", url: location.origin },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: location.origin },
        ...(route === "/" ? [] : [{ "@type": "ListItem", position: 2, name: title, item: url }]),
      ],
    },
  ];
  if (item)
    nodes.push({
      "@type": "Product",
      name: title,
      description,
      image: item.images?.filter((u) => /^https:/.test(u)),
      offers: {
        "@type": "Offer",
        priceCurrency: "INR",
        price: price(item),
        availability: "https://schema.org/" + (item.stock > 0 ? "InStock" : "OutOfStock"),
        url,
      },
    });
  schema.textContent = JSON.stringify({ "@context": "https://schema.org", "@graph": nodes });
  document.head.append(schema);
}
function reveal() {
  if (!("IntersectionObserver" in window) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const io = new IntersectionObserver((entries) =>
    entries.forEach((e) => {
      if (e.isIntersecting) {
        e.target.classList.add("appear");
        io.unobserve(e.target);
      }
    }),
  );
  $$(".reveal").forEach((el) => io.observe(el));
}
let version = 0,
  currentAdmin;
async function render() {
  clearPage();
  const v = ++version;
  const route = location.pathname.replace(/\/+$/, "") || "/",
    key = route.slice(1);
  let slug = "";
  try {
    slug = decodeURIComponent(route.split("/")[2] || "");
  } catch {}
  const item = route.startsWith("/product/") ? s.products.find((p) => (p.slug || p.id) === slug) : null;
  const category = route.startsWith("/category/") ? s.categories.find((c) => c.slug === slug) :
    route.startsWith("/collection/") ? s.collections.find(c=>c.slug === slug) : null;
  meta(route, item, category);
  counts();
  document.body.classList.toggle("studio", route.startsWith("/admin"));
  document.body.classList.toggle("home-page", route === "/");
  if(s.store.maintenanceMode && (route==="/" || /^\/(shop|category|collection|product|cart|checkout)(\/|$)/.test(route))) {
    mount.innerHTML=section("Store temporarily unavailable",'<p>Please check back soon. You can still view your orders in your account.</p>');
    return;
  }
  if (route === "/") {
    if (!$("#home-sections")) mount.innerHTML = initialHero + '<div id="home-sections"></div>';
    if (!s.ready && !s.error) $("#home-sections").innerHTML = skeleton();
    else {
      home();
      reveal();
    }
    return;
  }
  let html, bind;
  try {
    if(route.startsWith("/page/")) {
      const page=s.store.cms?.pages?.find(p=>p.slug===slug);
      html=page ? section(page.title,`<p class="pre">${esc(page.body)}</p>`) : empty("Page unavailable");
    }
    else if (route === "/story") html = story();
    else if (route === "/shop" || route.startsWith("/category/")) {
      html = shop(slug);
      bind = bindShop;
    } else if (route.startsWith("/collection/")) {
      html = collectionPage(category);
    } else if (route.startsWith("/product/")) {
      html = detail(item);
      bind = bindPin;
    } else if (Object.hasOwn(info, key)) {
      const [name, k] = info[key],
        text = s.store[k];
      const copy =
        key === "payments"
          ? paymentOptions().join(" · ")
          : key === "shipping"
            ? [
                delivery(),
                s.store.shippingCharge != null ? "Standard delivery fee ₹" + s.store.shippingCharge : "",
                text,
              ]
                .filter(Boolean)
                .join("\n")
            : text;
      html = section(
        name,
        `<div class="stack narrow"><p class="pre">${esc(copy || (key === "support" ? "Find your order status or manage your account." : "The store has not published these terms yet."))}</p>${support()}${link("/track-order", "Track order →", "under")}${link("/account", "My account →", "under")}</div>`,
      );
    } else if (!s.authReady || (!s.ready && !s.error && ["/checkout", "/cart", "/wishlist"].includes(route)))
      html = skeleton();
    else if (route === "/cart") {
      html = cart();
      bind = () => bindBag(mount);
    } else if (route === "/checkout") {
      html = checkout();
      bind = bindCheckout;
    } else if (route === "/unsubscribe") {
      html = section("Unsubscribe from VELORA Letters",
        '<form id="unsubscribe-form" class="stack narrow"><p>Confirm to stop receiving newsletter emails.</p><button class="btn" type="submit">Unsubscribe</button></form>');
      bind = () => {
        const form = $("#unsubscribe-form");
        form.onsubmit = async (event) => {
          event.preventDefault();
          const button = $("button", form);
          button.disabled = true;
          try {
            await call("unsubscribe", { token: new URLSearchParams(location.search).get("token") });
            form.innerHTML = "<p role=\"status\">You have been unsubscribed.</p>";
          } catch (error) {
            toast(error.message || "Could not unsubscribe. Please try again.");
            button.disabled = false;
          }
        };
      };
    } else if (route === "/wishlist") {
      const list = s.wishlist.map(product).filter(Boolean);
      html = section(
        "Wishlist",
        list.length ? grid(list) : empty("Save your favourites", "Use the heart on a product to find it here."),
      );
    } else if (route.startsWith("/admin")) {
      if (!s.user) {
        const a = await account();
        html = a.authScreen(false, true);
        bind = a.bindAuth;
      } else if (!s.profile) {
        html = `<section class="empty"><h2>Could not verify access</h2><p>We couldn't load your account. Check your connection and try again.</p><button class="btn" data-reload>Try again</button><button class="under" data-switch-user>Switch account</button></section>`;
      } else if (!isStaff(s.profile)) {
        html = `<section class="empty"><h2>Access restricted</h2><p>${esc(s.user.email)} does not have administrator access.</p><button class="btn" data-switch-user>Switch account</button>${link("/account", "My account", "under")}</section>`;
      } else if (s.user.emailVerified === false) {
        html = `<section class="empty"><h2>Verify your email</h2><p>Verify your administrator email to access Studio.</p>${link("/account","Open account","btn")}</section>`;
      } else {
        currentAdmin = await import("./admin.js");
        ({ html, bind } = await currentAdmin.admin(route));
      }
    } else {
      const a = await account();
      if (route === "/login" || route === "/register") {
        if (s.user) {
          go(a.next());
          return;
        }
        html = a.authScreen(route === "/register");
        bind = a.bindAuth;
      } else if (route === "/account") {
        html = a.dashboard();
        bind = a.bindDashboard;
      } else if (route === "/orders") ({ html, bind } = a.orders());
      else if (route === "/track-order") {
        html = a.tracker();
        bind = () =>
          ($("#track-form").onsubmit = (e) => {
            e.preventDefault();
            go(path("order", e.target.elements.id.value.trim().replace(/^#/, "")));
          });
      } else if (route.startsWith("/order/")) ({ html, bind } = await a.order(slug));
      else html = empty("404 · Page not found", "This page may have moved.", "/", "Return home");
    }
    if (v !== version) return;
    mount.innerHTML = html;
    bind?.();
    reveal();
  } catch (error) {
    if (v === version)
      mount.innerHTML = `<div class="empty"><h2>Unable to load this page</h2><p>${esc(error.message)}</p><button class="btn" data-reload>Try again</button></div>`;
  }
}
function routeChange() {
  panels();
  close();
  if (/^#\/(?![/\\])/.test(location.hash)) history.replaceState(null, "", location.hash.slice(1));
  mount.innerHTML = skeleton();
  window.scrollTo({ top: 0, behavior: "instant" });
  mount.focus({ preventScroll: true });
  render();
}
window.addEventListener("navigate", (e) => {
  const dest = new URL(e.detail, location.origin);
  if (dest.origin !== location.origin) return;
  history.pushState(null, "", dest);
  routeChange();
});
window.addEventListener("popstate", routeChange);
window.addEventListener("hashchange", () => {
  if (location.hash.startsWith("#/")) routeChange();
});
window.addEventListener("refreshview", render);
window.addEventListener("bagchange", counts);
const updateHeader = () => $(".site-header").classList.toggle("scrolled", window.scrollY > 24);
window.addEventListener("scroll", updateHeader, { passive: true });
updateHeader();
window.addEventListener("unhandledrejection", (e) => toast(e.reason?.message || "Please try again."));
document.addEventListener(
  "error",
  (e) => {
    if (e.target instanceof HTMLImageElement && !e.target.src.endsWith("/placeholder.svg")) {
      e.target.removeAttribute("srcset");
      e.target.src = "/placeholder.svg";
    }
  },
  true,
);
$("#search-input").oninput = (e) => suggestions(e.target.value);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") panels();
  if (e.key === "Enter" && e.target.id === "search-input") go("/shop?q=" + encodeURIComponent(e.target.value));
});
document.addEventListener("click", async (e) => {
  const a = e.target.closest("a");
  if (
    a &&
    a.origin === location.origin &&
    a.getAttribute("href")?.startsWith("/") &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.shiftKey &&
    !a.download
  ) {
    e.preventDefault();
    go(a.pathname + a.search);
    return;
  }
  if (!e.target.closest("header")) panels();
  if (e.target === $("#overlay")) {
    close();
    return;
  }
  const b = e.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  if ("close" in d) close();
  else if ("panelClose" in d) panels();
  else if ("reload" in d) location.reload();
  else if (d.open) panels($("#" + d.open).hidden ? d.open : null);
  else if ("themeToggle" in d) {
    document.documentElement.dataset.theme = theme() ? "light" : "dark";
    try {
      localStorage.theme = document.documentElement.dataset.theme;
    } catch {}
    $$("[data-theme-toggle]").forEach((el) => (el.outerHTML = themeToggle()));
  } else if (b.id === "open-drawer-btn")
    modal(
      "VELORA",
      `<nav class="stack mobile-nav">${link("/shop", "Shop All")}${link("/shop?sort=new", "New Arrivals")}${categoryLinks()}${s.store.cms?.navigation ? s.store.cms.navigation.map(n=>link(n.path,n.label)).join("") : link("/story","Our Story")}${link("/track-order", "Track Order")}${link("/account", "My Account")}${themeToggle()}</nav>`,
      "left drawer",
    );
  else if ("switchUser" in d) {
    await signOut(auth);
    go("/admin");
  } else if ("logout" in d) {
    await signOut(auth);
    go("/");
  } else if ("reset" in d) await (await account()).reset();
  else if ("bag" in d) showBag();
  else if (d.wish) await wish(d.wish);
  else await catalogClick(b, add);
});
let liveStore={}, previewChannel, previewContent;
function applyStorePreview() {
  s.store=previewContent && isStaff(s.profile) && s.user?.emailVerified
    ? {...liveStore,cms:previewContent,heroSlides:previewContent.heroSlides,announcement:previewContent.announcement,
      bannerText:previewContent.bannerText,bannerImage:previewContent.bannerImage,seoTitle:previewContent.seoTitle,seoDescription:previewContent.seoDescription}
    : liveStore;
}
function stopPreview() {
  previewChannel?.close();previewChannel=null;previewContent=null;
  sessionStorage.removeItem("velora:cmsPreview");$(".preview-notice")?.remove();applyStorePreview();
}
function startPreview() {
  const token=new URLSearchParams(location.search).get("studioPreview");
  let saved;try{saved=JSON.parse(sessionStorage.getItem("velora:cmsPreview") || "null");}catch{}
  if(!isStaff(s.profile) || !s.user?.emailVerified || !saved || (token && token!==saved.token) || previewChannel)return;
  previewContent=saved.content;applyStorePreview();
  previewChannel=new BroadcastChannel("velora-cms-"+saved.token);
  previewChannel.onmessage=e=>{previewContent=e.data;sessionStorage.setItem("velora:cmsPreview",JSON.stringify({token:saved.token,content:e.data}));
    applyStorePreview();updateCatalog(true);};
  const bar=document.createElement("div");bar.className="preview-notice";
  bar.innerHTML='Storefront preview <button type="button">Exit preview</button>';
  document.body.prepend(bar);$("button",bar).onclick=()=>{stopPreview();location.replace("/");};
}
let personal = [],
  generation = 0;
onAuthStateChanged(auth, async (user) => {
  const token = ++generation,
    signedOut = Boolean(s.user && !user);
  personal.forEach((fn) => fn());
  personal = [];
  if (s.user) {
    ++version;
    clearPage();
    close();
    mount.replaceChildren();
    sessionStorage.removeItem("velora-pending");
  }
  if(previewChannel) stopPreview();
  s.user = user;
  s.profile = null;
  s.authReady = false;
  s.coupon = null;
  s.cart = read("bag");
  s.wishlist = read("wishlist");
  if (user) {
    try {
      const uid = user.uid,
        ref = doc(db, "users", uid);
      const profile = await getDoc(ref);
      if (token !== generation) return;
      const data = profile.data() || {
        uid,
        email: user.email,
        name: sessionStorage.getItem("registration-name") || user.displayName || user.email.split("@")[0],
        role: "customer",
        addresses: [],
        createdAt: serverTimestamp(),
      };
      if (!profile.exists()) await setDoc(ref, data);
      if (token !== generation) return;
      if (data.archived) {
        await signOut(auth);
        toast("This account has been disabled. Contact store support.");
        return;
      }
      s.profile = data;
      startPreview();
      // A cart read failure must not discard the verified account role.
      const updateRole = (profile) => {
        if (token !== generation || JSON.stringify([profile?.role,profile?.permissions,profile?.archived]) ===
          JSON.stringify([s.profile?.role,s.profile?.permissions,s.profile?.archived])) return;
        if (profile?.archived) {
          signOut(auth).then(() => toast("This account has been disabled. Contact store support."));
          return;
        }
        s.profile = profile || null;
        if(previewChannel && !isStaff(s.profile)) stopPreview();
        if (location.pathname.startsWith("/admin")) close();
        if (s.authReady && (location.pathname.startsWith("/admin") || location.pathname === "/account"))
          render();
      };
      personal.push(
        onSnapshot(
          ref,
          (snap) => {
            if (!snap.metadata?.hasPendingWrites) updateRole(snap.data());
          },
          () => updateRole(null),
        ),
      );
      const [bag, wishes] = await Promise.all([
        getDoc(doc(db, "carts", uid)),
        getDoc(doc(db, "wishlists", uid)),
      ]);
      if (token !== generation) return;
      const local = s.cart,
        dirty = local.length || s.wishlist.length;
      s.cart = bag.data()?.items || [];
      for (const i of local) {
        const line = s.cart.find((x) => x.productId === i.productId && (x.variant || "") === (i.variant || ""));
        if (line) line.qty += i.qty;
        else s.cart.push(i);
      }
      s.wishlist = [...new Set([...s.wishlist, ...(wishes.data()?.productIds || [])])];
      if (dirty) {
        await persist();
        save("bag", []);
        save("wishlist", []);
      }
      if (token !== generation) return;
      for (const [group, key, field] of [
        ["carts", "cart", "items"],
        ["wishlists", "wishlist", "productIds"],
      ]) {
        personal.push(
          onSnapshot(
            doc(db, group, uid),
            (snap) => {
              if (token !== generation || snap.metadata?.hasPendingWrites) return;
              const next = snap.data()?.[field] || [];
              if (JSON.stringify(s[key]) === JSON.stringify(next)) return;
              s[key] = next;
              counts();
              if (location.pathname === "/wishlist") render();
              else redraw();
            },
            () => toast("Could not sync your account."),
          ),
        );
      }
    } catch {
      toast("Account sync failed. Please reload before ordering.");
    }
  }
  if (token !== generation) return;
  s.authReady = true;
  if (user || signedOut) menus();
  if (location.pathname !== "/" || user || signedOut) render();
});
const ready = new Set();
let catalogFrame = 0;
function updateCatalog(wasReady) {
  if (catalogFrame) return;
  catalogFrame = requestAnimationFrame(() => {
    catalogFrame = 0;
    menus();
    const r = location.pathname;
    // Initial catalog snapshots must not replace a partially filled sign-in
    // form or interrupt a live payment upload when opening a deep link.
    if ($("#login-form,#register-form,#order-details")) return;
    if (
      !wasReady ||
      r === "/" ||
      r === "/wishlist" ||
      r === "/cart" ||
      r === "/shop" ||
      /^\/(category|collection|product)\//.test(r)
    ) {
      const choice = $$("main [data-variant][aria-pressed=true]").map((b) => [b.name, b.dataset.variant]);
      const qty = $("#pd-qty")?.value;
      const input = $("main :focus"),
        pos = input?.selectionStart;
      render().then(() => {
        for (const [name, value] of choice) {
          const b = $$("main [data-variant]").find((el) => el.name === name && el.dataset.variant === value);
          if (b) b.click();
        }
        if (qty && $("main #pd-qty")) $("main #pd-qty").value = qty;
        if (input?.id === "shop-search") {
          const field = $("#shop-search");
          field?.focus();
          field?.setSelectionRange(pos, pos);
        }
      });
    } else if (r === "/checkout") redraw();
    if ($(".bag-drawer[open]")) showBag();
  });
}
if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
for (const key of ["products", "categories", "collections", "reviews", "store"]) {
  const source =
    key === "store"
      ? doc(db, "settings", "store")
      : key === "reviews"
        ? query(collection(db, key), where("approved", "==", true))
        : collection(db, key);
  onSnapshot(
    source,
    (snap) => {
      if (key === "store") {liveStore=snap.data() || {};applyStorePreview();}
      else {
        const all = rows(snap);
        s[key] = all.filter((x) => !x.archived);
        if (key === "products" || key === "categories") s["all" + key] = all;
        if (key === "products") window.dispatchEvent(new Event("productschange"));
      }
      ready.add(key);
      const wasReady = s.ready;
      s.ready = ready.has("categories") && ready.has("products") && ready.has("store");
      if (s.ready) updateCatalog(wasReady);
    },
    () => {
      if (key === "reviews" || key === "collections") return;
      menus();
      s.error = true;
      render();
    },
  );
}
header();
if (location.hash.startsWith("#/")) routeChange();
else if (location.pathname !== "/") {
  menus();
  render();
} else if (!$("#schema")) meta("/");
