import { auth, db } from "./firebase.js";
import { state } from "./app.js";
import { fmtQty } from "./print.js";
import { saveFile } from "./importer.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, query, where, onSnapshot, getDocs } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const root = document.getElementById("tab-reports");
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const r2 = n => Math.round(n * 100) / 100;
const rupee = n => "₹" + r2(n).toLocaleString("en-IN");
const LOW = 5;

let products = [], customers = [], u1 = null, u2 = null, csvRows = [], csvName = "report";

function build() {
  root.innerHTML = `
  <div class="card">
    <select id="r-type">
      <option value="stock">Stock left (all items)</option>
      <option value="low">Low stock only</option>
      <option value="owe">Customers with due</option>
      <option value="sold">Products sold</option>
    </select>
    <select id="r-period" hidden>
      <option value="today">Today</option>
      <option value="month">This month</option>
      <option value="all">All time</option>
    </select>
    <div class="row"><button id="r-dl" class="btn">Download Excel / CSV</button></div>
  </div>
  <div class="card" style="margin-top:10px"><div id="r-sum" class="muted" style="margin:0 0 8px"></div><div id="r-out" class="rwrap"></div></div>`;
  $("r-type").onchange = run;
  $("r-period").onchange = run;
  $("r-dl").onclick = download;
  run();
}

const table = (head, rows) => `<table class="rt"><tr>${head.map((h, i) => `<th class="${i ? "r" : ""}">${h}</th>`).join("")}</tr>${rows.join("")}</table>`;
const tr = (cells, cls) => `<tr>${cells.map((c, i) => `<td class="${i ? "r" : ""} ${cls || ""}">${c}</td>`).join("")}</tr>`;

async function run() {
  if (!$("r-type")) return;
  const type = $("r-type").value;
  $("r-period").hidden = type !== "sold";
  const out = $("r-out"), sum = $("r-sum");

  if (type === "stock" || type === "low") {
    let list = [...products].sort((a, b) => a.name.localeCompare(b.name));
    const low = list.filter(p => p.stock <= LOW);
    if (type === "low") list = low;
    sum.textContent = `${products.length} items · ${low.length} low stock` + (list.length > 300 ? " · showing first 300, download for all" : "");
    out.innerHTML = list.length ? table(["Item", "Stock left", "Price"], list.slice(0, 300).map(p => tr([esc(p.name), esc(fmtQty(p.stock, p.unit)), `₹${p.price}/${esc(p.unit)}`], p.stock <= LOW ? "low" : ""))) : `<p class="muted">Nothing to show.</p>`;
    csvName = type === "low" ? "low-stock" : "stock";
    csvRows = [["Item", "Stock", "Unit", "Price"], ...list.map(p => [p.name, p.stock, p.unit, p.price])];
  } else if (type === "owe") {
    const list = customers.filter(c => (c.balance || 0) > 0).sort((a, b) => b.balance - a.balance);
    sum.textContent = `${list.length} customers with due · total ${rupee(list.reduce((s, c) => s + c.balance, 0))}`;
    out.innerHTML = list.length ? table(["Customer", "Mobile", "Due"], list.map(c => tr([esc(c.name), esc(c.phone), rupee(c.balance)]))) : `<p class="muted">No customer has any due.</p>`;
    csvName = "customers-due";
    csvRows = [["Customer", "Mobile", "Due"], ...list.map(c => [c.name, c.phone, c.balance])];
  } else {
    out.innerHTML = `<p class="muted">Loading…</p>`;
    const col = collection(db, "shops", state.uid, "bills");
    const per = $("r-period").value;
    let q = col;
    if (per !== "all") {
      const s = new Date(); s.setHours(0, 0, 0, 0);
      if (per === "month") s.setDate(1);
      q = query(col, where("date", ">=", s.toISOString()));
    }
    try {
      const snap = await getDocs(q);
      const agg = {};
      snap.docs.forEach(d => d.data().lines.forEach(l => {
        const a = agg[l.name] || (agg[l.name] = { name: l.name, unit: l.unit, qty: 0, amt: 0 });
        a.qty += l.qty; a.amt += l.amount;
      }));
      const list = Object.values(agg).sort((a, b) => b.amt - a.amt);
      sum.textContent = `${snap.size} bills · ${rupee(list.reduce((s, a) => s + a.amt, 0))} sold`;
      out.innerHTML = list.length ? table(["Product", "Sold", "Amount"], list.map(a => tr([esc(a.name), esc(fmtQty(a.qty, a.unit)), rupee(a.amt)]))) : `<p class="muted">No sales in this period.</p>`;
      csvName = "products-sold-" + per;
      csvRows = [["Product", "Quantity sold", "Unit", "Amount"], ...list.map(a => [a.name, Math.round(a.qty * 1000) / 1000, a.unit, r2(a.amt)])];
    } catch (e) {
      out.innerHTML = `<p class="error">Couldn't load. Check internet.</p>`;
    }
  }
}

function download() {
  const csv = csvRows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  saveFile(csvName + ".csv", csv);
}

function start() {
  if (!state.uid) return;
  if (u1) u1(); if (u2) u2();
  build();
  const live = () => { if (!root.hidden && $("r-type").value !== "sold") run(); };
  u1 = onSnapshot(collection(db, "shops", state.uid, "products"), snap => { products = snap.docs.map(d => ({ id: d.id, ...d.data() })); live(); });
  u2 = onSnapshot(collection(db, "shops", state.uid, "customers"), snap => { customers = snap.docs.map(d => ({ id: d.id, ...d.data() })); live(); });
}

document.addEventListener("tabchange", e => { if (e.detail === "reports" && $("r-type")) run(); });
document.addEventListener("signedin", start);
if (state.uid) start();
onAuthStateChanged(auth, u => { if (!u) { if (u1) u1(); if (u2) u2(); u1 = u2 = null; products = []; customers = []; } });
