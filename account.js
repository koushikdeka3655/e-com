import {
  s,
  $,
  $$,
  esc,
  link,
  img,
  secure,
  productURL,
  empty,
  section,
  modal,
  close,
  go,
  toast,
  product,
  money,
  formData,
  refresh,
  input,
  busy,
  compressImageFile,
  time,
  rows,
  select,
  button,
} from "./ui.js";
import {
  auth,
  db,
  doc,
  collection,
  getDocs,
  getDoc,
  query,
  where,
  updateDoc,
  serverTimestamp,
  call,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  GoogleAuthProvider,
  signInWithPopup,
  updateProfile,
} from "./firebase.js";
import { fields, address, stages } from "./commerce.js";
import { signIn, addressForm, proof, bindProof } from "./bag.js";
import { shelf } from "./catalog.js";
export const next = () => {
  const dest = new URLSearchParams(location.search).get("next");
  return /^\/[a-z][a-z0-9/?_=&%.-]*$/i.test(dest || "") && !/^\/(login|register)/.test(dest)
    ? dest
    : "/account";
};
export function authScreen(register, staff = false) {
  const adminLogin = !register && (staff || /^\/admin(?:[/?]|$)/.test(next()));
  return `<div class="auth"><img src="/portrait.webp" alt=""><div class="stack">
    <span class="kicker">VELORA ${adminLogin ? "Studio" : "account"}</span><h1>${adminLogin ? "Admin sign in" : register ? "Join Velora" : "Welcome back"}</h1>
    ${adminLogin ? "<p>Sign in with your store administrator account.</p>" : ""}
    <form class="stack" id="${register ? "register" : "login"}-form">
    ${register ? input("name", "Full name", "", "required autocomplete=name maxlength=120") : ""}
    ${input("email", "Email address", "", 'id="login-email" autocomplete=email required', "email")}
    ${input("password", "Password", "", `id="login-password" minlength="6" required autocomplete="${register ? "new" : "current"}-password"`, "password")}
    <button class="btn" type="submit">${register ? "Create account" : "Sign in"}</button></form>
    ${!register ? '<button class="under" data-reset>Forgot password?</button>' : ""}
    <button id="google" class="btn outline">Continue with Google</button>
    ${adminLogin ? link("/", "Back to the store", "under") : link((register ? "/login" : "/register") + location.search, register ? "Already a member? Sign in" : "New here? Create an account", "under")}</div></div>`;
}
export function bindAuth() {
  const f = $("#login-form,#register-form");
  if (!f) return;
  f.onsubmit = (e) => {
    e.preventDefault();
    busy(f, async (d) => {
      if (d.name) {
        sessionStorage.setItem("registration-name", d.name.trim());
        try {
          const { user } = await createUserWithEmailAndPassword(auth, d.email, d.password);
          await updateProfile(user, { displayName: d.name.trim() });
        } finally {
          sessionStorage.removeItem("registration-name");
        }
      } else await signInWithEmailAndPassword(auth, d.email, d.password);
    });
  };
  $("#google").onclick = () => busy(f, () => signInWithPopup(auth, new GoogleAuthProvider()));
}
export async function reset() {
  const email = s.user?.email || $("#login-email")?.value;
  if (!email || !email.includes("@")) return toast("Enter your account email first.");
  await sendPasswordResetEmail(auth, email);
  toast("If the address is registered, check your email.");
}
export function dashboard() {
  if (!s.user) return signIn();
  const u = s.profile;
  if (!u) return empty("Profile unavailable", "Please reload to reconnect.", "/shop", "Return to shop");
  return (
    section(
      "My account",
      `<div class="account-layout"><aside class="stack">
    ${u.photo || s.user.photoURL ? `<img class="avatar" alt="Profile" src="${img(u.photo || s.user.photoURL)}">` : ""}
    <h2>${esc(u.name)}</h2><small>${esc(s.user.email)}</small>
    ${u.role === "admin" ? link("/admin", "Admin Panel", "btn") : ""}
    ${link("/orders", "Order history")}${link("/wishlist", "Wishlist")}${link("/track-order", "Track order")}${link("/support", "Customer care")}
    <button data-reset>Reset password</button><button data-logout>Sign out</button></aside>
    <div class="stack"><h2>Personal details</h2>
    <form id="profile-form" class="stack">${input("name", "Full name", u.name, "required maxlength=120")}${input("phone", "Phone", u.phone, "maxlength=20", "tel")}${input("photo", "Update photo", "", 'accept="image/*"', "file")}<button class="btn" type="submit">Save changes</button></form>
    <div class="between"><h2>Address book</h2><button class="under" data-address>Add address</button></div>
    ${(u.addresses || []).map((a, i) => `<div class="panel-box"><p>${formatAddress(a)}</p><button class="under" data-address="${i}">Edit</button> · <button class="under" data-remove-address="${i}">Remove</button></div>`).join("") || "<p>No saved addresses.</p>"}</div></div>`,
    ) + shelf("Recently viewed", s.recent.map(product).filter(Boolean))
  );
}
const formatAddress = (a) =>
  esc(
    typeof a === "string"
      ? a
      : fields
          .map((k) => a?.[k])
          .filter(Boolean)
          .join(", "),
  );
