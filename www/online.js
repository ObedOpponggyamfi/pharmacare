'use strict';
/* Online orders: what arrives from the national platform, WhatsApp or the phone, through the pharmacist check, packing,
   delivery and counselling. The blocks follow the Pharmacy Council of Ghana's electronic pharmacy policy. */
const SOURCES = ['NEPP', 'WhatsApp', 'Phone', 'Other'];
const STATUS = { new: 'Pharmacist check', checked: 'To pack', packed: 'Packed', sent: 'With courier', done: 'Completed', cancelled: 'Cancelled' };
const injectable = p => /inject|infusion|ampoule|\bvial\b/i.test([p.name, p.form, p.unit].join(' '));
const when = t => t ? `${niceDate(t)} ${t.slice(11, 16)}` : '';

Object.assign(Core, {
  order(id) {
    const o = DB.one('SELECT o.*, a.name checker, b.name counsellor FROM online_orders o LEFT JOIN users a ON a.id=o.checked_by LEFT JOIN users b ON b.id=o.counsel_by WHERE o.id=?', id);
    if (!o) fail('That order no longer exists.');
    const paid = o.sale_id ? Core.sale(o.sale_id) : null;
    o.items = JSON.parse(o.lines).map((l, k) => { const p = Core.product(l.product_id), was = paid?.items[k], price = was ? was.price : p ? Core.linePrice(p, l.mode) : 0; return { ...l, p, price, total: price * l.count }; });
    o.total = paid ? paid.total : o.items.reduce((a, i) => a + i.total, 0);
    return o;
  },
  orderList: open => DB.q(`SELECT id FROM online_orders WHERE status ${open ? 'NOT IN' : 'IN'} ('done','cancelled') ORDER BY id ${open ? '' : 'DESC LIMIT 100'}`).map(r => Core.order(r.id)),
  waiting: () => DB.val("SELECT COUNT(*) FROM online_orders WHERE status NOT IN ('done','cancelled')"),
  saveOrder(id, { source, ref = '', name, phone, fulfil, address = '', note = '', lines }) {
    Core.need('sell');
    if (!SOURCES.includes(source)) fail('Choose where the order came from.');
    if (source === 'NEPP' && !ref) fail('Enter the order number shown on the national platform.');
    if (!name) fail('Enter the customer’s name.');
    if (String(phone).replace(/\D/g, '').length < 9) fail('Enter the customer’s phone number.');
    if (fulfil === 'delivery' && !address) fail('Enter the delivery address.');
    if (!lines.length) fail('Add at least one item.');
    return DB.tx(() => {
      if (ref && DB.val("SELECT COUNT(*) FROM online_orders WHERE source=? AND ref=? AND status<>'cancelled' AND id<>?", source, ref, id || 0)) fail(`Order ${ref} from ${source} is already recorded.`);
      const rows = lines.map(l => {
        const p = Core.product(l.product_id), pack = l.mode === 'pack';
        if (!p || !p.active) fail('A product on this order no longer exists.');
        if (!Number.isInteger(l.count) || l.count < 1) fail(`Check the quantity of ${p.name}.`);
        if (p.class === 'CD') fail(`${Core.label(p)} is a controlled medicine. It cannot be sold online.`);
        return { product_id: p.id, mode: pack ? 'pack' : 'unit', count: l.count, qty: l.count * (pack ? p.pack_size : 1) };
      });
      const row = { source, ref, name, phone, fulfil: fulfil === 'delivery' ? 'delivery' : 'pickup', address, note, lines: JSON.stringify(rows) };
      if (id) {
        const was = Core.order(id);
        if (was.sale_id || !['new', 'checked', 'packed'].includes(was.status)) fail('This order can no longer be changed.');
        DB.upd('online_orders', id, { ...row, status: 'new', checked_by: null, checked_ts: null }); // a change needs a fresh check
      } else id = DB.ins('online_orders', { ...row, ts: now(), status: 'new', user_id: Core.user.id });
      Core.log('Online order saved', `Order ${id}, from ${source}`);
      return id;
    });
  },
  // what stands between an order and the pharmacist passing it
  orderBlocks(o) {
    const b = [], want = {};
    for (const i of o.items) { if (!i.p || !i.p.active) b.push('A product on this order has been removed. Change the order.'); else want[i.p.id] = (want[i.p.id] || 0) + i.qty; }
    for (const [pid, q] of Object.entries(want)) { const p = Core.product(+pid), free = p.sellable - Core.reserved(+pid, o.id); if (q > free) b.push(`Not enough ${Core.label(p)}: ${Math.max(0, free)} free, ${q} ordered.`); }
    const live = o.items.filter(i => i.p);
    if (live.some(i => i.p.class === 'CD')) b.push('Controlled medicines cannot be sold online.');
    if (o.fulfil === 'delivery') {
      const inj = live.find(i => injectable(i.p)); if (inj) b.push(`${Core.label(inj.p)} is an injectable, which cannot go by courier.`);
      if (o.source !== 'NEPP' && live.some(i => i.p.class === 'POM')) b.push('Prescription medicines go by courier only on a national platform (NEPP) order. Change this one to pickup and see the paper prescription at the counter.');
    }
    return b;
  },
  checkOrder(id, { patient = '', prescriber = '', facility = '', rx_ok, delivery_ok }) {
    Core.need('advise');
    DB.tx(() => {
      const o = Core.order(id); if (o.status !== 'new') fail('This order has already been checked.');
      const b = Core.orderBlocks(o); if (b.length) fail(b[0]);
      const rx = o.items.some(i => i.p.class === 'POM');
      if (rx && (!patient || !prescriber || !facility)) fail('Enter the patient, prescriber and health facility.');
      if (rx && !rx_ok) fail('Confirm that you have checked the prescription.');
      if (o.fulfil === 'delivery' && !delivery_ok) fail('Confirm that these items may go by courier.');
      DB.upd('online_orders', id, { status: 'checked', patient, prescriber, facility, checked_by: Core.user.id, checked_ts: now() });
      Core.log('Online order checked', `Order ${id}`);
    });
  },
  orderStep(id, from, set, what) {
    Core.need('sell');
    DB.tx(() => { const o = Core.order(id); if (o.status !== from) fail('This order has moved on. Open it again.'); DB.upd('online_orders', id, set); Core.log(what, `Order ${id}`); });
  },
  packOrder: id => Core.orderStep(id, 'checked', { status: 'packed' }, 'Online order packed'),
  sendOrder(id, courier) {
    if (Core.order(id).fulfil !== 'delivery') fail('This order is for pickup.');
    if (!courier) fail('Enter the courier company.');
    Core.orderStep(id, 'packed', { status: 'sent', courier, sent_ts: now() }, 'Online order sent');
  },
  finishOrder(id, { received_by = '', counselled, counsel_note = '' }) {
    const o = Core.order(id), d = o.fulfil === 'delivery';
    if (!o.sale_id) fail('Take payment first.');
    if (d && !received_by) fail('Enter who received it.');
    if (d && !counselled) fail('The pharmacist must counsel the customer by phone before the order is closed.');
    if (counselled) Core.need('advise');
    Core.orderStep(id, d ? 'sent' : 'packed', { status: 'done', received_by, done_ts: now(), counsel_by: counselled ? Core.user.id : null, counsel_ts: counselled ? now() : null, counsel_note }, 'Online order completed');
  },
  cancelOrder(id, reason) {
    Core.need('sell');
    if (!reason) fail('Say why the order is cancelled.');
    DB.tx(() => {
      const o = Core.order(id); if (o.status === 'done' || o.status === 'cancelled') fail('This order is already closed.');
      if (o.sale_id) { const s = Core.sale(o.sale_id); if (s.refunded < s.total) fail(`This order is paid. Return receipt ${o.sale_id} under Sales and returns first.`); }
      DB.upd('online_orders', id, { status: 'cancelled', cancel_reason: reason }); Core.log('Online order cancelled', `Order ${id}, ${reason}`);
    });
  },
  // a WhatsApp message from the order page carries a code, so nothing has to be typed again
  parseOrder(text) {
    const m = String(text).match(/PC1;([PD])((?:;\d+[up]\d+)+)/); if (!m) return null;
    const lines = []; let skipped = 0;
    for (const [, id, mode, n] of m[2].matchAll(/;(\d+)([up])(\d+)/g)) { const p = Core.product(+id); if (!p || !p.active || !['OTC', 'GEN'].includes(p.class) || !+n) { skipped++; continue; } lines.push({ product_id: p.id, mode: mode === 'p' ? 'pack' : 'unit', count: Math.min(+n, 999) }); }
    return { fulfil: m[1] === 'D' ? 'delivery' : 'pickup', lines, skipped };
  },
  // only over-the-counter medicines and non-medicines that are in stock may be listed for the public
  onlineItems() {
    const hide = new Set(JSON.parse(Core.get('online_hidden', '[]'))), held = Core.reservedMap();
    return Core.products().filter(p => ['OTC', 'GEN'].includes(p.class) && !injectable(p) && p.sellable > (held[p.id] || 0)).map(p => ({ ...p, free: p.sellable - (held[p.id] || 0), hidden: hide.has(p.id) }));
  },
  waNumber(s) { const d = String(s).replace(/\D/g, ''); return d.length === 10 && d[0] === '0' ? '233' + d.slice(1) : d.length >= 11 && d.length <= 15 && d[0] !== '0' ? d : ''; },
  pageLive: () => !!(Core.get('epharm_no') && Core.get('epharm_ok') === '1' && Core.waNumber(Core.get('wa')))
});

