// Generates fictional trucking paperwork for the demo: rate confirmations, bills of lading,
// proofs of delivery and a lumper receipt. Every company, person and number is invented.
import { chromium } from 'playwright'; // npm i -D playwright
import { writeFileSync, mkdirSync } from 'node:fs';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

const BROKER = { name: 'Corvane Freight Partners', addr: '400 Tallow Street, Suite 12, Indianapolis, IN 46204', phone: '(317) 555-0148', mc: 'MC 900417' };
const CARRIER = { name: 'Larkfield Hauling LLC', addr: '88 Quarry Road, Lebanon, OH 45036', mc: 'MC 771203', dot: 'USDOT 3301877' };

const LOADS = {
  'LF-3101': { from: ['Halden Paper Mills', '1200 Mill Run Rd, Columbus, OH 43207'], to: ['Ridgeline Grocery DC', '55 Freight Pkwy, Nashville, TN 37207'],
    pick: '12/21/2026', del: '12/22/2026', rate: '1,850.00', pallets: 24, weight: '38,400', commodity: 'Paper towels and tissue, palletized',
    driver: 'Marcus Bell', truck: '214', trailer: '53-118', bol: 'HPM-660412', po: '4471-882', rcv: 'R. Dalton', in: '08:05', out: '09:50', got: 24, note: '', sign: true, seal: 'LF88231' },
  'LF-3102': { from: ['Ashford Beverage Co.', '310 Distillery Ln, Louisville, KY 40206'], to: ['Peachline Foods Warehouse', '2900 Southpark Blvd, Atlanta, GA 30349'],
    pick: '12/22/2026', del: '12/23/2026', rate: '2,250.00', pallets: 26, weight: '41,200', commodity: 'Bottled beverages, shrink wrapped',
    driver: 'Marcus Bell', truck: '214', trailer: '53-118', bol: 'ABC-118205', po: '90-55127', rcv: 'M. Reyes', in: '07:00', out: '11:30', got: 26, note: 'Lumper paid $210.00 - Capstone Unloading', sign: true, seal: 'LF88240' },
  'LF-3103': { from: ['Brightmoor Auto Parts', '75 Industrial Dr, Toledo, OH 43612'], to: ['Carolina Parts Hub', '9100 Steele Creek Rd, Charlotte, NC 28273'],
    pick: '12/22/2026', del: '12/23/2026', rate: '1,920.00', pallets: 24, weight: '29,750', commodity: 'Auto parts, boxed on pallets',
    driver: 'Dana Ortiz', truck: '209', trailer: '53-104', bol: 'BAP-20771', po: 'CPH-31188', rcv: 'J. Whitman', in: '10:30', out: '11:45', got: 22, note: '2 PLTS SHORT - OS&D noted by receiver', sign: true, seal: 'LF88244' },
};

const css = `
@font-face{font-family:B;src:url(../public/fonts/7cHpv4kjgoGqM7E_DMs5.woff2)}
@font-face{font-family:B;font-weight:700;src:url(../public/fonts/7cHqv4kjgoGqM7E3t-4s51os.woff2)}
*{box-sizing:border-box}body{margin:0;font:11.5px/1.45 B,Arial,sans-serif;color:#111}
.page{width:8.5in;min-height:11in;padding:.55in .6in;position:relative}
.sample{position:absolute;top:.2in;right:.6in;font-size:9px;letter-spacing:.06em;color:#8a8a8a}
h1{font-size:22px;margin:0 0 2px}h2{font-size:12.5px;margin:16px 0 6px;text-transform:uppercase;letter-spacing:.05em;border-bottom:1.5px solid #111;padding-bottom:3px}
.row{display:flex;gap:24px}.row>div{flex:1}
table{width:100%;border-collapse:collapse;margin-top:4px}td,th{border:1px solid #888;padding:5px 7px;text-align:left;vertical-align:top}th{background:#eee;font-size:10.5px}
.k{color:#555;font-size:10px;text-transform:uppercase;letter-spacing:.04em}.big{font-size:16px;font-weight:700}
.box{border:1px solid #888;padding:8px 10px}.sig{height:58px;border-bottom:1px solid #111;position:relative}
.terms li{margin:3px 0}.brand{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #111;padding-bottom:8px}
`;

const scribble = (seed) => {
  // a hand-drawn looking signature as an SVG path
  let x = 10, d = 'M10 40'; const r = (n) => { seed = (seed * 9301 + 49297) % 233280; return (seed / 233280) * n; };
  for (let i = 0; i < 9; i++) { const nx = x + 14 + r(14); d += ` C ${x + 4} ${8 + r(10)}, ${nx - 6} ${50 + r(8)}, ${nx} ${22 + r(16)}`; x = nx; }
  d += ` M 18 46 L ${x + 10} 38`;
  return `<svg width="230" height="60" style="position:absolute;left:8px;top:0"><path d="${d}" fill="none" stroke="#1b2a6b" stroke-width="2" stroke-linecap="round"/></svg>`;
};

