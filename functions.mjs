import { HttpsError } from "./api-errors.mjs";
import { createHash } from "node:crypto";
import { address, check, serves, quote, stages, validId } from "./commerce.js";
import { submitReceipt, readReceipt } from "./receipts.mjs";
import { deleteOrder } from "./order-deletion.mjs";
import { newsletterActions, newsletterAction, readSender } from "./newsletter.mjs";
import { queueReceipt, sendReceipt, retryReceipts } from "./payment-mail.mjs";
import { gatewayConfig, gatewayAction, processWebhook, razorpayRequest } from "./razorpay.mjs";
import { invoiceActions, invoiceAction } from "./studio-invoice.mjs";
import { cmsActions, cmsAction } from "./studio-cms.mjs";
import { financeActions, financeAction } from "./studio-finance.mjs";
import { requestReturn, returnsAction, historyEntry, addHistory, nextStage } from "./returns.mjs";
import { stockChange } from "./stock.js";
import { studioActions, studioAction } from "./studio-services.mjs";
import { adminActions, adminAction, requirePermission, requireSuper, audit } from "./admin-access.mjs";
import { rulesActions, rulesAction } from "./firebase-rules-admin.mjs";
import { checkRulesExpiry, validCronAuthorization } from "./rules-expiry.mjs";

// Parse only server-side configuration. Vercel and dotenv can preserve
// escaped newlines differently when pasting a multi-line service key.
function configuration() {
  if (
    !process.env.VERCEL &&
    process.env.GCLOUD_PROJECT === "demo-velora" &&
    process.env.FIREBASE_AUTH_EMULATOR_HOST === "127.0.0.1:9099" &&
    process.env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:8180"
  )
    return null;
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST)
    throw new HttpsError("firebase-config", "Remove emulator settings from production.");
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
  if (!raw)
    throw new HttpsError(
      "firebase-config",
      "Set FIREBASE_SERVICE_ACCOUNT in the server environment and redeploy.",
    );
  let key;
  try {
    key = JSON.parse(raw);
    if (typeof key === "string") key = JSON.parse(key);
  } catch {
    throw new HttpsError("firebase-config", "Check the server service account JSON format.");
  }
  if (key?.project_id !== "e-com-198fb" || typeof key.private_key !== "string" || !key.client_email)
    throw new HttpsError("firebase-config", "Check the service account project and required fields.");
  return {
    projectId: key.project_id,
    clientEmail: key.client_email,
    privateKey: key.private_key.replaceAll("\\n", "\n"),
  };
}

let db, auth, FieldValue, rulesCredential, rulesClientEmail, connecting;
async function initializeStore() {
  const key = configuration();
  const [appModule, authModule, firestoreModule] = await Promise.all([
    import("firebase-admin/app"),
    import("firebase-admin/auth"),
    import("firebase-admin/firestore"),
  ]).catch((error) => {
    console.error("Firebase SDK loading failed", error.code || error.name);
    throw new HttpsError("api-startup", "Firebase server SDK unavailable. Check the deployment.");
  });
  let options;
  try {
    options = key
      ? { projectId: key.projectId, credential: appModule.cert(key) }
      : { projectId: "demo-velora" };
  } catch {
    throw new HttpsError(
      "firebase-config",
      "Check the service account key format in the server environment.",
    );
  }
  try {
    const app =
      appModule.getApps().find((a) => a.name === "velora") || appModule.initializeApp(options, "velora");
    auth = authModule.getAuth(app);
    rulesCredential = key ? app.options.credential : null;
    rulesClientEmail = key?.clientEmail;
    FieldValue = firestoreModule.FieldValue;
    db = firestoreModule.initializeFirestore(app, { preferRest: Boolean(key) });
  } catch (error) {
    console.error("Store initialization failed", error.code || error.name);
    throw new HttpsError("api-startup", "Check the Firestore server dependencies.");
  }
}
function connect() {
  // Share initialization across concurrent invocations, including cold starts.
  return (connecting ??= initializeStore().catch((error) => {
    connecting = undefined;
    throw error;
  }));
}