Core.reports.online = { name: 'Online orders record', range: 1, f(a, b) {
  const x = DB.q("SELECT s.ts, o.id, o.source, o.ref, o.name customer, i.name medicine, sb.qty, x.batch_no, x.expiry, p.maker, u.name checker, c.name counsellor FROM online_orders o JOIN sales s ON s.id=o.sale_id JOIN sale_items i ON i.sale_id=s.id JOIN sale_batches sb ON sb.sale_item_id=i.id JOIN batches x ON x.id=sb.batch_id JOIN products p ON p.id=i.product_id LEFT JOIN users u ON u.id=o.checked_by LEFT JOIN users c ON c.id=o.counsel_by WHERE o.status<>'cancelled' AND s.ts BETWEEN ? AND ? ORDER BY s.ts, i.id", ...Core.R(a, b));
  const head = `Designated pharmacist: ${Core.get('rx_name') || 'not entered'}, registration ${Core.get('rx_reg') || 'not entered'}.`;
  return { cols: [['Date', 't'], ['Order', 't'], ['Customer', 't'], ['Medicine', 't'], ['Units', 'i'], ['Batch', 't'], ['Expiry', 'd'], ['Maker', 't'], ['Checked by', 't'], ['Counselled by', 't']], head, note: head, rows: x.map(r => [r.ts.slice(0, 16), `${r.id}, ${r.source}${r.ref ? ' ' + r.ref : ''}`, r.customer, r.medicine, r.qty, r.batch_no, r.expiry, r.maker, r.checker, r.counsellor]) };
} };