async function saveProfile(data) {
  await updateDoc(doc(db, "users", s.user.uid), {
    addresses: s.profile.addresses || [],
    ...data,
    updatedAt: serverTimestamp(),
  });
  Object.assign(s.profile, data);
  close();
  refresh();
  toast("Profile saved.");
}
export function bindDashboard() {
  const f = $("#profile-form");
  if (!f) return;
  f.onsubmit = (e) => {
    e.preventDefault();
    busy(f, async (d) => {
      const data = { name: d.name.trim(), phone: d.phone.trim() };
      if (d.photo.size) data.photo = await compressImageFile(d.photo, 360, 0.74);
      await saveProfile(data);
    });
  };
  const addresses = [...(s.profile.addresses || [])];
  $$("[data-address]").forEach(
    (b) =>
      (b.onclick = () => {
        const idx = b.dataset.address || addresses.length;
        modal(
          "Delivery address",
          `<form class="stack" id="address">${addressForm(addresses[idx])}<button class="btn" type="submit">Save address</button></form>`,
        );
        $("#address").onsubmit = (e) => {
          e.preventDefault();
          busy(e.target, (d) => {
            addresses[idx] = address(d);
            return saveProfile({ addresses });
          });
        };
      }),
  );
  $$("[data-remove-address]").forEach(
    (b) =>
      (b.onclick = () =>
        saveProfile({ addresses: addresses.filter((a, i) => i !== Number(b.dataset.removeAddress)) })),
  );
}
export function tracker() {
  return section(
    "Track your order",
    `<form class="stack narrow" id="track-form"><p>Use your full order ID and sign in with the account that placed it.</p>
    ${input("id", "Order ID", "", "maxlength=140 required")}<button type="submit" class="btn">Track order</button></form>`,
  );
}
export async function orders() {
  if (!s.user) return signIn();
  const orders = rows(await getDocs(query(collection(db, "orders"), where("userId", "==", s.user.uid)))).sort(
    (a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0),
  );
  return section(
    "Order history",
    orders.length
      ? orders
          .map(
            (o) =>
              `<a class="order-line" href="/order/${encodeURIComponent(o.id)}"><div><small>${time(o.createdAt)}</small>${esc(o.id)}</div><span>${esc(o.status)}</span><strong>${money(o.totalAmount)} →</strong></a>`,
          )
          .join("")
      : empty("No orders yet"),
  );
}
export async function order(id) {
  if (!s.user) return { html: signIn() };
  let snapshot;
  try {
    snapshot = await getDoc(doc(db, "orders", id));
  } catch (e) {
    if (!String(e.code).includes("permission-denied")) throw e;
  }
  if (!snapshot?.exists() || snapshot.data().userId !== s.user.uid)
    return { html: empty("Order unavailable", "Check the ID and your account.", "/track-order", "Try again") };
  const o = { ...snapshot.data(), id };
  const stage = stages.findIndex((st) => st.toLowerCase() === o.status?.toLowerCase());
  const receipt = () => modal("Payment receipt", `<img src="${img(o.paymentScreenshot)}" alt="UPI receipt">`);
  const html = section(
    location.search.includes("placed=1") ? "Order placed" : "Order details",
    `<div class="stack">
    <p>Order ID · ${esc(id)} · ${time(o.createdAt)}</p><strong>${esc(o.status)} · ${esc(o.paymentStatus || o.paymentMethod)}</strong>
    ${o.status !== "Cancelled" ? `<ol class="timeline">${stages.map((v, i) => `<li class="${i <= stage ? "done" : ""}">${v}</li>`).join("")}</ol>` : ""}
    ${o.carrier || o.eta || o.trackingNumber ? `<p>${esc([o.carrier, o.trackingNumber, o.eta && "Estimated delivery " + o.eta].filter(Boolean).join(" · "))}</p>` : ""}
    ${o.paymentStatus === "Awaiting payment" && o.status === "Pending" ? proof(o) : ""}
    ${o.paymentScreenshot ? '<button id="receipt" class="under">View receipt</button>' : ""}
    <div class="panel-box"><h2>Items</h2>${o.items
      .map(
        (i) => `<div class="order-line"><div>${esc(i.title)} · ${esc(i.variant)} × ${Number(i.qty)}</div>
    ${o.status === "Delivered" && product(i.productId) ? `<button class="under" data-review="${esc(i.productId)}">Review</button>` : ""}${money((i.unitPrice ?? i.price) * i.qty)}</div>`,
      )
      .join("")}
    <p>Discount −${money(o.discount)} · GST ${money(o.gst)} · Shipping ${money(o.shipping)}</p><strong>Total ${money(o.totalAmount)}</strong></div>
    <p>Ship to ${formatAddress(o.shippingAddress)}</p>
    ${secure(o.invoiceUrl) ? `<a href="${secure(o.invoiceUrl)}" download class="under">Download invoice</a>` : ""}
    <div class="row">${link("/support", "Customer care", "under")}${link("/orders", "All orders", "under")}</div></div>`,
    "03 / Confirmation",
  );
  return {
    html,
    bind() {
      bindProof(o);
      if ($("#receipt")) $("#receipt").onclick = receipt;
      $$("[data-review]").forEach(
        (b) =>
          (b.onclick = () => {
            modal(
              "Review your purchase",
              `<form id="review" class="stack">${select("rating", "Rating", [5, 4, 3, 2, 1], 5)}<label>Your review<textarea name="comment" required maxlength="1000" minlength="2"></textarea></label><button type="submit" class="btn">Submit review</button></form>`,
            );
            $("#review").onsubmit = (e) => {
              e.preventDefault();
              busy(e.target, async (d) => {
                await call("review", {
                  id,
                  productId: b.dataset.review,
                  rating: Number(d.rating),
                  comment: d.comment,
                });
                close();
                toast("Submitted for moderation.");
              });
            };
          }),
      );
    },
  };
}
