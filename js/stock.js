import { auth, db } from "./firebase.js";
import { state } from "./app.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, doc, onSnapshot, setDoc, deleteDoc, writeBatch, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const root = document.getElementById("tab-stock");
const UNITS = ["kg", "g", "L", "ml", "pkt", "pcs", "dozen", "box"];
const LOW = 5;
let items = [], unsub = null, editing = null, q = "";

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const keyOf = n => n.toLowerCase().trim().replace(/\s+/g, " ").replace(/\//g, "-");
const col = () => collection(db, "shops", state.uid, "products");
const ref = id => doc(db, "shops", state.uid, "products", id);

function build() {
  root.innerHTML = `
  <div class="card">
    <input id="s-search" placeholder="Search item">
    <div class="row">
      <button id="s-add" class="btn primary">+ Add item</button>
      <button id="s-up" class="btn">Upload Excel / CSV</button>
      <a id="s-tpl" class="lnk">Download template</a>
    </div>
    <input id="s-file" type="file" accept=".csv,.xlsx,.xls" hidden>
    <p id="s-msg" class="muted" style="margin:10px 0 0"></p>
  </div>
  <div id="s-form" class="card" hidden style="margin-top:10px">
    <h2 id="f-title">Add item</h2>
    <input id="f-name" placeholder="Item name (e.g. Rice)">
    <div class="two">
      <select id="f-unit">${UNITS.map(u => `<option>${u}</option>`).join("")}</select>
      <input id="f-price" type="number" inputmode="decimal" step="any" placeholder="Price per unit ₹">
    </div>
    <input id="f-stock" type="number" inputmode="decimal" step="any" placeholder="Stock quantity">
    <p id="f-err" class="error"></p>
    <div class="row">
      <button id="f-save" class="btn primary">Save</button>
      <button id="f-next" class="btn">Save and add next</button>
      <button id="f-cancel" class="btn ghost">Cancel</button>
      <button id="f-del" class="btn ghost" style="color:var(--bad)" hidden>Delete</button>
    </div>
  </div>
  <div id="s-list"></div>`;

  $("s-search").oninput = e => { q = e.target.value.toLowerCase(); renderList(); };
  $("s-add").onclick = () => openForm(null);
  $("s-up").onclick = () => $("s-file").click();
  $("s-file").onchange = importFile;
  $("s-tpl").onclick = downloadTemplate;
  $("f-save").onclick = () => save(false);
  $("f-next").onclick = () => save(true);
  $("f-cancel").onclick = () => { $("s-form").hidden = true; };
  $("f-del").onclick = remove;
  $("s-list").onclick = e => {
    const r = e.target.closest("[data-id]");
    if (r) openForm(items.find(i => i.id === r.dataset.id));
  };
}

function openForm(item) {
  editing = item;
  $("s-form").hidden = false;
  $("f-title").textContent = item ? "Edit item" : "Add item";
  $("f-name").value = item ? item.name : "";
  $("f-unit").value = item && UNITS.includes(item.unit) ? item.unit : (item ? "pcs" : "kg");
  $("f-price").value = item ? item.price : "";
  $("f-stock").value = item ? item.stock : "";
  $("f-err").textContent = "";
  $("f-next").hidden = !!item;
  $("f-del").hidden = !item;
  $("s-form").scrollIntoView({ behavior: "smooth", block: "start" });
  $("f-name").focus();
}

async function save(next) {
  const name = $("f-name").value.trim();
  const price = parseFloat($("f-price").value);
  const stock = parseFloat($("f-stock").value);
  const err = $("f-err");
  err.textContent = "";
  if (!name) return err.textContent = "Enter item name.";
  if (isNaN(price) || price < 0) return err.textContent = "Enter price.";
  if (isNaN(stock) || stock < 0) return err.textContent = "Enter stock quantity.";
  const id = keyOf(name);
  try {
    if (editing && editing.id !== id) await deleteDoc(ref(editing.id));
    await setDoc(ref(id), { name, unit: $("f-unit").value, price, stock, updatedAt: serverTimestamp() }, { merge: true });
    $("s-msg").textContent = name + " saved";
    if (next) openForm(null); else $("s-form").hidden = true;
  } catch (e) {
    err.textContent = "Couldn't save. Check internet and try again.";
  }
}

async function remove() {
  if (!editing || !confirm("Delete " + editing.name + "?")) return;
  await deleteDoc(ref(editing.id));
  $("s-form").hidden = true;
}

function renderList() {
  const list = items.filter(i => i.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  const low = items.filter(i => i.stock <= LOW).length;
  if (!$("f-title") || $("s-form").hidden) $("s-msg").textContent = `${items.length} items · ${low} low stock`;
  $("s-list").innerHTML = list.length ? list.map(i => `
    <div class="item" data-id="${esc(i.id)}">
      <div><b>${esc(i.name)}</b><div class="muted" style="margin:0;font-size:13px">₹${i.price} / ${esc(i.unit)}</div></div>
      <div class="${i.stock <= LOW ? "low" : ""}">${i.stock} ${esc(i.unit)}</div>
    </div>`).join("") : `<p class="muted" style="text-align:center;margin-top:24px">No items yet. Tap "+ Add item" or upload a sheet.</p>`;
}

function downloadTemplate(e) {
  e.preventDefault();
  const csv = "Item,Unit,Price,Stock\nRice,kg,58,100\nSugar,kg,44,50\nOil,L,140,24\nBiscuit,pkt,10,60\n";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "stock-template.csv";
  a.click();
}

async function loadXlsx() {
  if (window.XLSX) return;
  await new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
    s.onload = res; s.onerror = rej;
    document.head.appendChild(s);
  });
}

async function importFile(e) {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  const msg = $("s-msg");
  msg.textContent = "Reading file…";
  try {
    await loadXlsx();
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "" });
    const pick = (r, names) => {
      for (const k of Object.keys(r)) if (names.includes(k.toLowerCase().replace(/[^a-z]/g, ""))) return r[k];
      return "";
    };
    const good = [];
    let skipped = 0;
    for (const r of rows) {
      const name = String(pick(r, ["item", "name", "product", "itemname"])).trim();
      const price = parseFloat(pick(r, ["price", "rate", "mrp", "sellingprice"]));
      const stock = parseFloat(pick(r, ["stock", "qty", "quantity"]));
      let unit = String(pick(r, ["unit", "uom"])).trim();
      const u = UNITS.find(x => x.toLowerCase() === unit.toLowerCase());
      unit = u || unit || "pcs";
      if (!name || isNaN(price)) { skipped++; continue; }
      good.push({ name, unit, price, stock: isNaN(stock) ? 0 : stock });
    }
    for (let i = 0; i < good.length; i += 400) {
      const b = writeBatch(db);
      good.slice(i, i + 400).forEach(g => b.set(ref(keyOf(g.name)), { ...g, updatedAt: serverTimestamp() }, { merge: true }));
      await b.commit();
    }
    msg.textContent = `Imported ${good.length} items` + (skipped ? `, skipped ${skipped} rows without name or price` : "");
  } catch (err) {
    msg.textContent = "Couldn't read this file. Use the template.";
  }
}

function start() {
  if (unsub) unsub();
  build();
  unsub = onSnapshot(col(), snap => {
    items = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderList();
  });
}

document.addEventListener("signedin", start);
if (state.uid) start();
onAuthStateChanged(auth, u => { if (!u && unsub) { unsub(); unsub = null; items = []; } });