/* ---------- the customer's order page: one self-contained file that needs no server ---------- */
// This function is copied into the page as text, so it may use only D and the page itself.
function orderPageScript(D) {
  const q = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'), cedi = p => 'GH₵' + (p / 100).toFixed(2), cart = {};
  const unit = (i, m) => m === 'p' ? i.k + ' of ' + i.s : i.u;
  const lines = () => Object.keys(cart).filter(k => cart[k]).map(k => { const i = D.items.find(x => x.id === parseInt(k, 10)), m = k.slice(-1); return { i, m, n: cart[k], t: cart[k] * (m === 'p' ? i.pp : i.p) }; });
  const opt = (i, m) => { const k = i.id + m, n = cart[k] || 0; return '<div class="opt"><span>' + cedi(m === 'p' ? i.pp : i.p) + ' <small>per ' + esc(unit(i, m).toLowerCase()) + '</small></span><span class="step">' + (n ? '<button data-k="' + k + '" data-d="-1" aria-label="One less ' + esc(i.n) + '">−</button><b>' + n + '</b>' : '') + '<button data-k="' + k + '" data-d="1" aria-label="Add ' + esc(i.n) + ', ' + esc(unit(i, m)) + '">+</button></span></div>'; };
  const list = () => { const f = q('#q').value.trim().toLowerCase(), r = D.items.filter(i => (i.n + ' ' + i.c).toLowerCase().includes(f)); q('#list').innerHTML = r.length ? r.map(i => '<section class="' + (cart[i.id + 'u'] || cart[i.id + 'p'] ? 'in' : '') + '"><h2>' + esc(i.n) + '</h2>' + opt(i, 'u') + (i.pp ? opt(i, 'p') : '') + '</section>').join('') : '<p class="none">Nothing here matches. Call us on ' + esc(D.phone) + '.</p>'; };
  const bar = () => {
    const L = lines(), total = L.reduce((a, l) => a + l.t, 0), how = q('input[name=f]:checked').value, send = q('#send');
    q('#count').textContent = L.length ? L.length + (L.length > 1 ? ' items' : ' item') : 'Nothing chosen yet'; q('#total').textContent = L.length ? cedi(total) : '';
    if (!D.wa || !L.length) { send.removeAttribute('href'); send.setAttribute('aria-disabled', 'true'); return; }
    const text = 'Order for ' + D.shop + '\n' + L.map(l => l.n + ' x ' + l.i.n + ' (' + unit(l.i, l.m) + ') ' + cedi(l.t)).join('\n') + '\nTotal ' + cedi(total) + '\n' + (how === 'D' ? 'Delivery' : 'Pickup') + '\nCode: PC1;' + how + ';' + L.map(l => l.i.id + l.m + l.n).join(';');
    send.href = 'https://wa.me/' + D.wa + '?text=' + encodeURIComponent(text); send.removeAttribute('aria-disabled');
  };
  document.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (!b) return; cart[b.dataset.k] = Math.max(0, Math.min(99, (cart[b.dataset.k] || 0) + Number(b.dataset.d))); list(); bar(); });
  q('#q').addEventListener('input', list); document.querySelectorAll('input[name=f]').forEach(r => r.addEventListener('change', bar)); list(); bar();
}
const PAGE_CSS = `*{box-sizing:border-box;margin:0;padding:0}body{font:16px/1.45 system-ui,sans-serif;background:#FAF7F0;color:#1B2338}
.pre{background:#A32E22;color:#fff;text-align:center;font-weight:700;padding:8px}
header{background:#0F2147;color:#fff;padding:20px 16px;border-bottom:4px solid #C9A248}header h1{font-size:26px;line-height:1.2}header p{opacity:.85;font-size:14px;margin-top:4px}
main,.wrap{max-width:640px;margin:0 auto;padding:16px}.note{border-left:4px solid #C9A248;background:#F4EDDC;padding:10px 12px;font-size:14px;margin-bottom:14px}
#q{width:100%;font:inherit;padding:12px;border:1px solid #BDB6A4;border-radius:8px;background:#fff}
section{background:#fff;border:1px solid #E4DDCD;border-radius:8px;padding:12px;margin-top:10px}section.in{border-color:#0F2147;border-width:2px;padding:11px}h2{font-size:16px;overflow-wrap:anywhere}
.opt{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:8px}small{color:#5E6477;font-size:13px}
.step{display:flex;align-items:center;gap:6px}.step b{min-width:26px;text-align:center}.step button{width:42px;height:42px;font-size:22px;border:1.5px solid #0F2147;border-radius:8px;background:#fff;color:#0F2147}
.none{padding:24px 0;text-align:center}.small{font-size:13px;color:#5E6477;margin-top:14px}
footer{position:sticky;bottom:0;background:#fff;border-top:1px solid #E4DDCD}footer .wrap{padding:10px 16px}
.how{display:flex;gap:20px}.how label{display:flex;gap:6px;align-items:center;min-height:36px}.tot{display:flex;justify-content:space-between;margin:2px 0 8px;font-size:18px}
.send{display:block;text-align:center;background:#0F2147;color:#fff;border-radius:8px;padding:14px;font-weight:700;text-decoration:none}.send[aria-disabled]{opacity:.4}
footer .small{margin-top:6px;text-align:center}:focus-visible{outline:3px solid #C9A248}`;
function orderPage() {
  const live = Core.pageLive(), shop = Core.get('shop'), phone = Core.get('phone');
  const items = Core.onlineItems().filter(p => !p.hidden).map(p => ({ id: p.id, n: Core.label(p), c: p.category || '', u: p.unit, p: p.price, ...(p.pack_size > 1 && p.free >= p.pack_size ? { k: p.pack, s: p.pack_size, pp: Core.linePrice(p, 'pack') } : {}) }));
  const data = JSON.stringify({ shop, phone, wa: live ? Core.waNumber(Core.get('wa')) : '', items }).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(shop)}: order</title><style>${PAGE_CSS}</style></head><body>
