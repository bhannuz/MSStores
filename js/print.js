const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = n => Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function printBill(b, shop) {
  const ds = new Date(b.date).toLocaleDateString("en-GB");
  const c = b.customer || {};
  const rows = b.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.name)}</td><td class="r">${esc(fmtQty(l.qty, l.unit))}</td><td class="r">${fmt(l.price)}/${esc(l.unit)}</td><td class="r">${fmt(l.amount)}</td></tr>`).join("");
  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Bill ${b.no}</title>
<style>
@page{size:A4;margin:12mm}
body{font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#111;margin:0}
h1{font-size:22px;margin:0 0 4px}
.title{text-align:center;font-weight:bold;letter-spacing:2px;border-top:1px solid #111;border-bottom:1px solid #111;padding:6px 0;margin:10px 0}
.head{display:flex;justify-content:space-between;gap:20px}
.head>div{width:50%;line-height:1.5}
.right{text-align:right}
table{width:100%;border-collapse:collapse;margin-top:12px}
th,td{padding:5px 8px;text-align:left}
th{border-top:1px solid #111;border-bottom:1px solid #111}
table{border-bottom:1px solid #111}
.r{text-align:right}
.total{display:flex;justify-content:flex-end;font-size:17px;font-weight:bold;margin-top:10px}
.foot{margin-top:24px;display:flex;justify-content:space-between;font-size:12px}
</style></head><body>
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
<div class="title">${balOf(b) > 0 ? "CREDIT BILL" : "CASH BILL"}</div>
<table>
  <tr><th style="width:40px">#</th><th>Item</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr>
  ${rows}
</table>
<div style="text-align:right;margin-top:8px;font-size:12px">Total items: ${b.lines.length}</div>
<div class="total">Total: ₹${fmt(b.total)}</div>${balOf(b) > 0 ? `<div class="total" style="font-size:14px;font-weight:normal">Received: ₹${fmt(b.total - balOf(b))} &nbsp; Balance: ₹${fmt(balOf(b))}</div>` : ""}
<div class="foot"><span>${balOf(b) > 0 ? "Balance added to khata" : "Paid in full"}</span><span>Thank you. Visit again.</span></div>
</body></html>`;

  openPrint(html);
}

let frame = null;
function openPrint(html) {
  const auto = '<script>window.onload=function(){window.focus();window.print();};window.onafterprint=function(){window.close();};<\/script>';
  const w = window.open("", "_blank");
  if (w) {
    w.document.open();
    w.document.write(html.replace("</body>", auto + "</body>"));
    w.document.close();
    return;
  }
  if (!frame) {
    frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    document.body.appendChild(frame);
  }
  const d = frame.contentDocument;
  d.open(); d.write(html); d.close();
  setTimeout(() => { frame.contentWindow.focus(); frame.contentWindow.print(); }, 0);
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
