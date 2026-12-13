import { initializeApp } from "firebase/app";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, signOut, sendPasswordResetEmail,
  GoogleAuthProvider, signInWithPopup, updateProfile
} from "firebase/auth";
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  query, where, serverTimestamp, runTransaction, writeBatch
} from "firebase/firestore";

// Public web configuration for the existing VELORA storefront.
const firebaseConfig = {
  apiKey: "AIzaSyD2ntF4i7ANcrhRH1XgiQXwN5vPMP-szsA",
  authDomain: "e-com-198fb.firebaseapp.com",
  projectId: "e-com-198fb",
  storageBucket: "e-com-198fb.firebasestorage.app",
  messagingSenderId: "1061547837580",
  appId: "1:1061547837580:web:d4127f533d79e1c0ef13a9"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

export { auth, db, onAuthStateChanged, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, signOut, sendPasswordResetEmail,
  GoogleAuthProvider, signInWithPopup, updateProfile, collection, doc,
  getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, query, where,
  serverTimestamp, runTransaction, writeBatch };
