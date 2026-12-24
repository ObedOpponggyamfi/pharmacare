import { createRequire } from 'module'; import http from 'http'; import fs from 'fs'; import path from 'path';
const require = createRequire(new URL('../lib/x.js', import.meta.url)); const { chromium } = require('playwright-core');
const ROOT = new URL('..', import.meta.url).pathname, W = ROOT + 'www', S = ROOT + 'lib/node_modules/sql.js/dist', M = { js: 'application/javascript', css: 'text/css', html: 'text/html', wasm: 'application/wasm' };
http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]), f = u.startsWith('/sql/') ? S + u.slice(4) : W + u; fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': M[path.extname(f).slice(1)] || 'application/octet-stream' }); r.end(d); }); }).listen(8125);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(process.env.CAM ? ['--use-file-for-fake-video-capture=' + process.env.CAM] : [])] });
const cx = await br.newContext({ viewport: { width: 393, height: 851 }, deviceScaleFactor: 1.5, timezoneId: 'Africa/Accra', locale: 'en-GB', hasTouch: true, permissions: ['camera'] }); const p = await cx.newPage();
const errs = []; p.on('pageerror', e => errs.push('PAGE ' + e.message)); p.on('console', m => m.type() === 'error' && !/404/.test(m.text()) && errs.push('CON ' + m.text()));
p.setDefaultTimeout(6000);
let html = fs.readFileSync(W + '/index.html', 'utf8').replace('<script src="drugs.js"></script>', '').replace('<script src="core.js">', '<script src="/sql/sql-asm.js"></script><script>' + fs.readFileSync(ROOT + 'test/mock.js', 'utf8') + '</script><script>window.Native=null</script><script src="core.js">');
// sql.js initialises asynchronously, so load the app scripts after it is ready
html = html.replace(/<script>window.Native=null[\s\S]*<\/body>/, `<script>initSqlJs().then(async S=>{window.Native=mkNative(new S.Database());for(const s of ['drugs.js','core.js','guide.js','files.js','online.js','app.js'])await new Promise(r=>{const e=document.createElement('script');e.src=s;e.onload=r;document.body.append(e)});window.ready=1})</script></body>`);
await p.route('**/test.html', r => r.fulfill({ contentType: 'text/html', body: html }));
await p.goto('http://localhost:8125/test.html'); await p.waitForFunction('window.ready');
let ok = 0, bad = 0; const eq = (n, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) ok++; else { bad++; console.log('FAIL', n, 'got', JSON.stringify(a), 'want', JSON.stringify(b)); } };
const ev = (f, a) => p.evaluate(f, a), shot = n => p.screenshot({ path: `${ROOT}test/${n}.png` });
const threw = f => p.evaluate(f => { try { eval(f); return 'no error'; } catch (e) { return e.message; } }, f);
const T = async t => { await p.locator('button:visible', { hasText: t }).last().click(); await p.waitForTimeout(120); }, F = (n, v) => p.locator(`[name="${n}"]`).last().fill(v), SEL = (n, v) => p.locator(`[name="${n}"]`).last().selectOption(v);
const pin = async s => { for (const c of s) await p.click(`.pad button[data-v="${c}"]`); await T('Sign in'); await p.waitForSelector('header', { timeout: 3000 }).catch(() => { }); await p.waitForTimeout(200); };

await F('shop', 'Adom Pharmacy'); await F('phone', '0240000000'); await F('address', 'Kumasi'); await F('name', 'Ama'); await F('pin', '1234'); await F('pin2', '1234'); await T('Create pharmacy'); await p.waitForSelector('.code'); await T('I have written it down'); await p.waitForSelector('nav');
await ev(() => { const add = (o, qty, cost) => { Core.saveProduct(0, { class: 'OTC', min_stock: 0, pack_size: 1, pack: 'Pack', unit: 'Tablet', ...o }); Core.opening({ product_id: DB.val('SELECT MAX(id) FROM products'), qty, cost, expiry: addDays(today(), 400), batch_no: 'A' }); };
  add({ name: 'Paracetamol', strength: '500mg', price: 50, pack_size: 10, pack: 'Strip', pack_price: 450, barcode: '5012345678900' }, 1000, 30000); add({ name: 'ORS Sachet', unit: 'Sachet', price: 200, barcode: '6001234567890' }, 100, 10000);
  add({ name: 'Vitamin C', strength: '1000mg', price: 1500, barcode: '6009876543210' }, 60, 40000); add({ name: 'Cough Syrup', strength: '100ml', unit: 'Bottle', price: 2500 }, 30, 45000);
  add({ name: 'Artemether/Lumefantrine', strength: '20/120mg', price: 1800 }, 50, 50000); add({ name: 'Ibuprofen', strength: '400mg', price: 60 }, 500, 10000); add({ name: 'Zinc', strength: '20mg', price: 40 }, 500, 8000);
  Core.saveCustomer(0, { name: 'Kofi', phone: '', credit_limit: 100000 }); });
