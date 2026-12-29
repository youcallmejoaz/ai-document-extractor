// Load Paperwork Desk: front end. AI extraction runs on the server (/api/extract);
// the hold-or-bill rules below are plain code, so every decision can be traced.
(() => {
const $ = (id) => document.getElementById(id);
const money = (n) => (Number(n) < 0 ? '-$' : '$') + Math.abs(Number(n || 0)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const SAMPLES = [
  { id: 'LF-3101', route: 'Columbus, OH to Nashville, TN', tag: 'Complete packet',
    files: ['LF-3101-rate-confirmation.pdf', 'LF-3101-bill-of-lading.pdf', 'LF-3101-proof-of-delivery.pdf'] },
  { id: 'LF-3102', route: 'Louisville, KY to Atlanta, GA', tag: 'Lumper fee, receipt missing',
    files: ['LF-3102-rate-confirmation.pdf', 'LF-3102-bill-of-lading.pdf', 'LF-3102-proof-of-delivery.pdf'],
    later: 'LF-3102-lumper-receipt.pdf' },
  { id: 'LF-3103', route: 'Toledo, OH to Charlotte, NC', tag: 'Short on delivery, POD photo',
    files: ['LF-3103-rate-confirmation.pdf', 'LF-3103-bill-of-lading.pdf', 'LF-3103-proof-of-delivery-photo.jpg'] },
];
const NICE = { 'rate-confirmation': 'Rate confirmation', 'bill-of-lading': 'Bill of lading', 'proof-of-delivery': 'Proof of delivery', 'proof-of-delivery-photo': 'Proof of delivery (driver photo)', 'lumper-receipt': 'Lumper receipt' };
const TYPE = { rate_confirmation: ['Rate confirmation', 'rc'], bill_of_lading: ['Bill of lading', 'bol'], proof_of_delivery: ['Proof of delivery', 'pod'], lumper_receipt: ['Lumper receipt', 'lump'], other: ['Other document', ''] };

let S = null; // { sample, docs: [{name, file, url, status, fields, error, ms}], person: {}, approved }

// ---------- step 1 ----------
$('cards').innerHTML = SAMPLES.map((s, i) => `<div class="card" id="card${i}"><span class="tag">${s.tag}</span><h3>${s.id}</h3><div class="route">${s.route}</div>
<ul>${s.files.map((f) => `<li>${NICE[f.replace(/^LF-\d+-|\.(pdf|jpg)$/g, '')] || f}</li>`).join('')}</ul><button data-i="${i}">Load these documents</button></div>`).join('');
$('cards').onclick = async (e) => { const b = e.target.closest('button'); if (b) await loadSample(+b.dataset.i); };

async function fetchFile(name) {
  const r = await fetch('/samples/' + name); const blob = await r.blob();
  return new File([blob], name, { type: blob.type || (name.endsWith('.jpg') ? 'image/jpeg' : 'application/pdf') });
}
async function loadSample(i) {
  document.querySelectorAll('.card').forEach((c, k) => c.classList.toggle('on', k === i));
  const s = SAMPLES[i];
  const files = await Promise.all(s.files.map(fetchFile));
  start(files, s);
}
const drop = $('drop');
['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => own([...e.dataTransfer.files]));
$('file').addEventListener('change', (e) => own([...e.target.files]));
function own(files) {
  document.querySelectorAll('.card').forEach((c) => c.classList.remove('on'));
  const ok = files.filter((f) => /^(application\/pdf|image\/(png|jpeg|webp))$/.test(f.type) && f.size <= 3 * 1024 * 1024).slice(0, 6);
  if (!ok.length) return alertBox('Use PDF, PNG, JPEG or WEBP files under 3 MB each.');
  start(ok, null);
}
function alertBox(t) { $('outcome').innerHTML = `<div class="err-box">${esc(t)}</div>`; }

function start(files, sample) {
  if (S) S.docs.forEach((d) => URL.revokeObjectURL(d.url));
  S = { sample, docs: [], person: {}, approved: false };
  files.forEach(addDoc);
  $('loadTitle').textContent = sample ? sample.id : 'your upload';
  $('docsStep').hidden = false; $('checkStep').hidden = true;
  renderDocs();
  $('docsStep').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function addDoc(file) { S.docs.push({ name: file.name, file, url: URL.createObjectURL(file), status: 'queued' }); }

// ---------- step 2 ----------
const LABELS = [['load_number', 'Load #'], ['broker', 'Broker'], ['shipper', 'Shipper'], ['consignee', 'Consignee'], ['pickup_date', 'Pickup'], ['delivery_date', 'Delivery'],
  ['linehaul_rate', 'Linehaul', money], ['detention_rate_per_hour', 'Detention / h', money], ['detention_free_hours', 'Free hours'], ['lumper_reimbursable', 'Lumper reimbursed', (v) => (v ? 'Yes, with receipt' : 'No')],
  ['pieces_shipped', 'Pallets shipped'], ['pieces_received', 'Pallets received'], ['weight_lbs', 'Weight (lbs)', (v) => Number(v).toLocaleString('en-US')],
  ['time_in', 'Time in'], ['time_out', 'Time out'], ['receiver_signature_present', 'Receiver signed', (v) => (v ? 'Yes' : 'No signature')], ['receiver_name', 'Receiver'],
  ['exceptions', 'Exceptions'], ['lumper_paid_noted', 'Lumper noted', money], ['receipt_vendor', 'Receipt from'], ['receipt_amount', 'Receipt total', money]];

function renderDocs() {
  $('docs').innerHTML = S.docs.map((d, i) => {
    const f = d.fields; const t = f ? TYPE[f.doc_type] || TYPE.other : null;
    const state = d.status === 'reading' ? '<span class="spin"></span>Reading with AI' : d.status === 'done' ? `Read in ${(d.ms / 1000).toFixed(1)} s` : d.status === 'error' ? esc(d.error) : 'Waiting';
    const PODONLY = ['receiver_signature_present', 'receiver_name', 'time_in', 'time_out', 'pieces_received'];
    const grid = f ? `<dl class="fields">${LABELS.filter(([k]) => f[k] !== null && f[k] !== undefined && f[k] !== '' && (!PODONLY.includes(k) || ['proof_of_delivery', 'lumper_receipt'].includes(f.doc_type))).map(([k, l, fmt]) =>
      `<div class="${(f.unclear_fields || []).includes(k) ? 'unclear' : ''}"><dt>${l}</dt><dd>${esc(fmt ? fmt(f[k]) : f[k])}</dd></div>`).join('')}</dl>` : '';
    return `<li class="doc" id="doc${i}"><div class="top"><div class="name">${esc(d.name)}<small>${(d.file.size / 1024).toFixed(0)} KB · ${d.file.type.includes('pdf') ? 'PDF' : 'Photo'}</small></div>
      ${t ? `<span class="badge ${t[1]}">${t[0]}</span>` : ''}<a href="${d.url}" target="_blank" rel="noopener">View</a><span class="state ${d.status === 'error' ? 'err' : ''}">${state}</span></div>${grid}${f ? `<details class="raw"><summary>What the AI returned</summary><pre>${esc(JSON.stringify(f, null, 1))}</pre></details>` : ''}</li>`;
  }).join('');
  $('readBtn').disabled = !S.docs.some((d) => d.status === 'queued' || d.status === 'error');
}

const b64 = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(file); });
async function readOne(d) {
  d.status = 'reading'; renderDocs();
  try {
    const r = await fetch('/api/extract', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: d.name, mediaType: d.file.type, data: await b64(d.file) }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'Could not read this document.');
    d.fields = j.fields; d.ms = j.ms; d.status = 'done';
  } catch (e) { d.status = 'error'; d.error = e.message; }
  renderDocs();
}
$('readBtn').onclick = async () => {
  $('readBtn').disabled = true;
  const todo = S.docs.filter((d) => d.status === 'queued' || d.status === 'error');
  await Promise.all(todo.map(readOne));
  evaluate();
};

// ---------- step 3: rules ----------
const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const mins = (t) => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
const noneLike = (s) => !s || /^(none|n\/a|no exceptions?|-)$/i.test(String(s).trim());

function rules() {
  const done = S.docs.filter((d) => d.status === 'done');
  const of = (t) => done.filter((d) => d.fields.doc_type === t).map((d) => d.fields);
  const rc = of('rate_confirmation')[0], bol = of('bill_of_lading')[0], pod = of('proof_of_delivery')[0], lumps = of('lumper_receipt');
  const checks = [], holds = [], lines = [];
  const add = (state, label, detail, hold) => { checks.push({ state, label, detail }); if (state === 'hold') holds.push(hold); };

  const missing = [[rc, 'rate confirmation'], [bol, 'bill of lading'], [pod, 'proof of delivery']].filter(([x]) => !x).map(([, n]) => n);
  if (missing.length) add('hold', 'Required documents', `Missing: ${missing.join(', ')}`, { kind: 'missing', what: missing });
  else add('ok', 'Required documents', 'Rate confirmation, bill of lading and proof of delivery received');

  const nums = [...new Set(done.map((d) => norm(d.fields.load_number)).filter(Boolean))];
  if (nums.length > 1) add('hold', 'Load number matches on every page', `Different numbers found: ${done.map((d) => d.fields.load_number).filter(Boolean).join(', ')}`, { kind: 'mismatch' });
  else if (nums.length === 1) add('ok', 'Load number matches on every page', `${done.find((d) => d.fields.load_number).fields.load_number} on ${done.filter((d) => d.fields.load_number).length} documents`);

  if (pod) {
    if (pod.receiver_signature_present === true) add('ok', 'Receiver signature on the POD', pod.receiver_name ? `Signed by ${pod.receiver_name}` : 'Signed');
    else add('hold', 'Receiver signature on the POD', 'No receiver signature found', { kind: 'signature' });

    const shipped = bol?.pieces_shipped ?? null, got = pod.pieces_received ?? null;
    const short = shipped != null && got != null && got < shipped;
    const exc = !noneLike(pod.exceptions) && !/lumper/i.test(pod.exceptions || '') ? pod.exceptions : null;
    if (short || exc) {
      if (S.person.shortage) add('ok', 'Full count, no damage', `Reviewed: ${S.person.shortage.decision} (recorded by ${S.person.shortage.by})`);
      else add('hold', 'Full count, no damage', `${got ?? '?'} of ${shipped ?? '?'} pallets received${exc ? `. Note: "${exc}"` : ''}`, { kind: 'shortage', shipped, got, note: exc });
    } else add('ok', 'Full count, no damage', shipped != null ? `${got ?? shipped} of ${shipped} pallets received, no exceptions` : 'No exceptions noted');
  }

  if (rc?.linehaul_rate) lines.push(['Linehaul', rc.linehaul_rate]);
  const sh = bol?.pieces_shipped, gt = pod?.pieces_received;
  if (S.person.shortage && /pro rata/.test(S.person.shortage.decision) && rc?.linehaul_rate && sh && gt != null && gt < sh) {
    lines.push([`Shortage deduction, ${sh - gt} of ${sh} pallets`, -Math.round((rc.linehaul_rate * (sh - gt) / sh) * 100) / 100]);
  }

  // Detention: only when the rate confirmation allows it and the POD has in and out times.
  if (rc?.detention_rate_per_hour && pod?.time_in && pod?.time_out) {
    const on = (mins(pod.time_out) - mins(pod.time_in)) / 60, free = rc.detention_free_hours ?? 2;
    const billable = Math.max(0, Math.floor((on - free) * 4) / 4);
    if (billable > 0) { lines.push([`Detention, ${billable} h at ${money(rc.detention_rate_per_hour)}`, billable * rc.detention_rate_per_hour]);
      add('ok', 'Detention from POD times', `${on.toFixed(2).replace(/\.?0+$/, '')} h on site, ${free} free, ${billable} billable at ${money(rc.detention_rate_per_hour)} an hour`); }
    else add('info', 'Detention from POD times', `${on.toFixed(2).replace(/\.?0+$/, '')} h on site, inside the ${free} free hours`);
  }

  // Lumper: a fee noted on the POD needs a matching receipt before it can be billed.
  const noted = pod?.lumper_paid_noted || null;
  if (noted || lumps.length) {
    const rec = lumps.find((l) => l.receipt_amount != null);
    if (!rec) add('hold', 'Lumper fee has a receipt', `POD notes a ${money(noted)} lumper fee, but no lumper receipt was sent`, { kind: 'lumper', amount: noted });
    else if (noted && Math.abs(rec.receipt_amount - noted) > 0.01) add('hold', 'Lumper fee has a receipt', `Receipt shows ${money(rec.receipt_amount)}, POD notes ${money(noted)}`, { kind: 'lumper-diff' });
    else if (rc && rc.lumper_reimbursable === false) add('hold', 'Lumper fee has a receipt', 'The rate confirmation does not reimburse lumper fees', { kind: 'lumper-terms' });
    else { lines.push(['Lumper reimbursement', rec.receipt_amount]); add('ok', 'Lumper fee has a receipt', `${rec.receipt_vendor || 'Receipt'} ${money(rec.receipt_amount)} matches the POD`); }
  }

  if (rc?.linehaul_rate) add('ok', 'Charges match the rate confirmation', `Linehaul ${money(rc.linehaul_rate)}${lines.length > 1 ? ' plus approved extras' : ''}`);
  const unclear = done.flatMap((d) => (d.fields.unclear_fields || []).map((f) => `${f.replace(/_/g, ' ')} (${TYPE[d.fields.doc_type]?.[0] || 'document'})`));
  if (unclear.length) add('info', 'Values the AI marked as unclear', unclear.join(', '));
  return { rc, bol, pod, checks, holds, lines, total: lines.reduce((t, [, v]) => t + v, 0) };
}

function message(h, R) {
  const load = R.rc?.load_number || R.pod?.load_number || 'this load';
  const lane = R.rc ? `${(R.rc.shipper || '').split(',')[0]} to ${(R.rc.consignee || '').split(',')[0]}` : '';
  if (h.kind === 'lumper') return { to: 'Driver', text: `Hi, for load ${load}${lane ? ` (${lane})` : ''} the delivery receipt shows a ${money(h.amount)} lumper fee, but we don't have the lumper receipt yet. Can you send a photo of it today so we can bill it? Thanks.` };
  if (h.kind === 'signature') return { to: 'Driver', text: `Hi, the delivery receipt for load ${load} has no receiver signature. Can you send the signed copy, or ask the receiver to sign and send it over? Thanks.` };
  if (h.kind === 'missing') return { to: 'Driver', text: `Hi, for load ${load} we're still missing the ${h.what.join(' and ')}. Can you send a photo or PDF today? Thanks.` };
  if (h.kind === 'shortage') return { to: 'Broker', text: `Hi, on load ${load} the receiver signed for ${h.got} of ${h.shipped} pallets${h.note ? ` and wrote "${h.note}"` : ''}. Before we invoice, can you confirm how you'd like this billed? The BOL and POD are attached.` };
  if (h.kind === 'mismatch') return { to: 'Dispatch', text: `The load numbers on the documents for ${load} don't match. Please check that the right paperwork was matched to this load.` };
  return { to: 'Dispatch', text: 'Please review this load before billing.' };
}

function evaluate() {
  if (!S.docs.some((d) => d.status === 'done')) {
    $('checkStep').hidden = false; $('checks').innerHTML = '';
    alertBox(S.docs.find((d) => d.error)?.error || 'No document could be read.');
    return;
  }
  const R = rules();
  $('checkStep').hidden = false;
  $('checks').innerHTML = R.checks.map((c) => `<li class="${c.state}"><b>${c.state === 'ok' ? 'Pass' : c.state === 'hold' ? 'Hold' : 'Note'}</b>${esc(c.label)}<small>${esc(c.detail)}</small></li>`).join('');
  const out = $('outcome');
  if (R.holds.length) {
    const h = R.holds[0], m = message(h, R);
    let action = '';
    if (h.kind === 'lumper' && S.sample?.later) action = `<button class="primary" id="addLater">Driver sends the lumper receipt</button>`;
    else if (h.kind === 'shortage') action = `<button class="primary" id="person">Record the broker's decision</button>`;
    else action = `<label class="drop" style="margin:0;padding:10px"><input type="file" id="more" multiple accept="application/pdf,image/png,image/jpeg,image/webp" hidden><strong>Add the missing document</strong></label>`;
    out.innerHTML = `<div class="panel hold"><h3>On hold</h3><p class="why">${esc(R.checks.find((c) => c.state === 'hold').detail)}. Nothing is billed until this is cleared.</p>
      <p class="meta">Drafted message to ${m.to.toLowerCase()}:</p><div class="msg" id="msg">${esc(m.text)}</div>
      <div class="row"><button id="copy">Copy message</button>${action}</div><div id="pform"></div></div>`;
    $('copy').onclick = () => { navigator.clipboard?.writeText(m.text); $('copy').textContent = 'Copied'; };
    $('addLater')?.addEventListener('click', async () => { const f = await fetchFile(S.sample.later); addDoc(f); renderDocs(); const d = S.docs[S.docs.length - 1]; out.innerHTML = '<p class="meta"><span class="spin"></span>Reading the new receipt with AI</p>'; await readOne(d); evaluate(); });
    $('more')?.addEventListener('change', async (e) => { [...e.target.files].slice(0, 3).forEach(addDoc); renderDocs(); await Promise.all(S.docs.filter((d) => d.status === 'queued').map(readOne)); evaluate(); });
    $('person')?.addEventListener('click', () => {
      $('pform').innerHTML = `<div class="form"><label>Broker decision<select id="dec"><option>Broker approved full linehaul in writing</option><option>Broker approved linehaul less the short pallets, pro rata</option></select></label>
        <label>Recorded by<input id="by" value="Dana, billing"></label><button class="primary" id="save">Save and re-check</button></div>`;
      $('save').onclick = () => { S.person.shortage = { decision: $('dec').value, by: $('by').value || 'billing' }; evaluate(); };
    });
    return;
  }
  const R2 = R, load = R2.rc?.load_number || 'LOAD';
  const inv = `INV-${norm(load).slice(-6)}`;
  out.innerHTML = `<div class="panel"><h3>${S.approved ? 'Invoice approved' : 'Ready to bill'}</h3>
    <p class="meta">Draft invoice ${inv} · bill to ${esc(R2.rc?.broker || 'broker')} · load ${esc(load)}</p>
    <table class="inv">${R2.lines.map(([l, v]) => `<tr><td>${esc(l)}</td><td>${money(v)}</td></tr>`).join('')}<tr class="t"><td>Total</td><td>${money(R2.total)}</td></tr></table>
    <p class="meta">Packet: ${S.docs.filter((d) => d.status === 'done').map((d) => TYPE[d.fields.doc_type]?.[0]).join(', ')}${S.person.shortage ? ', broker decision note' : ''}</p>
    ${S.approved ? `<div class="ok-banner">Approved. Ready for the accounting system or factoring company.</div><div class="row"><button id="csv">Download CSV for accounting</button><button id="json">Download JSON for the TMS</button></div>`
      : `<div class="row"><button class="primary" id="approve">Approve invoice</button></div><p class="note">A person approves every invoice. Nothing is sent automatically.</p>`}</div>`;
  $('approve')?.addEventListener('click', () => { S.approved = true; evaluate(); });
  const rec = { invoice: inv, load_number: load, bill_to: R2.rc?.broker, shipper: R2.rc?.shipper || R2.bol?.shipper, consignee: R2.rc?.consignee || R2.pod?.consignee,
    delivered: R2.pod?.delivery_date, lines: R2.lines.map(([d, a]) => ({ description: d, amount: a })), total: R2.total, documents: S.docs.map((d) => d.name), approved_at: new Date().toISOString() };
  const dl = (name, text, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); };
  $('csv')?.addEventListener('click', () => dl(`${inv}.csv`, 'invoice,load,bill_to,description,amount\n' + rec.lines.map((l) => [inv, load, rec.bill_to, l.description, l.amount].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n'), 'text/csv'));
  $('json')?.addEventListener('click', () => dl(`${inv}.json`, JSON.stringify(rec, null, 2), 'application/json'));
}
})();
