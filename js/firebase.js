import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, enableIndexedDbPersistence } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDBFoRrfXApTm291ruJqYzhO7bp6cZqcyQ",
  authDomain: "msstores-d0c1a.firebaseapp.com",
  projectId: "msstores-d0c1a",
  storageBucket: "msstores-d0c1a.firebasestorage.app",
  messagingSenderId: "383219063052",
  appId: "1:383219063052:web:3d5ffc1691d1a3a2371129"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
enableIndexedDbPersistence(db).catch(() => {});

// Separate app instance so the admin page and the shop app never share a login session
export const adminApp = initializeApp(firebaseConfig, "admin");
export const adminAuth = getAuth(adminApp);
export const adminDb = getFirestore(adminApp);
