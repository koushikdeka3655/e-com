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
export async function call(action, data = {}) {
  try {
    const { getFunctions, httpsCallable } = await import("firebase/functions");
    return (await httpsCallable(getFunctions(app, "asia-south1"), "storeAction")({ ...data, action })).data;
  } catch (e) {
    if (
      ["functions/failed-precondition", "functions/unauthenticated", "functions/resource-exhausted"].includes(
        e.code,
      )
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
