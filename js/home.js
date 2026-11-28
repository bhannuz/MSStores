import { auth, db } from "./firebase.js";
import { state } from "./app.js";
import { printBill, billText } from "./print.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, query, orderBy, limit, where, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const root = document.getElementById("tab-home");
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rupee = n => "₹" + (Math.round(n * 100) / 100).toLocaleString("en-IN");

let bills = [], today = [], u1 = null, u2 = null;

function build() {
  root.innerHTML = `
  <div class="card ql">
    <button class="qbtn" id="h-new"><span class="qi" style="background:#fde8ec">🧾</span>New sale</button>
    <button class="qbtn" id="h-today"><span class="qi" style="background:#e6efff">📊</span>Today</button>
  </div>
  <div id="h-todaycard" class="card" hidden style="margin-top:10px"></div>
  <div id="h-list"></div>
  <button class="fab" id="h-fab">+ New sale</button>`;
  const newSale = () => document.dispatchEvent(new CustomEvent("goto", { detail: "bill" }));
  $("h-new").onclick = newSale;
  $("h-fab").onclick = newSale;
  $("h-today").onclick = () => { $("h-todaycard").hidden = !$("h-todaycard").hidden; renderToday(); };
  $("h-list").onclick = e => {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const b = bills.find(x => x.id === btn.dataset.id);
    if (!b) return;
    if (btn.dataset.act === "print") printBill(b, state.shop);
    else {
      const ph = /^\d{10}$/.test((b.customer || {}).phone || "") ? "91" + b.customer.phone : "";
      window.open(`https://wa.me/${ph}?text=${encodeURIComponent(billText(b, state.shop))}`, "_blank");
    }
  };
  renderList();
}

function renderToday() {
  const c = $("h-todaycard");
  if (!c || c.hidden) return;
  const sum = f => today.filter(f).reduce((s, b) => s + b.total, 0);
  c.innerHTML = `<h2>Today</h2>
    <div class="stat">
      <div>Sales<b>${rupee(sum(() => true))}</b></div>
      <div>Cash<b>${rupee(sum(b => b.mode === "cash"))}</b></div>
      <div>On khata<b>${rupee(sum(b => b.mode === "khata"))}</b></div>
    </div>
    <p class="muted" style="margin:10px 0 0;font-size:13px">${today.length} bills today</p>`;
}

function renderList() {
  const el = $("h-list");
  if (!el) return;
  el.innerHTML = bills.length ? bills.map(b => {
    const name = (b.customer && b.customer.name) || "Cash customer";
    const d = new Date(b.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    const bal = b.mode === "khata" ? b.total : 0;
    return `<div class="bill">
      <div class="t"><b>${esc(name)}</b><span class="muted" style="margin:0;font-size:13px">#${b.no} · ${d}</span></div>
      <div class="b">
        <span>Total <b>${rupee(b.total)}</b></span>
        <span>Balance <b style="color:var(--${bal ? "bad" : "ok"})">${rupee(bal)}</b></span>
        <span class="ic"><button data-act="print" data-id="${b.id}" aria-label="Print">🖨</button><button data-act="share" data-id="${b.id}" aria-label="Share">↗</button></span>
      </div>
    </div>`;
  }).join("") : `<p class="muted" style="text-align:center;margin-top:30px">No bills yet. Tap New sale to start.</p>`;
}

function start() {
  if (u1) u1(); if (u2) u2();
  build();
  const col = collection(db, "shops", state.uid, "bills");
  u1 = onSnapshot(query(col, orderBy("no", "desc"), limit(30)), snap => {
    bills = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderList();
  });
  const s = new Date(); s.setHours(0, 0, 0, 0);
  u2 = onSnapshot(query(col, where("date", ">=", s.toISOString())), snap => {
    today = snap.docs.map(d => d.data());
    renderToday();
  });
}

document.addEventListener("signedin", start);
if (state.uid) start();
onAuthStateChanged(auth, u => { if (!u) { if (u1) u1(); if (u2) u2(); u1 = u2 = null; bills = []; today = []; } });