// ---- card money ----
const c1 = await ev(() => Core.sell({ lines: [{ product_id: 4, mode: 'unit', count: 2 }], cash: 1000, momo: 1000, card: 3000, card_ref: '482913' }));
eq('split three ways', await ev(i => { const s = Core.sale(i); return [s.total, s.cash, s.momo, s.card, s.credit, s.change, s.card_ref]; }, c1), [5000, 1000, 1000, 3000, 0, 0, '482913']);
eq('card too much', await threw(`Core.sell({lines:[{product_id:2,mode:'unit',count:1}],card:300})`), 'The card amount is more than the total.');
eq('card plus momo too much', await threw(`Core.sell({lines:[{product_id:2,mode:'unit',count:1}],card:150,momo:100})`), 'Card and mobile money together are more than the total.');
eq('no card numbers', await threw(`Core.sell({lines:[{product_id:2,mode:'unit',count:1}],card:200,card_ref:'4111 1111 1111 1111'})`), 'Do not type the card number. Enter the approval code from the slip.');
eq('barcode in cash box', await threw(`Core.sell({lines:[{product_id:2,mode:'unit',count:1}],cash:501234567890000})`), 'The cash received looks wrong. Check the amount.');
eq('nothing saved by refusals', await ev(() => [DB.val('SELECT COUNT(*) FROM sales'), Core.product(2).stock]), [1, 100]);
eq('card refund cap', [await threw(`Core.refund(${c1},[{sale_item_id:1,qty:2}],'card','x')`), await ev(i => Core.refund(i, [{ sale_item_id: 1, qty: 1, restock: true }], 'card', 'wrong'), c1), await threw(`Core.refund(${c1},[{sale_item_id:1,qty:1}],'card','x')`)], ['Only GH₵30.00 of this sale can go back to the card. Return fewer items, or refund another way.', 2500, 'Only GH₵5.00 of this sale can go back to the card. Return fewer items, or refund another way.']);
eq('till by method', await ev(() => ['cash', 'momo', 'card'].map(m => Core.till(today(), m).net)), [1000, 1000, 500]);
eq('card pays a debt', await ev(() => { Core.sell({ lines: [{ product_id: 3, mode: 'unit', count: 2 }], customer_id: 1 }); Core.payCustomer(1, 2000, 'card'); return [Core.customer(1).balance, Core.till(today(), 'card').net]; }), [1000, 2500]);
eq('summary has card', await ev(() => { const s = Core.summary(today(), today()); return [s.cash, s.momo, s.card, s.credit]; }), [1000, 1000, 3000, 3000]);
eq('reports gain a card column', await ev(() => { const r = Core.reports.daily.f(today(), today()); return [r.cols.map(c => c[0]), r.rows[0].slice(1)]; }), [['Day', 'Sales', 'Cash', 'MoMo', 'Card', 'Credit', 'Total'], [2, 1000, 1000, 3000, 3000, 8000]]);
eq('close with card slip', await ev(() => Core.closeDay({ opening: 0, cash: 1000, momo: 1000, card: 2400 })), { cash: 0, momo: 0, card: -100 });
eq('closing report', await ev(() => { const r = Core.reports.closings.f(today(), today()); return [r.cols.at(-1)[0], r.rows[0].at(-1)]; }), ['Card difference', -100]);
eq('receipt text', await ev(i => Files.receiptText(Core.sale(i)).match(/Card.*$/gm).map(x => x.replace(/\s+/g, ' ')), c1), ['Card: 30.00', 'Card approval: 482913']);
// ---- quick cash and hold ----
eq('notes to hand over', await ev(() => [Core.tenders(1350), Core.tenders(5000), Core.tenders(0)]), [[1500, 2000, 5000, 10000], [6000, 10000, 20000], []]);
eq('quick picks: sellers first, then stock', await ev(() => Core.quick(4).map(p => p.name).map((n, i, a) => i < 2 ? a.slice(0, 2).sort()[i] : n)), ['Cough Syrup', 'Vitamin C', 'Artemether/Lumefantrine', 'Ibuprofen']);
await ev(() => App.tab('home')); await p.waitForTimeout(100); await shot('pos-home'); eq('home shows card', (await p.innerText('.takings')).includes('Card'), true);
await ev(() => App.go('closeday')); await shot('pos-close');
// ---- on a phone ----
await ev(() => App.tab('sell')); await shot('pos-phone-empty');
await p.locator('.tile', { hasText: 'ORS' }).click(); await p.locator('.tile', { hasText: 'Cough' }).click(); eq('tap tiles', await ev(() => App.cart.map(l => [l.product_id, l.count])), [[2, 1], [4, 1]]); await shot('pos-phone-basket');
await p.locator('#res [data-a=hold]').click(); eq('held', await ev(() => [App.cart.length, Core.held().length, Core.product(2).stock]), [0, 1, 100]);
await p.locator('.tile', { hasText: 'Zinc' }).click(); await p.click('header [data-a=held]'); await shot('pos-held'); await T('Resume'); eq('resume swaps baskets', await ev(() => [App.cart.map(l => l.product_id), Core.held().map(h => h.lines.map(l => l.product_id))]), [[2, 4], [[7]]]);
await p.click('header [data-a=held]'); await T('Delete'); await p.locator('.sheet:last-child button', { hasText: 'Delete' }).last().click(); await p.waitForTimeout(150); eq('delete held', await ev(() => Core.held().length), 0); await ev(() => App.closeAll());
await T('Take payment'); await shot('pos-pay'); await p.click('[data-a=exact][data-v="5000"]'); eq('quick note', await p.inputValue('[name=cash]'), '50.00'); eq('change shown', (await p.innerText('#due')).includes('GH₵23.00'), true);
await p.click('[data-a=exact][data-v=card]'); eq('all card', [await p.inputValue('[name=card]'), await p.inputValue('[name=cash]'), await p.inputValue('[name=momo]')], ['27.00', '', '']); await F('card_ref', '771204'); await shot('pos-paycard'); await T('Complete sale'); await p.waitForTimeout(250);
eq('card sale saved', await ev(() => { const s = Core.sale(DB.val('SELECT MAX(id) FROM sales')); return [s.total, s.card, s.card_ref, s.cash]; }), [2700, 2700, '771204', 0]); await shot('pos-done');
await T('Print'); await p.waitForTimeout(600); eq('phone prints a PDF', await ev(() => __out.print.length), 1); await ev(() => App.closeAll());
// ---- printer settings ----
await ev(() => App.go('settings')); await p.click('[data-a=printer]'); await SEL('paper', '58'); await p.locator('[name=auto]').check(); await shot('pos-printer'); await T('Print a test receipt'); await p.waitForTimeout(600); eq('test print keeps setting until saved', await ev(() => [__out.print.length, Core.get('paper', '80')]), [2, '80']); await T('Save'); eq('printer saved', await ev(() => [Core.get('paper'), Core.get('autoprint')]), ['58', '1']);
await ev(() => { App.tab('sell'); }); await p.locator('.tile', { hasText: 'ORS' }).click(); await T('Take payment'); await T('Complete sale'); eq('cash nothing entered is refused', (await p.innerText('.sheet .err')).includes('still unpaid'), true); await p.click('[data-a=exact][data-v=cash]'); await T('Complete sale'); await p.waitForTimeout(800); eq('prints after sale', await ev(() => __out.print.length), 3); await ev(() => App.closeAll());
const pdfs = await ev(() => __out.print); fs.mkdirSync(ROOT + 'test/out', { recursive: true }); fs.writeFileSync(ROOT + 'test/out/slip58.pdf', Buffer.from(pdfs.at(-1)[1], 'base64'));
// ---- old records: a 1.2.0 database has no card columns ----
eq('upgrade from 1.2', await ev(() => { const n = DB.val('SELECT SUM(total) FROM sales'), before = DB.val('SELECT COUNT(*) FROM sales');
  for (const [t, cols] of [['sales', ['card', 'card_ref']], ['closings', ['exp_card', 'card']]]) for (const c of cols) __db.run(`ALTER TABLE ${t} DROP COLUMN ${c}`);
  Core.init(); Core.init(); return [DB.val('SELECT SUM(total) FROM sales') === n, DB.val('SELECT COUNT(*) FROM sales') === before, DB.val('SELECT SUM(card) FROM sales'), Core.till(today(), 'card').sales]; }), [true, true, 0, 0]);
eq('old backup restores', await ev(() => { const o = JSON.parse(Core.dump()); o.version = 2; for (const s of o.tables.sales) { delete s.card; delete s.card_ref; } for (const s of o.tables.closings) { delete s.exp_card; delete s.card; } Core.restore(JSON.stringify(o)); return [DB.val('SELECT SUM(card) FROM sales'), DB.val('SELECT COUNT(*) FROM sales') > 0]; }), [0, true]);
console.log('passed', ok, 'failed', bad, 'errors', errs); await br.close(); process.exit(0);
