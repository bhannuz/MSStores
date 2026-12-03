import { auth, db } from "./firebase.js";
import { state } from "./app.js";
import { printBill, billText, balOf, fmtQty } from "./print.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, query, orderBy, limit, where, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const root = document.getElementById("tab-home");
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rupee = n => "₹" + (Math.round(n * 100) / 100).toLocaleString("en-IN");

let bills = [], today = [], u1 = null, u2 = null, view = "today";
const open = new Set();
const cur = () => view === "today" ? today : bills;

function build() {
  root.innerHTML = `
  <div class="hero" id="h-stat"></div>
  <div class="pills"><button id="p-today" class="pill">Today</button><button id="p-all" class="pill">All sales</button></div>
  <div id="h-list" class="clist"></div>
  <button class="fab" id="h-fab">+ New sale</button>`;
  $("h-fab").onclick = () => document.dispatchEvent(new CustomEvent("goto", { detail: "bill" }));
  $("h-list").onkeydown = e => { if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("crow")) { e.preventDefault(); e.target.click(); } };
  $("p-today").onclick = () => { view = "today"; render(); };
  $("p-all").onclick = () => { view = "all"; render(); };
  $("h-list").onclick = e => {
    const btn = e.target.closest("[data-act]");
    if (!btn) {
      const row = e.target.closest(".crow");
      if (!row) return;
      const item = row.parentElement, id = item.dataset.id;
      const on = !item.classList.contains("open");
      item.classList.toggle("open", on);
      row.setAttribute("aria-expanded", on);
      if (on) open.add(id); else open.delete(id);
      return;
    }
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
    const dd = dt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    const tt = dt.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
    const ph = (b.customer && b.customer.phone) ? " · " + esc(b.customer.phone) : "";
    const bal = balOf(b);
    const lines = b.lines || [];
    const n = lines.length;
    const isOpen = open.has(b.id);
    const det = lines.map(l => `<div class="dl"><span class="dn">${esc(l.name)}</span><span>${esc(fmtQty(l.qty, l.unit))}</span><span>₹${l.price}/${esc(l.unit)}</span><b>${rupee(l.amount)}</b></div>`).join("");
    const sumHtml = bal > 0
      ? `<div class="dsum"><div class="dt"><span>Total</span><b>${rupee(b.total)}</b></div><div class="dr"><span>Received <b>${rupee(b.total - bal)}</b></span><span class="pill-b due">Balance ${rupee(bal)}</span></div></div>`
      : `<div class="dsum"><div class="dt"><span>Total</span><b>${rupee(b.total)}</b></div><div class="dr"><span class="pill-b paid">✓ Paid in full</span></div></div>`;
    return `<div class="bitem${isOpen ? " open" : ""}" data-id="${b.id}">
      <div class="crow" role="button" tabindex="0" aria-expanded="${isOpen}">
        <div class="cav">${esc(name.trim().charAt(0).toUpperCase() || "?")}</div>
        <div class="cm"><b>${esc(name)}</b><span>#${b.no} · <span class="tg">${n} ${n === 1 ? "item" : "items"}<i class="chev"></i></span></span></div>
        <div class="ca"><b>${rupee(b.total)}</b>${bal > 0 ? `<span class="bal">Balance ${rupee(bal)}</span>` : ""}</div>
        <div class="ic"><button data-act="print" data-id="${b.id}" aria-label="Print">🖨</button><button data-act="share" data-id="${b.id}" aria-label="Share">↗</button></div>
      </div>
      <div class="bdet">
        <div class="dmeta">${dd} · ${tt}${ph}</div>
        <div class="dl dh"><span class="dn">Item</span><span>Qty</span><span>Rate</span><span>Amount</span></div>
        ${det}
        ${sumHtml}
      </div>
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