function rateCon(n, L) {
  return `<div class="page"><div class="sample">SAMPLE DOCUMENT, FICTIONAL COMPANIES</div>
  <div class="brand"><div><h1>${BROKER.name}</h1>${BROKER.addr} · ${BROKER.phone} · ${BROKER.mc}</div><div style="text-align:right"><div class="big">LOAD CONFIRMATION</div>Load # <b>${n}</b></div></div>
  <h2>Carrier</h2><div class="row"><div>${CARRIER.name}<br>${CARRIER.addr}<br>${CARRIER.mc} · ${CARRIER.dot}</div><div>Driver: ${L.driver}<br>Truck ${L.truck} · Trailer ${L.trailer}<br>Equipment: 53' dry van</div></div>
  <h2>Stops</h2><table><tr><th>Stop</th><th>Location</th><th>Date</th><th>Ref</th></tr>
  <tr><td>1 Pick</td><td>${L.from[0]}<br>${L.from[1]}</td><td>${L.pick} 06:00 to 14:00</td><td>PO ${L.po}</td></tr>
  <tr><td>2 Drop</td><td>${L.to[0]}<br>${L.to[1]}</td><td>${L.del} appt 07:00</td><td>PO ${L.po}</td></tr></table>
  <h2>Freight</h2>${L.commodity} · ${L.pallets} pallets · ${L.weight} lbs
  <h2>Rate</h2><table><tr><th>Charge</th><th>Amount</th></tr><tr><td>Linehaul (all in)</td><td><b>$${L.rate}</b></td></tr>
  <tr><td>Detention</td><td>$50.00 per hour after 2 hours free at receiver, with signed in and out times on POD</td></tr>
  <tr><td>Lumper</td><td>Reimbursed at cost with original lumper receipt</td></tr></table>
  <h2>Terms</h2><ul class="terms"><li>Invoice with signed BOL and POD. Missing paperwork delays payment.</li><li>Shortage or damage must be noted on the POD and reported to dispatch the same day.</li><li>Payment terms: 30 days from receipt of complete paperwork.</li></ul>
  <div class="row" style="margin-top:22px"><div class="box"><div class="k">Broker rep</div>Alex Monroe, ${BROKER.name}</div><div class="box"><div class="k">Accepted by carrier</div>${CARRIER.name}, ${L.pick}</div></div></div>`;
}

function bol(n, L) {
  return `<div class="page"><div class="sample">SAMPLE DOCUMENT, FICTIONAL COMPANIES</div>
  <div class="brand"><div><h1>STRAIGHT BILL OF LADING</h1>Not negotiable</div><div style="text-align:right">BOL # <b>${L.bol}</b><br>Carrier load # <b>${n}</b><br>Date ${L.pick}</div></div>
  <div class="row" style="margin-top:12px"><div class="box"><div class="k">Ship from</div><b>${L.from[0]}</b><br>${L.from[1]}</div><div class="box"><div class="k">Ship to</div><b>${L.to[0]}</b><br>${L.to[1]}</div></div>
  <div class="row" style="margin-top:10px"><div class="box"><div class="k">Carrier</div>${CARRIER.name}<br>Trailer ${L.trailer} · Seal ${L.seal}</div><div class="box"><div class="k">Bill charges to</div>${BROKER.name}<br>Customer PO ${L.po}</div></div>
  <h2>Shipment</h2><table><tr><th>Handling units</th><th>Type</th><th>Description</th><th>Weight (lbs)</th></tr>
  <tr><td><b>${L.pallets}</b></td><td>Pallets</td><td>${L.commodity}</td><td>${L.weight}</td></tr>
  <tr><td colspan="3"><b>Total</b></td><td><b>${L.weight}</b></td></tr></table>
  <p style="margin-top:14px">Received, subject to the classifications and tariffs in effect on the date of issue, the property described above in apparent good order, except as noted.</p>
  <div class="row" style="margin-top:20px"><div><div class="k">Shipper signature</div><div class="sig">${scribble(n.length * 31 + 7)}</div>${L.from[0]} · ${L.pick}</div>
  <div><div class="k">Carrier signature</div><div class="sig">${scribble(n.charCodeAt(5) * 17)}</div>${L.driver} · ${L.pick}</div></div></div>`;
}

