import { auth, db, onAuthStateChanged, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, signOut, sendPasswordResetEmail,
  GoogleAuthProvider, signInWithPopup, updateProfile, collection, doc,
  getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, query, where,
  serverTimestamp, runTransaction, writeBatch } from "./firebase.js";

const MERCHANT_UPI_ID = import.meta.env.VITE_MERCHANT_UPI_ID?.trim() || "";

// =========================================================================
// 2. APPLICATION STATE & UTILITIES
// =========================================================================
const DEFAULT_ANNOUNCEMENT = "Complimentary Express Shipping on orders above ₹1,999 • Curated Craftsmanship";
const state = {
  user: null,
  profile: null,
  storeSettings: {
    storeName: "VELORA",
    announcement: DEFAULT_ANNOUNCEMENT,
    gstPercent: 18,
    shippingCharge: 99,
    freeShippingThreshold: 1999,
    heroTitle: "Timeless Essentials, Thoughtfully Crafted.",
    heroSubtitle: "Discover small-batch goods designed for everyday living with effortless shopping and fast delivery.",
    heroImage: "/store.jpg",
    promoText: "Use code WELCOME10 for 10% off your first order",
    upiId: MERCHANT_UPI_ID
  },
  catalogStatus: "loading",
  categories: [],
  products: [],
  cart: [],
  wishlist: [],
  recentlyViewed: [],
  adminOrdersCache: [],
  adminCustomersCache: [],
  customerOrdersCache: []
};

const esc = (str = "") => String(str)
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#39;");

const slugify = (s = "") => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const money = (n = 0) => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });

function toast(msg, type = "default") {
  const stack = document.getElementById("toast-stack");
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.innerHTML = `<span>${esc(msg)}</span><button style="color:#fff;font-weight:700;" aria-label="Close">✕</button>`;
  el.querySelector("button").onclick = () => el.remove();
  stack.appendChild(el);
  setTimeout(() => el.remove(), 5000);
}

function openModal(title, bodyHTML) {
  const backdrop = document.getElementById("modal-backdrop");
  const box = document.getElementById("modal-box");
  box.innerHTML = `
    <div class="modal-head">
      <h3>${esc(title)}</h3>
      <button class="icon-btn" id="close-modal-btn">✕</button>
    </div>
    <div>${bodyHTML}</div>
  `;
  backdrop.classList.add("open");
  document.getElementById("close-modal-btn").onclick = closeModal;
}

function closeModal() {
  document.getElementById("modal-backdrop").classList.remove("open");
}
document.getElementById("modal-backdrop").addEventListener("click", (e) => {
  if (e.target.id === "modal-backdrop") closeModal();
});

function navigate(path) {
  window.location.hash = "#" + path;
}

