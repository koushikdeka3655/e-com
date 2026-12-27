import {
  s,
  $,
  $$,
  esc,
  link,
  img,
  secure,
  empty,
  section,
  modal,
  close,
  go,
  toast,
  product,
  money,
  refresh,
  input,
  busy,
  compressImageFile,
  time,
  rows,
  select,
  watchPage,
} from "./ui.js";
import { isStaff } from "./admin-permissions.js";
import { sendEmailVerification, reload } from "./firebase.js";
import {
  auth,
  db,
  doc,
  collection,
  onSnapshot,
  receiptUrl,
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
import { withMfa } from "./studio-auth.js";
import { showInvoice } from "./studio-invoice.js";
import { bindReturnRequest } from "./studio-returns.js";
import { fields, address, stages, validId } from "./commerce.js";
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
      } else await withMfa(()=>signInWithEmailAndPassword(auth, d.email, d.password));
    });
  };
  $("#google").onclick = () => busy(f, () => withMfa(()=>signInWithPopup(auth, new GoogleAuthProvider())));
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
    ${isStaff(u) && s.user.emailVerified === false ? `<p>Verify your email to access Studio.</p>
      <button id="verify-email" class="btn">Send verification email</button>
      <button id="check-verification" class="under">Check verification</button>` : isStaff(u) ? link("/admin", "Admin Panel", "btn") :
      s.user.emailVerified === false ? `<button id="verify-email" class="under">Verify email</button><button id="check-verification" class="under">Check verification</button>` : ""}
    ${link("/orders", "Order history")}${link("/wishlist", "Wishlist")}${link("/track-order", "Track order")}${link("/support", "Customer care")}
    <button data-reset>Reset password</button><button data-logout>Sign out</button></aside>
    <div class="stack"><div id="recent-orders" aria-live="polite" hidden></div>
    <h2>Personal details</h2>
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
  if ($("#verify-email")) $("#verify-email").onclick = async () => {
    try { await sendEmailVerification(s.user); toast("Verification email sent. Check your inbox."); }
    catch { toast("Could not send verification email. Please try again later."); }
  };
  if ($("#check-verification")) $("#check-verification").onclick = async () => {
    try {
      await reload(s.user);
      if (!s.user.emailVerified) return toast("Your email is not verified yet.");
      await s.user.getIdToken(true);
      refresh();
    } catch { toast("Could not check verification. Sign in again."); }
  };
  watchOrders($("#recent-orders"), true);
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
function paymentLabel(o) {
  if (o.paymentStatus === "Verified") return "Payment Verified";
  if (o.paymentStatus === "Cash on Delivery") return "Unpaid – Cash on Delivery";
  return o.paymentStatus || o.paymentMethod;
}
function watchOrders(container, recent = false) {
  const uid = s.user.uid;
  watchPage(
    onSnapshot(
      query(collection(db, "orders"), where("userId", "==", uid)),
      (snapshot) => {
        if (!container.isConnected || uid !== s.user?.uid) return;
        const list = rows(snapshot).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        container.hidden = recent && !list.length;
        const links = (recent ? list.slice(0, 3) : list)
          .map(
            (o) =>
              `<a class="order-line" href="/order/${encodeURIComponent(o.id)}">
        <div><small>${time(o.createdAt)}</small>${esc(o.id)}</div>
        <div>${esc(o.status)}<small>${esc(paymentLabel(o))}</small></div>
        <strong>${money(o.totalAmount)} →</strong></a>`,
          )
          .join("");
        container.innerHTML = (recent ? "<h2>Recent orders</h2>" : "") + (links || empty("No orders yet"));
      },
      () => {
        container.hidden = false;
        container.innerHTML =
          '<p role="alert">Orders could not sync. <button class="under" data-reload>Try again</button></p>';
      },
    ),
  );
}
export function orders() {
  if (!s.user) return { html: signIn() };
  return {
    html: section("Order history", '<div id="orders-list" aria-live="polite">Loading orders…</div>'),
    bind: () => watchOrders($("#orders-list")),
  };
}

