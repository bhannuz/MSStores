import { app, auth, db } from "./firebase.js";
import { signInWithEmailAndPassword, signOut, onAuthStateChanged, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, doc, getDoc, onSnapshot, updateDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js";
import { saveFile } from "./importer.js";

const $ = id => document.getElementById(id);
const root = $("admin");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const DAY = 864e5;

let shops = [], filter = "all", q = "", sel = null, unsub = null, notice = "";

const created = s => s.createdAt && s.createdAt.toDate ? s.createdAt.toDate() : null;
const fmtD = d => d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "-";
const lastBill = s => s.lastBillAt ? new Date(s.lastBillAt) : null;
const fmtT = d => d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) + ", " + d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "-";

function status(s) {
  if (s.blocked) return ["Blocked", "danger"];
  if (!s.billCount) return ["No bills yet", "neutral"];
  const l = lastBill(s);
  if (l && Date.now() - l.getTime() > 7 * DAY) return ["Idle 7d+", "warning"];
  return ["Active", "success"];
}

/* ---------- login ---------- */
const ls = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: k => { try { localStorage.removeItem(k); } catch {} }
};
const mask = e => e.replace(/^(.{2}).*(@.*)$/, "$1***$2");

function loginView() {
  const saved = ls.get("adm_email");
  root.innerHTML = `
  <div style="display:flex;justify-content:center;padding:40px 16px">
    <div class="card login-card" style="width:100%">
      <div class="appname">NaDukaan admin</div>
      ${saved ? `<p class="muted" style="text-align:center;margin:0 0 8px">${esc(mask(saved))}</p>` : `<input id="a-email" type="email" placeholder="Admin email" autocomplete="username">`}
      <input id="a-pass" type="password" placeholder="Admin code or password" autocomplete="current-password" class="pin">
      <p id="a-err" class="error">${esc(notice)}</p>
      <button id="a-login" class="btn primary big">Open</button>
      <div class="links"><a id="a-forgot">Forgot code?</a>${saved ? `<a id="a-switch">Use another email</a>` : ""}</div>
    </div>
  </div>`;
  notice = "";
  const getEmail = () => (saved || ($("a-email") ? $("a-email").value : "")).trim();
  const go = async () => {
    const err = $("a-err");
    err.className = "error"; err.textContent = "";
    const email = getEmail(), code = $("a-pass").value;
    if (!email) { err.textContent = "Enter admin email."; return; }
    if (code.length < 6) { err.textContent = "Enter your admin code."; return; }
    try {
      await signInWithEmailAndPassword(auth, email, code);
      ls.set("adm_email", email);
    } catch (e) {
      err.textContent = e.code === "auth/too-many-requests" ? "Too many tries. Wait a few minutes." : "Wrong code. Try again.";
      $("a-pass").value = "";
    }
  };
  $("a-login").onclick = go;
  $("a-pass").onkeydown = e => { if (e.key === "Enter") go(); };
  $("a-forgot").onclick = async () => {
    const email = getEmail() || (prompt("Enter your admin email") || "").trim();
    const err = $("a-err");
    if (!email) return;
    try {
      await sendPasswordResetEmail(auth, email);
      ls.set("adm_email", email);
      err.className = "ok";
      err.textContent = "Reset link sent to " + mask(email) + ". Open it and set a new code.";
    } catch (e) { err.className = "error"; err.textContent = "Couldn't send link. Check the email."; }
  };
  if ($("a-switch")) $("a-switch").onclick = () => { ls.del("adm_email"); loginView(); };
}

/* ---------- dashboard ---------- */
function dashView(user) {
  root.innerHTML = `
  <div class="adm">
    <div class="adm-top"><b style="font-size:18px">NaDukaan admin</b><span class="muted" style="margin:0;font-size:13px">${esc(user.email)} <button id="a-out" class="btn ghost">Sign out</button></span></div>
    <div class="card"><div class="stat stat4" id="a-stat"></div></div>
    <div class="tools">
      <input id="a-q" placeholder="Search shop, mobile or email">
      <button class="btn pill-f" data-f="all">All</button>
      <button class="btn pill-f" data-f="active">Active</button>
      <button class="btn pill-f" data-f="blocked">Blocked</button>
      <button id="a-dl" class="btn">Download</button>
    </div>
    <div class="card rwrap" id="a-table"></div>
    <div id="a-detail"></div>
  </div>`;
  $("a-out").onclick = () => signOut(auth);
  $("a-q").oninput = e => { q = e.target.value.toLowerCase(); renderTable(); };
  document.querySelectorAll(".pill-f").forEach(b => b.onclick = () => { filter = b.dataset.f; renderTable(); });
  $("a-dl").onclick = download;
  $("a-table").onclick = e => {
    const r = e.target.closest("[data-id]");
    if (r) { sel = r.dataset.id; renderTable(); renderDetail(); $("a-detail").scrollIntoView({ behavior: "smooth", block: "start" }); }
  };
  renderAll();
}

