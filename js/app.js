import { auth, db } from "./firebase.js";
import { signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, deleteUser, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const VERSION = "2026-11-30 v8";
let lastCode = "";
let adminIntent = false;
let lastEmail = "";
const sha = async t => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, "0")).join("");
const $ = id => document.getElementById(id);
const store = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: k => { try { localStorage.removeItem(k); } catch {} }
};

let creating = false;
let notice = "";
export const state = { uid: null, shop: null };

function view(id) {
  ["v-login", "v-create", "v-code"].forEach(v => $(v).hidden = v !== id);
}

function setupLogin() {
  const email = store.get("ms_email");
  const shopName = store.get("ms_shop");
  $("login-title").textContent = shopName || "Welcome";
  $("forgot").hidden = false;
  $("switch").hidden = !email;
  $("login-error").textContent = notice;
  notice = "";
  $("pin").value = "";
  $("pin").inputMode = "numeric";
  $("admin-key").hidden = false;
  $("diag").hidden = true;
  view("v-login");
}

function maskEmail(e) {
  const [a, b] = e.split("@");
  return a.slice(0, 2) + "***@" + b;
}

async function showApp(user) {
  if (adminIntent) {
    try {
      const a = await getDoc(doc(db, "admins", user.uid));
      if (a.exists()) { store.set("ms_admin_email", user.email); location.href = "admin.html"; return; }
    } catch (e) {}
  }
  const snap = await getDoc(doc(db, "shops", user.uid));
  if (snap.exists() && snap.data().blocked) {
    notice = "Your account is blocked. Contact admin.";
    await signOut(auth);
    return;
  }
  if (!snap.exists()) {
    let adm = null;
    try { adm = await getDoc(doc(db, "admins", user.uid)); } catch (e) {}
    if (adm && adm.exists()) { store.set("ms_admin_email", user.email); location.href = "admin.html"; return; }
    notice = "This login is not a shop account. Enter your shop code.";
    await signOut(auth);
    return;
  }
  state.uid = user.uid;
  state.shop = snap.data();
  store.set("ms_email", user.email);
  store.set("ms_shop", state.shop.name || "");
  $("shop-name").textContent = state.shop.name || "My shop";
  $("login").hidden = true;
  $("app").hidden = false;
  document.dispatchEvent(new CustomEvent("signedin", { detail: state }));
}

onAuthStateChanged(auth, user => {
  if (creating) return;
  if (user) showApp(user);
  else { $("app").hidden = true; $("login").hidden = false; setupLogin(); }
});

const doLogin = async () => {
  const code = $("pin").value.trim();
  lastCode = code;
  const err = $("login-error");
  err.textContent = "";
  $("reset-btn").hidden = true;
  lastEmail = "";
  if (!/^[A-Za-z0-9]{6}$/.test(code)) { err.textContent = "Enter your 6-character code."; return; }
  const isAdmin = /[A-Za-z]/.test(code);
  adminIntent = isAdmin;
  const key = isAdmin ? "ms_admin_email" : "ms_email";
  const wrong = () => Object.assign(new Error("wrong"), { code: "auth/invalid-credential" });
  try {
    const idx = doc(db, "codeIndex", await sha(code));
    let email = store.get(key), cred = null;
    lastEmail = email || "";
    if (email) {
      try { cred = await signInWithEmailAndPassword(auth, email, code); }
      catch (e) { if (e.code === "auth/too-many-requests") throw e; }
    }
    if (!cred) {
      const s = await getDoc(idx);
      if (s.exists()) {
        if (s.data().email === email) throw wrong();
        email = s.data().email;
        lastEmail = email;
      } else if (isAdmin) {
        email = (prompt("Admin email (first time only)") || "").trim();
        if (!email) { $("pin").value = ""; return; }
        lastEmail = email;
      } else {
        if (email) throw wrong();
        err.textContent = "Code not found. Use Forgot code or Create new shop.";
        $("pin").value = "";
        return;
      }
      cred = await signInWithEmailAndPassword(auth, email, code);
    }
    getDoc(idx).then(s => { if (!s.exists()) setDoc(idx, { email, uid: cred.user.uid }); }).catch(() => {});
  } catch (e) {
    err.textContent = e.code === "auth/too-many-requests" ? "Too many tries. Wait a few minutes."
      : (e.code || "").startsWith("auth/") ? "Wrong code. Try again. (" + e.code + ")"
      : "Couldn't check the code (" + (e.code || e.message) + "). Check internet and try again.";
    $("pin").value = "";
    if (lastEmail && (e.code === "auth/invalid-credential" || e.code === "auth/wrong-password" || e.code === "auth/user-not-found")) {
      $("reset-btn").hidden = false;
      $("reset-btn").textContent = "Forgot it? Send a reset link to " + maskEmail(lastEmail);
    }
  }
};
$("login-btn").onclick = doLogin;
$("reset-btn").onclick = async () => {
  try {
    await sendPasswordResetEmail(auth, lastEmail);
    $("reset-btn").hidden = true;
    $("login-error").innerHTML = '<span class="ok">Reset link sent to ' + maskEmail(lastEmail) + '. Open it in Chrome or Safari and set a new 6-digit code.</span>';
  } catch (e) { $("login-error").textContent = "Couldn't send the link (" + (e.code || e.message) + ")."; }
};
$("pin").addEventListener("input", e => {
  if (e.inputType === "insertText" && $("pin").value.length === 6) doLogin();
});
$("pin").addEventListener("keydown", e => { if (e.key === "Enter") doLogin(); });

