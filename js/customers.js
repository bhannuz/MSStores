import { auth, db } from "./firebase.js";
import { state } from "./app.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, doc, onSnapshot, setDoc, updateDoc, increment, writeBatch, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const root = document.getElementById("tab-customers");
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const r2 = n => Math.round(n * 100) / 100;
const rupee = n => "₹" + r2(n).toLocaleString("en-IN");
const ref = id => doc(db, "shops", state.uid, "customers", id);

let list = [], unsub = null, editing = null, q = "";

function build() {
  root.innerHTML = `
  <div class="card">
    <input id="c-search" placeholder="Search customer">
    <div class="row">
      <button id="c-add" class="btn primary">+ Add customer</button>
      <button id="c-up" class="btn">Upload Excel / CSV</button>
      <a id="c-tpl" class="lnk">Download template</a>
    </div>
    <input id="c-file" type="file" accept=".csv,.xlsx,.xls" hidden>
    <p id="c-msg" class="muted" style="margin:10px 0 0"></p>
  </div>
  <div id="c-form" class="card" hidden style="margin-top:10px">
    <h2 id="cf-title">Add customer</h2>
    <input id="cf-name" placeholder="Customer name">
    <input id="cf-phone" type="tel" inputmode="numeric" maxlength="10" placeholder="Mobile number">
    <input id="cf-addr" placeholder="Address (optional)">
    <p id="cf-err" class="error"></p>
    <div class="row">
      <button id="cf-save" class="btn primary">Save</button>
      <button id="cf-cancel" class="btn ghost">Cancel</button>
    </div>
    <div id="cf-pay" hidden style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px">
      <p id="cf-owes" class="muted" style="margin:0 0 6px"></p>
      <div class="row" style="margin-top:0">
        <input id="cf-amt" type="number" inputmode="decimal" step="any" placeholder="Amount received ₹" style="flex:1;margin:0">
        <button id="cf-recv" class="btn">Received money</button>
      </div>
    </div>
  </div>
  <div id="c-list"></div>`;
  $("c-search").oninput = e => { q = e.target.value.toLowerCase(); render(); };
  $("c-add").onclick = () => open(null);
  $("c-up").onclick = () => $("c-file").click();
  $("c-file").onchange = importFile;
  $("c-tpl").onclick = downloadTemplate;
  $("cf-cancel").onclick = () => { $("c-form").hidden = true; };
  $("cf-save").onclick = save;
  $("cf-recv").onclick = receive;
  $("c-list").onclick = e => {
    const r = e.target.closest("[data-id]");
    if (r) open(list.find(c => c.id === r.dataset.id));
  };
  render();
}

function open(c) {
  editing = c;
  $("c-form").hidden = false;
  $("cf-title").textContent = c ? "Edit customer" : "Add customer";
  $("cf-name").value = c ? c.name : "";
  $("cf-phone").value = c ? c.phone : "";
  $("cf-phone").disabled = !!c;
  $("cf-addr").value = c ? c.address || "" : "";
  $("cf-err").textContent = "";
  $("cf-amt").value = "";
  const bal = c ? c.balance || 0 : 0;
  $("cf-pay").hidden = !(c && bal > 0);
  $("cf-owes").textContent = "Owes " + rupee(bal);
  $("c-form").scrollIntoView({ behavior: "smooth", block: "start" });
  $("cf-name").focus();
}

async function save() {
  const name = $("cf-name").value.trim();
  const phone = $("cf-phone").value.trim();
  const address = $("cf-addr").value.trim();
  const err = $("cf-err");
  err.textContent = "";
  if (!name) return err.textContent = "Enter customer name.";
  if (!/^\d{10}$/.test(phone)) return err.textContent = "Enter 10-digit mobile number.";
  const data = { name, phone, address, updatedAt: serverTimestamp() };
  if (!list.find(c => c.id === phone)) data.balance = 0;
  try {
    await setDoc(ref(phone), data, { merge: true });
    $("c-msg").textContent = name + " saved";
    $("c-form").hidden = true;
  } catch (e) {
    err.textContent = "Couldn't save. Check internet and try again.";
  }
}

async function receive() {
  const amt = parseFloat($("cf-amt").value);
  const err = $("cf-err");
  err.textContent = "";
  if (!editing || isNaN(amt) || amt <= 0) return err.textContent = "Enter amount received.";
  if (amt > (editing.balance || 0)) return err.textContent = "That is more than the amount owed.";
  try {
    await updateDoc(ref(editing.id), { balance: increment(-amt), updatedAt: serverTimestamp() });
    $("c-msg").textContent = rupee(amt) + " received from " + editing.name;
    $("c-form").hidden = true;
  } catch (e) {
    err.textContent = "Couldn't save. Try again.";
  }
}

function downloadTemplate(e) {
  e.preventDefault();
  const csv = "Name,Phone,Address,Balance\nRamesh,9876543210,Shanti Nagar,500\nLakshmi Stores,9123456780,Main Road,0\n";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "customers-template.csv";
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
  const msg = $("c-msg");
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
      const name = String(pick(r, ["name", "customer", "customername", "party"])).trim();
      const phone = String(pick(r, ["phone", "mobile", "mobileno", "phoneno", "cell"])).replace(/\D/g, "").slice(-10);
      const address = String(pick(r, ["address", "place", "area"])).trim();
      const bal = parseFloat(pick(r, ["balance", "owes", "due", "khata", "openingbalance"]));
      if (!name || phone.length !== 10) { skipped++; continue; }
      good.push({ name, phone, address, bal });
    }
    for (let i = 0; i < good.length; i += 400) {
      const b = writeBatch(db);
      good.slice(i, i + 400).forEach(g => {
        const data = { name: g.name, phone: g.phone, address: g.address, updatedAt: serverTimestamp() };
        if (!isNaN(g.bal)) data.balance = g.bal;
        else if (!list.find(c => c.id === g.phone)) data.balance = 0;
        b.set(ref(g.phone), data, { merge: true });
      });
      await b.commit();
    }
    msg.textContent = `Imported ${good.length} customers` + (skipped ? `, skipped ${skipped} rows without name or valid 10-digit mobile` : "");
  } catch (err) {
    msg.textContent = "Couldn't read this file. Use the template.";
  }
}

function render() {
  const el = $("c-list");
  if (!el) return;
  const owed = list.reduce((s, c) => s + Math.max(c.balance || 0, 0), 0);
  if ($("c-form").hidden) $("c-msg").textContent = `${list.length} customers` + (owed ? ` · to collect ${rupee(owed)}` : "");
  const rows = list.filter(c => (c.name + c.phone).toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  el.innerHTML = rows.length ? rows.map(c => `
    <div class="item" data-id="${esc(c.id)}">
      <div><b>${esc(c.name)}</b><div class="muted" style="margin:0;font-size:13px">${esc(c.phone)}</div></div>
      ${(c.balance || 0) > 0 ? `<div class="low">Owes ${rupee(c.balance)}</div>` : ""}
    </div>`).join("") : `<p class="muted" style="text-align:center;margin-top:24px">No customers yet. Tap "+ Add customer".</p>`;
}

function start() {
  if (unsub) unsub();
  build();
  unsub = onSnapshot(collection(db, "shops", state.uid, "customers"), snap => {
    list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    render();
  });
}

document.addEventListener("signedin", start);
if (state.uid) start();
onAuthStateChanged(auth, u => { if (!u && unsub) { unsub(); unsub = null; list = []; } });
