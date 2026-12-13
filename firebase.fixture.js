// Tests only. This module is substituted for the Firebase client by Playwright.
import { quote } from "./commerce.js";
export const db = {},
  auth = {};
const user = { uid: "test", email: "shopper@example.test" };
const role = sessionStorage.getItem("role");
const products = Array.from({ length: 9 }, (_, i) => ({
  id: "p" + i,
  slug: "linen-" + i,
  categoryName: "Everyday",
  categorySlug: "everyday",
  brand: "Studio",
  title: i === 0 ? "Natural linen shirt in soft ivory" : "Linen tote " + i,
  stock: 6,
  price: 800 + 50 * i,
  discountPercent: 10,
  featured: true,
  images: ["/store.jpg", "/atelier.webp"],
  variants: ["S", "M"],
  trending: i < 3,
  createdAt: { seconds: 1000 - i },
}));
const docs = {
  settings: {
    store: {
      upiId: "test@example",
      shippingCharge: 99,
      gstPercent: 18,
      freeShippingThreshold: 1000,
      pincodes: ["700001"],
    },
  },
  users: {
    test: { name: "A very long display name", role: role || "customer", email: user.email, addresses: [] },
  },
  products: Object.fromEntries(products.map((p) => [p.id, p])),
  categories: { c: { slug: "everyday", name: "Everyday", image: "/store.jpg" } },
  carts: {},
  wishlists: {},
  reviews: {},
  coupons: {},
  orders: {},
  subscribers: {},
};
const listeners = [];
let onUser;
export const onAuthStateChanged = (_, fn) => {
  onUser = fn;
  queueMicrotask(() => fn(role ? user : null));
};
export const signInWithEmailAndPassword = async () => {
  await onUser(user);
  return { user };
};
export const createUserWithEmailAndPassword = signInWithEmailAndPassword;
export const signOut = () => onUser(null);
export const collection = (_, group) => group;
export const doc = (_, group, id) => ({ group, id });
export const query = (group) => group;
export const where = () => null;
export const serverTimestamp = () => ({ seconds: Date.now() / 1000 });
export function getDoc({ group, id }) {
  const value = docs[group][id];
  return { id, exists: () => Boolean(value), data: () => structuredClone(value) };
}
export function getDocs(group) {
  const list = Object.keys(docs[group]).map((id) => getDoc({ group, id }));
  return { docs: list, size: list.length, empty: !list.length };
}
export function onSnapshot(ref, fn) {
  const listener = () => fn(typeof ref === "string" ? getDocs(ref) : getDoc(ref));
  const row = { group: ref.group || ref, listener };
  listeners.push(row);
  queueMicrotask(listener);
  return () => listeners.splice(listeners.indexOf(row), 1);
}
export function setDoc({ group, id }, data) {
  docs[group][id] = { ...docs[group][id], ...data };
  listeners.filter((x) => x.group === group).forEach((x) => x.listener());
}
export const updateDoc = setDoc;
export const runTransaction = (_, fn) => fn({ get: getDoc, update: updateDoc });
export const addDoc = (group, data) => setDoc({ group, id: crypto.randomUUID() }, data);
export const uploadCatalog = (data) => data;
export const updateProfile = () => {};
export const sendPasswordResetEmail = () => {};
export class GoogleAuthProvider {}
export const signInWithPopup = signInWithEmailAndPassword;
export function writeBatch() {
  throw Error("Unexpected write batch");
}
export async function call(action, d) {
  if (sessionStorage.getItem("fail")) throw Error("Service unavailable.");
  if (action === "subscribe") return { ok: true };
  if (action === "proof") {
    setDoc({ group: "orders", id: d.id }, { paymentStatus: "Pending Verification" });
    return { ok: true };
  }
  if (action === "manage") {
    setDoc({ group: "orders", id: d.id }, d);
    return { ok: true };
  }
  if (!["quote", "place"].includes(action)) throw Error("Unexpected action.");
  if (d.code && d.code !== "SAVE") throw Error("Coupon not found.");
  const coupon = d.code ? { code: "SAVE", active: true, discountPercent: 10 } : null;
  const { inventory, ...amounts } = quote(
    d.items,
    new Map(Object.entries(docs.products)),
    docs.settings.store,
    coupon,
    d.method,
  );
  if (action === "quote") return { ...amounts, ...coupon };
  const order = {
    ...d,
    ...amounts,
    userId: user.uid,
    status: "Pending",
    upiId: "test@example",
    paymentStatus: d.paymentMethod === "UPI" ? "Awaiting payment" : "Cash on Delivery",
  };
  setDoc({ group: "orders", id: d.id }, order);
  return order;
}
window.updateFixture = setDoc;