function compressImageFile(file, maxWidth = 1200, quality = 0.82) {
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
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function renderUpiQr(amount) {
  const qrBox = document.getElementById("upi-qr-canvas");
  const amtEl = document.getElementById("upi-qr-amount");
  const deepLinkBtn = document.getElementById("upi-deeplink-btn");
  if (!qrBox) return;

  const upiId = state.storeSettings.upiId || MERCHANT_UPI_ID;
  const storeName = state.storeSettings.storeName || "VELORA";
  const amtStr = Number(amount || 0).toFixed(2);
  const upiUri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(storeName)}&am=${amtStr}&cu=INR&tn=${encodeURIComponent(storeName + " Order Payment")}`;

  if (amtEl) amtEl.textContent = money(amount);
  if (deepLinkBtn) deepLinkBtn.href = upiUri;

  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-label", "Scan to pay via UPI");
  qrBox.replaceChildren(canvas);
  import("qrcode").then(({ default: QRCode }) =>
    QRCode.toCanvas(canvas, upiUri, { margin: 3, width: 200, errorCorrectionLevel: "M" })
  ).catch(() => { canvas.replaceWith("Use the UPI ID above to pay."); });
}

function updateHeaderUI() {
  const cartQty = state.cart.reduce((sum, i) => sum + (i.qty || 1), 0);
  const cBadge = document.getElementById("cart-badge");
  cBadge.textContent = cartQty;
  cBadge.style.display = cartQty > 0 ? "flex" : "none";

  const wBadge = document.getElementById("wishlist-badge");
  wBadge.textContent = state.wishlist.length;
  wBadge.style.display = state.wishlist.length > 0 ? "flex" : "none";

  const authBtn = document.getElementById("header-auth-btn");
  const adminNav = document.getElementById("nav-admin-link");
  const mobileAdmin = document.getElementById("mobile-admin-link");
  if (state.user) {
    authBtn.querySelector("span").textContent = state.profile?.name?.split(" ")[0] || "Account";
    authBtn.href = "#/account";
  } else {
    authBtn.querySelector("span").textContent = "Sign In";
    authBtn.href = "#/login";
  }
  authBtn.setAttribute("aria-label", state.user ? "My Account" : "Sign In");
  document.getElementById("drawer-brand").textContent = state.storeSettings.storeName || "VELORA";
  const isAdmin = state.profile?.role === "admin";
  adminNav.style.display = isAdmin ? "inline-block" : "none";
  mobileAdmin.style.display = isAdmin ? "block" : "none";

  document.getElementById("brand-name").textContent = state.storeSettings.storeName || "VELORA";
  document.getElementById("footer-brand").textContent = state.storeSettings.storeName || "VELORA";
  const { announcement, freeShippingThreshold } = state.storeSettings;
  document.getElementById("store-announcement").textContent = announcement === DEFAULT_ANNOUNCEMENT
    ? "Complimentary Express Shipping on orders above " + money(freeShippingThreshold)
    : (announcement || "");

  const mega = document.getElementById("mega-menu-cats");
  if (mega) {
    mega.innerHTML = `<a href="#/shop" class="mega-item"><div><strong>All Products</strong><div style="font-size:0.78rem;color:var(--muted);">Browse entire catalog</div></div></a>` +
      state.categories.map(c => `
        <a href="#/category/${esc(c.slug)}" class="mega-item">
          <img src="${esc(c.image || '/placeholder.svg')}" alt="${esc(c.name)}" />
          <div><strong>${esc(c.name)}</strong><div style="font-size:0.78rem;color:var(--muted);">Explore collection</div></div>
        </a>
      `).join("");
  }
}

// =========================================================================
// 3. SERVICES LAYER
// =========================================================================
const Services = {
  async uploadImageSmart(file) {
    // Use compact Firestore images without publishing an upload token.
    const image = await compressImageFile(file, 1000, 0.8);
    return image.length < 360000 ? image : compressImageFile(file, 720, 0.68);
  },

  async loadStoreSettings() {
    try {
      const snap = await getDoc(doc(db, "settings", "store"));
      if (snap.exists()) {
        state.storeSettings = { ...state.storeSettings, ...snap.data() };
        if (state.storeSettings.heroImage?.startsWith("https://images.unsplash.com/photo-1441986300917-64674bd600d8?")) {
          state.storeSettings.heroImage = "/store.jpg";
        }
      }
    } catch (err) {
      console.warn("Settings load skipped:", err.message);
    }
  },

  async loadCatalog() {
    try {
      const [catSnap, prodSnap] = await Promise.all([
        getDocs(collection(db, "categories")),
        getDocs(collection(db, "products"))
      ]);
      state.categories = catSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      state.products = prodSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      for (const item of state.cart) {
        const product = state.products.find(p => p.id === item.productId);
        if (product) item.image = product.images?.[0] || "";
      }
      state.catalogStatus = "ready";
      updateHeaderUI();
    } catch (err) {
      state.catalogStatus = "error";
      console.warn("Catalog load error:", err.message);
    }
  },

  async loadUserData(uid, guestCart = []) {
    if (!uid) return;
    const userRef = doc(db, "users", uid);
    const uSnap = await getDoc(userRef);
    if (uSnap.exists()) {
      state.profile = { id: uSnap.id, ...uSnap.data() };
    }
    try {
      const [cartSnap, wishSnap] = await Promise.all([
        getDoc(doc(db, "carts", uid)),
        getDoc(doc(db, "wishlists", uid))
      ]);
      if (state.user?.uid !== uid) return;
      state.cart = cartSnap.exists() ? (cartSnap.data().items || []) : [];
      for (const item of state.cart) {
        item.image ||= state.products.find(p => p.id === item.productId)?.images?.[0] || "";
      }
      for (const item of guestCart) {
        const existing = state.cart.find(x => x.productId === item.productId && x.variant === item.variant);
        if (existing) {
          const product = state.products.find(p => p.id === item.productId);
          existing.qty = Math.min(product?.stock ?? Infinity, existing.qty + item.qty);
        } else {
          state.cart.push(item);
        }
      }
      state.wishlist = wishSnap.exists() ? (wishSnap.data().productIds || []) : [];
      if (guestCart.length) await this.saveCart();
    } catch (e) {
      console.warn("Cart/Wishlist read warning:", e.message);
    }
    updateHeaderUI();
  },

  async saveCart() {
    updateHeaderUI();
    if (!state.user) return;
    await setDoc(doc(db, "carts", state.user.uid), {
      // Keep inline image data out of cart documents. Reuse the catalog when rendering.
      items: state.cart.map(item => item.image?.startsWith("data:") ? { ...item, image: "" } : item),
      updatedAt: serverTimestamp()
    }, { merge: true });
  },

  async addToCart(product, qty = 1, variant = "") {
    if (product.stock <= 0) return toast("This item is out of stock.", "error");
    const finalPrice = calcFinalPrice(product);
    const idx = state.cart.findIndex(i => i.productId === product.id && i.variant === variant);
    if (idx > -1) {
      state.cart[idx].qty = Math.min(product.stock, state.cart[idx].qty + qty);
    } else {
      state.cart.push({
        productId: product.id,
        title: product.title,
        slug: product.slug,
        price: finalPrice,
        image: (product.images && product.images[0]) || "",
        variant,
        qty: Math.min(product.stock, qty)
      });
    }
    await this.saveCart();
    toast(`${product.title} added to cart`, "success");
  },

  async toggleWishlist(productId) {
    if (!state.user) {
      toast("Please sign in to save items to your wishlist.", "error");
      return navigate("/login");
    }
    const exists = state.wishlist.includes(productId);
    state.wishlist = exists
      ? state.wishlist.filter(id => id !== productId)
      : [...state.wishlist, productId];
    updateHeaderUI();
    await setDoc(doc(db, "wishlists", state.user.uid), {
      productIds: state.wishlist,
      updatedAt: serverTimestamp()
    }, { merge: true });
    toast(exists ? "Removed from wishlist" : "Saved to wishlist", "success");
  }
};

function calcFinalPrice(p) {
  const price = Number(p.price || 0);
  const disc = Number(p.discountPercent || 0);
  return disc > 0 ? Math.round(price * (1 - disc / 100)) : price;
}

onAuthStateChanged(auth, async (user) => {
  const guestCart = state.user ? [] : state.cart;
  state.user = user;
  if (user) {
    try {
      const uRef = doc(db, "users", user.uid);
      const snap = await getDoc(uRef);
      if (!snap.exists()) {
        await setDoc(uRef, {
          uid: user.uid,
          name: user.displayName || user.email.split("@")[0],
          email: user.email,
          role: "customer",
          addresses: [],
          createdAt: serverTimestamp()
        });
      }
      await Services.loadUserData(user.uid, guestCart);
    } catch (err) {
      console.warn("User sync error:", err.message);
    }
  } else {
    state.profile = null;
    state.cart = guestCart;
    state.wishlist = [];
  }
  updateHeaderUI();
  if (user || !["#/login", "#/register", "#/track-order"].includes(location.hash)) renderRoute();
});

// =========================================================================
// 4. REUSABLE UI COMPONENTS
// =========================================================================
function productCardHTML(p) {
  const finalPrice = calcFinalPrice(p);
  const wished = state.wishlist.includes(p.id);
  const img = (p.images && p.images[0]) || "/placeholder.svg";
  const outOfStock = Number(p.stock || 0) <= 0;
  return `
    <article class="product-card">
      <div class="product-thumb">
        <a href="#/product/${esc(p.slug)}">
          <img src="${esc(img)}" alt="${esc(p.title)}" loading="lazy" />
        </a>
        <div class="product-badges">
          ${p.discountPercent > 0 ? `<span class="pill pill-accent">-${p.discountPercent}%</span>` : ""}
          ${outOfStock ? `<span class="pill pill-danger">Out of Stock</span>` : ""}
          ${p.featured && !outOfStock ? `<span class="pill">Featured</span>` : ""}
        </div>
        <button class="wish-float ${wished ? "active" : ""}" data-wish="${esc(p.id)}" title="Wishlist" aria-label="Wishlist" aria-pressed="${wished}">
          ${wished ? "♥" : "♡"}
        </button>
      </div>
      <div class="product-body">
        <div class="product-cat">${esc(p.categoryName || p.categorySlug || "Collection")}</div>
        <a href="#/product/${esc(p.slug)}" class="product-title">${esc(p.title)}</a>
        <div class="price-row">
          <span class="price-now">${money(finalPrice)}</span>
          ${p.discountPercent > 0 ? `<span class="price-old">${money(p.price)}</span>` : ""}
        </div>
        <button class="btn btn-primary btn-sm" style="width:100%;margin-top:6px;" data-quick-add="${esc(p.id)}" ${outOfStock ? "disabled" : ""}>
          ${outOfStock ? "Unavailable" : "Add to Cart"}
        </button>
      </div>
    </article>
  `;
}

function skeletonGridHTML(count = 4) {
  return `<div class="grid-4">${Array(count).fill(`<div class="skeleton" style="height:260px;"></div>`).join("")}</div>`;
}

// =========================================================================
// 5. ROUTE VIEWS (CUSTOMER + ADMIN)
// =========================================================================
function catalogNotice() {
  if (state.catalogStatus === "loading") return skeletonGridHTML();
  if (state.catalogStatus === "error") {
    return `<div class="collection-note"><h2>We couldn't load the collection</h2>
      <p>Check your connection and try again.</p>
      <button class="btn btn-primary" id="retry-catalog">Try again</button></div>`;
  }
  return `<div class="collection-note">
    <h2>New arrivals coming soon</h2>
    ${state.profile?.role === "admin" ?
      '<a class="btn btn-primary" href="#/admin/products">Add products</a>' :
      '<p>Join the newsletter to hear when the collection arrives.</p><button id="notify-me" class="btn btn-outline">Join newsletter →</button>'}
    </div>`;
}

const Views = {
  home() {
    const s = state.storeSettings;
    const trending = state.products.filter(p => p.trending).slice(0, 4);
    const bestSellers = state.products.filter(p => p.bestSeller).slice(0, 4);
    const featuredList = trending.length ? trending : state.products.slice(0, 4);
    const title = esc(s.heroTitle).replace(/, (.+)$/, ", <em>$1</em>");
    const icon = (paths) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
    return `
      <section class="hero">
        <img class="hero-visual" src="${esc(s.heroImage || '/store.jpg')}" alt="" fetchpriority="high" />
        <div class="v-wrap">
          <div class="hero-copy">
            <span class="hero-eyebrow">${esc(s.promoText || "New Collection")}</span>
            <h1>${title}</h1>
            <p>${esc(s.heroSubtitle)}</p>
            <div class="hero-actions">
              <a href="#/shop" class="btn btn-accent">Shop Collection
                ${icon('<path d="M3 12h17m-7-7 7 7-7 7"/>')}
              </a>
              <a href="#/track-order" class="btn btn-outline">Track Order</a>
            </div>
          </div>
        </div>
      </section>
      <div class="benefits">
        <div class="v-wrap">
          <div>
            ${icon('<path d="M2 17V5h13v12H8m7-9h4l3 5v4h-1m-6 0h1M2 17h1"/><circle cx="5.5" cy="17.5" r="2.5"/><circle cx="18.5" cy="17.5" r="2.5"/>')}
            <div><strong>Free Shipping</strong><span>On orders over ${money(s.freeShippingThreshold)}</span></div>
          </div>
          <div>
            ${icon('<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 9h20M6 15h4"/>')}
            <div><strong>Cash on Delivery</strong><span>Pay when your order arrives</span></div>
          </div>
          <a href="#/track-order">
            ${icon('<path d="m3 7 9-5 9 5v10l-9 5-9-5V7Zm0 0 9 5 9-5m-9 5v10M7.5 4.5l9 5V14"/>')}
            <div><strong>Order Tracking</strong><span>Follow your delivery</span></div>
          </a>
        </div>
      </div>

      ${state.categories.length ? `
        <section class="v-wrap v-section">
          <div class="v-section-head">
            <h2>Featured Categories</h2>
            <a href="#/shop" class="section-link">View all →</a>
          </div>
          <div class="grid-4">
            ${state.categories.slice(0, 4).map(c => `
              <a href="#/category/${esc(c.slug)}" class="cat-card">
                <img src="${esc(c.image || '/placeholder.svg')}" alt="" loading="lazy" />
                <div class="cat-card-body"><h3>${esc(c.name)}</h3><span>→</span></div>
              </a>
            `).join("")}
          </div>
        </section>` : ""}

      <section class="v-wrap v-section">
        ${featuredList.length ? `
          <div class="v-section-head">
            <h2>Trending &amp; New Arrivals</h2>
            <a href="#/shop" class="section-link">Explore shop →</a>
          </div>
          <div class="grid-4">${featuredList.map(productCardHTML).join("")}</div>
        ` : catalogNotice()}
      </section>

      ${bestSellers.length ? `
        <section class="v-wrap v-section">
          <div class="v-section-head"><h2>Best Sellers</h2></div>
          <div class="grid-4">${bestSellers.map(productCardHTML).join("")}</div>
        </section>` : ""}
    `;
  },

  shop(catSlug = null) {
    const params = new URLSearchParams(window.location.hash.split("?")[1] || "");
    const qText = (params.get("q") || "").toLowerCase();
    const sort = params.get("sort") || "newest";
    const maxPrice = Number(params.get("maxPrice") || 0);
    const page = Math.max(1, Number(params.get("page") || 1));
    const perPage = 8;

    let list = [...state.products];
    if (catSlug) {
      list = list.filter(p => p.categorySlug === catSlug || slugify(p.categoryName) === catSlug);
    }
    if (qText) {
      list = list.filter(p =>
        (p.title || "").toLowerCase().includes(qText) ||
        (p.description || "").toLowerCase().includes(qText) ||
        (p.categoryName || "").toLowerCase().includes(qText)
      );
    }
    if (maxPrice > 0) {
      list = list.filter(p => calcFinalPrice(p) <= maxPrice);
    }
    if (sort === "price-asc") list.sort((a, b) => calcFinalPrice(a) - calcFinalPrice(b));
    if (sort === "price-desc") list.sort((a, b) => calcFinalPrice(b) - calcFinalPrice(a));

    const totalPages = Math.max(1, Math.ceil(list.length / perPage));
    const paged = list.slice((page - 1) * perPage, page * perPage);
    const currentCat = state.categories.find(c => c.slug === catSlug);

    return `
      <div class="v-wrap v-section">
        <div class="v-section-head">
          <div>
            <h2>${currentCat ? esc(currentCat.name) : "Shop All Products"}</h2>
            <p>${list.length} product${list.length === 1 ? "" : "s"} found</p>
          </div>
          <select aria-label="Sort products" id="shop-sort" class="select" style="width:210px;max-width:100%;">
            <option value="newest" ${sort === "newest" ? "selected" : ""}>Sort: Featured / Newest</option>
            <option value="price-asc" ${sort === "price-asc" ? "selected" : ""}>Price: Low to High</option>
            <option value="price-desc" ${sort === "price-desc" ? "selected" : ""}>Price: High to Low</option>
          </select>
        </div>

        <div class="shop-layout">
          <form id="shop-filters" class="v-card filter-box">
            <div class="search-field">
              <input id="shop-search" aria-label="Search products" class="input" type="search" enterkeyhint="search" placeholder="Search products…" value="${esc(qText)}" />
              <button type="submit" aria-label="Submit search">
                <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7.5"/><path d="m16 16 5.5 5.5"/></svg>
              </button>
            </div>
            <details id="filter-options" ${matchMedia("(min-width: 981px)").matches ? "open" : ""}>
              <summary>Filters${maxPrice > 0 ? " · Up to " + money(maxPrice) : ""}</summary>
              <div class="form-group">
                <label class="form-label" for="shop-category">Category</label>
                <select class="select" id="shop-category">
                  <option value="">All categories</option>
                  ${state.categories.map(c => `
                    <option value="${esc(c.slug)}" ${catSlug === c.slug ? "selected" : ""}>${esc(c.name)}</option>
                  `).join("")}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label" for="shop-max-price">Max Price (₹)</label>
                <input id="shop-max-price" class="input" type="number" min="0" inputmode="numeric" placeholder="e.g. 5000" value="${maxPrice || ""}" />
              </div>
              <button id="apply-filters-btn" class="btn btn-primary" style="width:100%;">Apply Filters</button>
            </details>
          </form>

          <div>
            ${!state.products.length ? catalogNotice() : paged.length ? `<div class="grid-3 shop-products">${paged.map(productCardHTML).join("")}</div>` : `
              <div class="empty-state">
                <h3>No matching products</h3>
                <p>Try clearing your search or price filters.</p>
                <a href="#/shop" class="btn btn-outline">Reset Filters</a>
              </div>
            `}

            ${totalPages > 1 ? `
              <div style="display:flex;gap:8px;justify-content:center;margin-top:24px;flex-wrap:wrap;">
                ${Array.from({ length: totalPages }, (_, i) => i + 1).map(n => `
                  <button class="btn ${n === page ? "btn-primary" : "btn-outline"} btn-sm" data-shop-page="${n}">${n}</button>
                `).join("")}
              </div>
            ` : ""}
          </div>
        </div>
      </div>
    `;
  },

  async productDetail(slug) {
    if (state.catalogStatus !== "ready") return '<div class="v-wrap v-section">' + catalogNotice() + '</div>';
    const p = state.products.find(x => x.slug === slug || x.id === slug);
    if (!p) {
      return `<div class="v-wrap v-section"><div class="empty-state"><h3>Product not found</h3><a href="#/shop" class="btn btn-primary">Back to Shop</a></div></div>`;
    }
    if (!state.recentlyViewed.includes(p.id)) {
      state.recentlyViewed = [p.id, ...state.recentlyViewed].slice(0, 4);
    }
    const images = (p.images && p.images.length) ? p.images : ["/placeholder.svg"];
    const finalPrice = calcFinalPrice(p);
    const variants = Array.isArray(p.variants) ? p.variants : [];
    const related = state.products.filter(x => x.id !== p.id && x.categorySlug === p.categorySlug).slice(0, 4);

    let reviews = [];
    try {
      const rSnap = await getDocs(query(collection(db, "reviews"), where("productId", "==", p.id)));
      reviews = rSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch {}

    return `
      <div class="v-wrap v-section">
        <div style="margin-bottom:16px;font-size:0.84rem;color:var(--muted);">
          <a href="#/">Home</a> / <a href="#/shop">Shop</a> / <span>${esc(p.title)}</span>
        </div>

        <div class="pd-layout">
          <div>
            <img id="pd-main-img" class="pd-main-img" src="${esc(images[0])}" alt="${esc(p.title)}" />
            <div class="pd-thumbs">
              ${images.map((im, idx) => `<img src="${esc(im)}" class="${idx === 0 ? "active" : ""}" data-pd-thumb="${esc(im)}" alt="Thumbnail" />`).join("")}
            </div>
          </div>

          <div class="v-card">
            <div class="product-cat" style="margin-bottom:6px;">${esc(p.categoryName || p.categorySlug || "Featured")}</div>
            <h1 style="font-family:var(--font-serif);font-size:clamp(1.7rem, 4vw, 2.2rem);line-height:1.15;margin-bottom:12px;">${esc(p.title)}</h1>
            <div class="price-row" style="margin-bottom:14px;">
              <span class="price-now" style="font-size:1.5rem;">${money(finalPrice)}</span>
              ${p.discountPercent > 0 ? `<span class="price-old">${money(p.price)}</span><span class="pill pill-accent">Save ${p.discountPercent}%</span>` : ""}
            </div>
            <p style="color:var(--muted);margin-bottom:16px;">${esc(p.description || "No description provided.")}</p>

            <div style="margin-bottom:16px;">
              ${Number(p.stock) > 0
                ? `<span class="pill pill-success">In Stock (${p.stock} available)</span>`
                : `<span class="pill pill-danger">Out of Stock</span>`}
            </div>

            ${variants.length ? `
              <div class="form-group">
                <label class="form-label">Select Variant</label>
                <div class="variant-chips" id="pd-variants">
                  ${variants.map((v, i) => `<button type="button" class="chip ${i === 0 ? "active" : ""}" data-variant="${esc(v)}">${esc(v)}</button>`).join("")}
                </div>
              </div>
            ` : ""}

            <div class="product-actions">
              <input id="pd-qty" aria-label="Quantity" type="number" inputmode="numeric" class="input" value="1" min="1" max="${Math.max(1, Number(p.stock || 1))}" style="width:84px;" />
              <button id="pd-add-btn" class="btn btn-primary" data-id="${esc(p.id)}" ${Number(p.stock) <= 0 ? "disabled" : ""}>Add to Cart</button>
              <button class="btn btn-outline" data-wish="${esc(p.id)}">${state.wishlist.includes(p.id) ? "♥ Wishlisted" : "♡ Wishlist"}</button>
            </div>
          </div>
        </div>

        <section class="v-section">
          <div class="grid-2">
            <div class="v-card">
              <h3 style="margin-bottom:14px;">Customer Reviews (${reviews.length})</h3>
              ${reviews.length ? reviews.map(r => `
                <div style="padding:12px 0;border-bottom:1px solid var(--border);">
                  <div style="display:flex;justify-content:space-between;">
                    <strong>${esc(r.userName || "Customer")}</strong>
                    <span>${"★".repeat(Number(r.rating || 5))}</span>
                  </div>
                  <p style="color:var(--muted);font-size:0.9rem;margin-top:4px;">${esc(r.comment)}</p>
                </div>
              `).join("") : `<p style="color:var(--muted);">No reviews yet. Be the first to review!</p>`}
            </div>

            <div class="v-card">
              <h3 style="margin-bottom:14px;">Write a Review</h3>
              ${state.user ? `
                <form id="review-form" data-product-id="${esc(p.id)}">
                  <div class="form-group">
                    <label class="form-label" for="rev-rating">Rating</label>
                    <select id="rev-rating" class="select">
                      <option value="5">5 Stars — Excellent</option>
                      <option value="4">4 Stars — Good</option>
                      <option value="3">3 Stars — Average</option>
                      <option value="2">2 Stars — Fair</option>
                      <option value="1">1 Star — Poor</option>
                    </select>
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="rev-comment">Your Review</label>
                    <textarea id="rev-comment" class="textarea" required placeholder="Share your experience..."></textarea>
                  </div>
                  <button type="submit" class="btn btn-primary">Submit Review</button>
                </form>
              ` : `<p style="color:var(--muted);margin-bottom:12px;">Sign in to leave a verified review.</p><a href="#/login" class="btn btn-outline btn-sm">Sign In</a>`}
            </div>
          </div>
        </section>

        ${related.length ? `
          <section class="v-section">
            <h2 style="font-family:var(--font-serif);margin-bottom:18px;">Related Products</h2>
            <div class="grid-4">${related.map(productCardHTML).join("")}</div>
          </section>
        ` : ""}
      </div>
    `;
  },

  cart() {
    const s = state.storeSettings;
    const subtotal = state.cart.reduce((sum, item) => sum + item.price * item.qty, 0);
    const shipping = subtotal === 0 || subtotal >= Number(s.freeShippingThreshold) ? 0 : Number(s.shippingCharge || 0);
    const gst = Math.round(subtotal * (Number(s.gstPercent || 0) / 100));
    const total = subtotal + shipping + gst;

    if (!state.cart.length) {
      return `
        <div class="v-wrap v-section">
          <div class="empty-state">
            <h3>Your shopping cart is empty</h3>
            <p>Explore our catalog and add items to your bag.</p>
            <a href="#/shop" class="btn btn-primary">Continue Shopping</a>
          </div>
        </div>
      `;
    }

    return `
      <div class="v-wrap v-section">
        <h1 style="font-family:var(--font-serif);font-size:2rem;margin-bottom:20px;">Shopping Cart</h1>
        <div class="cart-grid">
          <ul class="v-card cart-list">
            ${state.cart.map((item, idx) => `
              <li class="cart-item">
                <img src="${esc(item.image || '/placeholder.svg')}" alt="" />
                <div class="cart-name">
                  <a href="#/product/${esc(item.slug)}">${esc(item.title)}</a>
                  ${item.variant ? `<small>${esc(item.variant)}</small>` : ""}
                  <small>${money(item.price)} each</small>
                </div>
                <div class="quantity">
                  <button type="button" aria-label="Decrease quantity" data-cart-dec="${idx}">−</button>
                  <span>${item.qty}</span>
                  <button type="button" aria-label="Increase quantity" data-cart-inc="${idx}">+</button>
                </div>
                <strong>${money(item.price * item.qty)}</strong>
                <button class="icon-btn" aria-label="Remove ${esc(item.title)}" data-cart-del="${idx}">✕</button>
              </li>
            `).join("")}
          </ul>

          <div class="v-card">
            <h3 style="margin-bottom:14px;">Order Summary</h3>
            <div style="display:flex;justify-content:space-between;margin-bottom:10px;"><span>Subtotal</span><strong>${money(subtotal)}</strong></div>
            <div style="display:flex;justify-content:space-between;margin-bottom:10px;"><span>Estimated GST (${s.gstPercent}%)</span><span>${money(gst)}</span></div>
            <div style="display:flex;justify-content:space-between;margin-bottom:14px;"><span>Shipping</span><span>${shipping === 0 ? "FREE" : money(shipping)}</span></div>
            <hr style="border:none;border-top:1px solid var(--border);margin:14px 0;" />
            <div style="display:flex;justify-content:space-between;font-size:1.15rem;margin-bottom:18px;"><strong>Total</strong><strong>${money(total)}</strong></div>
            <a href="#/checkout" class="btn btn-primary" style="width:100%;">Proceed to Checkout →</a>
          </div>
        </div>
      </div>
    `;
  },

  checkout() {
    if (!state.user) {
      return `
        <div class="v-wrap v-section">
          <div class="empty-state">
            <h3>Sign in required for Checkout</h3>
            <p>Orders are securely stored under your account.</p>
            <a href="#/login" class="btn btn-primary">Sign In / Register</a>
          </div>
        </div>
      `;
    }
    if (!state.cart.length) {
      return `<div class="v-wrap v-section"><div class="empty-state"><h3>Your cart is empty</h3><a href="#/shop" class="btn btn-primary">Browse Products</a></div></div>`;
    }
    const s = state.storeSettings;
    const subtotal = state.cart.reduce((sum, i) => sum + i.price * i.qty, 0);
    const shipping = subtotal >= Number(s.freeShippingThreshold) ? 0 : Number(s.shippingCharge || 0);
    const gst = Math.round(subtotal * (Number(s.gstPercent || 0) / 100));
    const total = subtotal + shipping + gst;
    const savedAddr = (state.profile?.addresses && state.profile.addresses[0]) || {};
    const activeUpi = s.upiId || MERCHANT_UPI_ID;

    return `
      <div class="v-wrap v-section">
        <h1 style="font-family:var(--font-serif);font-size:2rem;margin-bottom:20px;">Checkout</h1>
        <form id="checkout-form" class="checkout-grid">
          <div class="v-card">
            <h3 style="margin-bottom:14px;">Shipping &amp; Contact Information</h3>
            <div class="grid-2">
              <div class="form-group">
                <label class="form-label" for="field-fullName">Full Name</label>
                <input id="field-fullName" class="input" name="fullName" autocomplete="name" required value="${esc(state.profile?.name || "")}" />
              </div>
              <div class="form-group">
                <label class="form-label" for="field-phone">Phone Number</label>
                <input id="field-phone" class="input" name="phone" type="tel" autocomplete="tel" required value="${esc(savedAddr.phone || "")}" placeholder="+91 9876543210" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label" for="field-street">Shipping Address</label>
              <input id="field-street" class="input" name="street" autocomplete="street-address" required value="${esc(savedAddr.street || "")}" placeholder="House no, Street, Area" />
            </div>
            <div class="grid-3">
              <div class="form-group"><label class="form-label" for="field-city">City</label><input id="field-city" class="input" name="city" autocomplete="address-level2" required value="${esc(savedAddr.city || "")}" /></div>
              <div class="form-group"><label class="form-label" for="field-state">State</label><input id="field-state" class="input" name="state" autocomplete="address-level1" required value="${esc(savedAddr.state || "")}" /></div>
              <div class="form-group"><label class="form-label" for="field-pincode">PIN Code</label><input id="field-pincode" class="input" name="pincode" inputmode="numeric" autocomplete="postal-code" required value="${esc(savedAddr.pincode || "")}" /></div>
            </div>
            <div class="form-group">
              <label class="form-label" for="field-billingAddress">Billing Address</label>
              <input id="field-billingAddress" class="input" name="billingAddress" placeholder="Leave blank if same as shipping address" />
            </div>

            <h3 style="margin:18px 0 12px;">Payment Method</h3>
            <div style="display:flex;flex-direction:column;gap:10px;">
              <label class="v-card" style="padding:13px;display:${activeUpi ? 'flex' : 'none'};align-items:center;gap:10px;cursor:pointer;">
                <input type="radio" name="paymentMethod" ${activeUpi ? "" : "disabled"} value="UPI" id="pay-opt-upi" />
                <div>
                  <strong>Pay via UPI QR (GPay / PhonePe / Paytm)</strong>
                  <div style="font-size:0.78rem;color:var(--muted);">Scan QR, pay exact amount &amp; upload screenshot</div>
                </div>
              </label>
              <label class="v-card" style="padding:13px;display:flex;align-items:center;gap:10px;cursor:pointer;">
                <input type="radio" name="paymentMethod" value="COD" id="pay-opt-cod" checked />
                <div>
                  <strong>Cash on Delivery (COD)</strong>
                  <div style="font-size:0.78rem;color:var(--muted);">Pay upon doorstep delivery</div>
                </div>
              </label>
            </div>

            <div id="upi-qr-panel" class="upi-qr-box" style="display:none;">
              <span class="pill pill-accent">SCAN &amp; PAY WITH ANY UPI APP</span>
              <div class="upi-amount-tag" id="upi-qr-amount">${money(total)}</div>
              <p style="font-size:0.82rem;color:var(--muted);margin-top:4px;word-break:break-all;">
                UPI ID: <strong id="upi-id-text">${esc(activeUpi)}</strong>
                <button type="button" id="copy-upi-btn" class="btn btn-outline btn-sm" style="margin-left:6px;padding:3px 9px;font-size:0.74rem;">Copy</button>
              </p>
              <div class="qr-frame">
                <div id="upi-qr-canvas"></div>
              </div>
              <div style="margin-bottom:14px;">
                <a id="upi-deeplink-btn" href="#" class="btn btn-primary btn-sm">📱 Open UPI App (Mobile)</a>
              </div>

              <div style="text-align:left;max-width:420px;margin:0 auto;border-top:1px solid var(--border);padding-top:14px;">
                <div class="form-group">
                  <label class="form-label" for="upi-screenshot-input">1. Upload Payment Screenshot * (Required)</label>
                  <input id="upi-screenshot-input" type="file" accept="image/*" class="input" style="background:#fff;" />
                  <div id="upi-ss-preview" class="ss-preview-wrap">
                    <img id="upi-ss-img" src="" alt="Payment Screenshot Preview" />
                    <div style="font-size:0.8rem;color:var(--success);font-weight:600;">✅ Screenshot ready</div>
                  </div>
                </div>

                <div class="form-group" style="margin-bottom:0;">
                  <label class="form-label" for="upi-utr-input">2. UPI Transaction / UTR Number (Optional)</label>
                  <input id="upi-utr-input" name="utrNumber" class="input" placeholder="e.g. 412345678901" maxlength="35" style="background:#fff;" />
                </div>
              </div>
            </div>
          </div>

          <div class="v-card">
            <h3 style="margin-bottom:14px;">Order Summary</h3>
            ${state.cart.map(i => `
              <div style="display:flex;justify-content:space-between;font-size:0.88rem;margin-bottom:8px;gap:8px;">
                <span>${esc(i.title)} × ${i.qty}</span>
                <span>${money(i.price * i.qty)}</span>
              </div>
            `).join("")}
            <hr style="border:none;border-top:1px solid var(--border);margin:12px 0;" />
            <div class="form-group" style="display:flex;gap:8px;">
              <input id="checkout-coupon" class="input" placeholder="Coupon Code" />
              <button type="button" id="apply-coupon-btn" class="btn btn-outline btn-sm">Apply</button>
            </div>
            <div id="checkout-totals" data-subtotal="${subtotal}" data-shipping="${shipping}" data-gst="${gst}" data-payable="${total}">
              <div style="display:flex;justify-content:space-between;margin-bottom:8px;"><span>Subtotal</span><span>${money(subtotal)}</span></div>
              <div style="display:flex;justify-content:space-between;margin-bottom:8px;"><span>Discount</span><span id="co-discount">₹0</span></div>
              <div style="display:flex;justify-content:space-between;margin-bottom:8px;"><span>GST (${s.gstPercent}%)</span><span>${money(gst)}</span></div>
              <div style="display:flex;justify-content:space-between;margin-bottom:12px;"><span>Shipping</span><span>${shipping === 0 ? "FREE" : money(shipping)}</span></div>
              <div style="display:flex;justify-content:space-between;font-size:1.18rem;margin-bottom:16px;"><strong>Payable</strong><strong id="co-total">${money(total)}</strong></div>
            </div>
            <button type="submit" id="place-order-btn" class="btn btn-accent" style="width:100%;">Place Order</button>
          </div>
        </form>
      </div>
    `;
  },

  login() {
    if (state.user) return this.account();
    return `
      <div class="v-wrap v-section" style="max-width:460px;">
        <div class="v-card">
          <h2 style="font-family:var(--font-serif);font-size:2rem;margin-bottom:6px;">Welcome Back</h2>
          <p style="color:var(--muted);margin-bottom:20px;">Sign in to your account.</p>
          <form id="login-form">
            <div class="form-group"><label class="form-label" for="login-email">Email</label><input id="login-email" autocomplete="email" type="email" class="input" required /></div>
            <div class="form-group"><label class="form-label" for="login-password">Password</label><input id="login-password" autocomplete="current-password" type="password" class="input" required /></div>
            <button type="submit" class="btn btn-primary" style="width:100%;margin-bottom:10px;">Sign In</button>
          </form>
          <button id="google-login-btn" class="btn btn-outline" style="width:100%;margin-bottom:12px;">Continue with Google</button>
          <div style="display:flex;justify-content:space-between;font-size:0.85rem;">
            <button id="forgot-pass-btn" style="color:var(--accent);font-weight:600;">Forgot Password?</button>
            <a href="#/register" style="font-weight:600;">Create Account →</a>
          </div>
        </div>
      </div>
    `;
  },

  register() {
    if (state.user) return this.account();
    return `
      <div class="v-wrap v-section" style="max-width:460px;">
        <div class="v-card">
          <h2 style="font-family:var(--font-serif);font-size:2rem;margin-bottom:6px;">Create Account</h2>
          <p style="color:var(--muted);margin-bottom:20px;">Join VELORA for faster checkout &amp; order tracking.</p>
          <form id="register-form">
            <div class="form-group"><label class="form-label" for="reg-name">Full Name</label><input id="reg-name" autocomplete="name" class="input" required /></div>
            <div class="form-group"><label class="form-label" for="reg-email">Email</label><input id="reg-email" autocomplete="email" type="email" class="input" required /></div>
            <div class="form-group"><label class="form-label" for="reg-password">Password (min 6 chars)</label><input id="reg-password" autocomplete="new-password" type="password" minlength="6" class="input" required /></div>
            <button type="submit" class="btn btn-primary" style="width:100%;margin-bottom:12px;">Create Account</button>
          </form>
          <p style="font-size:0.85rem;text-align:center;">Already registered? <a href="#/login" style="color:var(--accent);font-weight:600;">Sign In</a></p>
        </div>
      </div>
    `;
  },

  async account() {
    if (!state.user) return this.login();
    const addr = (state.profile?.addresses && state.profile.addresses[0]) || {};
    const isAdmin = state.profile?.role === "admin";
    return `
      <div class="v-wrap v-section">
        <div class="v-section-head">
          <div>
            <h1 style="font-family:var(--font-serif);font-size:2rem;">My Account</h1>
            <p>Signed in as ${esc(state.user.email)}</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <a href="#/orders" class="btn btn-outline btn-sm">My Orders</a>
            ${isAdmin ? `<a href="#/admin" class="btn btn-accent btn-sm">Admin Dashboard</a>` : ""}
            <button id="logout-btn" class="btn btn-danger btn-sm">Sign Out</button>
          </div>
        </div>
        <div class="grid-2">
          <div class="v-card">
            <h3 style="margin-bottom:14px;">Profile &amp; Saved Address</h3>
            <form id="profile-form">
              <div class="form-group"><label class="form-label" for="field-name">Full Name</label><input id="field-name" name="name" class="input" value="${esc(state.profile?.name || "")}" required /></div>
              <div class="form-group"><label class="form-label" for="field-phone">Phone</label><input id="field-phone" name="phone" type="tel" autocomplete="tel" class="input" value="${esc(addr.phone || "")}" /></div>
              <div class="form-group"><label class="form-label" for="field-street">Street Address</label><input id="field-street" name="street" autocomplete="street-address" class="input" value="${esc(addr.street || "")}" /></div>
              <div class="grid-3">
                <div class="form-group"><label class="form-label" for="field-city">City</label><input id="field-city" name="city" autocomplete="address-level2" class="input" value="${esc(addr.city || "")}" /></div>
                <div class="form-group"><label class="form-label" for="field-state">State</label><input id="field-state" name="state" autocomplete="address-level1" class="input" value="${esc(addr.state || "")}" /></div>
                <div class="form-group"><label class="form-label" for="field-pincode">PIN</label><input id="field-pincode" name="pincode" inputmode="numeric" autocomplete="postal-code" class="input" value="${esc(addr.pincode || "")}" /></div>
              </div>
              <button type="submit" class="btn btn-primary">Save Profile</button>
            </form>
          </div>
          <div class="v-card">
            <h3 style="margin-bottom:14px;">Quick Links</h3>
            <div style="display:flex;flex-direction:column;gap:10px;">
              <a href="#/orders" class="btn btn-outline">View Order History</a>
              <a href="#/wishlist" class="btn btn-outline">Manage Wishlist (${state.wishlist.length})</a>
              <a href="#/track-order" class="btn btn-outline">Track an Order</a>
            </div>
          </div>
        </div>
      </div>
    `;
  },

  async orders() {
    if (!state.user) return this.login();
    const snap = await getDocs(query(collection(db, "orders"), where("userId", "==", state.user.uid)));
    const orders = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    state.customerOrdersCache = orders;
    return `
      <div class="v-wrap v-section">
        <h1 style="font-family:var(--font-serif);font-size:2rem;margin-bottom:18px;">My Orders</h1>
        ${orders.length ? `
          <div style="display:flex;flex-direction:column;gap:14px;">
            ${orders.map(o => `
              <div class="v-card">
                <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:10px;">
                  <div style="word-break:break-all;">
                    <strong>Order #${esc(o.id)}</strong> • <span style="color:var(--muted);font-size:0.84rem;">${esc(o.paymentMethod)}</span>
                    ${o.paymentStatus ? `<span class="pill ${o.paymentStatus === "Verified" ? "pill-success" : o.paymentStatus === "Rejected" ? "pill-danger" : "pill-warning"}" style="margin-left:4px;">${esc(o.paymentStatus)}</span>` : ""}
                    ${o.utrNumber ? `<div style="font-size:0.8rem;color:var(--muted);margin-top:4px;">UTR: ${esc(o.utrNumber)}</div>` : ""}
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    ${o.paymentScreenshot ? `<button class="btn btn-outline btn-sm" data-cust-ss="${esc(o.id)}">📸 View Receipt</button>` : ""}
                    <span class="pill pill-accent">${esc(o.status)}</span>
                    <strong>${money(o.totalAmount)}</strong>
                  </div>
                </div>
                <div style="font-size:0.88rem;color:var(--muted);">
                  ${(o.items || []).map(i => `${esc(i.title)} × ${i.qty}`).join(" • ")}
                </div>
              </div>
            `).join("")}
          </div>
        ` : `<div class="empty-state"><h3>No orders yet</h3><a href="#/shop" class="btn btn-primary">Start Shopping</a></div>`}
      </div>
    `;
  },

  wishlist() {
    const items = state.products.filter(p => state.wishlist.includes(p.id));
    return `
      <div class="v-wrap v-section">
        <h1 style="font-family:var(--font-serif);font-size:2rem;margin-bottom:18px;">My Wishlist</h1>
        ${items.length ? `<div class="grid-4">${items.map(productCardHTML).join("")}</div>` : `
          <div class="empty-state"><h3>Your wishlist is empty</h3><a href="#/shop" class="btn btn-primary">Discover Products</a></div>
        `}
      </div>
    `;
  },

  trackOrder() {
    return `
      <div class="v-wrap v-section" style="max-width:600px;">
        <div class="v-card">
          <h1 style="font-family:var(--font-serif);font-size:1.9rem;margin-bottom:8px;">Track Your Order</h1>
          <p style="color:var(--muted);margin-bottom:16px;">Enter your Order ID to check live fulfillment status.</p>
          <form id="track-form" style="display:flex;gap:10px;margin-bottom:18px;flex-wrap:wrap;">
            <input id="track-order-id" class="input" placeholder="Paste Order ID..." required style="flex:1;min-width:180px;" />
            <button type="submit" class="btn btn-primary">Track</button>
          </form>
          <div id="track-result"></div>
        </div>
      </div>
    `;
  },

  // =======================================================================
  // ADMIN SHELL & SUB-VIEWS
  // =======================================================================
  adminShell(activePath, contentHTML) {
    if (!state.user || state.profile?.role !== "admin") {
      return `
        <div class="v-wrap v-section">
          <div class="empty-state">
            <h3>Page Not Found</h3>
            <p>The page you are looking for is unavailable.</p>
            <a href="#/" class="btn btn-primary">Go Back Home</a>
          </div>
        </div>
      `;
    }
    return `
      <div class="v-wrap admin-layout">
        <aside class="admin-sidebar">
          <a href="#/admin" class="admin-nav-link ${activePath === "/admin" ? "active" : ""}">📊 Overview</a>
          <a href="#/admin/products" class="admin-nav-link ${activePath === "/admin/products" ? "active" : ""}">📦 Products</a>
          <a href="#/admin/orders" class="admin-nav-link ${activePath === "/admin/orders" ? "active" : ""}">🧾 Orders</a>
          <a href="#/admin/customers" class="admin-nav-link ${activePath === "/admin/customers" ? "active" : ""}">👥 Customers</a>
          <a href="#/admin/settings" class="admin-nav-link ${activePath === "/admin/settings" ? "active" : ""}">⚙️ Settings</a>
        </aside>
        <div>${contentHTML}</div>
      </div>
    `;
  },

  async adminOverview() {
    if (!state.user || state.profile?.role !== "admin") return this.adminShell("/admin", "");
    const [ordersSnap, usersSnap] = await Promise.all([
      getDocs(collection(db, "orders")),
      getDocs(collection(db, "users"))
    ]);
    const orders = ordersSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    const totalRevenue = orders.filter(o => o.status !== "Cancelled").reduce((s, o) => s + Number(o.totalAmount || 0), 0);
    const lowStock = state.products.filter(p => Number(p.stock || 0) <= 5);

    const body = `
      <h2 style="font-family:var(--font-serif);font-size:1.9rem;margin-bottom:16px;">Dashboard Overview</h2>
      <div class="grid-4" style="margin-bottom:20px;">
        <div class="stat-card"><div class="stat-label">Total Sales</div><div class="stat-val">${money(totalRevenue)}</div></div>
        <div class="stat-card"><div class="stat-label">Total Orders</div><div class="stat-val">${orders.length}</div></div>
        <div class="stat-card"><div class="stat-label">Customers</div><div class="stat-val">${usersSnap.size}</div></div>
        <div class="stat-card"><div class="stat-label">Products</div><div class="stat-val">${state.products.length}</div></div>
      </div>

      <div class="grid-2" style="margin-bottom:20px;">
        <div class="v-card">
          <h3 style="margin-bottom:12px;">Revenue Breakdown</h3>
          <canvas id="admin-sales-chart" height="170"></canvas>
        </div>
        <div class="v-card">
          <h3 style="margin-bottom:12px;">Low Stock Alerts (≤ 5)</h3>
          ${lowStock.length ? lowStock.map(p => `
            <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--border);">
              <span>${esc(p.title)}</span>
              <span class="pill pill-danger">${p.stock} left</span>
            </div>
          `).join("") : `<p style="color:var(--muted);">All products have healthy stock levels.</p>`}
        </div>
      </div>

      <div class="v-card table-wrap">
        <h3 style="margin-bottom:12px;">Recent Orders</h3>
        <table>
          <thead><tr><th>Order ID</th><th>Customer</th><th>Total</th><th>Status</th></tr></thead>
          <tbody>
            ${orders.slice(0, 6).map(o => `
              <tr>
                <td>${esc(o.id.slice(0, 10))}...</td>
                <td>${esc(o.shippingAddress?.fullName || o.userEmail || "-")}</td>
                <td><strong>${money(o.totalAmount)}</strong></td>
                <td><span class="pill">${esc(o.status)}</span></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;
    setTimeout(() => drawSalesChart(orders), 50);
    return this.adminShell("/admin", body);
  },

  async adminProducts() {
    if (!state.user || state.profile?.role !== "admin") return this.adminShell("/admin/products", "");
    const body = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px;">
        <h2 style="font-family:var(--font-serif);font-size:1.9rem;">Products &amp; Categories</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button id="open-cat-modal-btn" class="btn btn-outline btn-sm">+ Add Category</button>
          <button id="open-prod-modal-btn" class="btn btn-primary btn-sm">+ Add Product</button>
        </div>
      </div>

      <div class="v-card" style="margin-bottom:18px;">
        <h4 style="margin-bottom:10px;">Categories (${state.categories.length})</h4>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${state.categories.map(c => `
            <span class="pill" style="display:inline-flex;align-items:center;gap:8px;padding:6px 12px;">
              ${esc(c.name)}
              <button data-del-cat="${esc(c.id)}" style="color:var(--danger);font-weight:700;">✕</button>
            </span>
          `).join("")}
        </div>
      </div>

      <div class="v-card table-wrap">
        <table>
          <thead><tr><th>Product</th><th>Category</th><th>Price</th><th>Discount</th><th>Stock</th><th>Actions</th></tr></thead>
          <tbody>
            ${state.products.map(p => `
              <tr>
                <td>
                  <div style="display:flex;align-items:center;gap:10px;min-width:150px;">
                    <img src="${esc((p.images && p.images[0]) || '/placeholder.svg')}" style="width:40px;height:40px;object-fit:cover;border-radius:6px;flex-shrink:0;" />
                    <strong>${esc(p.title)}</strong>
                  </div>
                </td>
                <td>${esc(p.categoryName || p.categorySlug)}</td>
                <td>${money(p.price)}</td>
                <td>${p.discountPercent || 0}%</td>
                <td>${p.stock}</td>
                <td style="white-space:nowrap;">
                  <button class="btn btn-outline btn-sm" data-edit-prod="${esc(p.id)}">Edit</button>
                  <button class="btn btn-danger btn-sm" data-del-prod="${esc(p.id)}">Delete</button>
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;
    return this.adminShell("/admin/products", body);
  },

  async adminOrders() {
    if (!state.user || state.profile?.role !== "admin") return this.adminShell("/admin/orders", "");
    const snap = await getDocs(collection(db, "orders"));
    const orders = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    state.adminOrdersCache = orders;
    const statuses = ["Pending", "Processing", "Shipped", "Delivered", "Cancelled", "Refunded"];

    const body = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:10px;">
        <h2 style="font-family:var(--font-serif);font-size:1.9rem;">Order Management (<span id="admin-orders-count">${orders.length}</span>)</h2>
        <button id="admin-reset-orders-btn" class="btn btn-danger btn-sm" ${orders.length === 0 ? "disabled" : ""}>🗑️ Reset All Orders</button>
      </div>

      <div class="v-card" style="margin-bottom:16px;padding:12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <input id="admin-order-search" class="input" type="search" placeholder="Search Order ID, Name, Email or UTR..." style="flex:1;min-width:180px;" />
        <select id="admin-order-filter-status" class="select" style="width:165px;">
          <option value="ALL">All Statuses</option>
          ${statuses.map(st => `<option value="${st}">${st}</option>`).join("")}
        </select>
        <button id="admin-order-reset-filter" class="btn btn-outline btn-sm">↺ Reset Filters</button>
      </div>

      <div class="v-card table-wrap">
        ${orders.length ? `
          <table>
            <thead><tr><th>Order ID</th><th>Customer</th><th>Total</th><th>Payment &amp; Proof</th><th>Status</th><th>Action</th></tr></thead>
            <tbody id="admin-orders-tbody">
              ${orders.map(o => `
                <tr data-order-row data-search="${esc((o.id + " " + (o.shippingAddress?.fullName || "") + " " + (o.userEmail || "") + " " + (o.utrNumber || "")).toLowerCase())}" data-status="${esc(o.status)}">
                  <td style="font-size:0.78rem;">${esc(o.id)}</td>
                  <td>
                    <strong>${esc(o.shippingAddress?.fullName || o.userEmail)}</strong>
                    <div style="font-size:0.78rem;color:var(--muted);">${esc(o.shippingAddress?.city || "")} • ${(o.items || []).length} item(s)</div>
                  </td>
                  <td><strong>${money(o.totalAmount)}</strong></td>
                  <td>
                    <div><strong>${esc(o.paymentMethod)}</strong>
                      ${o.paymentStatus ? `<span class="pill ${o.paymentStatus === "Verified" ? "pill-success" : o.paymentStatus === "Rejected" ? "pill-danger" : "pill-warning"}">${esc(o.paymentStatus)}</span>` : ""}
                    </div>
                    ${o.utrNumber ? `<div style="font-size:0.78rem;color:var(--muted);">UTR: ${esc(o.utrNumber)}</div>` : ""}
                    ${o.paymentScreenshot ? `<button class="btn btn-outline btn-sm" style="margin-top:6px;" data-view-ss="${esc(o.id)}">📸 View Screenshot</button>` : ""}
                  </td>
                  <td>
                    <select class="select" data-order-status="${esc(o.id)}" style="padding:6px 10px;min-width:120px;">
                      ${statuses.map(st => `<option value="${st}" ${o.status === st ? "selected" : ""}>${st}</option>`).join("")}
                    </select>
                  </td>
                  <td>
                    <button class="btn btn-danger btn-sm" data-del-order="${esc(o.id)}" title="Delete Order">🗑️</button>
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        ` : `<div class="empty-state" style="border:none;padding:30px;"><h3>No Orders Found</h3><p>All orders are cleared.</p></div>`}
      </div>
    `;
    return this.adminShell("/admin/orders", body);
  },

  async adminCustomers() {
    if (!state.user || state.profile?.role !== "admin") return this.adminShell("/admin/customers", "");
    const snap = await getDocs(collection(db, "users"));
    const users = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    state.adminCustomersCache = users;
    const nonAdminCount = users.filter(u => u.role !== "admin" && u.id !== state.user.uid).length;

    const body = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:10px;">
        <h2 style="font-family:var(--font-serif);font-size:1.9rem;">Customers (<span id="admin-cust-count">${users.length}</span>)</h2>
        <button id="admin-reset-customers-btn" class="btn btn-danger btn-sm" ${nonAdminCount === 0 ? "disabled" : ""}>🗑️ Reset All Customers</button>
      </div>

      <div class="v-card" style="margin-bottom:16px;padding:12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <input id="admin-cust-search" class="input" type="search" placeholder="Search Customer Name or Email..." style="flex:1;min-width:180px;" />
        <select id="admin-cust-filter-role" class="select" style="width:165px;">
          <option value="ALL">All Roles</option>
          <option value="customer">Customer</option>
          <option value="admin">Admin</option>
        </select>
        <button id="admin-cust-reset-filter" class="btn btn-outline btn-sm">↺ Reset Filters</button>
      </div>

      <div class="v-card table-wrap">
        ${users.length ? `
          <table>
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Addresses</th><th>Action</th></tr></thead>
            <tbody id="admin-cust-tbody">
              ${users.map(u => {
                const isProtected = u.role === "admin" || u.id === state.user.uid;
                const roleVal = u.role || "customer";
                return `
                  <tr data-cust-row data-search="${esc(((u.name || "") + " " + (u.email || "")).toLowerCase())}" data-role="${esc(roleVal)}">
                    <td><strong>${esc(u.name || "-")}</strong></td>
                    <td>${esc(u.email)}</td>
                    <td><span class="pill ${roleVal === "admin" ? "pill-accent" : ""}">${esc(roleVal)}</span></td>
                    <td>${(u.addresses || []).length}</td>
                    <td>
                      ${isProtected
                        ? `<span class="pill">Protected</span>`
                        : `<button class="btn btn-danger btn-sm" data-del-cust="${esc(u.id)}" title="Delete Customer">🗑️</button>`}
                    </td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        ` : `<div class="empty-state" style="border:none;padding:30px;"><h3>No Customers Found</h3></div>`}
      </div>
    `;
    return this.adminShell("/admin/customers", body);
  },

  async adminSettings() {
    if (!state.user || state.profile?.role !== "admin") return this.adminShell("/admin/settings", "");
    const couponsSnap = await getDocs(collection(db, "coupons"));
    const coupons = couponsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    const s = state.storeSettings;

    const body = `
      <h2 style="font-family:var(--font-serif);font-size:1.9rem;margin-bottom:16px;">Store Settings &amp; Coupons</h2>
      <div class="grid-2">
        <div class="v-card">
          <h3 style="margin-bottom:14px;">Store, UPI, Tax &amp; Banner Settings</h3>
          <form id="admin-settings-form">
            <div class="form-group"><label class="form-label" for="field-storeName">Store Name</label><input id="field-storeName" class="input" name="storeName" value="${esc(s.storeName)}" required /></div>
            <div class="form-group"><label class="form-label" for="field-upiId">Merchant UPI ID (for Checkout QR)</label><input id="field-upiId" class="input" name="upiId" value="${esc(s.upiId || MERCHANT_UPI_ID)}" required /></div>
            <div class="form-group"><label class="form-label" for="field-announcement">Announcement Bar</label><input id="field-announcement" class="input" name="announcement" value="${esc(s.announcement)}" /></div>
            <div class="form-group"><label class="form-label" for="field-heroTitle">Hero Headline</label><input id="field-heroTitle" class="input" name="heroTitle" value="${esc(s.heroTitle)}" /></div>
            <div class="form-group"><label class="form-label" for="field-heroImage">Hero Banner Image URL</label><input id="field-heroImage" class="input" name="heroImage" value="${esc(s.heroImage)}" /></div>
            <div class="form-group"><label class="form-label" for="field-heroFile">Or Upload New Hero Banner</label><input id="field-heroFile" type="file" name="heroFile" accept="image/*" class="input" /></div>
            <div class="form-group"><label class="form-label" for="field-promoText">Promo Banner Text</label><input id="field-promoText" class="input" name="promoText" value="${esc(s.promoText)}" /></div>
            <div class="grid-3">
              <div class="form-group"><label class="form-label" for="field-gstPercent">GST %</label><input id="field-gstPercent" class="input" type="number" name="gstPercent" value="${Number(s.gstPercent)}" /></div>
              <div class="form-group"><label class="form-label" for="field-shippingCharge">Shipping (₹)</label><input id="field-shippingCharge" class="input" type="number" name="shippingCharge" value="${Number(s.shippingCharge)}" /></div>
              <div class="form-group"><label class="form-label" for="field-freeShippingThreshold">Free Above (₹)</label><input id="field-freeShippingThreshold" class="input" type="number" name="freeShippingThreshold" value="${Number(s.freeShippingThreshold)}" /></div>
            </div>
            <button type="submit" id="save-settings-btn" class="btn btn-primary">Save Settings</button>
          </form>
        </div>

        <div class="v-card">
          <h3 style="margin-bottom:14px;">Coupon Management</h3>
          <form id="admin-coupon-form" style="display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap;">
            <input name="code" class="input" placeholder="CODE (e.g. WELCOME10)" required style="flex:1;" />
            <input name="discountPercent" type="number" min="1" max="90" class="input" placeholder="%" required style="width:90px;" />
            <button type="submit" class="btn btn-accent btn-sm">Create</button>
          </form>
          <div>
            ${coupons.map(c => `
              <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border);">
                <span><strong>${esc(c.code)}</strong> — ${c.discountPercent}% OFF</span>
                <button class="btn btn-danger btn-sm" data-del-coupon="${esc(c.id)}">Delete</button>
              </div>
            `).join("")}
          </div>
        </div>
      </div>
    `;
    return this.adminShell("/admin/settings", body);
  }
};

function drawSalesChart(orders) {
  const canvas = document.getElementById("admin-sales-chart");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const statuses = ["Pending", "Processing", "Shipped", "Delivered", "Cancelled"];
  const counts = statuses.map(s => orders.filter(o => o.status === s).length);
  const max = Math.max(1, ...counts);
  const w = canvas.width = Math.max(240, canvas.parentElement.clientWidth - 36);
  const h = canvas.height = 170;
  ctx.clearRect(0, 0, w, h);
  const barW = Math.max(20, Math.floor(w / statuses.length) - 14);
  statuses.forEach((st, i) => {
    const val = counts[i];
    const barH = Math.round((val / max) * (h - 46));
    const x = i * (barW + 14) + 8;
    const y = h - 24 - barH;
    ctx.fillStyle = st === "Delivered" ? "#157347" : st === "Cancelled" ? "#b42318" : "#b86b35";
    ctx.fillRect(x, y, barW, barH);
    ctx.fillStyle = "#141413";
    ctx.font = "10px Plus Jakarta Sans, sans-serif";
    ctx.fillText(st.slice(0, 7), x, h - 8);
    ctx.fillText(String(val), x + barW / 2 - 4, Math.max(12, y - 5));
  });
}

// =========================================================================
// 6. SPA ROUTER & EVENT BINDINGS
// =========================================================================
let focusSearch = false;
document.querySelector(".header-search-btn").addEventListener("click", (event) => {
  if (document.getElementById("shop-search")) {
    event.preventDefault();
    document.getElementById("shop-search").focus();
  } else {
    focusSearch = true;
  }
});

async function renderRoute() {
  const mount = document.getElementById("app");
  const rawHash = (window.location.hash || "#/").replace(/^#/, "");
  const path = rawHash.split("?")[0] || "/";

  document.querySelectorAll(".nav-link").forEach(el => {
    el.classList.toggle("active", el.getAttribute("data-route") === path);
  });

  mount.innerHTML = `<div class="v-wrap v-section">${skeletonGridHTML(4)}</div>`;

  try {
    let html = "";
    if (path === "/") html = Views.home();
    else if (path === "/shop") html = Views.shop(null);
    else if (path.startsWith("/category/")) html = Views.shop(path.replace("/category/", ""));
    else if (path.startsWith("/product/")) html = await Views.productDetail(path.replace("/product/", ""));
    else if (path === "/cart") html = Views.cart();
    else if (path === "/checkout") html = Views.checkout();
    else if (path === "/login") html = await Views.login();
    else if (path === "/register") html = await Views.register();
    else if (path === "/account") html = await Views.account();
    else if (path === "/orders") html = await Views.orders();
    else if (path === "/wishlist") html = Views.wishlist();
    else if (path === "/track-order") html = Views.trackOrder();
    else if (path === "/admin") html = await Views.adminOverview();
    else if (path === "/admin/products") html = await Views.adminProducts();
    else if (path === "/admin/orders") html = await Views.adminOrders();
    else if (path === "/admin/customers") html = await Views.adminCustomers();
    else if (path === "/admin/settings") html = await Views.adminSettings();
    else html = `<div class="v-wrap v-section"><div class="empty-state"><h3>404 — Page Not Found</h3><a href="#/" class="btn btn-primary">Go Home</a></div></div>`;

    if (rawHash !== (location.hash || "#/").slice(1)) return;
    mount.innerHTML = html;
    bindViewEvents(path);
    if (focusSearch && path === "/shop") {
      focusSearch = false;
      document.getElementById("shop-search")?.focus();
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  } catch (err) {
    console.error(err);
    mount.innerHTML = `<div class="v-wrap v-section"><div class="empty-state"><h3>Something went wrong</h3><p>${esc(err.message)}</p></div></div>`;
  }
}

function bindViewEvents(path) {
  document.getElementById("notify-me")?.addEventListener("click", () => {
    document.getElementById("newsletter-email").focus();
  });
  document.getElementById("retry-catalog")?.addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    await Services.loadCatalog();
    renderRoute();
  });
  document.getElementById("shop-filters")?.addEventListener("submit", e => {
    e.preventDefault();
    const category = document.getElementById("shop-category").value;
    const q = document.getElementById("shop-search")?.value.trim() || "";
    const maxPrice = document.getElementById("shop-max-price")?.value || "";
    const sort = document.getElementById("shop-sort")?.value || "newest";
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (maxPrice) sp.set("maxPrice", maxPrice);
    if (sort) sp.set("sort", sort);
    const target = category ? "/category/" + category : "/shop";
    const next = target + "?" + sp.toString();
    if (location.hash === "#" + next) renderRoute();
    else navigate(next);
  });
  document.getElementById("shop-sort")?.addEventListener("change", () => {
    document.getElementById("shop-filters")?.requestSubmit();
  });
  document.querySelectorAll("[data-shop-page]").forEach(btn => {
    btn.onclick = () => {
      const sp = new URLSearchParams(window.location.hash.split("?")[1] || "");
      sp.set("page", btn.dataset.shopPage);
      navigate(`${path}?${sp.toString()}`);
    };
  });

  document.querySelectorAll("[data-pd-thumb]").forEach(img => {
    img.onclick = () => {
      document.getElementById("pd-main-img").src = img.dataset.pdThumb;
      document.querySelectorAll("[data-pd-thumb]").forEach(t => t.classList.remove("active"));
      img.classList.add("active");
    };
  });
  document.querySelectorAll("#pd-variants .chip").forEach(ch => {
    ch.onclick = () => {
      document.querySelectorAll("#pd-variants .chip").forEach(c => c.classList.remove("active"));
      ch.classList.add("active");
    };
  });
  document.getElementById("pd-add-btn")?.addEventListener("click", async (e) => {
    const p = state.products.find(x => x.id === e.target.dataset.id);
    const quantity = document.getElementById("pd-qty");
    if (!quantity.reportValidity()) return;
    const qty = Number(quantity.value || 1);
    const variant = document.querySelector("#pd-variants .chip.active")?.dataset.variant || "";
    if (p) await Services.addToCart(p, qty, variant);
  });
  document.getElementById("review-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.user) return;
    await addDoc(collection(db, "reviews"), {
      productId: e.target.dataset.productId,
      userId: state.user.uid,
      userName: state.profile?.name || state.user.email,
      rating: Number(document.getElementById("rev-rating").value),
      comment: document.getElementById("rev-comment").value.trim(),
      createdAt: serverTimestamp()
    });
    toast("Review submitted!", "success");
    renderRoute();
  });

  document.getElementById("login-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await signInWithEmailAndPassword(auth, document.getElementById("login-email").value.trim(), document.getElementById("login-password").value);
      toast("Welcome back!", "success");
      navigate("/");
    } catch (err) { toast(err.message, "error"); }
  });

  document.getElementById("google-login-btn")?.addEventListener("click", async () => {
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
      toast("Signed in with Google", "success");
      navigate("/");
    } catch (err) {
      if (err.code === "auth/unauthorized-domain") {
        toast("Add this domain in Firebase Auth Authorized domains.", "error");
      } else if (err.code === "auth/operation-not-supported-in-this-environment") {
        toast("Please open via http://localhost or live domain instead of file://", "error");
      } else {
        toast(err.message, "error");
      }
    }
  });

  document.getElementById("forgot-pass-btn")?.addEventListener("click", async () => {
    const email = document.getElementById("login-email").value.trim();
    if (!email) return toast("Enter your email address first.", "error");
    try {
      await sendPasswordResetEmail(auth, email);
      toast("Password reset link sent to your email.", "success");
    } catch (err) { toast(err.message, "error"); }
  });

  document.getElementById("register-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const name = document.getElementById("reg-name").value.trim();
      const email = document.getElementById("reg-email").value.trim();
      const pass = document.getElementById("reg-password").value;
      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      await updateProfile(cred.user, { displayName: name });
      await setDoc(doc(db, "users", cred.user.uid), {
        uid: cred.user.uid, name, email, role: "customer", addresses: [], createdAt: serverTimestamp()
      });
      toast("Account created!", "success");
      navigate("/");
    } catch (err) { toast(err.message, "error"); }
  });

  document.getElementById("logout-btn")?.addEventListener("click", async () => {
    await signOut(auth);
    toast("Signed out");
    navigate("/");
  });

  document.getElementById("profile-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.user) return;
    const fd = new FormData(e.target);
    const addr = {
      phone: fd.get("phone"), street: fd.get("street"),
      city: fd.get("city"), state: fd.get("state"), pincode: fd.get("pincode")
    };
    await updateDoc(doc(db, "users", state.user.uid), {
      name: fd.get("name"), addresses: [addr]
    });
    await Services.loadUserData(state.user.uid);
    toast("Profile updated!", "success");
  });

  const upiPanel = document.getElementById("upi-qr-panel");
  const ssInput = document.getElementById("upi-screenshot-input");
  const ssPreview = document.getElementById("upi-ss-preview");
  const ssImg = document.getElementById("upi-ss-img");
  const placeOrderBtn = document.getElementById("place-order-btn");
  const totalsBox = document.getElementById("checkout-totals");

  ssInput?.addEventListener("change", () => {
    const file = ssInput.files[0];
    if (file) {
      ssImg.src = URL.createObjectURL(file);
      ssPreview.style.display = "flex";
    } else {
      ssPreview.style.display = "none";
    }
  });

  document.querySelectorAll('input[name="paymentMethod"]').forEach(radio => {
    radio.addEventListener("change", () => {
      if (radio.value === "UPI" && radio.checked) {
        upiPanel.style.display = "block";
        ssInput.required = true;
        placeOrderBtn.textContent = "Confirm Payment & Place Order";
        placeOrderBtn.className = "btn btn-success";
        renderUpiQr(Number(totalsBox.dataset.payable));
      } else if (radio.value === "COD" && radio.checked) {
        upiPanel.style.display = "none";
        ssInput.required = false;
        placeOrderBtn.textContent = "Place Order";
        placeOrderBtn.className = "btn btn-accent";
      }
    });
  });

  document.getElementById("copy-upi-btn")?.addEventListener("click", async () => {
    const upiId = state.storeSettings.upiId || MERCHANT_UPI_ID;
    try {
      await navigator.clipboard.writeText(upiId);
      toast(`Copied UPI ID: ${upiId}`, "success");
    } catch {
      toast(`UPI ID: ${upiId}`);
    }
  });

  let appliedCoupon = null;
  document.getElementById("apply-coupon-btn")?.addEventListener("click", async () => {
    const code = document.getElementById("checkout-coupon").value.trim().toUpperCase();
    if (!code) return;
    const qSnap = await getDocs(query(collection(db, "coupons"), where("code", "==", code)));
    if (qSnap.empty || qSnap.docs[0].data().active === false) return toast("Invalid coupon code.", "error");
    appliedCoupon = qSnap.docs[0].data();
    const subtotal = Number(totalsBox.dataset.subtotal);
    const shipping = Number(totalsBox.dataset.shipping);
    const gst = Number(totalsBox.dataset.gst);
    const disc = Math.round(subtotal * (Number(appliedCoupon.discountPercent) / 100));
    const newPayable = Math.max(0, subtotal - disc + shipping + gst);
    totalsBox.dataset.payable = String(newPayable);
    document.getElementById("co-discount").textContent = "-" + money(disc);
    document.getElementById("co-total").textContent = money(newPayable);
    if (upiPanel && upiPanel.style.display !== "none") {
      renderUpiQr(newPayable);
    }
    toast(`Coupon ${code} (${appliedCoupon.discountPercent}% OFF) applied!`, "success");
  });

  document.getElementById("checkout-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.user) return;
    const btn = document.getElementById("place-order-btn");
    const fd = new FormData(e.target);
    const paymentMethod = fd.get("paymentMethod");
    const utrNumber = (fd.get("utrNumber") || "").trim();
    const screenshotFile = ssInput?.files[0];

    if (paymentMethod === "UPI" && !(state.storeSettings.upiId || MERCHANT_UPI_ID)) {
      return toast("UPI is unavailable. Choose cash on delivery.", "error");
    }
    if (paymentMethod === "UPI" && !screenshotFile) {
      return toast("Please upload your UPI payment screenshot first.", "error");
    }

    btn.disabled = true;
    btn.textContent = paymentMethod === "UPI" ? "Uploading Screenshot..." : "Placing Order...";

    try {
      let paymentScreenshot = null;
      if (paymentMethod === "UPI" && screenshotFile) {
        paymentScreenshot = await Services.uploadImageSmart(screenshotFile);
      }

      btn.textContent = "Confirming Order...";
      const orderRef = doc(collection(db, "orders"));
      let finalSavedAmount = 0;

      await runTransaction(db, async (tx) => {
        const prodDocs = [];
        for (const item of state.cart) {
          const pRef = doc(db, "products", item.productId);
          const pSnap = await tx.get(pRef);
          if (!pSnap.exists()) throw new Error(`Product ${item.title} no longer exists.`);
          const pData = pSnap.data();
          if (Number(pData.stock || 0) < item.qty) {
            throw new Error(`Insufficient stock for ${pData.title}.`);
          }
          prodDocs.push({ ref: pRef, data: pData, cartItem: item });
        }

        const subtotal = prodDocs.reduce((s, x) => s + calcFinalPrice(x.data) * x.cartItem.qty, 0);
        const disc = appliedCoupon ? Math.round(subtotal * (Number(appliedCoupon.discountPercent) / 100)) : 0;
        const gst = Math.round(subtotal * (Number(state.storeSettings.gstPercent || 0) / 100));
        const shipping = subtotal >= Number(state.storeSettings.freeShippingThreshold) ? 0 : Number(state.storeSettings.shippingCharge || 0);
        const totalAmount = Math.max(0, subtotal - disc + gst + shipping);
        finalSavedAmount = totalAmount;

        for (const x of prodDocs) {
          tx.update(x.ref, { stock: Number(x.data.stock) - x.cartItem.qty });
        }
        tx.set(orderRef, {
          userId: state.user.uid,
          userEmail: state.user.email,
          items: prodDocs.map(x => ({
            productId: x.cartItem.productId,
            title: x.data.title,
            variant: x.cartItem.variant || "",
            qty: x.cartItem.qty,
            unitPrice: calcFinalPrice(x.data)
          })),
          shippingAddress: {
            fullName: fd.get("fullName"), phone: fd.get("phone"),
            street: fd.get("street"), city: fd.get("city"),
            state: fd.get("state"), pincode: fd.get("pincode")
          },
          billingAddress: fd.get("billingAddress") || "Same as shipping",
          couponCode: appliedCoupon?.code || null,
          subtotal, discount: disc, gst, shipping, totalAmount,
          paymentMethod,
          upiId: paymentMethod === "UPI" ? (state.storeSettings.upiId || MERCHANT_UPI_ID) : null,
          utrNumber: paymentMethod === "UPI" && utrNumber ? utrNumber : null,
          paymentScreenshot,
          paymentStatus: paymentMethod === "UPI" ? "Pending Verification" : "Cash on Delivery",
          status: "Pending",
          createdAt: serverTimestamp()
        });
        tx.set(doc(db, "carts", state.user.uid), { items: [], updatedAt: serverTimestamp() });
      });

      state.cart = [];
      await Services.loadCatalog();
      updateHeaderUI();
      openModal("🎉 Order Successful!", `
        <div style="text-align:center;padding:10px 0;">
          <div style="font-size:3rem;margin-bottom:8px;">✅</div>
          <h2 style="font-family:var(--font-serif);font-size:1.8rem;margin-bottom:8px;">Thank You For Your Order!</h2>
          <p style="color:var(--muted);margin-bottom:14px;">
            ${paymentMethod === "UPI" ? "Your payment screenshot has been uploaded. Our team will verify and process your order shortly." : "Your Cash on Delivery order has been placed successfully."}
          </p>
          <div class="v-card" style="background:var(--surface-2);text-align:left;margin-bottom:18px;">
            <div><strong>Order ID:</strong> <code>${esc(orderRef.id)}</code></div>
            <div><strong>Amount:</strong> ${money(finalSavedAmount)}</div>
            <div><strong>Payment:</strong> ${esc(paymentMethod)}${utrNumber ? ` (UTR: ${esc(utrNumber)})` : ""}</div>
          </div>
          <a href="#/orders" class="btn btn-primary" onclick="document.getElementById('modal-backdrop').classList.remove('open')">View My Orders</a>
        </div>
      `);
      navigate("/orders");
    } catch (err) {
      toast(err.message, "error");
      btn.disabled = false;
      btn.textContent = paymentMethod === "UPI" ? "Confirm Payment & Place Order" : "Place Order";
    }
  });

  document.querySelectorAll("[data-cust-ss]").forEach(b => {
    b.onclick = () => {
      const order = (state.customerOrdersCache || []).find(o => o.id === b.dataset.custSs);
      if (!order) return;
      openModal(`Payment Receipt — #${order.id.slice(0, 8)}`, `
        <div style="text-align:center;">
          <p style="margin-bottom:12px;">Status: <strong>${esc(order.paymentStatus || "Pending")}</strong></p>
          <img src="${esc(order.paymentScreenshot)}" alt="Payment Screenshot" style="max-height:420px;margin:0 auto;border-radius:12px;border:1px solid var(--border);" />
        </div>
      `);
    };
  });

  document.getElementById("track-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = document.getElementById("track-order-id").value.trim();
    const out = document.getElementById("track-result");
    try {
      const snap = await getDoc(doc(db, "orders", id));
      if (!snap.exists()) {
        out.innerHTML = `<p style="color:var(--danger);">No order found with that ID.</p>`;
        return;
      }
      const o = snap.data();
      out.innerHTML = `
        <div class="v-card" style="background:var(--surface-2);">
          <div style="display:flex;justify-content:space-between;margin-bottom:8px;">
            <strong>Status:</strong> <span class="pill pill-accent">${esc(o.status)}</span>
          </div>
          <div><strong>Payment Status:</strong> ${esc(o.paymentStatus || o.paymentMethod)}</div>
          <div><strong>Total:</strong> ${money(o.totalAmount)}</div>
          <div><strong>Items:</strong> ${(o.items || []).map(i => `${esc(i.title)} × ${i.qty}`).join(", ")}</div>
        </div>
      `;
    } catch (err) {
      out.innerHTML = `<p style="color:var(--danger);">Unable to fetch order (sign in as order owner).</p>`;
    }
  });

  // Admin: Category Modal
  document.getElementById("open-cat-modal-btn")?.addEventListener("click", () => {
    openModal("Add Category", `
      <form id="cat-form">
        <div class="form-group"><label class="form-label" for="field-name">Category Name</label><input id="field-name" name="name" class="input" required /></div>
        <div class="form-group"><label class="form-label" for="field-image">Banner Image URL (optional)</label><input id="field-image" name="image" class="input" placeholder="https://..." /></div>
        <div class="form-group"><label class="form-label" for="field-file">Or Upload Image</label><input id="field-file" type="file" name="file" accept="image/*" class="input" /></div>
        <button type="submit" class="btn btn-primary">Save Category</button>
      </form>
    `);
    document.getElementById("cat-form").onsubmit = async (ev) => {
      ev.preventDefault();
      const submitBtn = ev.target.querySelector("button[type=submit]");
      submitBtn.disabled = true; submitBtn.textContent = "Saving...";
      try {
        const fd = new FormData(ev.target);
        let imgUrl = fd.get("image")?.trim() || "";
        const file = ev.target.querySelector("input[name=file]").files[0];
        if (file) {
          imgUrl = await Services.uploadImageSmart(file);
        }
        const name = fd.get("name").trim();
        await addDoc(collection(db, "categories"), { name, slug: slugify(name), image: imgUrl });
        await Services.loadCatalog();
        closeModal();
        toast("Category added!", "success");
        renderRoute();
      } catch (err) {
        toast("Error: " + err.message, "error");
        submitBtn.disabled = false; submitBtn.textContent = "Save Category";
      }
    };
  });

  // Admin: Product Modal
  const openProductModal = (prod = null) => {
    openModal(prod ? "Edit Product" : "Add Product", `
      <form id="prod-form">
        <div class="form-group"><label class="form-label" for="field-title">Title</label><input id="field-title" name="title" class="input" required value="${esc(prod?.title || "")}" /></div>
        <div class="grid-2">
          <div class="form-group">
            <label class="form-label" for="field-categorySlug">Category</label>
            <select id="field-categorySlug" name="categorySlug" class="select" required>
              ${state.categories.map(c => `<option value="${esc(c.slug)}" ${prod?.categorySlug === c.slug ? "selected" : ""}>${esc(c.name)}</option>`).join("")}
            </select>
          </div>
          <div class="form-group"><label class="form-label" for="field-stock">Stock</label><input id="field-stock" name="stock" type="number" class="input" required value="${prod?.stock ?? 10}" /></div>
        </div>
        <div class="grid-2">
          <div class="form-group"><label class="form-label" for="field-price">Price (₹)</label><input id="field-price" name="price" type="number" class="input" required value="${prod?.price ?? ""}" /></div>
          <div class="form-group"><label class="form-label" for="field-discountPercent">Discount (%)</label><input id="field-discountPercent" name="discountPercent" type="number" min="0" max="90" class="input" value="${prod?.discountPercent ?? 0}" /></div>
        </div>
        <div class="form-group"><label class="form-label" for="field-variants">Variants (comma separated, e.g. S, M, L)</label><input id="field-variants" name="variants" class="input" value="${esc((prod?.variants || []).join(", "))}" /></div>
        <div class="form-group"><label class="form-label" for="field-imageUrls">Image URLs (comma separated)</label><input id="field-imageUrls" name="imageUrls" class="input" value="${esc((prod?.images || []).join(", "))}" /></div>
        <div class="form-group"><label class="form-label" for="field-files">Upload Product Images</label><input id="field-files" type="file" name="files" accept="image/*" multiple class="input" /></div>
        <div class="form-group"><label class="form-label" for="field-description">Description</label><textarea id="field-description" name="description" class="textarea">${esc(prod?.description || "")}</textarea></div>
        <div style="display:flex;gap:16px;margin-bottom:16px;flex-wrap:wrap;">
          <label><input type="checkbox" name="featured" ${prod?.featured ? "checked" : ""} /> Featured</label>
          <label><input type="checkbox" name="trending" ${prod?.trending ? "checked" : ""} /> Trending</label>
          <label><input type="checkbox" name="bestSeller" ${prod?.bestSeller ? "checked" : ""} /> Best Seller</label>
        </div>
        <button type="submit" class="btn btn-primary">${prod ? "Update Product" : "Create Product"}</button>
      </form>
    `);

    document.getElementById("prod-form").onsubmit = async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      const submitBtn = ev.target.querySelector("button[type=submit]");
      submitBtn.disabled = true; submitBtn.textContent = "Uploading & Saving...";
      try {
        let images = (fd.get("imageUrls") || "").split(/,\s*(?=https?:\/\/|data:image\/)/i).map(s => s.trim()).filter(Boolean);
        const files = ev.target.querySelector("input[name=files]").files;
        for (const f of files) {
          const url = await Services.uploadImageSmart(f);
          images.push(url);
        }
        if (images.join("").length > 850000) throw new Error("Please upload fewer images or use hosted image URLs.");
        const title = fd.get("title").trim();
        const catSlug = fd.get("categorySlug");
        const catObj = state.categories.find(c => c.slug === catSlug);
        const payload = {
          title,
          slug: prod?.slug || slugify(title) + "-" + Math.random().toString(36).slice(2, 6),
          categorySlug: catSlug,
          categoryName: catObj?.name || catSlug,
          price: Number(fd.get("price")),
          discountPercent: Number(fd.get("discountPercent") || 0),
          stock: Number(fd.get("stock")),
          variants: (fd.get("variants") || "").split(",").map(s => s.trim()).filter(Boolean),
          images,
          description: fd.get("description").trim(),
          featured: !!fd.get("featured"),
          trending: !!fd.get("trending"),
          bestSeller: !!fd.get("bestSeller"),
          updatedAt: serverTimestamp()
        };
        if (prod) {
          await updateDoc(doc(db, "products", prod.id), payload);
          toast("Product updated!", "success");
        } else {
          payload.createdAt = serverTimestamp();
          await addDoc(collection(db, "products"), payload);
          toast("Product created!", "success");
        }
        await Services.loadCatalog();
        closeModal();
        renderRoute();
      } catch (err) {
        toast("Save Error: " + err.message, "error");
        submitBtn.disabled = false; submitBtn.textContent = prod ? "Update Product" : "Create Product";
      }
    };
  };

  document.getElementById("open-prod-modal-btn")?.addEventListener("click", () => {
    if (!state.categories.length) return toast("Please add a Category first.", "error");
    openProductModal(null);
  });
  document.querySelectorAll("[data-edit-prod]").forEach(b => {
    b.onclick = () => openProductModal(state.products.find(p => p.id === b.dataset.editProd));
  });
  document.querySelectorAll("[data-del-prod]").forEach(b => {
    b.onclick = async () => {
      if (!confirm("Delete this product?")) return;
      await deleteDoc(doc(db, "products", b.dataset.delProd));
      await Services.loadCatalog();
      toast("Product deleted");
      renderRoute();
    };
  });
  document.querySelectorAll("[data-del-cat]").forEach(b => {
    b.onclick = async () => {
      await deleteDoc(doc(db, "categories", b.dataset.delCat));
      await Services.loadCatalog();
      toast("Category deleted");
      renderRoute();
    };
  });

  // Admin Order Filters, Single Delete & Reset All
  const filterAdminOrders = () => {
    const q = (document.getElementById("admin-order-search")?.value || "").toLowerCase().trim();
    const st = document.getElementById("admin-order-filter-status")?.value || "ALL";
    let visible = 0;
    document.querySelectorAll("[data-order-row]").forEach(row => {
      const matchQ = !q || row.dataset.search.includes(q);
      const matchSt = st === "ALL" || row.dataset.status === st;
      const show = matchQ && matchSt;
      row.style.display = show ? "" : "none";
      if (show) visible++;
    });
    const cntEl = document.getElementById("admin-orders-count");
    if (cntEl) cntEl.textContent = visible;
  };

  document.getElementById("admin-order-search")?.addEventListener("input", filterAdminOrders);
  document.getElementById("admin-order-filter-status")?.addEventListener("change", filterAdminOrders);
  document.getElementById("admin-order-reset-filter")?.addEventListener("click", () => {
    const sIn = document.getElementById("admin-order-search");
    const sSel = document.getElementById("admin-order-filter-status");
    if (sIn) sIn.value = "";
    if (sSel) sSel.value = "ALL";
    filterAdminOrders();
    toast("Order filters reset");
  });

  document.querySelectorAll("[data-del-order]").forEach(btn => {
    btn.onclick = async () => {
      if (!confirm("Delete this order permanently?")) return;
      try {
        await deleteDoc(doc(db, "orders", btn.dataset.delOrder));
        toast("Order deleted", "success");
        renderRoute();
      } catch (err) {
        toast("Delete Error: " + err.message, "error");
      }
    };
  });

  document.getElementById("admin-reset-orders-btn")?.addEventListener("click", () => {
    openModal("⚠️ Reset All Orders?", `
      <p style="margin-bottom:14px;">
        This will permanently delete <strong>ALL ${state.adminOrdersCache.length} order(s)</strong>. This action cannot be undone!
      </p>
      <div style="display:flex;gap:10px;justify-content:flex-end;">
        <button type="button" class="btn btn-outline btn-sm" onclick="document.getElementById('modal-backdrop').classList.remove('open')">Cancel</button>
        <button type="button" id="confirm-reset-all-orders" class="btn btn-danger btn-sm">Yes, Delete All Orders</button>
      </div>
    `);

    document.getElementById("confirm-reset-all-orders").onclick = async (ev) => {
      const b = ev.target;
      b.disabled = true; b.textContent = "Resetting...";
      try {
        const snap = await getDocs(collection(db, "orders"));
        const docs = snap.docs;
        for (let i = 0; i < docs.length; i += 450) {
          const batch = writeBatch(db);
          docs.slice(i, i + 450).forEach(d => batch.delete(d.ref));
          await batch.commit();
        }
        closeModal();
        toast("All orders have been reset!", "success");
        renderRoute();
      } catch (err) {
        toast("Reset Error: " + err.message, "error");
        b.disabled = false; b.textContent = "Yes, Delete All Orders";
      }
    };
  });

  // Admin Customer Filters, Single Delete & Reset All
  const filterAdminCustomers = () => {
    const q = (document.getElementById("admin-cust-search")?.value || "").toLowerCase().trim();
    const role = document.getElementById("admin-cust-filter-role")?.value || "ALL";
    let visible = 0;
    document.querySelectorAll("[data-cust-row]").forEach(row => {
      const matchQ = !q || row.dataset.search.includes(q);
      const matchR = role === "ALL" || row.dataset.role === role;
      const show = matchQ && matchR;
      row.style.display = show ? "" : "none";
      if (show) visible++;
    });
    const cntEl = document.getElementById("admin-cust-count");
    if (cntEl) cntEl.textContent = visible;
  };

  document.getElementById("admin-cust-search")?.addEventListener("input", filterAdminCustomers);
  document.getElementById("admin-cust-filter-role")?.addEventListener("change", filterAdminCustomers);
  document.getElementById("admin-cust-reset-filter")?.addEventListener("click", () => {
    const cIn = document.getElementById("admin-cust-search");
    const cSel = document.getElementById("admin-cust-filter-role");
    if (cIn) cIn.value = "";
    if (cSel) cSel.value = "ALL";
    filterAdminCustomers();
    toast("Customer filters reset");
  });

  document.querySelectorAll("[data-del-cust]").forEach(btn => {
    btn.onclick = async () => {
      const uid = btn.dataset.delCust;
      if (!confirm("Delete this customer's profile, cart & wishlist data?")) return;
      try {
        await deleteDoc(doc(db, "users", uid));
        try { await deleteDoc(doc(db, "carts", uid)); } catch {}
        try { await deleteDoc(doc(db, "wishlists", uid)); } catch {}
        toast("Customer deleted", "success");
        renderRoute();
      } catch (err) {
        toast("Delete Error: " + err.message + " (Update Firestore users delete rule!)", "error");
      }
    };
  });

  document.getElementById("admin-reset-customers-btn")?.addEventListener("click", () => {
    const targets = (state.adminCustomersCache || []).filter(u => u.role !== "admin" && u.id !== state.user.uid);
    openModal("⚠️ Reset All Customers?", `
      <p style="margin-bottom:14px;">
        This will permanently delete <strong>${targets.length} non-admin customer record(s)</strong> (along with their saved carts &amp; wishlists). Your Admin account will remain safe!
      </p>
      <div style="display:flex;gap:10px;justify-content:flex-end;">
        <button type="button" class="btn btn-outline btn-sm" onclick="document.getElementById('modal-backdrop').classList.remove('open')">Cancel</button>
        <button type="button" id="confirm-reset-all-customers" class="btn btn-danger btn-sm">Yes, Reset Customers</button>
      </div>
    `);

    document.getElementById("confirm-reset-all-customers").onclick = async (ev) => {
      const b = ev.target;
      b.disabled = true; b.textContent = "Resetting...";
      try {
        for (let i = 0; i < targets.length; i += 150) {
          const batch = writeBatch(db);
          targets.slice(i, i + 150).forEach(u => {
            batch.delete(doc(db, "users", u.id));
          });
          await batch.commit();
        }
        for (const u of targets) {
          try { await deleteDoc(doc(db, "carts", u.id)); } catch {}
          try { await deleteDoc(doc(db, "wishlists", u.id)); } catch {}
        }
        closeModal();
        toast("All non-admin customers have been reset!", "success");
        renderRoute();
      } catch (err) {
        toast("Reset Error: " + err.message + " (Update Firestore users delete rule!)", "error");
        b.disabled = false; b.textContent = "Yes, Reset Customers";
      }
    };
  });

  document.querySelectorAll("[data-view-ss]").forEach(btn => {
    btn.onclick = () => {
      const o = (state.adminOrdersCache || []).find(x => x.id === btn.dataset.viewSs);
      if (!o) return;
      openModal("Verify UPI Payment Screenshot", `
        <div style="margin-bottom:14px;background:var(--surface-2);padding:12px;border-radius:10px;font-size:0.9rem;">
          <div><strong>Order ID:</strong> <code>${esc(o.id)}</code></div>
          <div><strong>Customer:</strong> ${esc(o.shippingAddress?.fullName || o.userEmail)}</div>
          <div><strong>Payable Amount:</strong> <strong style="color:var(--accent);">${money(o.totalAmount)}</strong></div>
          <div><strong>UTR / Ref:</strong> ${esc(o.utrNumber || "Not provided")}</div>
          <div><strong>Current Payment Status:</strong> ${esc(o.paymentStatus || "Pending")}</div>
        </div>
        <div style="text-align:center;margin-bottom:16px;">
          <img src="${esc(o.paymentScreenshot)}" alt="Customer Payment Proof" style="max-height:420px;margin:0 auto;border-radius:12px;border:1px solid var(--border);" />
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;">
          <button id="admin-reject-pay" class="btn btn-danger btn-sm">❌ Reject Payment</button>
          <button id="admin-approve-pay" class="btn btn-success btn-sm">✅ Verify &amp; Mark Processing</button>
        </div>
      `);

      document.getElementById("admin-approve-pay").onclick = async () => {
        await updateDoc(doc(db, "orders", o.id), {
          paymentStatus: "Verified",
          status: "Processing"
        });
        closeModal();
        toast("Payment Verified! Order moved to Processing.", "success");
        renderRoute();
      };
      document.getElementById("admin-reject-pay").onclick = async () => {
        await updateDoc(doc(db, "orders", o.id), {
          paymentStatus: "Rejected",
          status: "Cancelled"
        });
        closeModal();
        toast("Payment Rejected & Order Cancelled.", "error");
        renderRoute();
      };
    };
  });

  document.querySelectorAll("[data-order-status]").forEach(sel => {
    sel.onchange = async () => {
      await updateDoc(doc(db, "orders", sel.dataset.orderStatus), { status: sel.value });
      const row = sel.closest("[data-order-row]");
      if (row) row.dataset.status = sel.value;
      toast(`Order updated to ${sel.value}`, "success");
    };
  });

  document.getElementById("admin-settings-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("save-settings-btn");
    btn.disabled = true; btn.textContent = "Saving...";
    try {
      const fd = new FormData(e.target);
      let heroImage = fd.get("heroImage")?.trim() || state.storeSettings.heroImage;
      const heroFile = e.target.querySelector("input[name=heroFile]").files[0];
      if (heroFile) {
        heroImage = await Services.uploadImageSmart(heroFile);
      }
      const updated = {
        storeName: fd.get("storeName"),
        upiId: fd.get("upiId")?.trim() || MERCHANT_UPI_ID,
        announcement: fd.get("announcement"),
        heroTitle: fd.get("heroTitle"),
        heroImage,
        promoText: fd.get("promoText"),
        gstPercent: Number(fd.get("gstPercent")),
        shippingCharge: Number(fd.get("shippingCharge")),
        freeShippingThreshold: Number(fd.get("freeShippingThreshold"))
      };
      await setDoc(doc(db, "settings", "store"), updated, { merge: true });
      state.storeSettings = { ...state.storeSettings, ...updated };
      updateHeaderUI();
      toast("Store settings saved!", "success");
      renderRoute();
    } catch (err) {
      toast("Settings Error: " + err.message, "error");
      btn.disabled = false; btn.textContent = "Save Settings";
    }
  });

  document.getElementById("admin-coupon-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    await addDoc(collection(db, "coupons"), {
      code: fd.get("code").trim().toUpperCase(),
      discountPercent: Number(fd.get("discountPercent")),
      active: true
    });
    toast("Coupon created!", "success");
    renderRoute();
  });
  document.querySelectorAll("[data-del-coupon]").forEach(b => {
    b.onclick = async () => {
      await deleteDoc(doc(db, "coupons", b.dataset.delCoupon));
      toast("Coupon deleted");
      renderRoute();
    };
  });
}

