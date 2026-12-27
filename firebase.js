import { initializeApp } from "firebase/app";
import {
  initializeAuth,
  indexedDBLocalPersistence,
  browserSessionPersistence,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  sendEmailVerification,
  reload,
  GoogleAuthProvider,
  signInWithPopup as popup,
  updateProfile,
} from "firebase/auth";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  serverTimestamp,
  runTransaction,
  writeBatch,
} from "firebase/firestore";

// Public web configuration for the existing VELORA storefront.
const firebaseConfig = {
  apiKey: "AIzaSyD2ntF4i7ANcrhRH1XgiQXwN5vPMP-szsA",
  authDomain: "e-com-198fb.firebaseapp.com",
  projectId: "e-com-198fb",
  storageBucket: "e-com-198fb.firebasestorage.app",
  messagingSenderId: "1061547837580",
  appId: "1:1061547837580:web:d4127f533d79e1c0ef13a9",
};

// Let the browser paint between SDK evaluation, authentication and database setup.
if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
const app = initializeApp(firebaseConfig);
// Initialize the Google popup resolver only when a shopper chooses Google.
const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
});
const signInWithPopup = (auth, provider) => popup(auth, provider, browserPopupRedirectResolver);
if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
const db = getFirestore(app);

export {
  auth,
  db,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  sendEmailVerification,
  reload,
  GoogleAuthProvider,
  signInWithPopup,
  updateProfile,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  serverTimestamp,
  runTransaction,
  writeBatch,
};
export { onSnapshot } from "firebase/firestore";
const endpoint = "/api/store";

// Readiness checks never create an order or initiate a payment.
export async function checkCheckoutBackend() {
  const response = await fetch(endpoint, { cache: "no-store", signal: globalThis.AbortSignal?.timeout?.(20000) });
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.status !== "Store API connected") {
    const code = body?.error?.status;
    throw Error(supportCodes.has(code) ? code : "HTTP_" + response.status);
  }
  return { automaticUpi: body.automaticUpi === true, receiptEmail: body.receiptEmail === true };
}
const supportCodes = new Set([
  "API_STARTUP",
  "FIREBASE_CONFIG",
  "FIRESTORE_ACCESS",
  "IMAGE_PROCESSOR",
  "UNAVAILABLE",
]);

// All privileged operations use the same authenticated server endpoint.
// XHR exposes actual byte progress for receipt uploads.
async function storeRequest(action, data, user, onPercent) {
  if (!user && !["subscribe", "unsubscribe"].includes(action)) throw Error("Please sign in to continue.");
  let token;
  try {
    token = await user?.getIdToken();
  } catch {
    throw Error("Could not verify your account. Check your connection and sign in again.");
  }
  if (user !== auth.currentUser) throw Error("Account changed. Reload the page and try again.");
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    // Checkout adds its own linked order-history reminder in bag.js.
    const fail = (message) => {
      if (action === "proof") message += " Check your order status before retrying. Do not pay again.";
      if (action === "manage" || action === "deleteOrder") message += " Check the current order status before retrying.";
      reject(Error(message));
    };
    if (onPercent)
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) onPercent(Math.floor((event.loaded * 100) / event.total));
      };
    xhr.open("POST", endpoint);
    if (token) xhr.setRequestHeader("Authorization", "Bearer " + token);
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.responseType = "json";
    xhr.timeout = ["proof","rulesPublish","rulesRollback"].includes(action) ? 150000 : action === "rulesValidate" ? 90000 : 60000;
    xhr.onerror = () => fail("Could not reach the store. Check your internet connection.");
    xhr.onabort = () => fail("The request was interrupted.");
    xhr.ontimeout = () => fail("The store took too long to respond.");
    xhr.onload = () => {
      const { result, error } = xhr.response || {};
      if (xhr.status === 200 && result != null && (action !== "proof" || result.ok === true))
        return resolve(result);
      if (xhr.status >= 500) {
        // A hosting failure can return HTML or text. Keep internal details private.
        const code = supportCodes.has(error?.status) ? error.status : "HTTP " + xhr.status;
        const help = {
          FIREBASE_CONFIG: "Store server configuration needs attention.",
          FIRESTORE_ACCESS: "Store database access needs attention.",
          API_STARTUP: "The store service could not start.",
          UNAVAILABLE: "The store service is temporarily unavailable. Please retry.",
        }[code];
        if (help) return fail(help + " Support code: " + code + ".");
        return fail("The store server could not complete the request. Contact support with code " + code + ".");
      }
      if (xhr.status === 404 || xhr.status === 405)
        return fail("The store service is missing. Contact support with code HTTP " + xhr.status + ".");
      if (xhr.status === 413) return reject(Error("Upload too large. Crop the screenshot and try again."));
      if (xhr.status >= 400 && typeof error?.message === "string" && error.message)
        return reject(Error(error.message));
      fail("The store server returned an unexpected response. Please contact support.");
    };
    xhr.send(JSON.stringify({ data: { ...data, action } }));
  });
}

export function call(action, data = {}) {
  return storeRequest(action, data, auth.currentUser);
}
export async function uploadCatalog(image) {
  if (import.meta.env.VITE_CATALOG_STORAGE !== "true") return image;
  const { getStorage, ref, uploadString, getDownloadURL } = await import("firebase/storage");
  const target = ref(getStorage(app), "catalog/" + crypto.randomUUID() + ".webp");
  await uploadString(target, image, "data_url", { cacheControl: "public,max-age=31536000,immutable" });
  return getDownloadURL(target);
}

// 3 MiB expands to 4 MiB in JSON, leaving room under Vercel's 4.5 MB limit.
// The server independently validates and normalizes the image before storage.
const transportLimit = 3 * 1024 * 1024;
async function prepareReceipt(file) {
  if (
    !file?.size ||
    file.size > 5 * 1024 * 1024 ||
    !["image/jpeg", "image/png", "image/webp"].includes(file.type)
  )
    throw Error("Choose a JPG, PNG or WEBP screenshot up to 5 MB.");
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    image.src = url;
    await image.decode().catch(() => {
      throw Error("Could not read this screenshot. Please choose another image.");
    });
    const width = image.naturalWidth,
      height = image.naturalHeight;
    if (!width || !height || width * height > 25_000_000)
      throw Error("Choose a screenshot up to 25 megapixels.");
    if (file.size <= transportLimit) return file;
    const canvas = document.createElement("canvas");
    for (const edge of [3200, 2400, 1600]) {
      const scale = Math.min(1, edge / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) break;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
      if (blob?.size && blob.size <= transportLimit) return blob;
    }
    throw Error("Could not resize this screenshot. Crop it and try again.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function submitProof(id, file, utr, onPercent) {
  const user = auth.currentUser;
  if (!user) throw Error("Sign in to upload your receipt.");
  const blob = await prepareReceipt(file);
  const image = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(Error("Could not read this file. Please choose another image."));
    reader.readAsDataURL(blob);
  });
  return storeRequest("proof", { id, image, utr }, user, onPercent);
}

export async function receiptUrl(order) {
  const image = order.proofId
    ? (await call("receipt", { id: order.id, proofId: order.proofId })).image
    : order.paymentScreenshot;
  if (typeof image !== "string" || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(image))
    throw Error("This receipt is unavailable.");
  return image;
}