function pod(n, L, photo = false) {
  return `<div class="page"${photo ? ' style="background:#fbfaf6"' : ''}><div class="sample">SAMPLE DOCUMENT, FICTIONAL COMPANIES</div>
  <div class="brand"><div><h1>DELIVERY RECEIPT / PROOF OF DELIVERY</h1>${L.to[0]} · Receiving</div><div style="text-align:right">Load # <b>${n}</b><br>BOL ${L.bol}<br>PO ${L.po}</div></div>
  <div class="row" style="margin-top:12px"><div class="box"><div class="k">Carrier</div>${CARRIER.name}<br>Driver ${L.driver} · Trailer ${L.trailer}</div><div class="box"><div class="k">Delivered to</div>${L.to[0]}<br>${L.to[1]}</div></div>
  <h2>Receiving</h2><table><tr><th>Delivery date</th><th>Time in</th><th>Time out</th><th>Pallets expected</th><th>Pallets received</th></tr>
  <tr><td>${L.del}</td><td><b>${L.in}</b></td><td><b>${L.out}</b></td><td>${L.pallets}</td><td><b>${L.got}</b></td></tr></table>
  <div class="box" style="margin-top:12px;min-height:60px"><div class="k">Exceptions / OS&amp;D / notes</div><span style="font-size:14px;color:#1b2a6b;font-style:italic">${L.note || 'None'}</span></div>
  <p>Received the above in apparent good order except as noted.</p>
  <div class="row" style="margin-top:12px"><div><div class="k">Receiver signature</div><div class="sig">${L.sign ? scribble(L.rcv.length * 97 + n.charCodeAt(6)) : ''}</div>Print name: ${L.rcv}</div>
  <div><div class="k">Driver signature</div><div class="sig">${scribble(L.driver.length * 13 + 5)}</div>Print name: ${L.driver}</div></div></div>`;
}

function lumper() {
  return `<div class="page" style="width:4.2in;min-height:6.2in;padding:.35in"><div class="sample" style="right:.35in;top:.1in">SAMPLE, FICTIONAL</div>
  <h1 style="font-size:18px">Capstone Unloading Services</h1>Peachline Foods Warehouse dock · Atlanta, GA<br>Receipt # CU-55821
  <h2>Lumper receipt</h2><table><tr><td class="k">Date</td><td>12/23/2026</td></tr><tr><td class="k">Carrier</td><td>${CARRIER.name}</td></tr><tr><td class="k">Load / PO</td><td>LF-3102 / 90-55127</td></tr>
  <tr><td class="k">Service</td><td>Unload 26 pallets, floor to dock</td></tr><tr><td class="k">Paid by</td><td>Comchek</td></tr><tr><td class="k"><b>Total</b></td><td class="big">$210.00</td></tr></table>
  <div style="margin-top:16px"><div class="k">Received by</div><div class="sig">${scribble(4242)}</div>T. Okafor</div></div>`;
}

const html = (body) => `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${body}</body></html>`;

const b = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu', '--font-render-hinting=none'] });
const p = await b.newPage();
async function pdf(name, body, size = {}) {
  await p.setContent(html(body), { waitUntil: 'load' }); await p.evaluate(() => document.fonts.ready);
  writeFileSync(`${OUT}/${name}`, await p.pdf({ width: size.w || '8.5in', height: size.h || '11in', printBackground: true }));
}
for (const [n, L] of Object.entries(LOADS)) {
  await pdf(`${n}-rate-confirmation.pdf`, rateCon(n, L));
  await pdf(`${n}-bill-of-lading.pdf`, bol(n, L));
  if (n !== 'LF-3103') await pdf(`${n}-proof-of-delivery.pdf`, pod(n, L));
}
await pdf('LF-3102-lumper-receipt.pdf', lumper(), { w: '4.2in', h: '6.2in' });

// LF-3103's POD arrives as a phone photo from the driver: slightly rotated, on a desk, with shadow.
const ph = await b.newPage({ viewport: { width: 1100, height: 1400 }, deviceScaleFactor: 1 });
await ph.setContent(html(`<div style="width:1100px;height:1400px;background:radial-gradient(circle at 30% 20%,#8a7b66,#5d5244);display:flex;align-items:center;justify-content:center;overflow:hidden">
  <div style="transform:rotate(-2.2deg) scale(1.02);box-shadow:0 18px 40px rgba(0,0,0,.45);background:#fbfaf6;filter:contrast(1.03) brightness(.98)">${pod('LF-3103', LOADS['LF-3103'], true)}</div></div>`));
await ph.evaluate(() => document.fonts.ready);
writeFileSync(`${OUT}/LF-3103-proof-of-delivery-photo.jpg`, await ph.screenshot({ type: 'jpeg', quality: 80 }));
await b.close();
console.log('done');
