// Test-only module returned by Playwright in place of the live Firebase client.
export const db = {}, auth = {};
const mode = sessionStorage.getItem("role");
const user = { uid: "test", email: "shopper@example.test" };
const products = Array.from({ length: 9 }, (_, i) => ({
  id: "p" + i, slug: "linen-" + i, categoryName: "Everyday", categorySlug: "everyday",
  title: i === 0 ? "Natural linen shirt in soft ivory" : "Linen tote " + i,
  stock: 6, price: 800 + 50 * i, discountPercent: 10, featured: true,
  images: ["/store.jpg"], variants: ["S", "M"], trending: i < 3
}));
const docs = {
  settings: { store: { upiId: "test@example", freeShippingThreshold: 1000 } },
  users: { test: { name: "A very long display name", role: mode, email: user.email } },
  products: Object.fromEntries(products.map(p => [p.id, p])),
  categories: { c: { slug: "everyday", name: "Everyday", image: "/store.jpg" } },
  carts: {}, wishlists: {}, reviews: {}, coupons: {}, orders: {}
};
let onUser;
export const onAuthStateChanged = (_, listener) => {
  onUser = listener;
  queueMicrotask(() => listener(mode ? user : null));
};
export const signInWithEmailAndPassword = async () => onUser(user);
export const collection = (_, group) => group;
export const doc = (_, group, id) => ({ group, id });
export const query = group => group;
export const where = () => null;
export const serverTimestamp = () => 0;
export function getDoc({group, id}) {
  const value = docs[group][id];
  return { id, exists: () => Boolean(value), data: () => value };
}
export function getDocs(group) {
  const list = Object.keys(docs[group]).map(id => getDoc({group, id}));
  return { docs: list, size: list.length, empty: list.length === 0 };
}
export function setDoc({group, id}, data) { docs[group][id] = data; }
function unused() { throw new Error("Unexpected Firebase operation in test"); }
export { unused as createUserWithEmailAndPassword, unused as signOut, unused as sendPasswordResetEmail,
  unused as GoogleAuthProvider, unused as signInWithPopup, unused as updateProfile, unused as addDoc,
  unused as updateDoc, unused as deleteDoc, unused as runTransaction, unused as writeBatch };
