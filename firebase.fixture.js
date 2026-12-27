// Tests only. This module is substituted for the Firebase client by Playwright.
import { quote } from "./commerce.js";
import { metrics, dateRange } from "./studio-metrics.js";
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
      merchantName: "Studio & Co",
      shippingCharge: 99,
      expressCharge: 150,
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
  collections: {},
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
export const query = (group, filter) => ({ group, filter });
export const where = (field, _, value) => (row) => row[field] === value;
export const serverTimestamp = () => ({ seconds: Date.now() / 1000 });
export function getDoc({ group, id }) {
  const value = docs[group][id];
  return { id, exists: () => Boolean(value), data: () => structuredClone(value) };
}
export function getDocs(ref) {
  const group = ref.group || ref;
  const list = Object.keys(docs[group])
    .filter((id) => !ref.filter || ref.filter(docs[group][id]))
    .map((id) => getDoc({ group, id }));
  return { docs: list, size: list.length, empty: !list.length };
}
export function onSnapshot(ref, fn, next) {
  if (typeof fn !== "function") fn = next;
  const listener = () => {
    if (listeners.includes(row)) fn(ref.id ? getDoc(ref) : getDocs(ref));
  };
  const row = { group: ref.group || ref, listener };
  listeners.push(row);
  queueMicrotask(listener);
  return () => {
    const i = listeners.indexOf(row);
    if (i !== -1) listeners.splice(i, 1);
  };
}
export function setDoc({ group, id }, data) {
  docs[group][id] = { ...docs[group][id], ...data };
  listeners.filter((x) => x.group === group).forEach((x) => x.listener());
}
export const updateDoc = setDoc;
export function deleteDoc({ group, id }) {
  delete docs[group][id];
  listeners.filter((x) => x.group === group).forEach((x) => x.listener());
}
export const runTransaction = (_, fn) => fn({ get: getDoc, update: updateDoc, delete: deleteDoc });
export const addDoc = (group, data) => setDoc({ group, id: crypto.randomUUID() }, data);
export const uploadCatalog = (data) => data;
export const updateProfile = () => {};
export const sendPasswordResetEmail = () => {};
export const sendEmailVerification = async () => {};
export const reload = async () => {};
export class GoogleAuthProvider {}
export const signInWithPopup = signInWithEmailAndPassword;
export function writeBatch() {
  const updates = [];
  return {
    update: (ref, data) => updates.push([ref, data]),
    commit: async () => {
      if (docs.users.test.role !== "admin") throw Error("Administrator access required.");
      updates.forEach(([ref, data]) => setDoc(ref, data));
    },
  };
}
const proofs = new Map();
export async function submitProof(id, file, utr, onPercent) {
  const order = docs.orders[id];
  if (
    order.userId !== user.uid ||
    order.paymentMethod !== "UPI" ||
    !["Awaiting payment", "Rejected"].includes(order.paymentStatus)
  )
    throw Error("Cannot submit proof.");
  if (sessionStorage.getItem("fail")) throw Error("Service unavailable.");
  onPercent(50);
  if (sessionStorage.getItem("holdProof")) await new Promise((resolve) => (window.resumeProof = resolve));
  const proofId = crypto.randomUUID();
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  proofs.set(proofId, data);
  onPercent(100);
  setDoc(
    { group: "orders", id },
    {
      paymentStatus: "Pending Verification",
      paymentSubmittedAt: serverTimestamp(),
      rejectionReason: null,
      utrNumber: utr,
      proofId,
    },
  );
  return { ok: true };
}
export async function receiptUrl(order) {
  return proofs.get(order.proofId) || order.paymentScreenshot;
}
let fixtureGmail = "";
const fixtureStores = [{id:"velora",name:"VELORA"}];
export async function call(action, d) {
  if (sessionStorage.getItem("fail")) throw Error("Service unavailable.");
  if (action.startsWith("gateway") && sessionStorage.getItem("gateway")) {
    const ref = { group: "orders", id: d.id };
    if (action === "gatewayStart") {
      setDoc(ref, { gatewayOrderId: "order_fixture" });
      return { key: "rzp_test_demo", order_id: "order_fixture", amount: 94900, currency: "INR" };
    }
    if (action === "gatewayVerify" && d.razorpay_payment_id === "pay_fixture") {
      setDoc(ref, { gatewayPaymentId: "pay_fixture", paymentStatus: "Payment Verified",
        status: "Processing", receiptEmailStatus: "Sent" });
      return { paid: true };
    }
    return { paid: false };
  }
  if (action.startsWith("rules")) {
    if (docs.users.test.role !== "super_admin") throw Error("Super administrator access required.");
    if (action === "rulesGet") return {ruleset:"projects/e-com-198fb/rulesets/test",source:"rules_version = '2';",history:[]};
    if (action === "rulesValidate") return {ok:true,passed:85,total:85,issues:[]};
  }
  if (action === "studioAnalytics") {
    const all=g=>Object.entries(docs[g] || {}).map(([id,x])=>({...x,id}));
    return metrics(all("orders"),all("products"),all("users"),dateRange(d?.range,d?.from,d?.to));
  }
  if (action === "studioSecurity") return [];
  if (action === "studioCMSGet") return {content:{logo:"",favicon:"",footer:"",navigation:[],pages:[],sections:["categories","new","trending","bestSeller","banner","curated","limited","featured","story","shopLook","reviews"],heroSlides:[],announcement:"",bannerText:"",bannerImage:"",seoTitle:"",seoDescription:""},version:0,hasDraft:false};
  if (action === "studioMediaList") return [];
  if (action === "studioFinance" || action === "studioFinanceExport") return {gross:0,discount:0,netSales:0,gst:0,shipping:0,refunds:0,cost:null,expenses:[],expenseTotal:0,expensesReconciled:false,grossProfit:null,netProfit:null,hsn:[],transactions:[]};
  if (action === "studioReturns" || action === "studioOrderNotes") return [];
  if (action === "studioRoles" || action === "adminDraftList") return [];
  if (action === "adminProductCost") return {costPrice:null};
  if (action === "studioInventory") return Object.entries(docs.products).map(([id,p])=>({...p,id}));
  if (action === "studioStockHistory") return [];
  if (action === "studioNotifications") return {events:[],muted:[]};
  if (action === "studioSearch") return [];
  if (action === "adminDraftSave" || action === "adminDraftPublish") return {ok:true,id:d.id || "draft"};
  if (action.startsWith("admin")) {
    if (!["admin","super_admin"].includes(docs.users.test.role)) throw Error("Administrator access required.");
    if (action === "adminDashboard") {
      const orders = Object.entries(docs.orders).map(([id,o])=>({...o,id}));
      return { revenue:orders.filter(o=>["Paid","Payment Verified"].includes(o.paymentStatus)).reduce((n,o)=>n+o.totalAmount,0),
        orders:orders.length,customers:1,products:Object.values(docs.products).filter(p=>!p.archived).length,
        months:Array.from({length:6},(_,i)=>({label:String(i+1),total:0})),
        lowStock:Object.entries(docs.products).filter(([,p])=>p.stock<=5&&!p.archived).map(([id,p])=>({...p,id})),recent:orders.slice(0,6) };
    }
    if (action === "adminExport") return Object.entries(docs.orders).map(([id,o])=>({...o,id}));
    if (action === "adminCustomers") return Object.entries(docs.users).filter(([,u])=>u.role==="customer").map(([id,u])=>({...u,id}));
    if (action === "adminCustomerHistory") return {profile:docs.users[d.id],orders:[]};
    if (action === "adminCustomerAccess") { setDoc({group:"users",id:d.id},{archived:d.archived}); return {ok:true}; }
    if (action === "adminListStaff") return [{...docs.users.test,id:"test"}];
    if (action === "adminListStores") return structuredClone(fixtureStores);
    if (action === "adminStoreWrite") {
      if (docs.users.test.role !== "super_admin") throw Error("Super administrator access required.");
      const id=d.id || crypto.randomUUID(), existing=fixtureStores.find(s=>s.id===id);
      if (existing) existing.name=d.name;
      else fixtureStores.push({id,name:d.name});
      return {ok:true,id};
    }
    if (action === "adminAudit") return [];
    if (action === "adminManageStaff") return {ok:true};
    if (action === "adminReset") {
      for (const group of ["products","categories","collections"]) for (const id of Object.keys(docs[group]))
        setDoc({group,id},{archived:true});
      setDoc({group:"settings",id:"store"},{heroTitle:"",heroSubtitle:"",heroImage:"",bannerText:"",bannerImage:"",announcement:"",story:"",hiddenSections:[],heroSlides:[]});
      return {ok:true};
    }
    if (action === "adminWrite") {
      const {group,operation,data,expected} = d, id = operation === "create" ? crypto.randomUUID() : d.id;
      const current = docs[group][id];
      if (expected && Object.entries(expected).some(([k,v])=>current?.[k]!==v)) throw Error("Record changed. Reload before saving.");
      if (operation === "delete") deleteDoc({group,id});
      else setDoc({group,id},data);
      return {ok:true,id};
    }
    throw Error("Unexpected administrator action.");
  }
  if (action.startsWith("newsletter")) {
    if (docs.users.test.role !== "admin") throw Error("Administrator access required.");
    if (action === "newsletterStatus") return { sendingConfigured: Boolean(fixtureGmail), aiConfigured: false, sender: fixtureGmail };
    if (action === "newsletterConnect") {
      if (d.password !== "abcdefghijklmnop") throw Error("Gmail verification failed.");
      fixtureGmail = d.user;
      return { ok: true };
    }
    if (action === "newsletterDisconnect") { fixtureGmail = ""; return { ok: true }; }
    if (action === "newsletterList") return { campaigns: Object.values(docs.campaigns || {}) };
    if (action === "newsletterDraft") return { subject: "VELORA · " + d.title, body: d.details, source: "template" };
    if (action === "newsletterSave") {
      const id = d.id || crypto.randomUUID();
      docs.campaigns ||= {};
      docs.campaigns[id] = { ...d, id, state: "draft" };
      return { id };
    }
    throw Error("Gmail is not connected.");
  }
  if (action === "subscribe") return { ok: true };
  if (action === "deleteOrder") {
    if (docs.users.test.role !== "admin") throw Error("Administrator access required.");
    const order = docs.orders[d.id];
    if (!order || order.status !== d.status || order.paymentStatus !== d.paymentStatus) throw Error("Order changed.");
    deleteDoc({ group: "orders", id: d.id });
    return { ok: true };
  }
  if (action === "manage") {
    if (docs.users.test.role !== "admin") throw Error("Administrator access required.");
    const order = docs.orders[d.id];
    const ref = { group: "orders", id: d.id };
    if (!d.decision) setDoc(ref, { status: d.status });
    else if (d.decision === "Collected") {
      if (order.paymentMethod !== "COD" || order.status !== "Delivered") throw Error("Not delivered.");
      setDoc(ref, { paymentStatus: "Paid" });
    } else {
      if (order.paymentStatus !== "Pending Verification" || d.proofId !== order.proofId)
        throw Error("Unexpected payment decision.");
      if (d.decision === "Verified") setDoc(ref, { paymentStatus: "Payment Verified", status: "Processing" });
      else if (d.decision === "Rejected" && d.reason)
        setDoc(ref, { paymentStatus: "Rejected", rejectionReason: d.reason });
      else throw Error("Missing decision or reason.");
    }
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
  if (docs.orders[d.id]) return docs.orders[d.id];
  if (amounts.totalAmount !== d.expected) throw Error("Order total changed.");
  const upi = d.paymentMethod === "UPI";
  const order = {
    ...d,
    ...amounts,
    userId: user.uid,
    userEmail: user.email,
    createdAt: serverTimestamp(),
    status: "Pending",
    ...(upi && sessionStorage.getItem("gateway") ? { paymentGateway: "razorpay" } : {}),
    upiId: upi && !sessionStorage.getItem("gateway") ? docs.settings.store.upiId : null,
    merchantName: upi ? docs.settings.store.merchantName : null,
    paymentStatus: upi ? "Awaiting payment" : "Unpaid – Cash on Delivery",
  };
  setDoc({ group: "orders", id: d.id }, order);
  setDoc({ group: "carts", id: user.uid }, { items: [] });
  return order;
}
window.updateFixture = setDoc;

export async function checkCheckoutBackend() {
  if (sessionStorage.getItem("checkout-offline")) throw Error("FIREBASE_CONFIG");
  return { automaticUpi: !!sessionStorage.getItem("gateway"), receiptEmail: true };
}