document.addEventListener("click", async (e) => {
  const quickBtn = e.target.closest("[data-quick-add]");
  if (quickBtn) {
    const prod = state.products.find(p => p.id === quickBtn.dataset.quickAdd);
    if (prod) await Services.addToCart(prod, 1, prod.variants?.[0] || "");
  }

  const wishBtn = e.target.closest("[data-wish]");
  if (wishBtn) {
    await Services.toggleWishlist(wishBtn.dataset.wish);
    renderRoute();
  }

  const inc = e.target.closest("[data-cart-inc]");
  if (inc) {
    const item = state.cart[Number(inc.dataset.cartInc)];
    const stock = state.products.find(p => p.id === item.productId)?.stock;
    if (stock != null && item.qty >= stock) return toast("Only " + stock + " available.", "error");
    item.qty += 1;
    await Services.saveCart();
    renderRoute();
  }
  const dec = e.target.closest("[data-cart-dec]");
  if (dec) {
    const idx = Number(dec.dataset.cartDec);
    if (state.cart[idx].qty > 1) state.cart[idx].qty -= 1;
    else state.cart.splice(idx, 1);
    await Services.saveCart();
    renderRoute();
  }
  const del = e.target.closest("[data-cart-del]");
  if (del) {
    state.cart.splice(Number(del.dataset.cartDel), 1);
    await Services.saveCart();
    renderRoute();
  }
});