const unavailable = () =>
  empty("Order unavailable", "Check the ID and your account.", "/track-order", "Try again");
export function order(id) {
  if (!s.user) return { html: signIn() };
  if (!validId(id)) return { html: unavailable() };
  const uid = s.user.uid;
  return {
    html: `<p class="wrap" id="order-sync" role="status" hidden>Waiting for the latest payment status. If you’ve paid, don’t pay again.</p>
      <div id="order-details"><div class="empty" role="status">Loading your order…</div></div>`,
    bind() {
      const root = $("#order-details");
      const notice = $("#order-sync");
      let clearProof, unsubscribe, paymentKey;
      function pause() {
        notice.hidden = false;
        const pay = $(".upi-pay", root);
        if (pay) pay.hidden = true;
      }
      function receive(snapshot) {
        if (!root.isConnected || uid !== s.user?.uid) return;
        // A cached order may have been paid on another device. Keep the
        // selected file during a reconnect, but suspend the QR and app link.
        if (snapshot.metadata?.fromCache || snapshot.metadata?.hasPendingWrites || !navigator.onLine)
          return pause();
        notice.hidden = true;
        const o = { ...snapshot.data(), id };
        if (o.userId !== uid) {
          clearProof?.();
          root.innerHTML = unavailable();
          return;
        }
        const key = JSON.stringify([
          o.status,
          o.paymentMethod,
          o.paymentGateway,
          o.paymentStatus,
          o.proofId,
          o.rejectionReason,
          o.merchantName,
          o.upiId,
          o.totalAmount,
        ]);
        const previous = key === paymentKey && $("#upi-qr-panel", root);
        paymentKey = key;
        root.innerHTML = orderView(o);
        if (previous) {
          $("#upi-qr-panel", root).replaceWith(previous);
          const pay = $(".upi-pay", previous);
          if (pay) pay.hidden = false;
        } else {
          clearProof?.();
          clearProof = bindProof(o);
        }
        const receipt = $("#receipt", root);
        if (receipt) bindReceipt(receipt, o);
        bindReviews(id);
        bindReturnRequest(id);
        if($("#view-invoice",root)) $("#view-invoice",root).onclick=()=>showInvoice(id);
      }
      function connect() {
        unsubscribe?.();
        unsubscribe = onSnapshot(
          doc(db, "orders", id),
          { includeMetadataChanges: true },
          receive,
          (error) => {
            clearProof?.();
            notice.hidden = true;
            root.innerHTML = error.code?.includes("permission-denied")
              ? unavailable()
              : '<div class="empty" role="alert">Order updates paused.<button class="under" data-reload>Reconnect</button></div>';
          },
        );
      }
      const resume = (event) => {
        if (event.persisted) connect();
      };
      window.addEventListener("offline", pause);
      window.addEventListener("online", connect);
      window.addEventListener("pagehide", pause);
      window.addEventListener("pageshow", resume);
      connect();
      watchPage(() => {
        window.removeEventListener("offline", pause);
        window.removeEventListener("online", connect);
        window.removeEventListener("pagehide", pause);
        window.removeEventListener("pageshow", resume);
        unsubscribe();
        clearProof?.();
      });
    },
  };
}

