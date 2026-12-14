// Run only against a disposable demo project. No production credentials required.
import { initializeApp, deleteApp } from "firebase/app";
import { getFirestore, connectFirestoreEmulator, doc, setDoc, updateDoc, getDoc } from "firebase/firestore";
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } from "firebase/auth";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { initializeApp as initAdmin } from "firebase-admin/app";
import { getFirestore as adminDb } from "firebase-admin/firestore";
import assert from "node:assert/strict";
import sharp from "sharp";
import { connectStorageEmulator, getStorage, ref, getBytes, uploadBytes } from "firebase/storage";
import { createHash } from "node:crypto";

const projectId = "demo-velora";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8180";
const db = adminDb(initAdmin({ projectId }));
const apps = [];
async function customer() {
  const id = crypto.randomUUID(),
    app = initializeApp({ projectId, apiKey: "demo-only" }, id);
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  const client = getFirestore(app);
  connectFirestoreEmulator(client, "127.0.0.1", 8180);
  const storage = getStorage(app, "gs://demo-velora.appspot.com");
  connectStorageEmulator(storage, "127.0.0.1", 9199);
  const fn = getFunctions(app, "asia-south1");
  connectFunctionsEmulator(fn, "127.0.0.1", 5001);
  const email = id + "@example.test";
  const {
    user: { uid },
  } = await createUserWithEmailAndPassword(auth, email, crypto.randomUUID());
  const profile = doc(client, "users", uid);
  const data = { uid, email, name: "Test", role: "customer", addresses: [] };
  await assert.rejects(setDoc(profile, { ...data, role: "admin" }), { code: "permission-denied" });
  await setDoc(profile, data);
  await assert.rejects(updateDoc(profile, { role: "admin" }), { code: "permission-denied" });
  await updateDoc(profile, { name: "Customer" });
  return {
    uid,
    client,
    storage,
    invoke: async (data) => (await httpsCallable(fn, "storeAction")(data)).data,
  };
}
try {
  const a = await customer(),
    b = await customer(),
    pid = crypto.randomUUID();
  await db
    .doc("settings/store")
    .set({
      shippingCharge: 99,
      gstPercent: 18,
      freeShippingThreshold: 1000,
      upiId: "test@example",
      merchantName: "Test Merchant",
    });
  await db
    .doc("products/" + pid)
    .set({ title: "Test", price: 800, stock: 3, variants: ["M", "L"], discountPercent: 10 });
  await assert.rejects(updateDoc(doc(a.client, "products", pid), { stock: 100 }), {
    code: "permission-denied",
  });
  const items = [{ productId: pid, qty: 2, variant: "M", unitPrice: 1 }];
  for (const u of [a, b]) await setDoc(doc(u.client, "carts", u.uid), { items });
  const shippingAddress = {
    fullName: "Test Name",
    phone: "9876543210",
    street: "Test road",
    city: "Kolkata",
    state: "West Bengal",
    pincode: "700001",
  };
  const payload = {
    action: "place",
    items,
    shippingAddress,
    expected: 1699,
    paymentMethod: "UPI",
    id: crypto.randomUUID(),
  };
  await assert.rejects(setDoc(doc(a.client, "orders", payload.id), { userId: a.uid }), {
    code: "permission-denied",
  });
  const q = await a.invoke({ action: "quote", items });
  assert.equal(q.totalAmount, 1699);
  await assert.rejects(a.invoke({ ...payload, expected: 1 }), /total has changed/);
  const order = await a.invoke(payload);
  assert.equal(order.totalAmount, 1699);
  assert.equal((await a.invoke(payload)).id, order.id);
  await assert.rejects(b.invoke({ ...payload, id: crypto.randomUUID() }), /Insufficient stock/);
  assert.equal((await db.doc("products/" + pid).get()).data().stock, 1);
  console.log("PASS server price, quantity, stock, idempotency and checkout");
  const owned = doc(a.client, "orders", order.id);
  assert.equal((await getDoc(owned)).data().items[0].unitPrice, 720);
  await assert.rejects(getDoc(doc(b.client, "orders", order.id)), { code: "permission-denied" });
  await assert.rejects(updateDoc(owned, { paymentStatus: "Verified" }), { code: "permission-denied" });
  await assert.rejects(a.invoke({ action: "manage", id: order.id, decision: "Verified" }), {
    code: "functions/permission-denied",
  });
  const before = (await getDoc(owned)).data();
  assert.equal(before.paymentStatus, "Awaiting payment");
  assert.equal(before.merchantName, "Test Merchant");
  assert.equal(before.upiId, "test@example");
  const image = (
    await sharp({ create: { width: 38, height: 64, channels: 3, background: "white" } })
      .png()
      .toBuffer()
  ).toString("base64");
  const proof = { action: "proof", id: order.id, image };
  await assert.rejects(a.invoke({ ...payload, paymentMethod: "COD" }), /reference already used/);
  await assert.rejects(b.invoke(proof), /not awaiting/);
  await assert.rejects(a.invoke({ ...proof, image: "" }), /valid JPG/);
  await assert.rejects(a.invoke({ ...proof, image: "YWJj" }), /valid JPG/);
  await assert.rejects(a.invoke({ ...proof, utr: "123" }), /transaction reference/);
  const { proofId } = await a.invoke(proof);
  const submitted = (await getDoc(owned)).data();
  assert.equal(submitted.paymentStatus, "Pending Verification");
  assert.equal(submitted.utrNumber, "");
  assert.ok(submitted.paymentSubmittedAt.seconds);
  assert.equal(submitted.proofId, proofId);
  assert.equal(submitted.paymentScreenshot, undefined);
  await assert.rejects(a.invoke(proof), /not awaiting/);
  const read = { action: "receipt", id: order.id, proofId };
  const receipt = (await a.invoke(read)).image;
  assert.match(receipt, /^data:image\/webp;base64,/);
  await assert.rejects(b.invoke(read), { code: "functions/permission-denied" });
  const filePath =
    "payment-proofs/" + createHash("sha256").update(order.id).digest("hex") + "/" + proofId + ".webp";
  await assert.rejects(getBytes(ref(a.storage, filePath)), { code: "storage/unauthorized" });
  await assert.rejects(uploadBytes(ref(a.storage, filePath), new Uint8Array([1])), {
    code: "storage/unauthorized",
  });
  await db.doc("users/" + b.uid).update({ role: "admin" });
  assert.equal((await b.invoke(read)).image, receipt);
  await assert.rejects(getBytes(ref(b.storage, filePath)), { code: "storage/unauthorized" });
  await assert.rejects(updateDoc(doc(b.client, "orders", order.id), { paymentStatus: "Payment Verified" }), {
    code: "permission-denied",
  });
  console.log("PASS upload, owner and admin access, private storage and pending status");
  const manage = { action: "manage", id: order.id, proofId };
  await assert.rejects(b.invoke({ ...manage, status: "Delivered" }), /bank credit/);
  await assert.rejects(b.invoke({ ...manage, decision: "Rejected" }), /reason/);
  await b.invoke({ ...manage, decision: "Rejected", reason: "Please include the transaction time." });
  const rejected = (await getDoc(owned)).data();
  assert.equal(rejected.paymentStatus, "Rejected");
  assert.equal(rejected.status, "Pending");
  assert.match(rejected.rejectionReason, /transaction time/);
  assert.equal((await db.doc("products/" + pid).get()).data().stock, 1);
  const utr = crypto.randomUUID().replaceAll("-", "");
  const newProof = await a.invoke({ ...proof, utr });
  await assert.rejects(b.invoke({ ...manage, decision: "Verified" }), /changed/);
  await assert.rejects(b.invoke(read), /changed/);
  const approve = { ...manage, decision: "Verified", proofId: newProof.proofId };
  await b.invoke(approve);
  await assert.rejects(b.invoke(approve), /already reviewed/);
  const verified = (await getDoc(owned)).data();
  assert.equal(verified.paymentStatus, "Payment Verified");
  assert.equal(verified.utrNumber, utr.toUpperCase());
  assert.equal(verified.paymentReviewedBy, b.uid);
  await b.invoke({ action: "manage", id: order.id, status: "Delivered" });
  await a.invoke({ action: "review", id: order.id, productId: pid, comment: "Test review", rating: 4 });
  console.log("PASS rejection and resubmission, stale decision, approval, delivery and verified review");

  const single = [{ ...items[0], qty: 1 }];
  const cod = { ...payload, items: single, paymentMethod: "COD", id: crypto.randomUUID(), expected: 949 };
  await db.doc("settings/store").update({ upiId: "", codEnabled: true });
  await setDoc(doc(a.client, "carts", a.uid), { items: single });
  const [first, second] = await Promise.all([a.invoke(cod), a.invoke(cod)]);
  assert.equal(first.id, second.id);
  const codDoc = doc(a.client, "orders", cod.id);
  const unpaid = (await getDoc(codDoc)).data();
  assert.equal(unpaid.paymentStatus, "Unpaid – Cash on Delivery");
  assert.equal(unpaid.upiId, null);
  assert.equal(unpaid.proofId, undefined);
  assert.equal(unpaid.totalAmount, 949);
  assert.equal((await db.doc("products/" + pid).get()).data().stock, 0);
  await assert.rejects(a.invoke({ ...proof, id: cod.id }), /not awaiting/);
  const collect = { action: "manage", id: cod.id, decision: "Collected" };
  await assert.rejects(b.invoke(collect), /delivered/);
  await b.invoke({ action: "manage", id: cod.id, status: "Delivered" });
  await assert.rejects(a.invoke(collect), { code: "functions/permission-denied" });
  await b.invoke(collect);
  await assert.rejects(b.invoke(collect), /unpaid/);
  assert.equal((await getDoc(codDoc)).data().paymentStatus, "Paid");
  console.log("PASS COD without UPI settings, concurrent retries, delivery and one-time admin collection");
} finally {
  await Promise.all(apps.map(deleteApp));
  await db.terminate();
}