function list() {
  return shops
    .filter(s => filter === "all" || (filter === "blocked" ? s.blocked : status(s)[0] === "Active"))
    .filter(s => (String(s.name) + s.phone + s.email).toLowerCase().includes(q))
    .sort((a, b) => (created(b) || 0) - (created(a) || 0));
}

function renderStats() {
  if (!$("a-stat")) return;
  const today = new Date().toDateString();
  const wk = shops.filter(s => created(s) && Date.now() - created(s).getTime() < 7 * DAY).length;
  const act = shops.filter(s => lastBill(s) && lastBill(s).toDateString() === today).length;
  const bills = shops.reduce((n, s) => n + (s.billCount || 0), 0);
  $("a-stat").innerHTML = `<div>Total shops<b>${shops.length}</b></div><div>New this week<b>${wk}</b></div><div>Active today<b>${act}</b></div><div>Total bills<b>${bills}</b></div>`;
}

function renderTable() {
  if (!$("a-table")) return;
  document.querySelectorAll(".pill-f").forEach(b => b.classList.toggle("primary", b.dataset.f === filter));
  const rows = list().map(s => {
    const [t, c] = status(s);
    return `<tr data-id="${esc(s.id)}" class="${s.id === sel ? "sel" : ""}"><td>${esc(s.name)}</td><td>${esc(s.phone)}</td><td>${fmtD(created(s))}</td><td class="r">${s.billCount || 0}</td><td><span class="bd ${c}">${t}</span></td></tr>`;
  });
  $("a-table").innerHTML = rows.length
    ? `<table class="rt"><tr><th>Shop</th><th>Mobile</th><th>Created</th><th class="r">Bills</th><th>Status</th></tr>${rows.join("")}</table>`
    : `<p class="muted" style="margin:0;text-align:center">No shops found.</p>`;
}

function renderAll() { renderStats(); renderTable(); renderDetail(); }