function paymentInfo(o) {
  if (o.paymentException) return "<p role='alert'>Payment received after cancellation. Contact customer care with your order ID for reconciliation. Don’t pay again.</p>";
  if (["Cancelled", "Refunded"].includes(o.status)) return "";
  if (o.paymentMethod === "COD") {
    if (o.paymentStatus === "Paid") return "<p>Cash payment collected. Thank you.</p>";
    if (o.status === "Delivered") return "<p>Waiting for collection confirmation.</p>";
    return `<p>Your order has been placed. Pay ${money(o.totalAmount)} when it arrives.</p>`;
  }
  if (o.paymentMethod !== "UPI") return "";
  if (o.status === "Pending" && ["Awaiting payment", "Rejected"].includes(o.paymentStatus)) return proof(o);
  if (o.paymentStatus === "Pending Verification")
    return `<p role="status">${o.proofId || o.paymentScreenshot ? "Screenshot" : "Payment reference"} submitted. We’ll verify your bank payment and update the status here. Please don’t pay again.</p>`;
  return "";
}
function orderView(o) {
  const id = o.id;
  const stage = stages.findIndex((st) => st.toLowerCase() === o.status?.toLowerCase());
  return section(
    location.search.includes("placed=1") ? "Order placed" : "Order details",
    `<div class="stack">
    ${location.search.includes("placed=1") && o.paymentMethod === "COD" ? '<p role="status">Your cash on delivery order was placed successfully. Pay when it arrives.</p>' : ""}
    <div class="order-heading row">
      <p>Order ID · ${esc(id)} · ${time(o.createdAt)}</p>
      <strong id="payment-status" role="status">${esc(paymentLabel(o))}</strong>
    </div>
    ${paymentInfo(o)}
    ${o.gatewayPaymentId ? `<p>Razorpay payment · ${esc(o.gatewayPaymentId)}</p>` : ""}
    ${o.receiptEmailStatus && ["Payment Verified","Paid"].includes(o.paymentStatus)
      ? `<p role="status">${o.receiptEmailStatus === "Sent" ? "Payment receipt emailed to " + esc(o.userEmail) + "."
        : o.receiptEmailStatus === "Queued" ? "Preparing your payment receipt…"
        : "Payment confirmed. Email receipt " + (o.receiptEmailStatus === "Delayed" ? "delayed." : "unavailable. Contact customer care for a copy.")}</p>` : ""}
    ${o.utrNumber ? `<p>UPI reference · ${esc(o.utrNumber)}</p>` : ""}
    ${o.proofId || o.paymentScreenshot ? '<button id="receipt" class="under">View receipt</button>' : ""}
    <strong>Order status · ${esc(o.status)}</strong>
    ${!["Cancelled", "Refunded"].includes(o.status) ? `<ol class="timeline">${stages.map((v, i) => `<li class="${i <= stage ? "done" : ""}">${v}</li>`).join("")}</ol>` : ""}
    ${o.carrier || o.eta || o.trackingNumber ? `<p>${esc([o.carrier, o.trackingNumber, o.eta && "Estimated delivery " + o.eta].filter(Boolean).join(" · "))}</p>` : ""}
    <div class="panel-box"><h2>Items</h2>${(o.items || [])
      .map(
        (i) => `<div class="order-line"><div>${esc(i.title)} · ${esc(i.variant)} × ${Number(i.qty)}</div>
    ${o.status === "Delivered" && product(i.productId) ? `<button class="under" data-review="${esc(i.productId)}">Review</button>` : ""}${money((i.unitPrice ?? i.price) * i.qty)}</div>`,
      )
      .join("")}
    <p>Discount −${money(o.discount)} · GST ${money(o.gst)} · Shipping ${money(o.shipping)}</p><strong>Total ${money(o.totalAmount)}</strong></div>
    <p>Ship to ${formatAddress(o.shippingAddress)}</p>
    ${secure(o.invoiceUrl) ? `<a href="${secure(o.invoiceUrl)}" download class="under">Download invoice</a>` : ""}
    ${["Shipped","Out for delivery","Delivered","Return Requested","Returned","Refunded"].includes(o.status) ? '<button type="button" class="under" id="view-invoice">View tax invoice</button>' : ""}
    ${o.status==="Delivered" ? '<button type="button" class="under" id="request-return">Request return</button>' : ""}
    <div class="row">${link("/support", "Customer care", "under")}${link("/orders", "All orders", "under")}</div></div>`,
    "03 / Confirmation",
  );
}
function bindReceipt(button, o) {
  button.onclick = async () => {
    button.disabled = true;
    button.textContent = "Loading receipt…";
    try {
      const url = await receiptUrl(o);
      if (button.isConnected && o.userId === s.user?.uid)
        modal("Payment receipt", `<img src="${img(url)}" alt="UPI receipt">`);
    } catch (error) {
      if (button.isConnected) toast(error.message);
    } finally {
      button.disabled = false;
      button.textContent = "View receipt";
    }
  };
}
function bindReviews(id) {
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
}
