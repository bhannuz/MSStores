const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = n => Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function printBill(b, shop) {
  const ds = new Date(b.date).toLocaleDateString("en-GB");
  const c = b.customer || {};
  const bal = balOf(b);
  const rows = b.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.name)}</td><td class="r">${esc(fmtQty(l.qty, l.unit))}</td><td class="r">${fmt(l.price)}/${esc(l.unit)}</td><td class="r">${fmt(l.amount)}</td></tr>`).join("");
  const bill = `
<div class="pbill">
  <div class="head">
    <div>
      <h1>${esc(shop.name)}</h1>
      ${esc(shop.address)}<br>
      Cell: ${esc(shop.phone)}${shop.gstin ? "<br>GSTIN: " + esc(shop.gstin) : ""}
    </div>
    <div class="right">
      <b>Bill No:</b> ${b.no} &nbsp; <b>Date:</b> ${ds}<br><br>
      <b>Customer</b><br>
      ${esc(c.name || "Cash customer")}<br>
      ${c.phone ? "Cell: " + esc(c.phone) + "<br>" : ""}${esc(c.address || "")}
    </div>
  </div>
  <div class="title">${bal > 0 ? "CREDIT BILL" : "CASH BILL"}</div>
  <table>
    <tr><th style="width:40px">#</th><th>Item</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr>
    ${rows}
  </table>
  <div style="text-align:right;margin-top:8px;font-size:12px">Total items: ${b.lines.length}</div>
  <div class="total">Total: ₹${fmt(b.total)}</div>${bal > 0 ? `<div class="total" style="font-size:14px;font-weight:normal">Received: ₹${fmt(b.total - bal)} &nbsp; Balance: ₹${fmt(bal)}</div>` : ""}
  <div class="foot"><span>${bal > 0 ? "Balance added to khata" : "Paid in full"}</span><span>Thank you. Visit again.</span></div>
</div>`;
  openSheet(bill, b.no);
}

/* The bill opens inside the app (full screen) with Back and Print buttons,
   so there is no new tab or window to get lost in on any screen size. */
let sheet = null, pushed = false, prevTitle = "";

function ensureSheet() {
  if (sheet) return sheet;
  sheet = document.createElement("div");
  sheet.id = "print-sheet";
  document.body.appendChild(sheet);
  window.addEventListener("popstate", () => { if (sheet.classList.contains("open")) closeSheet(true); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && sheet.classList.contains("open")) closeSheet(); });
  window.addEventListener("afterprint", () => { if (prevTitle) document.title = prevTitle; });
  return sheet;
}

function doPrint(no) {
  prevTitle = document.title;
  document.title = "Bill " + no;
  window.print();
}

function openSheet(billHtml, no) {
  const el = ensureSheet();
  el.innerHTML = `
    <div class="ps-bar">
      <button class="ps-back" type="button">← Back</button>
      <span>Bill ${esc(no)}</span>
      <button class="ps-print" type="button">🖨 Print</button>
    </div>
    <div class="ps-page">${billHtml}</div>`;
  el.querySelector(".ps-back").onclick = () => closeSheet();
  el.querySelector(".ps-print").onclick = () => doPrint(no);
  el.scrollTop = 0;
  el.classList.add("open");
  document.body.style.overflow = "hidden";
  try { history.pushState({ ps: 1 }, ""); pushed = true; } catch (e) { pushed = false; }
  setTimeout(() => doPrint(no), 60);
}

function closeSheet(fromPop) {
  if (!sheet) return;
  sheet.classList.remove("open");
  document.body.style.overflow = "";
  if (!fromPop && pushed) { pushed = false; try { history.back(); } catch (e) {} }
  else pushed = false;
}

export function billText(b, shop) {
  return `*${shop.name}*\nBill ${b.no} · ${new Date(b.date).toLocaleDateString("en-GB")}\n` +
    b.lines.map(l => `${l.name} ${fmtQty(l.qty, l.unit)} × ₹${l.price}/${l.unit} = ₹${l.amount}`).join("\n") +
    `\n*Total: ₹${b.total}*${balOf(b) > 0 ? "\nReceived: ₹" + (b.total - balOf(b)) + "\nBalance: ₹" + balOf(b) + " (on khata)" : ""}\nThank you`;
}

export function fmtQty(q, u) {
  if (u === "kg" && q < 1) return `${Math.round(q * 1000)} g`;
  if (u === "L" && q < 1) return `${Math.round(q * 1000)} ml`;
  return `${Math.round(q * 1000) / 1000} ${u}`;
}

export const balOf = b => b.balance ?? (b.mode === "khata" ? b.total : 0);