function renderDetail() {
  const box = $("a-detail");
  const s = shops.find(x => x.id === sel);
  if (!s) { box.innerHTML = ""; return; }
  box.innerHTML = `
  <div class="card" style="margin-top:12px">
    <div class="l1"><b style="font-size:16px">${esc(s.name)}</b><span id="d-status"></span></div>
    <div class="grid2" style="margin-top:8px">
      <div><span class="lab">Shop name</span><input id="d-name" value="${esc(s.name)}"></div>
      <div><span class="lab">Mobile</span><input id="d-phone" inputmode="numeric" maxlength="10" value="${esc(s.phone)}"></div>
      <div class="full"><span class="lab">Address</span><input id="d-addr" value="${esc(s.address)}"></div>
      <div><span class="lab">GSTIN</span><input id="d-gstin" maxlength="15" value="${esc(s.gstin)}"></div>
      <div><span class="lab">Email (shop login)</span><div style="padding:10px 0">${esc(s.email)}</div></div>
      <div><span class="lab">Created</span><div>${fmtD(created(s))}</div></div>
      <div><span class="lab">Last bill</span><div id="d-last"></div></div>
      <div><span class="lab">Total bills</span><div id="d-bills"></div></div>
    </div>
    <p id="d-msg" class="error"></p>
    <div class="row">
      <button id="d-save" class="btn primary">Save changes</button>
      <button id="d-link" class="btn">Send reset link</button>
      <button id="d-code" class="btn">Reset code</button>
      <button id="d-block" class="btn"></button>
    </div>
    <div id="d-codebox" hidden></div>
  </div>`;
  refreshMeta();
  const msg = (t, ok) => { $("d-msg").className = ok ? "ok" : "error"; $("d-msg").textContent = t; };

  $("d-save").onclick = async () => {
    const d = { name: $("d-name").value.trim(), phone: $("d-phone").value.trim(), address: $("d-addr").value.trim(), gstin: $("d-gstin").value.trim().toUpperCase() };
    if (!d.name) return msg("Enter shop name.");
    if (!/^\d{10}$/.test(d.phone)) return msg("Enter 10-digit mobile.");
    if (d.gstin && d.gstin.length !== 15) return msg("GSTIN must be 15 characters.");
    try { await updateDoc(doc(db, "shops", s.id), d); msg("Saved.", true); } catch (e) { msg("Couldn't save: " + (e.code || e.message)); }
  };
  $("d-link").onclick = async () => {
    if (!confirm("Send a code reset link to " + s.email + "?")) return;
    try { await sendPasswordResetEmail(auth, s.email); msg("Reset link sent to " + s.email, true); } catch (e) { msg("Couldn't send: " + (e.code || e.message)); }
  };
  $("d-code").onclick = async () => {
    if (!confirm("Create a new code for " + s.name + "? Their old code will stop working.")) return;
    msg("Creating new code…", true);
    try {
      const res = await httpsCallable(getFunctions(app, "asia-south1"), "resetShopCode")({ shopId: s.id });
      const code = res.data.code;
      msg("New code created.", true);
      const wa = /^\d{10}$/.test(s.phone) ? `<a class="lnk" target="_blank" rel="noopener" href="https://wa.me/91${s.phone}?text=${encodeURIComponent("Your NaDukaan login code is " + code)}">Send on WhatsApp</a>` : "";
      $("d-codebox").hidden = false;
      $("d-codebox").innerHTML = `<div class="codebox">${esc(code)}</div><p class="muted" style="margin:0 0 6px;text-align:center">Tell the shop owner this code. It is shown only once. ${wa}</p>`;
    } catch (e) {
      msg("Couldn't reset: " + (e.code === "functions/not-found" || e.code === "functions/internal" ? "the reset function is not deployed yet." : (e.message || e.code)));
    }
  };
  $("d-block").onclick = async () => {
    const cur = shops.find(x => x.id === s.id);
    if (!confirm((cur.blocked ? "Unblock " : "Block ") + cur.name + "?")) return;
    try { await updateDoc(doc(db, "shops", s.id), { blocked: !cur.blocked }); msg(cur.blocked ? "Unblocked." : "Blocked.", true); } catch (e) { msg("Couldn't update: " + (e.code || e.message)); }
  };
}

function refreshMeta() {
  const s = shops.find(x => x.id === sel);
  if (!s || !$("d-status")) return;
  const [t, c] = status(s);
  $("d-status").innerHTML = `<span class="bd ${c}">${t}</span>`;
  $("d-last").textContent = fmtT(lastBill(s));
  $("d-bills").textContent = s.billCount || 0;
  $("d-block").textContent = s.blocked ? "Unblock shop" : "Block shop";
}

function download() {
  const rows = [["Shop", "Mobile", "Email", "Address", "GSTIN", "Created", "Bills", "Last bill", "Status"],
    ...list().map(s => [s.name, s.phone, s.email, s.address, s.gstin, fmtD(created(s)), s.billCount || 0, fmtT(lastBill(s)), status(s)[0]])];
  saveFile("nadukaan-shops.csv", rows.map(r => r.map(c => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n"));
}

/* ---------- auth ---------- */
onAuthStateChanged(auth, async u => {
  if (unsub) { unsub(); unsub = null; }
  if (!u) { shops = []; sel = null; return loginView(); }
  let a;
  try { a = await getDoc(doc(db, "admins", u.uid)); }
  catch (e) { notice = "Can't check admin access (" + (e.code || e.message) + "). Publish the latest firestore.rules."; await signOut(auth); return; }
  if (!a.exists()) { notice = "This login is not an admin."; await signOut(auth); return; }
  dashView(u);
  unsub = onSnapshot(collection(db, "shops"), snap => {
    shops = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderStats(); renderTable(); refreshMeta();
    if (sel && !shops.find(x => x.id === sel)) { sel = null; renderDetail(); }
  }, () => { if ($("a-table")) $("a-table").innerHTML = `<p class="error" style="margin:0">Can't read shops. Publish the latest firestore.rules.</p>`; });
});