const drawer = document.getElementById("mobile-drawer");
const drawerToggle = document.getElementById("open-drawer-btn");
drawerToggle.onclick = () => {
  drawer.showModal();
  drawerToggle.setAttribute("aria-expanded", "true");
};
drawer.onclose = () => drawerToggle.setAttribute("aria-expanded", "false");
drawer.onclick = event => {
  if (event.target.closest("a, button") || event.clientX > drawer.getBoundingClientRect().right) {
    drawer.close();
  }
};
matchMedia("(min-width: 901px)").addEventListener("change", e => {
  if (e.matches) drawer.close();
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape") closeModal();
});

document.getElementById("newsletter-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("newsletter-email").value.trim();
  const button = e.target.querySelector("button");
  button.disabled = true;
  try {
    await addDoc(collection(db, "subscribers"), { email, createdAt: serverTimestamp() });
    e.target.reset();
    toast("Subscribed to newsletter!", "success");
  } catch {
    toast("Could not subscribe. Please try again later.", "error");
  } finally {
    button.disabled = false;
  }
});

document.getElementById("year-now").textContent = new Date().getFullYear();

window.addEventListener("hashchange", renderRoute);
document.addEventListener("error", event => {
  const img = event.target;
  if (img instanceof HTMLImageElement && img.getAttribute("src") && !img.src.endsWith("/placeholder.svg")) {
    img.src = img.closest(".hero") && !img.src.endsWith("/store.jpg") ? "/store.jpg" : "/placeholder.svg";
  }
}, true);
renderRoute();
(async function init() {
  await Promise.all([Services.loadStoreSettings(), Services.loadCatalog()]);
  updateHeaderUI();
  const path = location.hash.split("?")[0];
  if (["", "#/", "#/shop", "#/cart", "#/checkout", "#/wishlist"].includes(path)
    || /^#\/(category|product|admin)(\/|$)/.test(path)) renderRoute();
})();
