'use strict';
/* PharmaCare core: database, stock ledger, sales, money. Money is stored in pesewas; quantities in the smallest unit sold. */
const NB = window.Native;
const chk = s => { const r = JSON.parse(s); if (r.error) throw new Error(r.error); return r; };
const DB = {
  q: (sql, ...p) => chk(NB.query(sql, JSON.stringify(p))).rows,
  one: (sql, ...p) => DB.q(sql, ...p)[0] || null,
  val: (sql, ...p) => { const r = DB.one(sql, ...p); return r ? Object.values(r)[0] : null; },
  run: (sql, ...p) => chk(NB.run(sql, JSON.stringify(p))),
  ins(t, o) { const k = Object.keys(o); return DB.run(`INSERT INTO ${t}(${k}) VALUES(${k.map(() => '?')})`, ...Object.values(o)).id; },
  upd(t, id, o) { const k = Object.keys(o); DB.run(`UPDATE ${t} SET ${k.map(x => x + '=?')} WHERE id=?`, ...Object.values(o), id); },
  depth: 0,
  tx(f) {
    if (DB.depth) return f();
    chk(NB.begin()); DB.depth = 1; let ok = false;
    try { const r = f(); ok = true; return r; } finally { DB.depth = 0; chk(NB.end(ok)); }
  }
};
const SCHEMA_VERSION = 4;
const TABLES = ['settings', 'users', 'products', 'suppliers', 'customers', 'batches', 'movements', 'sales', 'sale_items', 'sale_batches', 'returns', 'return_items', 'purchases', 'supplier_ledger', 'customer_payments', 'expenses', 'closings', 'audit', 'online_orders'];
const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY, k TEXT UNIQUE, v TEXT);
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, salt TEXT, hash TEXT, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, name TEXT NOT NULL, generic TEXT, strength TEXT, form TEXT, category TEXT, class TEXT DEFAULT 'OTC', barcode TEXT, unit TEXT DEFAULT 'Tablet', pack TEXT DEFAULT 'Pack', pack_size INTEGER DEFAULT 1, price INTEGER DEFAULT 0, pack_price INTEGER, min_stock INTEGER DEFAULT 0, active INTEGER DEFAULT 1, created TEXT, ref TEXT);
CREATE TABLE IF NOT EXISTS suppliers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, note TEXT, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, credit_limit INTEGER DEFAULT 0, note TEXT, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS batches(id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL, batch_no TEXT, expiry TEXT NOT NULL, cost REAL NOT NULL, purchase_id INTEGER, created TEXT);
CREATE TABLE IF NOT EXISTS movements(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, product_id INTEGER NOT NULL, batch_id INTEGER NOT NULL, type TEXT NOT NULL, qty INTEGER NOT NULL, ref INTEGER, note TEXT, user_id INTEGER);
CREATE TABLE IF NOT EXISTS sales(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, customer_id INTEGER, subtotal INTEGER, discount INTEGER, total INTEGER, cash INTEGER, momo INTEGER, credit INTEGER, tendered INTEGER, change INTEGER, momo_ref TEXT, patient TEXT, prescriber TEXT, user_id INTEGER, card INTEGER DEFAULT 0, card_ref TEXT);
CREATE TABLE IF NOT EXISTS sale_items(id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL, product_id INTEGER NOT NULL, name TEXT, class TEXT, unit TEXT, count INTEGER, qty INTEGER, price INTEGER, total INTEGER, net INTEGER);
CREATE TABLE IF NOT EXISTS sale_batches(id INTEGER PRIMARY KEY, sale_item_id INTEGER NOT NULL, batch_id INTEGER NOT NULL, qty INTEGER, cost REAL);
CREATE TABLE IF NOT EXISTS returns(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, sale_id INTEGER NOT NULL, amount INTEGER, method TEXT, reason TEXT, user_id INTEGER);
CREATE TABLE IF NOT EXISTS return_items(id INTEGER PRIMARY KEY, return_id INTEGER NOT NULL, sale_item_id INTEGER NOT NULL, batch_id INTEGER, qty INTEGER, cost REAL, amount INTEGER);
CREATE TABLE IF NOT EXISTS purchases(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, supplier_id INTEGER, invoice TEXT, total INTEGER, cancelled INTEGER DEFAULT 0, user_id INTEGER);
CREATE TABLE IF NOT EXISTS supplier_ledger(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, supplier_id INTEGER NOT NULL, purchase_id INTEGER, type TEXT, amount INTEGER, method TEXT, user_id INTEGER);
CREATE TABLE IF NOT EXISTS customer_payments(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, customer_id INTEGER NOT NULL, amount INTEGER, method TEXT, user_id INTEGER);
CREATE TABLE IF NOT EXISTS expenses(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, category TEXT, amount INTEGER, method TEXT, note TEXT, user_id INTEGER);
CREATE TABLE IF NOT EXISTS closings(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, day TEXT, opening INTEGER, exp_cash INTEGER, exp_momo INTEGER, cash INTEGER, momo INTEGER, note TEXT, user_id INTEGER, exp_card INTEGER DEFAULT 0, card INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS online_orders(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, source TEXT, ref TEXT, name TEXT, phone TEXT, fulfil TEXT, address TEXT, lines TEXT, status TEXT, patient TEXT, prescriber TEXT, facility TEXT, checked_by INTEGER, checked_ts TEXT, courier TEXT, sent_ts TEXT, received_by TEXT, done_ts TEXT, counsel_by INTEGER, counsel_ts TEXT, counsel_note TEXT, sale_id INTEGER, cancel_reason TEXT, note TEXT, user_id INTEGER);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, user_id INTEGER, action TEXT, detail TEXT);
CREATE INDEX IF NOT EXISTS i1 ON movements(product_id, qty);
CREATE INDEX IF NOT EXISTS i2 ON movements(batch_id, qty);
CREATE INDEX IF NOT EXISTS i3 ON movements(ts);
CREATE INDEX IF NOT EXISTS i4 ON sales(ts);
CREATE INDEX IF NOT EXISTS i5 ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS i6 ON sale_batches(sale_item_id);
CREATE INDEX IF NOT EXISTS i7 ON batches(product_id);
CREATE INDEX IF NOT EXISTS i8 ON return_items(sale_item_id);
CREATE INDEX IF NOT EXISTS i9 ON returns(ts)`;

const pad = n => String(n).padStart(2, '0');
const dstr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => dstr(new Date());
const now = () => { const d = new Date(); return `${dstr(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return dstr(new Date(y, m - 1, d + n)); };
const monthEnd = ym => { const [y, m] = ym.split('-').map(Number); return dstr(new Date(y, m, 0)); };
const daysTo = s => Math.round((new Date(s + 'T00:00') - new Date(today() + 'T00:00')) / 864e5);
const cedis = p => (p < 0 ? '-' : '') + (Math.abs(Math.round(p || 0)) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = p => (p < 0 ? '-' : '') + 'GH₵' + cedis(Math.abs(p || 0));
const toP = v => { const n = Number(String(v ?? '').replace(/[, ]/g, '')); return Number.isFinite(n) ? Math.round(n * 100) : 0; };
const fail = m => { throw new Error(m); };

const ROLES = {
  owner: { name: 'Owner', can: ['*'] },
  pharmacist: { name: 'Pharmacist', can: ['sell', 'advise', 'controlled', 'stock', 'return', 'credit', 'suppliers', 'reports'] },
  cashier: { name: 'Sales assistant', can: ['sell', 'credit'] }
};
const CLASSES = { OTC: 'Over the counter', P: 'Pharmacy only', POM: 'Prescription only', CD: 'Controlled', GEN: 'Non-medicine' };
const MOVE = { opening: 'Opening stock', purchase: 'Received', sale: 'Sold', return: 'Customer return', damage: 'Damaged', expired: 'Expired, removed', supplier_return: 'Returned to supplier', count: 'Stock count', cancel: 'Purchase cancelled' };

const Core = {
  user: null,
  can: p => !!Core.user && (ROLES[Core.user.role].can.includes('*') || ROLES[Core.user.role].can.includes(p)),
  need(p) { if (!Core.can(p)) fail('Your role does not allow this. Ask the owner.'); },
  init() {
    SCHEMA.split(';').forEach(s => s.trim() && DB.run(s.trim()));
    const add = (t, c, type) => { if (!DB.q(`PRAGMA table_info(${t})`).some(x => x.name === c)) DB.run(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`); };
    add('products', 'ref', 'TEXT'); // version 1 databases
    add('sales', 'card', 'INTEGER DEFAULT 0'); add('sales', 'card_ref', 'TEXT'); add('closings', 'exp_card', 'INTEGER DEFAULT 0'); add('closings', 'card', 'INTEGER DEFAULT 0'); // version 2
    add('products', 'maker', 'TEXT'); // version 3
  },
  get: (k, d = '') => { const r = DB.one('SELECT v FROM settings WHERE k=?', k); return r ? r.v : d; },
  set(k, v) { DB.run('DELETE FROM settings WHERE k=?', k); DB.ins('settings', { k, v: String(v) }); },
  log(action, detail = '') { DB.ins('audit', { ts: now(), user_id: Core.user ? Core.user.id : null, action, detail }); },

  async hash(pin, salt) {
    const e = new TextEncoder(), k = await crypto.subtle.importKey('raw', e.encode(pin), 'PBKDF2', false, ['deriveBits']);
    const b = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: e.encode(salt), iterations: 60000 }, k, 256);
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  },
  rnd: n => [...crypto.getRandomValues(new Uint8Array(n))].map(x => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[x % 31]).join(''),
  async saveUser(id, { name, role, pin, active }) {
    if (Core.user) Core.need('*'); else if (DB.val('SELECT COUNT(*) FROM users')) fail('Sign in first.');
    if (!name) fail('Enter a name.');
    if (!id && !pin) fail('Choose a PIN.');
    if (pin && !/^\d{4,6}$/.test(pin)) fail('The PIN must be 4 to 6 digits.');
    const o = { name, role, active: active ? 1 : 0 };
    if (pin) { o.salt = Core.rnd(16); o.hash = await Core.hash(pin, o.salt); }
    return DB.tx(() => {
      if (id && !DB.val("SELECT COUNT(*) FROM users WHERE role='owner' AND active=1 AND id<>?", id) && (role !== 'owner' || !active)) fail('There must be at least one active owner.');
      if (id) DB.upd('users', id, o); else id = DB.ins('users', o);
      Core.log(pin && Core.user ? 'Staff saved, PIN set' : 'Staff saved', `${name}, ${ROLES[role].name}${active ? '' : ', switched off'}`);
      return id;
    });
  },
  tries: 0, until: 0,
  async login(id, pin) {
    if (Date.now() < Core.until) fail(`Too many wrong PINs. Wait ${Math.ceil((Core.until - Date.now()) / 1000)} seconds.`);
    const u = DB.one('SELECT * FROM users WHERE id=? AND active=1', id);
    if (!u || await Core.hash(pin, u.salt) !== u.hash) {
      if (++Core.tries >= 5) { Core.until = Date.now() + 60000; Core.tries = 0; DB.ins('audit', { ts: now(), user_id: id, action: 'Five wrong PINs', detail: '' }); }
      fail('That PIN is not right.');
    }
    Core.tries = 0; Core.user = u; Core.log('Signed in');
  },

  // ---------- products and stock ----------
  label: p => [p.name, p.strength, p.form && !p.name.toLowerCase().includes(p.form.toLowerCase()) ? p.form : ''].filter(Boolean).join(' '),
  stockSql: `SELECT p.*, COALESCE((SELECT SUM(qty) FROM movements m WHERE m.product_id=p.id),0) stock,
    COALESCE((SELECT SUM(m.qty) FROM movements m JOIN batches b ON b.id=m.batch_id WHERE m.product_id=p.id AND b.expiry>=?),0) sellable,
    (SELECT MIN(b.expiry) FROM batches b WHERE b.product_id=p.id AND (SELECT SUM(qty) FROM movements m WHERE m.batch_id=b.id)>0) next_expiry FROM products p`,
  products: (where = 'p.active=1', ...a) => DB.q(`${Core.stockSql} WHERE ${where} ORDER BY p.name COLLATE NOCASE, p.strength`, today(), ...a),
  product: id => DB.one(`${Core.stockSql} WHERE p.id=?`, today(), id),
  search(t) {
    const w = t.trim().split(/\s+/).filter(Boolean), like = w.map(() => "(p.name||' '||COALESCE(p.generic,'')||' '||COALESCE(p.strength,'')||' '||COALESCE(p.form,'')||' '||COALESCE(p.category,'')||' '||COALESCE(p.barcode,'')) LIKE ?");
    return DB.q(`${Core.stockSql} WHERE p.active=1 ${like.map(x => 'AND ' + x).join(' ')} ORDER BY p.name COLLATE NOCASE LIMIT 60`, today(), ...w.map(x => `%${x}%`));
  },
  gs1(raw) { // GS1 DataMatrix on medicine boxes can carry the product code, batch and expiry
    let s = raw.replace(/^\](d2|C1|Q3)/, '').replace(/^\x1d/, ''), o = {};
    if (!/^01\d{14}/.test(s)) return { code: raw };
    while (s) {
      const ai = s.slice(0, 2); s = s.slice(2);
      if (ai === '01') { o.code = s.slice(0, 14); s = s.slice(14); }
      else if (ai === '17' || ai === '11') { if (ai === '17') o.expiry = `20${s.slice(0, 2)}-${s.slice(2, 4)}`; s = s.slice(6); }
      else if (ai === '10' || ai === '21') { const i = s.indexOf('\x1d'), v = i < 0 ? s : s.slice(0, i); if (ai === '10') o.batch = v; s = i < 0 ? '' : s.slice(i + 1); }
      else break;
      s = s.replace(/^\x1d/, '');
    }
    return o;
  },
  byBarcode(raw) {
    const c = Core.gs1(raw).code.replace(/^0+/, '');
    const r = c && DB.one("SELECT id FROM products WHERE active=1 AND barcode<>'' AND ltrim(barcode,'0')=?", c);
    return r ? Core.product(r.id) : null;
  },
  saveProduct(id, o) {
    Core.need('stock');
    if (!o.name) fail('Enter the product name.');
    if (!(o.pack_size >= 1)) fail('Units per pack must be 1 or more.');
    if (!(o.price > 0)) fail('Enter a selling price.');
    if (o.barcode) { const c = DB.one("SELECT name FROM products WHERE active=1 AND ltrim(barcode,'0')=? AND id<>?", o.barcode.replace(/^0+/, ''), id || 0); if (c) fail(`That barcode already belongs to ${c.name}.`); }
    if (!id && o.ref && DB.val('SELECT COUNT(*) FROM products WHERE active=1 AND ref=? AND name=? COLLATE NOCASE', o.ref, o.name)) fail(`${Core.label(o)} is already in your stock.`);
    return DB.tx(() => {
      if (id) {
        const b = DB.one('SELECT * FROM products WHERE id=?', id); DB.upd('products', id, o);
        const d = Object.keys(o).filter(k => String(b[k] ?? '') !== String(o[k] ?? '')).map(k => /price/.test(k) ? `${k.replace('_', ' ')} ${cedis(b[k])} to ${cedis(o[k])}` : `${k.replace('_', ' ')} ${b[k] ?? 'empty'} to ${o[k] ?? 'empty'}`);
        if (d.length) Core.log('Product changed', `${o.name}: ${d.join('; ')}`);
      } else { id = DB.ins('products', { ...o, created: now() }); Core.log('Product added', o.name); }
      return id;
    });
  },
  batches: (pid, all) => DB.q(`SELECT * FROM (SELECT b.*, COALESCE((SELECT SUM(qty) FROM movements m WHERE m.batch_id=b.id),0) qty FROM batches b WHERE b.product_id=?) ${all ? '' : 'WHERE qty>0'} ORDER BY expiry, id`, pid),
  move(product_id, batch_id, type, qty, ref, note) { DB.ins('movements', { ts: now(), product_id, batch_id, type, qty, ref: ref ?? null, note: note || null, user_id: Core.user.id }); },
  addBatch(l, type, purchase_id) {
    if (!(l.qty > 0) || !Number.isInteger(l.qty)) fail('Quantities must be whole numbers above 0.');
    if (!/^\d{4}-\d\d-\d\d$/.test(l.expiry || '')) fail('Every line needs an expiry date.');
    if (!(l.cost >= 0)) fail('Enter what you paid.');
    const b = DB.ins('batches', { product_id: l.product_id, batch_no: l.batch_no || '', expiry: l.expiry, cost: l.cost / l.qty, purchase_id: purchase_id || null, created: now() });
    Core.move(l.product_id, b, type, l.qty, purchase_id);
    return b;
  },
  opening(l) { Core.need('stock'); return DB.tx(() => { const b = Core.addBatch(l, 'opening'); Core.log('Opening stock', `${DB.val('SELECT name FROM products WHERE id=?', l.product_id)}, ${l.qty}`); return b; }); },
  // type 'count' sets the batch to the counted quantity; others remove qty
  adjust(batch_id, type, qty, note) {
    Core.need('stock');
    if (!Number.isInteger(qty) || qty < 0) fail('Enter a whole number.');
    return DB.tx(() => {
      const b = DB.one('SELECT b.*, p.name, (SELECT SUM(qty) FROM movements WHERE batch_id=b.id) qty, u.supplier_id FROM batches b JOIN products p ON p.id=b.product_id LEFT JOIN purchases u ON u.id=b.purchase_id WHERE b.id=?', batch_id);
      const d = type === 'count' ? qty - b.qty : -qty;
      if (!d) fail(type === 'count' ? 'The count matches. Nothing to change.' : 'Enter a quantity.');
      if (b.qty + d < 0) fail(`This batch has only ${b.qty} left.`);
      if (type === 'supplier_return') {
        if (!b.supplier_id) fail('This batch was not bought from a recorded supplier.');
        DB.ins('supplier_ledger', { ts: now(), supplier_id: b.supplier_id, type: 'return', amount: -Math.round(qty * b.cost), method: null, user_id: Core.user.id });
      }
      Core.move(b.product_id, batch_id, type, d, null, note);
      Core.log('Stock adjusted', `${b.name}, batch ${b.batch_no || 'not recorded'}: ${MOVE[type]}, ${d > 0 ? '+' : ''}${d}${note ? ', ' + note : ''}`);
    });
  },

  // ---------- selling ----------
  linePrice: (p, mode) => mode === 'pack' ? (p.pack_price || p.price * p.pack_size) : p.price,
  sell({ lines, discount = 0, cash = 0, momo = 0, card = 0, customer_id = null, patient = '', prescriber = '', momo_ref = '', card_ref = '', order_id = null }) {
    Core.need('sell');
    if (!lines.length) fail('The basket is empty.');
    if (cash < 0 || momo < 0 || card < 0 || discount < 0) fail('Amounts cannot be negative.');
    if (/\d{13,19}/.test(String(card_ref).replace(/[\s-]/g, ''))) fail('Do not type the card number. Enter the approval code from the slip.');
    return DB.tx(() => {
      if (order_id) { // an online order is sold exactly as the pharmacist passed it
        const o = DB.one('SELECT * FROM online_orders WHERE id=?', order_id);
        if (!o || o.sale_id || !['checked', 'packed', 'sent'].includes(o.status)) fail('This order cannot be paid now. The pharmacist check comes first, and an order is paid once.');
        lines = JSON.parse(o.lines); patient = o.patient || ''; prescriber = o.prescriber || '';
      }
      const items = lines.map(l => {
        const p = Core.product(l.product_id);
        if (!p || !p.active) fail('A product in the basket no longer exists.');
        if (!Number.isInteger(l.count) || l.count < 1) fail(`Check the quantity of ${p.name}.`);
        const pack = l.mode === 'pack', price = Core.linePrice(p, l.mode);
        return { p, count: l.count, qty: l.count * (pack ? p.pack_size : 1), unit: pack ? p.pack : p.unit, price, total: price * l.count };
      });
      const wanted = {}, held = Core.reservedMap(order_id); items.forEach(i => wanted[i.p.id] = (wanted[i.p.id] || 0) + i.qty);
      for (const i of items) if (held[i.p.id] && wanted[i.p.id] > i.p.sellable - held[i.p.id]) fail(`${held[i.p.id]} of ${Core.label(i.p)} set aside for online orders, ${Math.max(0, i.p.sellable - held[i.p.id])} free to sell.`);
      if (items.some(i => i.p.class === 'CD')) Core.need('controlled');
      if (items.some(i => i.p.class === 'CD' || i.p.class === 'POM') && (!patient || !prescriber)) fail('Prescription medicines need the patient and prescriber names.');
      const subtotal = items.reduce((a, i) => a + i.total, 0);
      if (discount > subtotal) fail('The discount is more than the sale.');
      const max = Number(Core.get('max_discount', '0'));
      if (!Core.can('*') && discount > Math.floor(subtotal * max / 100)) fail(`You can give up to ${max}% discount. Ask the owner.`);
      const total = subtotal - discount;
      if (momo > total) fail('Mobile money is more than the total.');
      if (momo + card > total) fail(card > total ? 'The card amount is more than the total.' : 'Card and mobile money together are more than the total.');
      if (cash - total > 1000000) fail('The cash received looks wrong. Check the amount.'); // a barcode scanned into the box
      const kept = Math.min(cash, total - momo - card), credit = total - momo - card - kept, change = cash - kept;
      if (credit) {
        if (!customer_id) fail(`${money(credit)} is still unpaid. Choose a customer to sell on credit.`);
        const c = Core.customer(customer_id);
        if (c.balance + credit > c.credit_limit) fail(`${c.name} can owe up to ${money(c.credit_limit)} and already owes ${money(c.balance)}.`);
      }
      const id = DB.ins('sales', { ts: now(), customer_id, subtotal, discount, total, cash: kept, momo, credit, tendered: cash, change, momo_ref, patient, prescriber, user_id: Core.user.id, card, card_ref });
      let left = discount, base = subtotal;
      for (const i of items) {
        const d = base ? Math.round(left * i.total / base) : 0; left -= d; base -= i.total;
        const sid = DB.ins('sale_items', { sale_id: id, product_id: i.p.id, name: Core.label(i.p), class: i.p.class, unit: i.unit, count: i.count, qty: i.qty, price: i.price, total: i.total, net: i.total - d });
        let want = i.qty;
        for (const b of Core.batches(i.p.id)) { // first expiry, first out; expired stock is never sold
          if (!want) break;
          if (b.expiry < today()) continue;
          const t = Math.min(want, b.qty); want -= t;
          DB.ins('sale_batches', { sale_item_id: sid, batch_id: b.id, qty: t, cost: b.cost });
          Core.move(i.p.id, b.id, 'sale', -t, id);
        }
        if (want) fail(`Not enough ${Core.label(i.p)} in date: ${i.qty - want} available, ${i.qty} needed.`);
      }
      if (order_id) DB.upd('online_orders', order_id, { sale_id: id });
      Core.log('Sale', `No. ${id}, ${money(total)}${discount ? `, discount ${money(discount)}` : ''}${credit ? `, on credit ${money(credit)}` : ''}`);
      return id;
    });
  },
  // stock promised to online orders that have passed the pharmacist but are not yet sold
  reservedMap(except) {
    const m = {};
    for (const o of DB.q("SELECT id, lines FROM online_orders WHERE sale_id IS NULL AND status IN ('checked','packed','sent')")) if (o.id !== except) for (const l of JSON.parse(o.lines)) m[l.product_id] = (m[l.product_id] || 0) + l.qty;
    return m;
  },
  reserved: (pid, except) => Core.reservedMap(except)[pid] || 0,
  sale(id) {
    const s = DB.one('SELECT s.*, u.name staff, c.name customer FROM sales s LEFT JOIN users u ON u.id=s.user_id LEFT JOIN customers c ON c.id=s.customer_id WHERE s.id=?', id);
    s.items = DB.q('SELECT i.*, COALESCE((SELECT SUM(qty) FROM return_items r WHERE r.sale_item_id=i.id),0) returned, COALESCE((SELECT SUM(amount) FROM return_items r WHERE r.sale_item_id=i.id),0) refunded FROM sale_items i WHERE sale_id=?', id);
    s.refunded = DB.val('SELECT COALESCE(SUM(amount),0) FROM returns WHERE sale_id=?', id);
    return s;
  },
  refund(sale_id, lines, method, reason) {
    Core.need('return');
    return DB.tx(() => {
      const s = Core.sale(sale_id); let amount = 0; const plan = [];
      for (const l of lines) {
        const i = s.items.find(x => x.id === l.sale_item_id);
        if (!Number.isInteger(l.qty) || l.qty < 0) fail('Enter whole numbers.');
        if (!l.qty) continue;
        if (l.qty > i.qty - i.returned) fail(`Only ${i.qty - i.returned} of ${i.name} can still be returned.`);
        const a = Math.round(i.net * (i.returned + l.qty) / i.qty) - i.refunded;
        amount += a; plan.push({ ...l, i, a });
      }
      if (!plan.length) fail('Enter how many are coming back.');
      if (method === 'credit') { if (!s.customer_id) fail('This sale has no customer account.'); if (Core.customer(s.customer_id).balance < amount) fail('The customer owes less than this refund. Refund in cash or mobile money.'); }
      if (method === 'card') { const left = (s.card || 0) - DB.val("SELECT COALESCE(SUM(amount),0) FROM returns WHERE sale_id=? AND method='card'", sale_id); if (amount > left) fail(left > 0 ? `Only ${money(left)} of this sale can go back to the card. Return fewer items, or refund another way.` : 'Nothing more can go back to the card. Refund another way.'); }
      const rid = DB.ins('returns', { ts: now(), sale_id, amount, method, reason, user_id: Core.user.id });
      for (const l of plan) {
        let want = l.qty, first = true;
        for (const b of DB.q('SELECT s.*, (SELECT COALESCE(SUM(qty),0) FROM return_items r WHERE r.sale_item_id=s.sale_item_id AND r.batch_id=s.batch_id) back FROM sale_batches s WHERE sale_item_id=? ORDER BY id DESC', l.i.id)) {
          const t = Math.min(want, b.qty - b.back); if (!t) continue; want -= t;
          DB.ins('return_items', { return_id: rid, sale_item_id: l.i.id, batch_id: b.batch_id, qty: t, cost: b.cost, amount: first ? l.a : 0 }); first = false;
          Core.move(l.i.product_id, b.batch_id, 'return', t, sale_id, reason);
          if (!l.restock) Core.move(l.i.product_id, b.batch_id, 'damage', -t, sale_id, 'Returned by customer, not resold');
        }
      }
      Core.log('Refund', `Sale ${sale_id}, ${money(amount)}, ${reason}`);
      return amount;
    });
  },

  // ---------- sales on hold, quick picks ----------
  held: () => JSON.parse(Core.get('held', '[]')),
  hold(lines) {
    Core.need('sell'); if (!lines.length) fail('The basket is empty.');
    const list = Core.held(); if (list.length >= 30) fail('30 sales are already on hold. Finish or delete some first.');
    const x = { id: Math.max(Date.now(), ...list.map(l => l.id + 1)), ts: now(), by: Core.user.name, lines };
    DB.tx(() => Core.set('held', JSON.stringify([...list, x]))); return x.id;
  },
  unhold(id, deleted) {
    Core.need('sell'); const list = Core.held(), x = list.find(l => l.id === id); if (!x) fail('That sale is no longer on hold.');
    DB.tx(() => { Core.set('held', JSON.stringify(list.filter(l => l.id !== id))); if (deleted) Core.log('Held sale deleted', `Held by ${x.by} at ${x.ts.slice(11, 16)}`); }); return x.lines;
  },
  // what sold most in the last 30 days, topped up with other stock so a new shop still has buttons
  quick(n) {
    const top = DB.q("SELECT product_id FROM movements WHERE type='sale' AND ts>=? GROUP BY product_id ORDER BY COUNT(*) DESC LIMIT ?", addDays(today(), -30), n).map(r => Core.product(r.product_id)).filter(p => p && p.active && p.sellable > 0);
    if (top.length < n) { // one pass over the ledger, so a long product list stays quick to tap through
      const have = new Set(top.map(p => p.id));
      for (const r of DB.q("SELECT id FROM products WHERE active=1 AND id IN (SELECT m.product_id FROM movements m JOIN batches b ON b.id=m.batch_id WHERE b.expiry>=? GROUP BY m.product_id HAVING SUM(m.qty)>0) ORDER BY name COLLATE NOCASE LIMIT ?", today(), n)) { if (top.length >= n) break; if (!have.has(r.id)) top.push(Core.product(r.id)); }
    }
    return top;
  },
  // notes a customer is likely to hand over for this amount
  tenders: t => t > 0 ? [...new Set([500, 1000, 2000, 5000, 10000, 20000].map(n => Math.ceil(t / n) * n))].filter(v => v > t).slice(0, 4) : [],

  // ---------- customers and suppliers ----------
  custSql: `SELECT c.*, COALESCE((SELECT SUM(credit) FROM sales s WHERE s.customer_id=c.id),0)-COALESCE((SELECT SUM(amount) FROM customer_payments p WHERE p.customer_id=c.id),0)
    -COALESCE((SELECT SUM(r.amount) FROM returns r JOIN sales s ON s.id=r.sale_id WHERE s.customer_id=c.id AND r.method='credit'),0) balance FROM customers c`,
  customers: () => DB.q(`${Core.custSql} WHERE c.active=1 ORDER BY c.name COLLATE NOCASE`),
  customer: id => DB.one(`${Core.custSql} WHERE c.id=?`, id),
  saveCustomer(id, o) {
    if (!o.name) fail('Enter a name.');
    if (!Core.can('*')) { if (id) Core.need('credit'); delete o.credit_limit; }
    return DB.tx(() => { if (id) DB.upd('customers', id, o); else id = DB.ins('customers', o); Core.log('Customer saved', o.name + (o.credit_limit != null ? `, limit ${money(o.credit_limit)}` : '')); return id; });
  },
  payCustomer(customer_id, amount, method) {
    Core.need('credit'); const c = Core.customer(customer_id);
    if (!(amount > 0)) fail('Enter an amount.');
    if (amount > c.balance) fail(`${c.name} owes only ${money(c.balance)}.`);
    DB.tx(() => { DB.ins('customer_payments', { ts: now(), customer_id, amount, method, user_id: Core.user.id }); Core.log('Debt payment', `${c.name}, ${money(amount)}`); });
  },
  supSql: 'SELECT s.*, COALESCE((SELECT SUM(amount) FROM supplier_ledger l WHERE l.supplier_id=s.id),0) balance FROM suppliers s',
  suppliers: () => DB.q(`${Core.supSql} WHERE s.active=1 ORDER BY s.name COLLATE NOCASE`),
  supplier: id => DB.one(`${Core.supSql} WHERE s.id=?`, id),
  saveSupplier(id, o) { Core.need('suppliers'); if (!o.name) fail('Enter a name.'); return DB.tx(() => { if (id) DB.upd('suppliers', id, o); else id = DB.ins('suppliers', o); Core.log('Supplier saved', o.name); return id; }); },
  paySupplier(supplier_id, amount, method, purchase_id = null) {
    Core.need('suppliers'); const s = Core.supplier(supplier_id);
    if (!(amount > 0)) fail('Enter an amount.');
    if (amount > s.balance) fail(`You owe ${s.name} only ${money(s.balance)}.`);
    DB.tx(() => { DB.ins('supplier_ledger', { ts: now(), supplier_id, purchase_id, type: 'payment', amount: -amount, method, user_id: Core.user.id }); Core.log('Supplier paid', `${s.name}, ${money(amount)}`); });
  },
  receive({ supplier_id, invoice, lines, paid = 0, method = 'cash' }) {
    Core.need('stock');
    if (!supplier_id) fail('Choose the supplier.');
    if (!lines.length) fail('Add at least one product.');
    return DB.tx(() => {
      const total = lines.reduce((a, l) => a + l.cost, 0);
      if (paid > total) fail('You are paying more than the invoice total.');
      const id = DB.ins('purchases', { ts: now(), supplier_id, invoice, total, user_id: Core.user.id });
      lines.forEach(l => { Core.addBatch(l, 'purchase', id); if (l.price) Core.setPrice(l.product_id, l.price, l.pack_price); });
      DB.ins('supplier_ledger', { ts: now(), supplier_id, purchase_id: id, type: 'purchase', amount: total, user_id: Core.user.id });
      if (paid) Core.paySupplier(supplier_id, paid, method, id);
      Core.log('Stock received', `Purchase ${id}, ${money(total)}`);
      return id;
    });
  },
  setPrice(id, price, pack_price) {
    const b = DB.one('SELECT * FROM products WHERE id=?', id);
    if (b.price === price && (b.pack_price ?? null) === (pack_price ?? null)) return;
    DB.upd('products', id, { price, pack_price: pack_price ?? null }); Core.log('Product changed', `${b.name}: price ${cedis(b.price)} to ${cedis(price)}`);
  },
  cancelPurchase(id) {
    Core.need('*');
    DB.tx(() => {
      const p = DB.one('SELECT * FROM purchases WHERE id=?', id); if (p.cancelled) fail('Already cancelled.');
      for (const b of DB.q('SELECT b.*, (SELECT SUM(qty) FROM movements WHERE batch_id=b.id) qty, (SELECT COUNT(*) FROM movements WHERE batch_id=b.id) n FROM batches b WHERE purchase_id=?', id)) {
        if (b.n > 1) fail('Some of this stock has already moved, so the purchase cannot be cancelled. Adjust the batches instead.');
        Core.move(b.product_id, b.id, 'cancel', -b.qty, id);
      }
      for (const l of DB.q('SELECT * FROM supplier_ledger WHERE purchase_id=?', id)) DB.ins('supplier_ledger', { ts: now(), supplier_id: l.supplier_id, purchase_id: id, type: l.type, amount: -l.amount, method: l.method, user_id: Core.user.id });
      DB.upd('purchases', id, { cancelled: 1 }); Core.log('Purchase cancelled', `No. ${id}, ${money(p.total)}`);
    });
  },

  // ---------- money ----------
  expense(o) { Core.need('*'); if (!(o.amount > 0)) fail('Enter an amount.'); DB.tx(() => { DB.ins('expenses', { ts: `${o.day || today()} ${now().slice(11)}`, category: o.category, amount: o.amount, method: o.method, note: o.note, user_id: Core.user.id }); Core.log('Expense', `${o.category}, ${money(o.amount)}`); }); },
  removeExpense(id) { Core.need('*'); DB.tx(() => { const e = DB.one('SELECT * FROM expenses WHERE id=?', id); DB.run('DELETE FROM expenses WHERE id=?', id); Core.log('Expense removed', `${e.category}, ${money(e.amount)}`); }); },
  R: (a, b) => [a + ' 00:00:00', b + ' 23:59:59'],
  summary(a, b) {
    const r = Core.R(a, b), v = (s) => DB.val(s, ...r) || 0;
    const o = DB.one('SELECT COUNT(*) n, COALESCE(SUM(total),0) sales, COALESCE(SUM(discount),0) discount, COALESCE(SUM(cash),0) cash, COALESCE(SUM(momo),0) momo, COALESCE(SUM(card),0) card, COALESCE(SUM(credit),0) credit FROM sales WHERE ts BETWEEN ? AND ?', ...r);
    o.refunds = v('SELECT SUM(amount) FROM returns WHERE ts BETWEEN ? AND ?');
    o.revenue = o.sales - o.refunds;
    o.cogs = Math.round(v('SELECT SUM(b.qty*b.cost) FROM sale_batches b JOIN sale_items i ON i.id=b.sale_item_id JOIN sales s ON s.id=i.sale_id WHERE s.ts BETWEEN ? AND ?')
      - v('SELECT SUM(i.qty*i.cost) FROM return_items i JOIN returns r ON r.id=i.return_id WHERE r.ts BETWEEN ? AND ?'));
    o.gross = o.revenue - o.cogs;
    o.losses = -Math.round(v("SELECT SUM(m.qty*b.cost) FROM movements m JOIN batches b ON b.id=m.batch_id WHERE m.type IN ('damage','expired','count') AND m.ts BETWEEN ? AND ?"));
    o.expenses = v('SELECT SUM(amount) FROM expenses WHERE ts BETWEEN ? AND ?');
    o.net = o.gross - o.losses - o.expenses;
    return o;
  },
  // money that should be in the drawer / wallet from one day's activity
  till(day, m) {
    const r = Core.R(day, day), v = s => DB.val(s, ...r) || 0, w = `method='${m}' AND ts BETWEEN ? AND ?`;
    const o = { sales: v(`SELECT SUM(${m}) FROM sales WHERE ts BETWEEN ? AND ?`), debts: v(`SELECT SUM(amount) FROM customer_payments WHERE ${w}`), refunds: v(`SELECT SUM(amount) FROM returns WHERE ${w}`), expenses: v(`SELECT SUM(amount) FROM expenses WHERE ${w}`), suppliers: -v(`SELECT SUM(amount) FROM supplier_ledger WHERE ${w}`) };
    o.net = o.sales + o.debts - o.refunds - o.expenses - o.suppliers; return o;
  },
  closeDay({ opening, cash, momo, card = 0, note }) {
    Core.need('*'); const d = today(), exp_cash = opening + Core.till(d, 'cash').net, exp_momo = Core.till(d, 'momo').net, exp_card = Core.till(d, 'card').net, cd = exp_card || card;
    DB.tx(() => { DB.run('DELETE FROM closings WHERE day=?', d); DB.ins('closings', { ts: now(), day: d, opening, exp_cash, exp_momo, cash, momo, note, user_id: Core.user.id, exp_card, card }); Core.log('Day closed', `Cash difference ${money(cash - exp_cash)}, mobile money difference ${money(momo - exp_momo)}${cd ? `, card difference ${money(card - exp_card)}` : ''}`); });
    return { cash: cash - exp_cash, momo: momo - exp_momo, ...(cd ? { card: card - exp_card } : {}) };
  },

  // ---------- reports: every report is {title, cols:[[heading,type]], rows, total} ----------
  shelf() { // stock value by time left before expiry
    const t = today(), e = [t, addDays(t, 31), addDays(t, 91), addDays(t, 181)];
    const o = [['Expired', 0, 0], ['30 days', 0, 0], ['90 days', 0, 0], ['6 months', 0, 0], ['Later', 0, 0]];
    for (const b of Core.liveBatches()) { let k = e.findIndex(x => b.expiry < x); if (k < 0) k = 4; o[k][1] += b.qty * b.cost; o[k][2]++; }
    return o.map(([name, value, n]) => ({ name, value: Math.round(value), n }));
  },
  liveBatches: () => DB.q("SELECT * FROM (SELECT b.*, p.name, p.strength, p.form, p.unit, p.price, (SELECT SUM(qty) FROM movements m WHERE m.batch_id=b.id) qty FROM batches b JOIN products p ON p.id=b.product_id) WHERE qty>0 ORDER BY expiry"),
  reorder() {
    const since = addDays(today(), -30) + ' 00:00:00';
    const sold = Object.fromEntries(DB.q("SELECT product_id, -SUM(qty) n FROM movements WHERE type IN ('sale','return') AND ts>=? GROUP BY product_id", since).map(r => [r.product_id, r.n]));
    return Core.products().map(p => { const s = sold[p.id] || 0; return { ...p, sold: s, order: Math.ceil(Math.max(0, Math.max(p.min_stock * 2, s) - p.sellable) / p.pack_size) }; }).filter(p => p.order > 0 && (p.sellable <= p.min_stock || p.sellable < p.sold / 2));
  },
  reports: {
    profit: { name: 'Profit and loss', owner: 1, range: 1, f(a, b) { const s = Core.summary(a, b); return { cols: [['', 't'], ['GHS', 'm']], rows: [['Sales', s.sales], ['Refunds', -s.refunds], ['Net sales', s.revenue], ['Cost of goods sold', -s.cogs], ['Gross profit', s.gross], ['Expired, damaged and missing stock', -s.losses], ['Expenses', -s.expenses], ['Net profit', s.net]], strong: [2, 4, 7] }; } },
    daily: { name: 'Sales by day', owner: 1, range: 1, f(a, b) { const rows = DB.q('SELECT substr(ts,1,10) d, COUNT(*) n, SUM(cash) c, SUM(momo) m, SUM(card) x, SUM(credit) k, SUM(total) t FROM sales WHERE ts BETWEEN ? AND ? GROUP BY d ORDER BY d', ...Core.R(a, b)), cd = rows.some(r => r.x); return { cols: [['Day', 'd'], ['Sales', 'i'], ['Cash', 'm'], ['MoMo', 'm'], ...(cd ? [['Card', 'm']] : []), ['Credit', 'm'], ['Total', 'm']], rows: rows.map(r => [r.d, r.n, r.c, r.m, ...(cd ? [r.x] : []), r.k, r.t]), sum: 1, chart: rows.map(r => [r.d, r.t]) }; } },
    monthly: { name: 'Month by month', owner: 1, f() { const ms = DB.q('SELECT DISTINCT substr(ts,1,7) m FROM sales UNION SELECT DISTINCT substr(ts,1,7) FROM expenses ORDER BY m DESC LIMIT 24').map(r => r.m); return { cols: [['Month', 't'], ['Net sales', 'm'], ['Gross profit', 'm'], ['Losses', 'm'], ['Expenses', 'm'], ['Net profit', 'm']], rows: ms.map(m => { const s = Core.summary(m + '-01', monthEnd(m)); return [m, s.revenue, s.gross, s.losses, s.expenses, s.net]; }), sum: 1 }; } },
    products: { name: 'Best sellers and margins', owner: 1, range: 1, f(a, b) {
      const r = Core.R(a, b), m = {};
      const add = (rows, k) => rows.forEach(x => { const o = m[x.id] = m[x.id] || { n: x.name, q: 0, r: 0, c: 0 }; o.q += k * x.q; o.r += k * x.r; o.c += k * x.c; });
      add(DB.q('SELECT i.product_id id, MAX(i.name) name, SUM(i.qty) q, SUM(i.net) r, SUM((SELECT SUM(qty*cost) FROM sale_batches b WHERE b.sale_item_id=i.id)) c FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE s.ts BETWEEN ? AND ? GROUP BY i.product_id', ...r), 1);
      add(DB.q('SELECT i.product_id id, MAX(i.name) name, SUM(x.qty) q, SUM(x.amount) r, SUM(x.qty*x.cost) c FROM return_items x JOIN returns t ON t.id=x.return_id JOIN sale_items i ON i.id=x.sale_item_id WHERE t.ts BETWEEN ? AND ? GROUP BY i.product_id', ...r), -1);
      return { cols: [['Product', 't'], ['Units', 'i'], ['Sales', 'm'], ['Profit', 'm'], ['Margin', 'p']], rows: Object.values(m).sort((x, y) => y.r - x.r).map(o => [o.n, o.q, o.r, Math.round(o.r - o.c), o.r ? Math.round((o.r - o.c) / o.r * 1000) / 10 : 0]), sum: 1, nosum: [4] }; } },
    staff: { name: 'Sales by staff', owner: 1, range: 1, f(a, b) { return { cols: [['Staff', 't'], ['Sales', 'i'], ['Discounts', 'm'], ['Total', 'm']], sum: 1, rows: DB.q('SELECT u.name, COUNT(*) n, SUM(discount) d, SUM(total) t FROM sales s JOIN users u ON u.id=s.user_id WHERE ts BETWEEN ? AND ? GROUP BY u.id ORDER BY t DESC', ...Core.R(a, b)).map(r => [r.name, r.n, r.d, r.t]) }; } },
    value: { name: 'Stock valuation', owner: 1, f() { const m = {}; Core.liveBatches().forEach(b => { const o = m[b.product_id] = m[b.product_id] || [Core.label(b), 0, 0, 0]; o[1] += b.qty; o[2] += b.qty * b.cost; o[3] += b.qty * b.price; }); return { cols: [['Product', 't'], ['Units', 'i'], ['At cost', 'm'], ['At selling price', 'm']], rows: Object.values(m).map(r => [r[0], r[1], Math.round(r[2]), r[3]]).sort((a, b) => b[2] - a[2]), sum: 1 }; } },
    expiry: { name: 'Expiry report', f() { const o = Core.can('*'); return { cols: [['Product', 't'], ['Batch', 't'], ['Expires', 'd'], ['Days left', 'i'], ['Units', 'i'], ...(o ? [['Value at cost', 'm']] : [])], rows: Core.liveBatches().filter(b => b.expiry < addDays(today(), 181)).map(b => [Core.label(b), b.batch_no, b.expiry, daysTo(b.expiry), b.qty, ...(o ? [Math.round(b.qty * b.cost)] : [])]), sum: o, nosum: [3] }; } },
    reorder: { name: 'Reorder list', f() { return { cols: [['Product', 't'], ['In stock', 'i'], ['Sold, 30 days', 'i'], ['Order', 'i'], ['Pack', 't']], rows: Core.reorder().map(p => [Core.label(p), p.sellable, p.sold, p.order, p.pack_size > 1 ? `${p.pack} of ${p.pack_size}` : p.unit]) }; } },
    slow: { name: 'Slow-moving stock', f() { const s = addDays(today(), -60) + ' 00:00:00'; const act = new Set(DB.q("SELECT DISTINCT product_id FROM movements WHERE type='sale' AND ts>=?", s).map(r => r.product_id)); return { cols: [['Product', 't'], ['Units', 'i'], ['Last sold', 'd']], rows: Core.products('p.active=1 AND p.created<?', s).filter(p => p.stock > 0 && !act.has(p.id)).map(p => [Core.label(p), p.stock, (DB.val("SELECT MAX(ts) FROM movements WHERE type='sale' AND product_id=?", p.id) || '').slice(0, 10)]), note: 'Products added over 60 days ago with stock and no sale in the last 60 days.' }; } },
    rx: { name: 'Prescription register', range: 1, f(a, b) { return { cols: [['Date', 't'], ['Medicine', 't'], ['Class', 't'], ['Units', 'i'], ['Patient', 't'], ['Prescriber', 't'], ['Batch', 't'], ['Dispensed by', 't']], rows: DB.q("SELECT s.ts, i.name, i.class, b.qty, s.patient, s.prescriber, x.batch_no, u.name staff FROM sale_items i JOIN sales s ON s.id=i.sale_id JOIN sale_batches b ON b.sale_item_id=i.id JOIN batches x ON x.id=b.batch_id JOIN users u ON u.id=s.user_id WHERE i.class IN ('POM','CD') AND s.ts BETWEEN ? AND ? ORDER BY s.ts", ...Core.R(a, b)).map(r => [r.ts.slice(0, 16), r.name, r.class, r.qty, r.patient, r.prescriber, r.batch_no, r.staff]) }; } },
    debts: { name: 'Customer debts', owner: 1, f() { return { cols: [['Customer', 't'], ['Phone', 't'], ['Owes', 'm']], sum: 1, rows: Core.customers().filter(c => c.balance).map(c => [c.name, c.phone || '', c.balance]) }; } },
    closings: { name: 'Day-end cash checks', owner: 1, range: 1, f(a, b) { const x = DB.q('SELECT * FROM closings WHERE day BETWEEN ? AND ? ORDER BY day', a, b), cd = x.some(r => r.exp_card || r.card); return { cols: [['Day', 'd'], ['Cash expected', 'm'], ['Cash counted', 'm'], ['Difference', 'm'], ['MoMo difference', 'm'], ...(cd ? [['Card difference', 'm']] : [])], rows: x.map(r => [r.day, r.exp_cash, r.cash, r.cash - r.exp_cash, r.momo - r.exp_momo, ...(cd ? [(r.card || 0) - (r.exp_card || 0)] : [])]) }; } }
  },

  // ---------- backup ----------
  dump() {
    const o = { app: 'PharmaCare', version: SCHEMA_VERSION, made: now(), shop: Core.get('shop'), tables: {} };
    for (const t of TABLES) { const all = []; let last = 0, r; while ((r = DB.q(`SELECT * FROM ${t} WHERE id>? ORDER BY id LIMIT 3000`, last)).length) { for (const x of r) all.push(x); last = r[r.length - 1].id; } o.tables[t] = all; }
    return JSON.stringify(o);
  },
  restore(text) {
    let o; try { o = JSON.parse(text); } catch (e) { fail('This is not a PharmaCare backup file.'); }
    if (o.app !== 'PharmaCare' || !o.tables || !Array.isArray(o.tables.users) || !o.tables.users.length) fail('This is not a PharmaCare backup file.');
    if (o.version > SCHEMA_VERSION) fail('This backup is from a newer version. Update the app first.');
    DB.tx(() => { for (const t of TABLES) { DB.run(`DELETE FROM ${t}`); for (const r of o.tables[t] || []) { if (!Object.keys(r).every(k => /^[a-z_]+$/.test(k))) fail('The backup file is damaged.'); DB.ins(t, r); } } });
  },
  importProducts(rows) { // rows from the CSV template or the filled-in drug list
    Core.need('*');
    return DB.tx(() => {
      let added = 0, blank = 0, have = 0;
      rows.forEach((r, i) => {
        try {
          const q = parseInt(r.quantity) || 0;
          if (r.name && !r.unit_price && !q) { blank++; return; }
          if (r.code && DB.val('SELECT COUNT(*) FROM products WHERE active=1 AND ref=? AND name=? COLLATE NOCASE', r.code, r.name)) { have++; return; }
          const ps = parseInt(r.units_per_pack) || 1, cls = (r.class || 'OTC').toUpperCase();
          if (!CLASSES[cls]) fail(`class must be one of ${Object.keys(CLASSES).join(', ')}.`);
          const id = Core.saveProduct(0, { name: r.name, generic: r.generic || '', strength: r.strength || '', form: r.form || '', category: r.category || '', class: cls, barcode: r.barcode || '', unit: r.unit || 'Tablet', pack: r.pack || 'Pack', pack_size: ps, price: toP(r.unit_price), pack_price: r.pack_price ? toP(r.pack_price) : null, min_stock: parseInt(r.reorder_level) || 0, ref: r.code || null });
          if (q) { const m = (r.expiry || '').match(/^(\d{4})-(\d\d?)/) || (r.expiry || '').match(/^(?:\d\d?\/)?(\d\d?)\/(\d{4})$/); if (!m) fail('expiry must look like 2027-06 or 06/2027.'); const [y, mo] = m[1].length === 4 ? [m[1], m[2]] : [m[2], m[1]]; if (+mo < 1 || +mo > 12) fail('expiry month must be 1 to 12.'); Core.addBatch({ product_id: id, qty: q, cost: Math.round(q * toP(r.unit_cost)), expiry: monthEnd(`${y}-${mo}`), batch_no: r.batch }, 'opening'); }
          added++;
        } catch (e) { fail(`Row ${i + 2} (${r.name || 'no name'}): ${e.message} Nothing was imported.`); }
      });
      Core.log('Products imported', String(added)); return { added, blank, have };
    });
  }
};

/* ---------- preloaded drug list: a reference to pick from, kept apart from the shop's own stock ---------- */
const FORM_UNIT = f => /tablet|lozenge/i.test(f) ? 'Tablet' : /capsule/i.test(f) ? 'Capsule' : /suppository|pessary/i.test(f) ? 'Piece' : /cream|ointment|gel|jelly/i.test(f) ? 'Tube' : /injection/i.test(f) ? 'Vial' : /sachet/i.test(f) ? 'Sachet' : /soap|inhal|patch|piece/i.test(f) ? 'Piece' : /roll|box|pack|pair|strip/i.test(f) ? f : 'Bottle';
const Drugs = {
  all: DRUG_DATA.rows.map(r => ({ ref: r[0], name: r[1], strength: r[2], category: DRUG_DATA.cats[r[3]], form: DRUG_DATA.forms[r[4]], class: r[5], gh: r[6], generic: r[7] === 0 ? r[1] : r[7] })),
  cats: DRUG_DATA.cats, forms: DRUG_DATA.forms,
  get: ref => Drugs.all.find(d => d.ref === ref),
  owned: () => Object.fromEntries(DB.q("SELECT ref, MIN(id) id FROM products WHERE active=1 AND ref<>'' GROUP BY ref").map(r => [r.ref, r.id])),
  search(q, { cat = '', gh = false } = {}) {
    const w = q.toLowerCase().split(/\s+/).filter(Boolean), first = w[0] || '', out = [];
    for (const d of Drugs.all) {
      if (gh && !d.gh || cat && d.category !== cat) continue;
      d.key = d.key || `${d.name} ${d.strength} ${d.form} ${d.generic} ${d.category}`.toLowerCase();
      if (w.every(x => d.key.includes(x))) out.push(d);
    }
    const s = d => (d.name.toLowerCase().startsWith(first) ? 0 : d.name.toLowerCase().includes(first) ? 2 : 4) + (d.gh ? 0 : 1), fr = d => d.form === 'Tablet' ? 0 : d.form === 'Capsule' ? 1 : 2, num = d => parseFloat(d.strength) || 0;
    return out.sort((a, b) => (w.length ? s(a) - s(b) : 0) || a.name.localeCompare(b.name) || fr(a) - fr(b) || a.form.localeCompare(b.form) || num(a) - num(b));
  },
  csv() {
    const x = v => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v, own = Drugs.owned();
    return '\ufeffcode,name,strength,form,generic,category,class,barcode,unit,pack,units_per_pack,unit_price,pack_price,unit_cost,reorder_level,quantity,batch,expiry\n' + Drugs.search('', { gh: true }).filter(d => !own[d.ref]).map(d => [d.ref, d.name, d.strength, d.form, d.generic, d.category, d.class, '', FORM_UNIT(d.form), /tablet|capsule/i.test(d.form) ? 'Strip' : 'Pack', '', '', '', '', '10', '', '', ''].map(x).join(',')).join('\n') + '\n';
  }
};