${live ? '' : '<div class="pre">Preview. Not open for orders.</div>'}
<header><div class="wrap" style="padding:0 0"><h1>${h(shop)}</h1><p>${h([Core.get('address'), phone].filter(Boolean).join(', '))}</p>${live ? `<p>E-pharmacy registration ${h(Core.get('epharm_no'))}.${Core.get('rx_name') ? ` Pharmacist: ${h(Core.get('rx_name'))}.` : ''}</p>` : ''}</div></header>
<main><p class="note">Prescription medicines are not ordered here. Bring your prescription to the pharmacy, or use the national platform, gnepplatform.com.</p>
<input id="q" type="search" placeholder="Search for a medicine or product" aria-label="Search">
<div id="list"></div>
<p class="small">Prices as at ${niceDate(today())}. We confirm stock and price before you pay.</p></main>
<footer><div class="wrap"><div class="how"><label><input type="radio" name="f" value="P" checked> Pickup</label><label><input type="radio" name="f" value="D"> Delivery</label></div><div class="tot"><span id="count"></span><b id="total"></b></div><a class="send" id="send" target="_blank" rel="noopener">Send order on WhatsApp</a><p class="small">WhatsApp opens with your order ready to send. Please leave health details out of the chat.</p></div></footer>
<script>(${orderPageScript.toString()})(${data})</script>
</body></html>`;
}

/* ---------- screens ---------- */
const OnlineViews = {
  orders: { f(c) {
    c.k = c.k || 'open';
    const list = Core.orderList(c.k === 'open');
    const row = o => item('go', 'order|' + o.id, `Order ${o.id}, ${h(o.name)}`, `${o.source}, ${o.fulfil}, ${when(o.ts)}`, `<span class="b">${money(o.total)}</span><br><span class="tag ${o.status === 'new' ? 'red' : ''}">${STATUS[o.status]}</span>`);
    return { title: 'Online orders', body: chips('ofilter', [['open', 'Open'], ['closed', 'Closed']], c.k) + (list.length ? `<div class="list">${list.map(row).join('')}</div>` : empty(c.k === 'open' ? 'No open orders' : 'Nothing closed yet', c.k === 'open' ? 'Record each order from the national platform, WhatsApp or the phone.' : '')) + `<div class="btns">${btn('newOrder', 'New order')}${Core.can('*') ? btn('go', 'Order page', { v: 'orderpage', c: 'alt' }) : ''}</div>` };
  } },
  order: { f(c) {
    const o = Core.order(c.p), d = o.fulfil === 'delivery', can = Core.can('advise'), open = !['done', 'cancelled'].includes(o.status);
    const kv = (a, b) => `<div class="kv"><span>${a}</span><span style="text-align:right">${b}</span></div>`;
    const blocks = o.status === 'new' ? Core.orderBlocks(o) : [];
    const act = (a, t, cl = '') => btn(a, t, { v: o.id, c: cl }), acts = []; let hint = '';
    if (o.status === 'new') { if (can) acts.push(act('oCheck', 'Pharmacist check')); else hint = 'Waiting for a pharmacist to check this order.'; }
    if (o.status === 'checked') acts.push(act('oPack', 'Mark packed'));
    if (o.status === 'packed' && d) acts.push(act('oSend', 'Hand to courier'));
    if (['checked', 'packed', 'sent'].includes(o.status) && !o.sale_id) acts.push(act('checkout', 'Take payment', o.status === 'sent' || (o.status === 'packed' && !d) ? '' : 'alt'));
    if (o.sale_id && o.status === (d ? 'sent' : 'packed')) { if (!d || can) acts.push(act('oDone', d ? 'Mark delivered' : 'Mark collected')); else hint = 'A pharmacist must counsel the customer and close this order.'; }
    if (!['new', 'cancelled'].includes(o.status)) acts.push(act('oLabel', 'Print label', 'alt'));
    if (o.sale_id) acts.push(btn('sale', `Receipt ${o.sale_id}`, { v: o.sale_id, c: 'alt' }));
    if (!o.sale_id && ['new', 'checked', 'packed'].includes(o.status)) acts.push(act('oEdit', 'Change order', 'alt'));
    if (open) acts.push(act('oCancel', 'Cancel order', 'danger'));
    const records = [['Received', when(o.ts)], o.ref && ['Order number', h(o.ref)], o.checked_ts && ['Checked by', `${h(o.checker)}, ${when(o.checked_ts)}`], o.patient && ['Patient', h(o.patient)], o.prescriber && ['Prescriber', h([o.prescriber, o.facility].filter(Boolean).join(', '))], o.courier && ['Courier', `${h(o.courier)}, ${when(o.sent_ts)}`], o.received_by && ['Received by', h(o.received_by)], o.counsel_ts && ['Counselled by', `${h(o.counsellor)}, ${when(o.counsel_ts)}`], o.counsel_note && ['Counselling note', h(o.counsel_note)], o.cancel_reason && ['Cancelled', h(o.cancel_reason)]].filter(Boolean);
    return { title: `Order ${o.id}`, body: `<div class="kv b"><span>${STATUS[o.status]}</span><span>${o.sale_id ? 'Paid' : 'Not paid'}</span></div>
      <p style="margin-top:12px"><b>${h(o.name)}</b><br>${h(o.phone)}<br>${d ? 'Delivery to ' + h(o.address) : 'Pickup at the pharmacy'}<br><span class="muted">From ${o.source === 'NEPP' ? 'the national platform' : o.source}</span></p>${o.note ? `<p style="margin-top:8px">${h(o.note)}</p>` : ''}
      <h2>Items</h2>${o.items.map(i => kv(`${i.count} × ${i.p ? label(i.p) : 'Removed product'}${i.p && i.mode === 'pack' ? `, ${h(i.p.pack.toLowerCase())} of ${i.p.pack_size}` : ''}${i.p && i.p.class === 'POM' ? ' <span class="tag">Prescription</span>' : ''}`, money(i.total))).join('')}<div class="kv b"><span>Total</span><span>${money(o.total)}</span></div>
      ${blocks.map(b => `<div class="notice bad"><span>${h(b)}</span></div>`).join('')}${hint ? `<p class="muted" style="margin-top:12px">${hint}</p>` : ''}<div class="btns">${acts.join('')}</div>
      <h2>Record</h2>${records.map(r => kv(r[0], r[1])).join('')}` };
  } },
  orderpage: { f() {
    const L = Core.onlineItems(), shown = L.filter(p => !p.hidden).length, live = Core.pageLive();
    return { title: 'Order page', body: `<div class="notice ${live ? '' : 'bad'}"><span>${live ? 'Ready to publish. Customers’ orders will come to your WhatsApp.' : 'Preview only. Ordering stays switched off until your registration number, the Council’s authorisation and your WhatsApp number are entered.'}</span></div>
      <div class="btns">${btn('oPage', live ? 'Save order page' : 'Save a preview')}${btn('onlineSettings', 'Online selling details', { c: 'alt' })}</div>
      <p class="muted small">${shown} of ${L.length} items listed. Only over-the-counter medicines and non-medicines in stock can be listed. Tap one to hide or show it. The page does not update itself: save it again when prices change.</p>
      <div class="list">${L.map(p => `<button data-a="oShow" data-v="${p.id}" aria-pressed="${!p.hidden}"><div class="g"><div class="b">${label(p)}</div><div>${money(p.price)} per ${h(p.unit.toLowerCase())}</div></div><div class="r"><span class="tag ${p.hidden ? 'red' : ''}">${p.hidden ? 'Hidden' : 'Listed'}</span></div></button>`).join('')}</div>` };
  } }
};

function orderForm(id) {
  const o = id ? Core.order(id) : { source: 'NEPP', fulfil: 'delivery', items: [] };
  const fs = [...(id ? [] : [['paste', 'Paste a WhatsApp order (optional)', 'area']]), ['source', 'Came from', 'select', { v: o.source, half: 1, opts: SOURCES.map(x => [x, x === 'NEPP' ? 'National platform' : x]) }], ['ref', 'Order number', 'text', { v: o.ref, half: 1 }], ['name', 'Customer name', 'text', { v: o.name }], ['phone', 'Phone', 'tel', { v: o.phone }], ['fulfil', 'How they get it', 'select', { v: o.fulfil, opts: [['delivery', 'Delivery by courier'], ['pickup', 'Pickup at the pharmacy']] }], ['address', 'Delivery address', 'area', { v: o.address }],
    ['items', '<h2>Items</h2><div id="olines"></div><div class="search" style="margin-top:8px"><input type="search" data-i="orderq" placeholder="Add a medicine or product" aria-label="Add a medicine or product" autocomplete="off"></div><div id="ores"></div>', 'html'], ['note', 'Note', 'area', { v: o.note }]];
  const s = App.form(id ? `Change order ${id}` : 'New order', fs, r => {
    const nid = Core.saveOrder(id, { ...r, lines: s.lines });
    if (!id) App.stack = [{ v: 'home' }, { v: 'orders' }, { v: 'order', p: nid }];
    return id ? 'Order saved. It needs the pharmacist check again' : `Order ${nid} saved`;
  }, { ok: 'Save order' });
  s.lines = o.items.filter(i => i.p).map(i => ({ product_id: i.p.id, mode: i.mode, count: i.count }));
  s.draw = () => {
    $('#olines', s.el).innerHTML = s.lines.map((l, i) => { const p = Core.product(l.product_id); return `<div class="line"><div class="row"><div class="g b">${label(p)}</div><div class="b">${money(Core.linePrice(p, l.mode) * l.count)}</div></div><div class="row"><div class="g">${p.pack_size > 1 ? `<div class="seg"><button data-a="oMode" data-v="${i}|unit" class="${l.mode === 'unit' ? 'on' : ''}">${h(p.unit)}</button><button data-a="oMode" data-v="${i}|pack" class="${l.mode === 'pack' ? 'on' : ''}">${h(p.pack)} of ${p.pack_size}</button></div>` : `<span class="muted">${money(p.price)} each</span>`}</div><div class="step"><button data-a="oStep" data-v="${i}|-1" aria-label="One less">−</button><input inputmode="numeric" data-i="ocount" data-v="${i}" value="${l.count}" aria-label="Quantity"><button data-a="oStep" data-v="${i}|1" aria-label="One more">+</button></div></div></div>`; }).join('') || '<p class="muted">Nothing added yet.</p>';
  };
  s.el.addEventListener('input', e => {
    const v = e.target.value;
    if (e.target.dataset.i === 'orderq') { const r = v.trim() ? Core.search(v).filter(p => p.class !== 'CD').slice(0, 8) : []; $('#ores', s.el).innerHTML = r.length ? `<div class="list hits">${r.map(p => item('oAdd', p.id, label(p), `${p.sellable} in stock`, `<span class="b">${money(p.price)}</span>`)).join('')}</div>` : v.trim() ? '<p class="muted">Nothing in your stock matches.</p>' : ''; }
    if (e.target.name === 'paste') {
      const r = Core.parseOrder(v); if (!r) return;
      s.lines = r.lines; $('[name=fulfil]', s.el).value = r.fulfil; $('[name=source]', s.el).value = 'WhatsApp'; s.draw();
      App.toast(`${r.lines.length} item${r.lines.length === 1 ? '' : 's'} read from the message${r.skipped ? `, ${r.skipped} could not be matched` : ''}`);
    }
  });
  s.el.addEventListener('change', e => { if (e.target.dataset.i !== 'ocount') return; const i = +e.target.dataset.v, n = parseInt(e.target.value, 10); if (n > 0) s.lines[i].count = n; else s.lines.splice(i, 1); setTimeout(s.draw, 0); });
  s.draw();
}

const OnlineActs = {
  ofilter(v) { App.cur.k = v; App.render(); },
  newOrder: () => orderForm(0), oEdit: v => orderForm(+v),
  oAdd(v) { const s = App.sheet, x = s.lines.find(l => l.product_id === +v && l.mode === 'unit'); if (x) x.count++; else s.lines.push({ product_id: +v, mode: 'unit', count: 1 }); $('[data-i=orderq]', s.el).value = ''; $('#ores', s.el).innerHTML = ''; s.draw(); },
  oMode(v) { const [i, m] = v.split('|'), s = App.sheet; s.lines[i].mode = m; s.draw(); },
  oStep(v) { const [i, n] = v.split('|').map(Number), s = App.sheet; s.lines[i].count += n; if (s.lines[i].count < 1) s.lines.splice(i, 1); s.draw(); },
  oCheck(v) {
    const o = Core.order(+v), blocks = Core.orderBlocks(o);
    if (blocks.length) return App.open({ title: 'Not ready to pass', body: () => blocks.map(b => `<p style="margin-bottom:10px">${h(b)}</p>`).join('') });
    const rx = o.items.some(i => i.p.class === 'POM');
    App.form('Pharmacist check', [['i', `<p style="margin-bottom:14px">${o.items.map(i => `${i.count} × ${label(i.p)}`).join('<br>')}</p>`, 'html'], ...(rx ? [['patient', 'Patient name', 'text', { v: o.name }], ['prescriber', 'Prescriber'], ['facility', 'Health facility'], ['rx_ok', 'I have checked the prescription: patient, prescriber and facility', 'check']] : []), ...(o.fulfil === 'delivery' ? [['delivery_ok', 'Nothing here is for an acute condition, and anything that must stay cold will', 'check']] : [])], f => { Core.checkOrder(+v, f); return 'Order passed'; }, { ok: 'Pass this order' });
  },
  oPack(v) { Core.packOrder(+v); App.refresh(); App.toast('Packed. Stock is set aside'); },
  oSend: v => App.form('Hand to courier', [['courier', 'Courier company', 'text', { v: Core.get('courier'), hint: 'Use a licensed courier' }]], f => { DB.tx(() => { Core.sendOrder(+v, f.courier); Core.set('courier', f.courier); }); return 'With the courier'; }, { ok: 'Handed over' }),
  oDone(v) {
    const o = Core.order(+v), d = o.fulfil === 'delivery';
    App.form(d ? 'Mark delivered' : 'Mark collected', [...(d ? [['received_by', 'Received by', 'text', { v: o.name }]] : []), ...(Core.can('advise') ? [['counselled', d ? 'The pharmacist has counselled the customer by phone' : 'The customer was counselled', 'check'], ['counsel_note', 'Counselling note', 'area']] : [])], f => { Core.finishOrder(+v, f); return 'Order completed'; }, { ok: 'Close the order' });
  },
  oCancel: v => App.form(`Cancel order ${v}`, [['reason', 'Why?']], f => { Core.cancelOrder(+v, f.reason); return 'Order cancelled'; }, { ok: 'Cancel this order' }),
  async oLabel(v) {
    const o = Core.order(+v), W = +Core.get('paper', '80');
    if (window.WEB && mouse()) Files.printSlip(Files.labelSlip(o), W); else NB.printPdf(`Label ${o.id}`, await Files.label(o, W));
  },
  oShow(v) { const hide = new Set(JSON.parse(Core.get('online_hidden', '[]'))); if (!hide.delete(+v)) hide.add(+v); DB.tx(() => Core.set('online_hidden', JSON.stringify([...hide]))); App.refresh(); },
  oPage: () => chk(NB.shareFile(Core.pageLive() ? 'order.html' : 'order preview.html', b64text(orderPage()))),
  onlineSettings: () => App.form('Online selling', [['epharm_no', 'E-pharmacy registration number', 'text', { v: Core.get('epharm_no'), hint: 'From the Pharmacy Council. Leave blank until you are registered.' }], ['epharm_ok', 'The Council has authorised our order page', 'check', { v: Core.get('epharm_ok') === '1' }], ['wa', 'WhatsApp number for orders', 'tel', { v: Core.get('wa') }], ['rx_name', 'Designated pharmacist', 'text', { v: Core.get('rx_name') }], ['rx_reg', 'Pharmacist’s registration number', 'text', { v: Core.get('rx_reg') }], ['email', 'Pharmacy email', 'text', { v: Core.get('email'), hint: 'Printed on delivery labels' }]], f => {
    Core.need('*'); if (f.wa && !Core.waNumber(f.wa)) fail('Enter the WhatsApp number in full, such as 024 000 0000.');
    DB.tx(() => { Object.entries(f).forEach(([k, x]) => Core.set(k, k === 'epharm_ok' ? (x ? '1' : '') : x)); Core.log('Online selling details changed'); });
    return 'Online selling details saved';
  })
};
