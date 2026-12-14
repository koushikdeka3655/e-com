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
const region = "asia-south1";
const endpoint = "https://" + region + "-" + app.options.projectId + ".cloudfunctions.net/storeAction";
export async function call(action, data = {}) {
  try {
    const { getFunctions, httpsCallable } = await import("firebase/functions");
    return (await httpsCallable(getFunctions(app, region), "storeAction")({ ...data, action })).data;
  } catch (e) {
    if (
      [
        "functions/failed-precondition",
        "functions/unauthenticated",
        "functions/resource-exhausted",
        "functions/permission-denied",
      ].includes(e.code)
    )
      throw Error(e.message);
    throw Error("Store service unavailable. Please try again later.");
  }
}
export async function uploadCatalog(image) {
  if (import.meta.env.VITE_CATALOG_STORAGE !== "true") return image;
  const { getStorage, ref, uploadString, getDownloadURL } = await import("firebase/storage");
  const target = ref(getStorage(app), "catalog/" + crypto.randomUUID() + ".webp");
  await uploadString(target, image, "data_url", { cacheControl: "public,max-age=31536000,immutable" });
  return getDownloadURL(target);
}

// Use the authenticated callable protocol over XHR for byte-level upload progress.
// The server validates and stores the file before it accepts the submission.
export async function submitProof(id, file, utr, onPercent) {
  const user = auth.currentUser;
  if (!user) throw Error("Sign in to upload your receipt.");
  if (
    !file?.size ||
    file.size > 5 * 1024 * 1024 ||
    !["image/jpeg", "image/png", "image/webp"].includes(file.type)
  )
    throw Error("Choose a JPG, PNG or WEBP screenshot up to 5 MB.");
  const image = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(Error("Could not read this file. Please choose another image."));
    reader.readAsDataURL(file);
  });
  const token = await user.getIdToken();
  if (user !== auth.currentUser) throw Error("Sign in again to submit your receipt.");
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const retry = () =>
      reject(
        Error("Could not confirm the upload. Check the order status before retrying. Do not pay again."),
      );
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onPercent(Math.floor((event.loaded * 100) / event.total));
    };
    xhr.open("POST", endpoint);
    xhr.setRequestHeader("Authorization", "Bearer " + token);
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.responseType = "json";
    xhr.timeout = 150000;
    xhr.onerror = xhr.onabort = xhr.ontimeout = retry;
    xhr.onload = () => {
      if (xhr.status === 200 && xhr.response?.result?.ok) return resolve(xhr.response.result);
      const error = xhr.response?.error;
      if (xhr.status < 500 && error?.message) return reject(Error(error.message));
      retry();
    };
    xhr.send(JSON.stringify({ data: { action: "proof", id, image, utr } }));
  });
}

export async function receiptUrl(order) {
  const image = order.proofId
    ? (await call("receipt", { id: order.id, proofId: order.proofId })).image
    : order.paymentScreenshot;
  if (typeof image !== "string" || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(image))
    throw Error("This receipt is unavailable.");
  return image;
}