const stamp = () => FieldValue.serverTimestamp();
const hash = (x) => createHash("sha256").update(x).digest("hex");
const ref = (group, id) => {
  check(validId(id), "Invalid reference.");
  return db.collection(group).doc(id);
};
const paymentContext = () => ({
  db, ref, stamp, auth, secret: configuration()?.privateKey || "demo-velora-newsletter-test",
  config: gatewayConfig(), request: razorpayRequest,
});

export async function razorpayWebhook(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.statusCode = 405;
    return res.end('{"ok":false}');
  }
  try {
    const chunks = [];
    let length = 0;
    for await (const chunk of req) {
      length += chunk.length;
      if (length > 262144) {
        res.statusCode = 413;
        return res.end('{"ok":false}');
      }
      chunks.push(chunk);
    }
    const ctx = { config: gatewayConfig(), connect: async () => {
      await connect();
      Object.assign(ctx, paymentContext());
    } };
    res.statusCode = await processWebhook(Buffer.concat(chunks), req.headers["x-razorpay-signature"], ctx);
  } catch {
    console.warn("Razorpay event could not be reconciled");
    res.statusCode = 503;
  }
  res.end(JSON.stringify({ ok: res.statusCode === 200 }));
}

// Vercel calls this route with CRON_SECRET. No browser session can invoke it.
export async function rulesExpiryHandler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.statusCode = 405;
    return res.end(JSON.stringify({ ok: false }));
  }
  if (!validCronAuthorization(req.headers.authorization, process.env.CRON_SECRET)) {
    res.statusCode = 401;
    return res.end(JSON.stringify({ ok: false }));
  }
  try {
    await connect();
    await retryReceipts(paymentContext()).catch(() => console.warn("Receipt retry queue unavailable"));
    const result = await checkRulesExpiry({
      db, ref, stamp, auth, credential: rulesCredential, secret: configuration()?.privateKey,
    });
    await ref("_rulesExpiryMonitor", "status").set({ ...result, checkedAt: stamp(), state: "ok" }, { merge: true });
    return res.end(JSON.stringify({ ok: true, ...result }));
  } catch (error) {
    console.error("Firebase rules expiry check failed", error.code || error.name);
    if (db) await ref("_rulesExpiryMonitor", "status").set({ checkedAt: stamp(), state: "failed" }, { merge: true }).catch(() => {});
    res.statusCode = 503;
    return res.end(JSON.stringify({ ok: false }));
  }
}
async function limit(key, maximum) {
  const r = ref("_limits", hash(key));
  await db.runTransaction(async (tx) => {
    const row = (await tx.get(r)).data(),
      now = Date.now();
    const reset = !row || row.until <= now;
    if (!reset && row.count >= maximum)
      throw new HttpsError("resource-exhausted", "Please wait a minute before retrying.");
    tx.set(r, { count: reset ? 1 : row.count + 1, until: reset ? now + 60000 : row.until });
  });
}
async function checkout(data, uid, token) {
  const place = data.action === "place";
  const id = place ? data.id : null;
  if (place)
    check(
      typeof id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id),
      "Missing order reference.",
    );
  check(Array.isArray(data.items) && data.items.length > 0 && data.items.length <= 60, "Check bag contents.");
  const ids = [...new Set(data.items.map((x) => x?.productId))];
  check(ids.every(validId), "Check bag contents.");
  const code = String(data.code || "")
    .trim()
    .toUpperCase();
  check(!code || /^[\w-]{1,40}$/.test(code), "Invalid coupon.");
  const shippingAddress = place && address(data.shippingAddress);
  const billingAddress = place && data.billingAddress ? address(data.billingAddress) : "Same as shipping";
  const checkoutHash = place
    ? hash(
        JSON.stringify([
          uid,
          data.items.map((i) => [i.productId, i.qty, i.variant || ""]),
          code,
          data.paymentMethod,
          data.method || "standard",
          data.expected,
          shippingAddress,
          billingAddress,
        ]),
      )
    : null;
  return db.runTransaction(async (tx) => {
    const order = place ? ref("orders", id) : null;
    if (place) {
      const old = (await tx.get(order)).data();
      if (old) {
        check(old.userId === uid, "Order unavailable.");
        check(
          !old.checkoutHash || checkoutHash === old.checkoutHash,
          "Order reference already used. Review your orders.",
        );
        return { id, totalAmount: old.totalAmount };
      }
      check(!(await tx.get(ref("_deletedOrders", id))).exists, "Order reference already used. Review your orders.");
    }
    const settings = (await tx.get(ref("settings", "store"))).data();
    check(settings, "Store configuration unavailable.");
    check(!place || !settings.maintenanceMode, "The store is temporarily unavailable for checkout.");
    const snaps = await tx.getAll(...ids.map((i) => ref("products", i)));
    const products = new Map(snaps.map((s) => [s.id, s.data()]));
    const couponDoc = code ? (await tx.get(db.collection("coupons").where("code","==",code).limit(1))).docs[0] : null;
    const coupon=couponDoc?.data() || null;
    check(!code || coupon,"Coupon not found.");
    if(coupon) {
      check(!coupon.usageLimit || Number(coupon.usedCount || 0)<coupon.usageLimit,"Coupon usage limit reached.");
      if(coupon.firstOrderOnly) {
        const previous=await tx.get(db.collection("orders").where("userId","==",uid).limit(1));
        check(previous.empty,"This coupon is for first orders only.");
      }
    }
    const { items, inventory, ...amounts } = quote(data.items, products, settings, coupon, data.method);
    if (!place)
      return {
        ...amounts,
        code,
        type:coupon?.type || "percentage", amount:coupon?.amount || 0,productIds:coupon?.productIds || [],
        categorySlugs:coupon?.categorySlugs || [],discountPercent: coupon?.discountPercent || 0,
        minimum: coupon?.minimum || 0,
        expires: coupon?.expires || "",
      };
    check(serves(settings, shippingAddress.pincode), "Delivery is unavailable for this PIN.");
    const paymentMethod = data.paymentMethod,
      upi = paymentMethod === "UPI";
    const automatic = upi && !!gatewayConfig();
    check(
      upi
        ? (automatic || /^[\w.-]+@[\w.-]+$/.test(settings.upiId || "")) && amounts.totalAmount > 0
        : paymentMethod === "COD" && settings.codEnabled !== false,
      "Payment method unavailable.",
    );
    check(amounts.totalAmount === data.expected, "Your total has changed. Check the bag and try again.");
    const merchantName = String(settings.merchantName || settings.storeName || "VELORA").trim();
    if (upi)
      check(
        merchantName && merchantName.length <= 100 && (automatic || settings.upiId.length <= 100),
        "Check merchant settings.",
      );
    const cart = ref("carts", uid);
    const saved = (await tx.get(cart)).data()?.items || [];
    const key = (rows) => JSON.stringify(rows.map((i) => [i.productId, i.qty, i.variant || ""]));
    check(key(saved) === key(items), "Your bag changed. Reopen the bag to review it.");
    const costs = await tx.getAll(...ids.map(id=>ref("_productCosts",id)));
    const costById = new Map(costs.map(x=>[x.id,x.data()?.costPrice]));
    tx.create(ref("_orderCosts",id),{items:items.map(i=>({productId:i.productId,unitCost:costById.get(i.productId) ?? null})),createdAt:stamp()});
    for (const [pid, qty] of inventory) {
      const product=products.get(pid);
      const change=stockChange(product,items.filter(i=>i.productId===pid),-1);
      tx.update(ref("products",pid),change);
      tx.create(db.collection("_stockMovements").doc(),{productId:pid,title:product.title,before:product.stock,after:change.stock,
        delta:-qty,reason:"Order reserved",orderId:id,createdAt:stamp()});
    }
    if(couponDoc) tx.update(couponDoc.ref,{usedCount:FieldValue.increment(1)});
    tx.create(order, {
      checkoutHash,
      userId: uid,
      userEmail: token.email || "",
      items,
      shippingAddress,
      billingAddress,
      ...amounts,
      shippingMethod: data.method || "standard",
      couponCode: code || null,
      paymentMethod,
      merchantName: upi ? merchantName : null,
      upiId: upi && !automatic ? settings.upiId : null,
      ...(automatic ? { paymentGateway: "razorpay" } : {}),
      status: "Pending",
      history: [historyEntry("Pending")],
      paymentStatus: upi ? "Awaiting payment" : "Unpaid – Cash on Delivery",
      createdAt: stamp(),
    });
    tx.set(cart, { items: [], updatedAt: stamp() }, { merge: true });
    return { id, totalAmount: amounts.totalAmount };
  });
}
async function orderAction(data, uid) {
  return db.runTransaction(async (tx) => {
    if (data.action === "manage") {
      const profile = (await tx.get(ref("users", uid))).data();
      requirePermission(profile, data.decision || data.status === "Refunded" ? "payments" : "orders", "edit");
      if (data.status === "Refunded") requirePermission(profile, "orders", "edit");
    }
    const r = ref("orders", data.id),
      order = (await tx.get(r)).data();
    check(order, "Order unavailable.");
    if (data.action === "review") {
      check(
        order.userId === uid &&
          order.status === "Delivered" &&
          order.items.some((i) => i.productId === data.productId),
        "Select a delivered purchase.",
      );
      const comment = String(data.comment || "").trim();
      check(
        Number.isInteger(data.rating) &&
          data.rating >= 1 &&
          data.rating <= 5 &&
          comment.length >= 2 &&
          comment.length <= 1000,
        "Check your review.",
      );
      const review = ref("reviews", hash(uid + ":" + data.productId));
      check(!(await tx.get(review)).exists, "You already reviewed this product.");
      tx.create(review, {
        productId: data.productId,
        userName: "Verified buyer",
        comment,
        rating: data.rating,
        verified: true,
        approved: false,
        createdAt: stamp(),
      });
    } else {
      const update = { updatedAt: stamp(), updatedBy: uid };
      if (data.decision) {
        const collect = data.decision === "Collected";
        if (collect) {
          check(
            order.paymentMethod === "COD" &&
              order.status === "Delivered" &&
              ["Cash on Delivery", "Unpaid – Cash on Delivery"].includes(order.paymentStatus),
            "Only delivered, unpaid COD orders can be collected.",
          );
          update.paymentStatus = "Paid";
          update.status = "Delivered";
        } else {
          check(
            order.paymentMethod === "UPI" && !order.paymentGateway &&
              order.status === "Pending" &&
              order.paymentStatus === "Pending Verification" &&
              (order.proofId || "") === (data.proofId || "") &&
              ["Verified", "Rejected"].includes(data.decision),
            "Payment changed or already reviewed. Reopen the order.",
          );
          if (data.decision === "Rejected") {
            const reason = typeof data.reason === "string" ? data.reason.trim() : "";
            check(
              reason.length >= 1 && reason.length <= 500,
              "Enter a rejection reason (up to 500 characters).",
            );
            if (order.utrNumber) {
              const claim = ref("_payments", hash(order.utrNumber));
              if ((await tx.get(claim)).data()?.id === r.id) tx.delete(claim);
            }
            update.rejectionReason = reason;
            update.paymentStatus = "Rejected";
            update.status = "Pending";
          } else {
            update.paymentStatus = "Payment Verified";
            update.status = "Processing";
          }
        }
        if (collect || data.decision === "Verified")
          Object.assign(update, queueReceipt(tx, ref, r.id, stamp));
        update.paymentReviewedBy = uid;
        update.paymentReviewedAt = stamp();
        tx.create(r.collection("paymentReviews").doc(), {
          decision: data.decision,
          reviewedAt: stamp(),
          reviewedBy: uid,
          proofId: order.proofId || null,
          reason: update.rejectionReason || null,
        });
      } else {
        check(["Pending", ...stages, "Cancelled", "Refunded"].includes(data.status), "Invalid order state.");
        if (data.status === "Cancelled")
          check(["Pending","Confirmed","Processing"].includes(order.status) &&
            !["Verified","Payment Verified","Paid"].includes(order.paymentStatus),
            "Paid or dispatched orders require a refund or return workflow.");
        check(
          order.paymentMethod !== "UPI" ||
            ["Verified", "Payment Verified"].includes(order.paymentStatus) ||
            ["Pending", "Cancelled"].includes(data.status),
          "Check the bank credit before dispatch.",
        );
        if (["Pending",...stages].includes(data.status))
          check(nextStage(order.status,data.status),"Move the order to the next status in sequence.");
        if (data.status === "Refunded") {
          check(order.status !== "Return Requested" && ["Verified","Payment Verified","Paid"].includes(order.paymentStatus) && data.refundConfirmed === true &&
            typeof data.refundReason === "string" && data.refundReason.trim().length > 0 && data.refundReason.length <= 500,
            "Confirm the external refund and provide a reason.");
          update.refundReason = data.refundReason.trim();
          update.refundedAt = stamp();
          update.refundedBy = uid;
          update.paymentStatus = "Refunded";
        }
        update.status = data.status;
        for (const k of ["carrier", "trackingNumber", "eta", "invoiceUrl"]) {
          const v = String(data[k] || "").trim();
          check(
            v.length <= 500 && (!v || k !== "invoiceUrl" || /^https:\/\/[^/\s]+\/\S+$/i.test(v)),
            "Check shipment details.",
          );
          update[k] = v;
        }
      }
      check(
        !["Cancelled", "Refunded"].includes(order.status) &&
          (order.status !== "Delivered" || ["Delivered", "Refunded"].includes(update.status)),
        "This order is closed.",
      );
      if (update.status === "Cancelled") {
        const counts = new Map();
        for (const x of order.items) counts.set(x.productId, (counts.get(x.productId) || 0) + Number(x.qty));
        const rows = await tx.getAll(...[...counts.keys()].map((id) => ref("products", id)));
        for (const row of rows) if (row.exists) {
          const p=row.data(), change=stockChange(p,order.items.filter(i=>i.productId===row.id),1);
          tx.update(row.ref,change);
          tx.create(db.collection("_stockMovements").doc(),{productId:row.id,title:p.title,before:p.stock,after:change.stock,
            delta:counts.get(row.id),reason:"Order cancelled",orderId:r.id,createdAt:stamp()});
        }
      }
      if (update.status && update.status !== order.status)
        update.history=addHistory(order,update.status,update.rejectionReason || "");
      tx.update(r, update);
      audit(tx, db, stamp, uid, "order.manage", r.id);
    }
    return { ok: true };
  });
}
async function storeAction(d, token, ip) {
  const uid = token?.uid;
  const privileged = rulesActions.has(d.action) || d.action === "studioInvoiceIssue" || cmsActions.has(d.action) || financeActions.has(d.action) || ["studioReturns","studioResolveReturn"].includes(d.action) || studioActions.has(d.action) || adminActions.has(d.action) || ["manage","deleteOrder"].includes(d.action) ||
    (newsletterActions.has(d.action) && d.action !== "unsubscribe");
  if (privileged && !token?.email_verified)
    throw new HttpsError("permission-denied", "Verify your administrator email before using Studio.");
  if (uid && (await ref("users", uid).get()).data()?.archived)
    throw new HttpsError("permission-denied", "Account access is disabled.");
  if (rulesActions.has(d.action)) {
    if (!uid) throw new HttpsError("unauthenticated", "Sign in to continue.");
    requireSuper((await ref("users",uid).get()).data());
    await limit(uid+":"+d.action, d.action === "rulesGet" ? 30 : d.action === "rulesValidate" ? 10 : 3);
    return rulesAction(d,uid,{db,ref,stamp,token,credential:rulesCredential,clientEmail:rulesClientEmail,
      cronConfigured:typeof process.env.CRON_SECRET === "string" && process.env.CRON_SECRET.length >= 32});
  }
  if (invoiceActions.has(d.action)) {
    if (!uid) throw new HttpsError("unauthenticated","Sign in to continue.");
    await limit(uid+":"+d.action,60);
    return invoiceAction(d,uid,{db,ref,stamp,verified:!!token.email_verified});
  }
  if (cmsActions.has(d.action)) {
    if (!uid) throw new HttpsError("unauthenticated","Sign in to continue.");
    await limit(uid+":"+d.action,60);
    return cmsAction(d,uid,{db,ref,stamp});
  }
  if (financeActions.has(d.action)) {
    if (!uid) throw new HttpsError("unauthenticated","Sign in to continue.");
    await limit(uid+":"+d.action,60);
    return financeAction(d,uid,{db,ref,stamp});
  }
  if (["studioReturns","studioResolveReturn"].includes(d.action)) {
    if (!uid) throw new HttpsError("unauthenticated","Sign in to continue.");
    await limit(uid+":"+d.action,60);
    return returnsAction(d,uid,{db,ref,stamp});
  }
  if (studioActions.has(d.action)) {
    if (!uid) throw new HttpsError("unauthenticated", "Sign in to continue.");
    await limit(uid + ":" + d.action, d.action === "studioBackupPage" ? 240 : 60);
    const result = await studioAction(d, uid, { db, ref, stamp, auth });
    if (["studioSecurity","studioOrderNotes","studioProductExport","studioStockHistory","studioRoles"].includes(d.action))
      await db.collection("_adminAudit").add({ actor: uid, action: d.action,
        target: validId(d.id) ? d.id : "studio", createdAt: stamp() });
    return result;
  }
  if (adminActions.has(d.action)) {
    const result = await adminAction(d, uid, { db, ref, stamp, auth });
    if (["adminDashboard","adminExport","adminCustomers","adminCustomerExport","adminCustomerHistory","adminListStaff","adminAudit"].includes(d.action))
      await db.collection("_adminAudit").add({ actor: uid, action: d.action,
        target: d.action === "adminCustomerHistory" && validId(d.id) ? d.id : "studio", createdAt: stamp() });
    return result;
  }
  if (newsletterActions.has(d.action)) {
    if (d.action === "unsubscribe") await limit("unsubscribe:" + ip, 30);
    else {
      const profile = uid && (await ref("users", uid).get()).data();
      const op=d.action==="newsletterSave" ? (d.id?"edit":"create") :
        ["newsletterConnect","newsletterDisconnect","newsletterTest","newsletterStart","newsletterStep"].includes(d.action) ? "edit" : "view";
      requirePermission(profile, "campaigns",op);
      await limit(uid + ":" + d.action,
        d.action === "newsletterStep" ? 120 : ["newsletterTest", "newsletterConnect", "newsletterDisconnect"].includes(d.action) ? 3 : 30);
      if (["newsletterStatus","newsletterList","newsletterDraft","newsletterTest"].includes(d.action))
        await db.collection("_adminAudit").add({ actor: uid, action: d.action + ".request",
          target: "newsletter", createdAt: stamp() });
    }
    const result = await newsletterAction(d.action, d, {
      db, ref, stamp, secret: configuration()?.privateKey || "demo-velora-newsletter-test",
    });
    if (["newsletterConnect", "newsletterDisconnect"].includes(d.action)) nextCheck = 0;
    if (uid && ["newsletterConnect","newsletterDisconnect","newsletterSave","newsletterStart","newsletterStep"].includes(d.action))
      await db.runTransaction(async tx => audit(tx, db, stamp, uid, d.action, "newsletter"));
    return result;
  }
  if (["gatewayStart", "gatewayCheck", "gatewayVerify"].includes(d.action)) {
    if (!uid) throw new HttpsError("unauthenticated", "Sign in to continue.");
    await limit(uid + ":" + d.action, d.action === "gatewayStart" ? 6 : 20);
    return gatewayAction(d, uid, paymentContext());
  }
  check(
    ["quote", "place", "proof", "receipt", "review", "manage", "subscribe", "deleteOrder", "requestReturn"].includes(d.action),
    "Invalid request.",
  );
  if (d.action === "subscribe") {
    await limit("email:" + ip, 5);
    const email = String(d.email || "")
      .trim()
      .toLowerCase();
    check(email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "Check email address.");
    await ref("subscribers", hash(email)).set({ email, createdAt: stamp() }, { merge: true });
    return { ok: true };
  }
  if (!uid) throw new HttpsError("unauthenticated", "Sign in to continue.");
  await limit(uid + ":" + d.action, d.action === "place" ? 6 : d.action === "proof" ? 10 : 30);
  if (d.action === "requestReturn") return requestReturn(d,uid,{db,ref,stamp});
  if (d.action === "proof") return await submitReceipt(db, ref, d, uid, stamp);
  if (d.action === "receipt") return await readReceipt(ref, d, uid);
  if (d.action === "deleteOrder")
    return await deleteOrder(db, ref, d, uid, stamp, (n) => FieldValue.increment(n));
  if (["quote", "place"].includes(d.action)) return checkout(d, uid, token);
  const result = await orderAction(d, uid);
  if (d.action === "manage" && ["Verified", "Collected"].includes(d.decision))
    await sendReceipt(d.id, paymentContext());
  return result;
}
const statuses = {
  "invalid-argument": 400,
  "failed-precondition": 400,
  unauthenticated: 401,
  "permission-denied": 403,
  "resource-exhausted": 429,
  unavailable: 503,
  "api-startup": 503,
  "firebase-config": 503,
  "firestore-access": 503,
  "image-processor": 503,
  internal: 500,
};
async function parseRequest(req) {
  const limit = 4250000; // 3 MiB binary plus base64 expansion and JSON envelope
  check(req.headers["content-type"]?.split(";")[0].trim() === "application/json", "Send JSON.");
  check(!(Number(req.headers["content-length"]) > limit), "Request too large.");
  if (req.body !== undefined) return req.body;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    check(size <= limit, "Request too large.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpsError("invalid-argument", "Invalid JSON.");
  }
}

