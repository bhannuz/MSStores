import { auth, db } from "./firebase.js";
import { state } from "./app.js";
import { printBill, billText, balOf } from "./print.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, query, orderBy, limit, where, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const root = document.getElementById("tab-home");
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rupee = n => "₹" + (Math.round(n * 100) / 100).toLocaleString("en-IN");

let bills = [], today = [], u1 = null, u2 = null, view = "today";
const cur = () => view === "today" ? today : bills;

function build() {
  root.innerHTML = `
  <div class="hero" id="h-stat"></div>
  <div class="pills"><button id="p-today" class="pill">Today</button><button id="p-all" class="pill">All sales</button></div>
  <div id="h-list" class="clist"></div>
  <button class="fab" id="h-fab">+ New sale</button>`;
  $("h-fab").onclick = () => document.dispatchEvent(new CustomEvent("goto", { detail: "bill" }));
  $("p-today").onclick = () => { view = "today"; render(); };
  $("p-all").onclick = () => { view = "all"; render(); };
  $("h-list").onclick = e => {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const b = cur().find(x => x.id === btn.dataset.id);
    if (!b) return;
    if (btn.dataset.act === "print") printBill(b, state.shop);
    else {
      const ph = /^\d{10}$/.test((b.customer || {}).phone || "") ? "91" + b.customer.phone : "";
      window.open(`https://wa.me/${ph}?text=${encodeURIComponent(billText(b, state.shop))}`, "_blank");
    }
  };
  render();
}

function render() {
  if (!$("h-list")) return;
  $("p-today").classList.toggle("active", view === "today");
  $("p-all").classList.toggle("active", view === "all");
  const sum = f => today.reduce((s, b) => s + f(b), 0);
  $("h-stat").innerHTML = `
    <div class="htop"><span>Today's sales</span><span>${today.length} ${today.length === 1 ? "bill" : "bills"}</span></div>
    <div class="hnum">${rupee(sum(b => b.total))}</div>
    <div class="hrow">
      <div><span>Cash received</span><b>${rupee(sum(b => b.total - balOf(b)))}</b></div>
      <div><span>On khata</span><b>${rupee(sum(b => balOf(b)))}</b></div>
    </div>`;
  const list = cur();
  $("h-list").innerHTML = list.length ? list.map(b => {
    const name = (b.customer && b.customer.name) || "Cash customer";
    const dt = new Date(b.date);
    const when = view === "today" ? dt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : dt.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    const bal = balOf(b);
    return `<div class="crow">
      <div class="cav">${esc(name.trim().charAt(0).toUpperCase() || "?")}</div>
      <div class="cm"><b>${esc(name)}</b><span>#${b.no} · ${(b.lines || []).length} ${(b.lines || []).length === 1 ? "item" : "items"} · ${when}</span></div>
      <div class="ca"><b>${rupee(b.total)}</b>${bal > 0 ? `<span class="bal">Balance ${rupee(bal)}</span>` : ""}</div>
      <div class="ic"><button data-act="print" data-id="${b.id}" aria-label="Print">🖨</button><button data-act="share" data-id="${b.id}" aria-label="Share">↗</button></div>
    </div>`;
  }).join("") : `<p class="muted" style="text-align:center;margin:24px 0">${view === "today" ? "No sales today yet." : "No bills yet."} Tap New sale to start.</p>`;
}

function start() {
  if (!state.uid) return;
  if (u1) u1(); if (u2) u2();
  build();
  const col = collection(db, "shops", state.uid, "bills");
  u1 = onSnapshot(query(col, orderBy("no", "desc"), limit(100)), snap => {
    bills = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    render();
  });
  const s = new Date(); s.setHours(0, 0, 0, 0);
  u2 = onSnapshot(query(col, where("date", ">=", s.toISOString())), snap => {
    today = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => b.no - a.no);
    render();
  });
}

document.addEventListener("signedin", start);
if (state.uid) start();
onAuthStateChanged(auth, u => { if (!u) { if (u1) u1(); if (u2) u2(); u1 = u2 = null; bills = []; today = []; } });
