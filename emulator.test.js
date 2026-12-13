// Run only against a disposable demo project. No production credentials required.
import { initializeApp, deleteApp } from "firebase/app";
import { getFirestore, connectFirestoreEmulator, doc, setDoc, updateDoc, getDoc } from "firebase/firestore";
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } from "firebase/auth";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { initializeApp as initAdmin } from "firebase-admin/app";
import { getFirestore as adminDb } from "firebase-admin/firestore";
import assert from "node:assert/strict";

const projectId = "demo-velora";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
const db = adminDb(initAdmin({ projectId }));
const apps = [];
async function customer() {
  const id = crypto.randomUUID(),
    app = initializeApp({ projectId, apiKey: "demo-only" }, id);
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  const client = getFirestore(app);
  connectFirestoreEmulator(client, "127.0.0.1", 8080);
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
  return { uid, client, invoke: async (data) => (await httpsCallable(fn, "storeAction")(data)).data };
}
try {
  const a = await customer(),
    b = await customer(),
    pid = crypto.randomUUID();
  await db
    .doc("settings/store")
    .set({ shippingCharge: 99, gstPercent: 18, freeShippingThreshold: 1000, upiId: "test@example" });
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
  await a.invoke({ action: "proof", id: order.id, utr: crypto.randomUUID().replaceAll("-", "") });
  assert.equal((await getDoc(owned)).data().paymentStatus, "Pending Verification");
  await db.doc("users/" + b.uid).update({ role: "admin" });
  await b.invoke({ action: "manage", id: order.id, decision: "Verified" });
  assert.equal((await getDoc(owned)).data().paymentStatus, "Verified");
  await b.invoke({ action: "manage", id: order.id, status: "Delivered" });
  await a.invoke({ action: "review", id: order.id, productId: pid, comment: "Test review", rating: 4 });
  console.log("PASS role protection, owner-only reads, payment verification, delivery and verified review");
} finally {
  await Promise.all(apps.map(deleteApp));
  await db.terminate();
}