$("forgot").onclick = async () => {
  const email = (store.get("ms_email") || prompt("Enter your shop email") || "").trim();
  if (!email) return;
  try {
    await sendPasswordResetEmail(auth, email);
    store.set("ms_email", email);
    $("login-error").innerHTML = '<span class="ok">Reset link sent to ' + maskEmail(email) + '. Open it and set a new 6-digit code.</span>';
  } catch (e) {
    $("login-error").textContent = "Couldn't send link. Check the email.";
  }
};

$("ver").textContent = "Version " + VERSION;
$("help").onclick = async () => {
  const d = $("diag"), out = ["App version: " + VERSION];
  d.hidden = false; d.textContent = "Checking…";
  const saved = store.get("ms_email");
  out.push("Saved shop email on this device: " + (saved ? maskEmail(saved) : "none"));
  const code = lastCode || $("pin").value.trim();
  if (!/^[A-Za-z0-9]{6}$/.test(code)) {
    out.push("Type your code in the box, wait for the message, then tap Having trouble? again.");
    d.textContent = out.join("\n"); return;
  }
  try {
    const s = await getDoc(doc(db, "codeIndex", await sha(code)));
    out.push("Code lookup: " + (s.exists() ? "found, shop email " + maskEmail(s.data().email) : "NOT found"));
    if (s.exists()) {
      try { await signInWithEmailAndPassword(auth, s.data().email, code); out.push("Sign in: OK"); }
      catch (e) { out.push("Sign in: FAILED (" + (e.code || e.message) + ")"); }
    }
  } catch (e) { out.push("Code lookup error: " + (e.code || e.message)); }
  d.textContent = out.join("\n");
};
$("admin-key").onclick = () => { $("pin").inputMode = "text"; $("admin-key").hidden = true; $("login-error").textContent = "Enter your 6-character admin code."; $("pin").focus(); };
$("switch").onclick = () => { store.del("ms_email"); store.del("ms_shop"); setupLogin(); };
$("new-shop").onclick = () => { $("create-error").textContent = ""; view("v-create"); };
$("back-login").onclick = setupLogin;

$("create-btn").onclick = async () => {
  const d = {
    name: $("c-name").value.trim(),
    address: $("c-address").value.trim(),
    phone: $("c-phone").value.trim(),
    gstin: $("c-gstin").value.trim().toUpperCase(),
    email: $("c-email").value.trim()
  };
  const err = $("create-error");
  err.textContent = "";
  if (!d.name) return err.textContent = "Enter shop name.";
  if (!/^\d{10}$/.test(d.phone)) return err.textContent = "Enter 10-digit mobile number.";
  if (!/^\S+@\S+\.\S+$/.test(d.email)) return err.textContent = "Enter a valid email.";
  if (d.gstin && d.gstin.length !== 15) return err.textContent = "GSTIN must be 15 characters.";

  creating = true;
  let cred = null;
  try {
    let code, h;
    for (let i = 0; i < 10; i++) {
      code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000);
      h = await sha(code);
      if (!(await getDoc(doc(db, "codeIndex", h))).exists()) break;
    }
    cred = await createUserWithEmailAndPassword(auth, d.email, code);
    await setDoc(doc(db, "shops", cred.user.uid), { ...d, createdAt: serverTimestamp() });
    await setDoc(doc(db, "codeIndex", h), { email: d.email, uid: cred.user.uid });
    $("new-code").textContent = code;
    view("v-code");
  } catch (e) {
    creating = false;
    if (cred) { await deleteUser(cred.user).catch(() => {}); }
    const m = {
      "auth/email-already-in-use": "This email already has a shop. Use Forgot code.",
      "auth/operation-not-allowed": "Turn on Email/Password in Firebase Authentication.",
      "auth/network-request-failed": "No internet. Try again.",
      "permission-denied": "Firestore rules not published. Publish firestore.rules."
    };
    err.textContent = (m[e.code] || "Couldn't create shop. Try again.") + " (" + (e.code || e.message) + ")";
  }
};

$("code-done").onclick = () => {
  creating = false;
  $("new-code").textContent = "";
  showApp(auth.currentUser);
};

$("logout-btn").onclick = () => signOut(auth);

function go(t) {
  document.querySelectorAll(".bottomnav button").forEach(x => x.classList.toggle("active", x.dataset.tab === t));
  document.querySelectorAll(".tab").forEach(x => x.hidden = x.id !== "tab-" + t);
  window.scrollTo(0, 0);
  document.dispatchEvent(new CustomEvent("tabchange", { detail: t }));
}
document.querySelectorAll(".bottomnav button").forEach(b => b.onclick = () => go(b.dataset.tab));
document.addEventListener("goto", e => go(e.detail));
document.addEventListener("signedin", () => go("home"));