// A phone browser can check deployment and read permissions without
// creating an order. Share one settings lookup per warm instance for 5 min.
let nextCheck = 0,
  readiness, mailReady;
async function checkStore() {
  await connect();
  if (Date.now() >= nextCheck) {
    nextCheck = Date.now() + 300000;
    mailReady = readSender(ref, paymentContext().secret).then(Boolean).catch(() => false);
    readiness = ref("settings", "store")
      .get()
      .then((doc) => doc.exists)
      .catch(() => false);
  }
  if (!(await readiness)) {
    nextCheck = Math.min(nextCheck, Date.now() + 30000);
    throw new HttpsError("firestore-access", "Check Firestore access and store settings.");
  }
}

// Same-origin HTTP endpoint. Never trust a user ID, price or role supplied by the browser.
export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (!["POST", "GET"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST");
    res.statusCode = 405;
    return res.end(JSON.stringify({ error: { status: "METHOD_NOT_ALLOWED", message: "Use GET or POST." } }));
  }
  try {
    if (req.method === "GET") {
      await checkStore();
      const receiptEmail = await mailReady;
      return res.end(
        JSON.stringify({
          status: "Store API connected",
          automaticUpi: !!gatewayConfig(), receiptEmail,
          message: "Firestore settings are readable. No order or payment was created.",
        }),
      );
    }
    const d = (await parseRequest(req))?.data;
    check(d && typeof d.action === "string", "Missing action.");
    await connect();
    let token;
    if (!["subscribe", "unsubscribe"].includes(d.action)) {
      const bearer = /^Bearer ([^\s]+)$/.exec(req.headers.authorization || "");
      if (!bearer) throw new HttpsError("unauthenticated", "Sign in to continue.");
      try {
        token = await auth.verifyIdToken(bearer[1], true);
      } catch (error) {
        const code = typeof error.code === "string" && /^[a-z0-9/-]{1,60}$/i.test(error.code)
          ? error.code : "verification-failed";
        console.error("Firebase token verification failed", code);
        throw new HttpsError("unauthenticated", "Please sign in again. Verification code: " + code + ".");
      }
    }
    const ip = req.headers["x-vercel-forwarded-for"] || req.socket?.remoteAddress || "unknown";
    const result = await storeAction(d, token, ip);
    res.statusCode = 200;
    res.end(JSON.stringify({ result }));
  } catch (error) {
    let failure = error;
    if (error instanceof RangeError) failure = new HttpsError("failed-precondition", error.message);
    if ([7, 16, "PERMISSION_DENIED", "UNAUTHENTICATED"].includes(error.code))
      failure = new HttpsError("firestore-access", "Check the store database permissions.");
    if (!(failure instanceof HttpsError)) {
      console.error("Store request failed", error.code || error.name);
      failure = new HttpsError("internal", "Store request failed. Check the order before retrying.");
    }
    res.statusCode = statuses[failure.code] || 500;
    res.end(
      JSON.stringify({
        error: { status: failure.code.toUpperCase().replaceAll("-", "_"), message: failure.message },
      }),
    );
  }
}
