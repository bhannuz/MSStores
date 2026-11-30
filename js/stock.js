import { auth, db } from "./firebase.js";
import { state } from "./app.js";
import { readTable, saveFile } from "./importer.js";
import { fmtQty } from "./print.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, doc, onSnapshot, setDoc, deleteDoc, writeBatch, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const root = document.getElementById("tab-stock");
const UNITS = ["kg", "g", "L", "ml", "pkt", "pcs", "dozen", "box"];
const LOW = 5;
let items = [], unsub = null, editing = null, q = "", shown = 50;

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
    <input id="s-file" type="file" class="vh">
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

  $("s-search").oninput = e => { q = e.target.value.toLowerCase(); shown = 50; renderList(); };
  $("s-add").onclick = () => openForm(null);
  $("s-up").onclick = () => $("s-file").click();
  $("s-file").onchange = importFile;
  $("s-tpl").onclick = downloadTemplate;
  $("f-save").onclick = () => save(false);
  $("f-next").onclick = () => save(true);
  $("f-cancel").onclick = () => { $("s-form").hidden = true; };
  $("f-del").onclick = remove;
  $("s-list").onclick = e => {
    if (e.target.id === "s-more") { shown += 100; renderList(); return; }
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
  const all = items.filter(i => i.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  const low = items.filter(i => i.stock <= LOW).length;
  if (!$("f-title") || $("s-form").hidden) $("s-msg").textContent = `${items.length} items · ${low} low stock`;
  const list = all.slice(0, shown);
  $("s-list").innerHTML = (list.length ? list.map(i => `
    <div class="item" data-id="${esc(i.id)}"><b>${esc(i.name)}</b><span class="isub">₹${i.price}/${esc(i.unit)} · <i class="${i.stock <= LOW ? "low" : ""}">${esc(fmtQty(i.stock, i.unit))}</i></span></div>`).join("")
    : `<p class="muted" style="text-align:center;margin-top:24px">No items yet. Tap "+ Add item" or upload a sheet.</p>`)
    + (all.length > shown ? `<button id="s-more" class="btn big" style="width:100%;margin-top:8px">Show more (${all.length - shown} left)</button>` : "");
}

function downloadTemplate(e) {
  e.preventDefault();
  const csv = "Item,Unit,Price,Stock\nRice,kg,58,100\nSugar,kg,44,50\nOil,L,140,24\nBiscuit,pkt,10,60\n";
  saveFile("stock-template.csv", csv);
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
  if (!file) return;
  const msg = $("s-msg");
  msg.textContent = "Reading file…";
  try {
    const rows = await readTable(file);
    e.target.value = "";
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
    e.target.value = "";
    msg.textContent = "Couldn't upload: " + (err.code || err.message);
  }
}

function start() {
  if (!state.uid) return;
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
