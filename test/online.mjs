import { createRequire } from 'module'; import http from 'http'; import fs from 'fs'; import path from 'path';
const require = createRequire(new URL('../lib/x.js', import.meta.url)); const { chromium } = require('playwright-core');
const ROOT = new URL('..', import.meta.url).pathname, W = ROOT + 'www', S = ROOT + 'lib/node_modules/sql.js/dist', M = { js: 'application/javascript', css: 'text/css', html: 'text/html', wasm: 'application/wasm' };
http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]), f = u.startsWith('/sql/') ? S + u.slice(4) : W + u; fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': M[path.extname(f).slice(1)] || 'application/octet-stream' }); r.end(d); }); }).listen(8128);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(process.env.CAM ? ['--use-file-for-fake-video-capture=' + process.env.CAM] : [])] });
const cx = await br.newContext({ viewport: { width: 393, height: 851 }, deviceScaleFactor: 1.5, timezoneId: 'Africa/Accra', locale: 'en-GB', hasTouch: true, permissions: ['camera'] }); const p = await cx.newPage();
const errs = []; p.on('pageerror', e => errs.push('PAGE ' + e.message)); p.on('console', m => m.type() === 'error' && !/404/.test(m.text()) && errs.push('CON ' + m.text()));
p.setDefaultTimeout(6000);
let html = fs.readFileSync(W + '/index.html', 'utf8').replace('<script src="drugs.js"></script>', '').replace('<script src="core.js">', '<script src="/sql/sql-asm.js"></script><script>' + fs.readFileSync(ROOT + 'test/mock.js', 'utf8') + '</script><script>window.Native=null</script><script src="core.js">');
// sql.js initialises asynchronously, so load the app scripts after it is ready
html = html.replace(/<script>window.Native=null[\s\S]*<\/body>/, `<script>initSqlJs().then(async S=>{window.Native=mkNative(new S.Database());for(const s of ['drugs.js','core.js','guide.js','files.js','online.js','app.js'])await new Promise(r=>{const e=document.createElement('script');e.src=s;e.onload=r;document.body.append(e)});window.ready=1})</script></body>`);
await p.route('**/test.html', r => r.fulfill({ contentType: 'text/html', body: html }));
await p.goto('http://localhost:8128/test.html'); await p.waitForFunction('window.ready');
let ok = 0, bad = 0; const eq = (n, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) ok++; else { bad++; console.log('FAIL', n, 'got', JSON.stringify(a), 'want', JSON.stringify(b)); } };
const ev = (f, a) => p.evaluate(f, a), shot = n => p.screenshot({ path: `${ROOT}test/${n}.png` });
const threw = f => p.evaluate(f => { try { eval(f); return 'no error'; } catch (e) { return e.message; } }, f);
const T = async t => { await p.locator('button:visible', { hasText: t }).last().click(); await p.waitForTimeout(120); }, F = (n, v) => p.locator(`[name="${n}"]`).last().fill(v), SEL = (n, v) => p.locator(`[name="${n}"]`).last().selectOption(v);
const pin = async s => { for (const c of s) await p.click(`.pad button[data-v="${c}"]`); await T('Sign in'); await p.waitForSelector('header', { timeout: 3000 }).catch(() => { }); await p.waitForTimeout(200); };

await F('shop', 'Adom Pharmacy'); await F('phone', '024 000 0000'); await F('address', 'Kumasi'); await F('name', 'Ama'); await F('pin', '1234'); await F('pin2', '1234'); await T('Create pharmacy'); await p.waitForSelector('.code'); await T('I have written it down'); await p.waitForSelector('nav');
await ev(async () => { const add = (o, qty) => { Core.saveProduct(0, { class: 'OTC', min_stock: 0, pack_size: 1, pack: 'Pack', unit: 'Tablet', ...o }); Core.opening({ product_id: DB.val('SELECT MAX(id) FROM products'), qty, cost: qty * 20, expiry: addDays(today(), 400), batch_no: 'B' + DB.val('SELECT MAX(id) FROM products') }); };
  add({ name: 'Paracetamol', strength: '500mg', price: 50, pack_size: 10, pack: 'Strip', pack_price: 450, maker: 'Kinapharma' }, 100); add({ name: 'ORS Sachet', unit: 'Sachet', price: 200 }, 20);            // 1, 2
  add({ name: 'Amoxicillin', strength: '500mg', class: 'POM', price: 100 }, 100); add({ name: 'Diazepam', strength: '5mg', class: 'CD', price: 100 }, 30); add({ name: 'Vitamin B Injection', price: 900 }, 10); // 3, 4, 5
  add({ name: 'Zinc <b>"20mg"</b>', price: 40 }, 50);                                                                                                                                                   // 6
  await Core.saveUser(0, { name: 'Esi', role: 'cashier', pin: '2222', active: true }); });
const base = "source:'WhatsApp',ref:'',name:'Kofi Mensah',phone:'0551234567',fulfil:'delivery',address:'House 4, Asokwa'";
const make = (o, lines) => ev(([o, l]) => Core.saveOrder(0, { source: 'WhatsApp', ref: '', name: 'Kofi Mensah', phone: '0551234567', fulfil: 'delivery', address: 'House 4', ...o, lines: l }), [o, lines]);
const line = (product_id, count = 1, mode = 'unit') => ({ product_id, mode, count });
eq('controlled refused', await threw(`Core.saveOrder(0,{${base},lines:[{product_id:4,mode:'unit',count:1}]})`), 'Diazepam 5mg is a controlled medicine. It cannot be sold online.');
eq('needs address', await threw(`Core.saveOrder(0,{${base},address:'',lines:[{product_id:2,mode:'unit',count:1}]})`), 'Enter the delivery address.');
eq('platform order needs number', await threw(`Core.saveOrder(0,{${base},source:'NEPP',lines:[{product_id:2,mode:'unit',count:1}]})`), 'Enter the order number shown on the national platform.');
const blocks = async (o, lines) => { const id = await make(o, lines); const r = await ev(i => Core.orderBlocks(Core.order(i)), id); await ev(i => Core.cancelOrder(i, 'test'), id); return r.map(x => x.slice(0, 40)); };
eq('injectable not by courier', await blocks({}, [line(5)]), ['Vitamin B Injection is an injectable, wh']);
eq('injectable fine for pickup', await blocks({ fulfil: 'pickup' }, [line(5)]), []);
eq('prescription by courier only via platform', await blocks({}, [line(3)]), ['Prescription medicines go by courier onl']);
eq('prescription by courier on platform', await blocks({ source: 'NEPP', ref: 'N1' }, [line(3)]), []);
eq('not enough, across lines', await blocks({}, [line(1, 9, 'pack'), line(1, 20)]), ['Not enough Paracetamol 500mg: 100 free, ']);
// ---- one delivery order from start to finish ----
const o1 = await make({ source: 'NEPP', ref: 'N2' }, [line(1, 2, 'pack'), line(3, 10)]);
eq('nothing set aside before the check', await ev(() => [Core.reserved(1), Core.reserved(3)]), [0, 0]);
eq('same platform number twice', await threw(`Core.saveOrder(0,{${base},source:'NEPP',ref:'N2',lines:[{product_id:2,mode:'unit',count:1}]})`), 'Order N2 from NEPP is already recorded.');
eq('cannot pay before check', (await threw(`Core.sell({lines:[],order_id:${o1},cash:9999})`)), 'The basket is empty.');
eq('cannot pay before check 2', (await threw(`Core.sell({lines:[{product_id:1,mode:'unit',count:1}],order_id:${o1},cash:9999})`)).slice(0, 33), 'This order cannot be paid now. Th');
eq('prescription details required', await threw(`Core.checkOrder(${o1},{delivery_ok:true})`), 'Enter the patient, prescriber and health facility.');
eq('courier confirmation required', await threw(`Core.checkOrder(${o1},{patient:'Kofi',prescriber:'Dr Owusu',facility:'KATH',rx_ok:true})`), 'Confirm that these items may go by courier.');
const cashier = f => ev(async f => { const own = Core.user; Core.user = DB.one("SELECT * FROM users WHERE name='Esi'"); try { eval(f); return 'ok'; } catch (e) { return e.message.slice(0, 30); } finally { Core.user = own; } }, f);
eq('assistant cannot pass an order', await cashier(`Core.checkOrder(${o1},{patient:'a',prescriber:'b',facility:'c',rx_ok:true,delivery_ok:true})`), 'Your role does not allow this.');
await ev(i => Core.checkOrder(i, { patient: 'Kofi Mensah', prescriber: 'Dr Owusu', facility: 'KATH', rx_ok: true, delivery_ok: true }), o1);
eq('set aside after check', await ev(() => [Core.reserved(1), Core.reserved(3), Core.product(1).stock]), [20, 10, 100]);
eq('walk-in cannot take reserved stock', await threw(`Core.sell({lines:[{product_id:1,mode:'unit',count:81}],cash:99999})`), '20 of Paracetamol 500mg set aside for online orders, 80 free to sell.');
eq('walk-in can take the rest', await ev(() => { Core.sell({ lines: [{ product_id: 1, mode: 'unit', count: 80 }], cash: 4000 }); return Core.product(1).stock; }), 20);
eq('send before pack', (await threw(`Core.sendOrder(${o1},'Speedy')`)).slice(0, 24), 'This order has moved on.');
eq('courier then money', await ev(i => { Core.packOrder(i); Core.sendOrder(i, 'Speedy'); return [Core.order(i).status, Core.product(1).stock]; }, o1), ['sent', 20]);
eq('cannot close unpaid', await threw(`Core.finishOrder(${o1},{received_by:'Kofi',counselled:true})`), 'Take payment first.');
const sid = await ev(i => Core.sell({ lines: Core.order(i).items, order_id: i, momo: 1900 }), o1);
eq('paid: stock leaves, nothing left aside', await ev(([i, s]) => [Core.order(i).sale_id === s, Core.sale(s).total, Core.sale(s).patient, Core.product(1).stock, Core.product(3).stock, Core.reserved(1)], [o1, sid]), [true, 1900, 'Kofi Mensah', 0, 90, 0]);
eq('cannot pay twice', (await threw(`Core.sell({lines:[{product_id:1,mode:'unit',count:1}],order_id:${o1},cash:9999})`)).slice(0, 30), 'This order cannot be paid now.');
eq('counselling required', await threw(`Core.finishOrder(${o1},{received_by:'Kofi'})`), 'The pharmacist must counsel the customer by phone before the order is closed.');
eq('assistant cannot sign counselling', await cashier(`Core.finishOrder(${o1},{received_by:'Kofi',counselled:true})`), 'Your role does not allow this.');
eq('paid order cannot just be cancelled', (await threw(`Core.cancelOrder(${o1},'x')`)).slice(0, 36), 'This order is paid. Return receipt 2');
await ev(i => Core.finishOrder(i, { received_by: 'Kofi Mensah', counselled: true, counsel_note: 'Finish the course' }), o1);
eq('completed', await ev(i => { const o = Core.order(i); return [o.status, o.received_by, !!o.counsel_ts, o.counsellor, o.checker, Core.waiting()]; }, o1), ['done', 'Kofi Mensah', true, 'Ama', 'Ama', 0]);
eq('record for the Council', await ev(() => { Core.set('rx_name', 'Ama Boateng'); Core.set('rx_reg', 'PA 1234'); const r = Core.reports.online.f(today(), today()); return [r.rows.map(x => [x[3], x[4], x[5], x[7], x[8], x[9]]), r.head]; }), [[['Paracetamol 500mg', 20, 'B1', 'Kinapharma', 'Ama', 'Ama'], ['Amoxicillin 500mg', 10, 'B3', null, 'Ama', 'Ama']], 'Designated pharmacist: Ama Boateng, registration PA 1234.']);
// a change sends it back to the pharmacist
eq('change needs a new check', await ev(() => { const id = Core.saveOrder(0, { source: 'Phone', name: 'Yaa', phone: '0201112222', fulfil: 'pickup', lines: [{ product_id: 2, mode: 'unit', count: 5 }] }); Core.checkOrder(id, {}); const a = Core.reserved(2); Core.saveOrder(id, { source: 'Phone', name: 'Yaa', phone: '0201112222', fulfil: 'pickup', lines: [{ product_id: 2, mode: 'unit', count: 8 }] }); const b = [Core.order(id).status, Core.reserved(2)]; Core.cancelOrder(id, 'left'); return [a, ...b]; }), [5, 'new', 0]);
// ---- the public page ----
eq('only what may be listed', await ev(() => Core.onlineItems().map(p => p.name)), ['ORS Sachet', 'Zinc <b>"20mg"</b>']);
await ev(() => { Core.opening({ product_id: 1, qty: 100, cost: 2000, expiry: addDays(today(), 400), batch_no: 'C' }); });
eq('restocked item returns', await ev(() => Core.onlineItems().map(p => p.id).sort()), [1, 2, 6]);
eq('whatsapp numbers', await ev(() => ['024 000 0000', '+233 24 000 0000', '12', '0240000'].map(Core.waNumber)), ['233240000000', '233240000000', '', '']);
const openPage = async html => { const q = await cx.newPage(); q.on('pageerror', e => errs.push('ORDERPAGE ' + e.message)); await q.setContent(html); return q; };
let q = await openPage(await ev(() => orderPage()));
eq('preview cannot send', [await q.locator('.pre').count(), await q.getAttribute('#send', 'href')], [1, null]);
await q.locator('button[aria-label^="Add ORS"]').click(); eq('preview still cannot send with items', await q.getAttribute('#send', 'href'), null); await q.close();
eq('registration alone is not enough', await ev(() => { Core.set('epharm_no', 'EPH-77'); Core.set('wa', '0240000000'); return Core.pageLive(); }), false);
await ev(() => Core.set('epharm_ok', '1'));
q = await openPage(await ev(() => orderPage()));
eq('live page', [await q.locator('.pre').count(), (await q.innerText('header')).includes('EPH-77')], [0, true]);
eq('names are shown as text, not markup', [await q.locator('section h2', { hasText: 'Zinc' }).innerText(), await q.locator('section h2 b').count()], ['Zinc <b>"20mg"</b>', 0]);
eq('no prescription or controlled items in the file', await q.evaluate(() => /Amoxicillin|Diazepam|Injection/.test(document.documentElement.innerHTML)), false);
await q.locator('button[aria-label^="Add ORS"]').click(); await q.locator('button[aria-label^="Add ORS"]').click(); await q.locator('button[aria-label="Add Paracetamol 500mg, Strip of 10"]').click(); await q.locator('input[value=D]').check();
const href = await q.getAttribute('#send', 'href'), msg = decodeURIComponent(href.split('?text=')[1]);
eq('message', [href.split('?')[0], msg], ['https://wa.me/233240000000', 'Order for Adom Pharmacy\n2 x ORS Sachet (Sachet) GH₵4.00\n1 x Paracetamol 500mg (Strip of 10) GH₵4.50\nTotal GH₵8.50\nDelivery\nCode: PC1;D;2u2;1p1']);
await q.screenshot({ path: ROOT + 'test/on-page.png' }); await q.close();
eq('paste back', await ev(m => Core.parseOrder(m), msg), { fulfil: 'delivery', lines: [{ product_id: 2, mode: 'unit', count: 2 }, { product_id: 1, mode: 'pack', count: 1 }], skipped: 0 });
eq('edited message cannot add a prescription item', await ev(() => Core.parseOrder('PC1;P;3u5;4u1;999u1;2u1')), { fulfil: 'pickup', lines: [{ product_id: 2, mode: 'unit', count: 1 }], skipped: 3 });
// ---- through the screens ----
await ev(() => { App.closeAll(); App.tab('more'); }); await T('Online orders'); await shot('on-empty'); await T('New order');
await p.fill('[name=paste]', msg); await p.waitForTimeout(150); eq('form filled from message', await ev(() => [App.sheet.lines.length, $('[name=fulfil]', App.sheet.el).value, $('[name=source]', App.sheet.el).value]), [2, 'delivery', 'WhatsApp']);
await F('name', 'Kofi Mensah'); await F('phone', '0551234567'); await F('address', 'House 4, Asokwa, Kumasi'); await p.fill('[data-i=orderq]', 'zinc'); await p.locator('#ores button').first().click(); await p.locator('#olines [data-v="2|1"]').click(); await shot('on-new');
await T('Save order'); await p.waitForTimeout(150); eq('saved and opened', await ev(() => { const o = Core.order(App.cur.p); return [App.cur.v, o.status, o.total, o.items.map(i => [i.product_id, i.count])]; }), ['order', 'new', 930, [[2, 2], [1, 1], [6, 2]]]); await shot('on-order');
await T('Pharmacist check'); await p.locator('[name=delivery_ok]').check(); await T('Pass this order'); await T('Mark packed'); await T('Hand to courier'); await F('courier', 'Speedy Couriers'); await T('Handed over'); await p.waitForTimeout(150);
await T('Print label'); await p.waitForTimeout(600); eq('label printed', await ev(() => __out.print.length), 1);
fs.mkdirSync(ROOT + 'test/out', { recursive: true }); fs.writeFileSync(ROOT + 'test/out/label.pdf', Buffer.from(await ev(() => __out.print[0][1]), 'base64'));
await ev(() => { App.cart = [{ product_id: 2, mode: 'unit', count: 3 }]; App.saveCart(); });
await T('Take payment'); await p.click('[data-a=exact][data-v=momo]'); await shot('on-pay'); await T('Complete sale'); await p.waitForTimeout(250); await T('Back to the order'); await p.waitForTimeout(150);
eq('till basket left alone', await ev(() => App.cart.map(l => l.count)), [3]);
await T('Mark delivered'); await p.locator('[name=counselled]').check(); await T('Close the order'); await p.waitForTimeout(150); eq('closed on screen', await ev(() => Core.order(App.cur.p).status), 'done'); await shot('on-done');
await ev(() => { App.tab('home'); }); await ev(() => App.go('orderpage')); await shot('on-pagescreen'); await p.locator('[data-a=oShow]').first().click(); await p.waitForTimeout(100); eq('hide an item', await ev(() => [Core.onlineItems().filter(p => p.hidden).length, orderPage().includes('ORS Sachet')]), [1, false]);
await T('Save order page'); await p.waitForTimeout(100); eq('page file', await ev(() => __out.files.at(-1)[0]), 'order.html');
await T('Online selling details'); await F('wa', '12'); await T('Save'); eq('bad number', await p.innerText('.sheet .err'), 'Enter the WhatsApp number in full, such as 024 000 0000.'); await ev(() => App.closeAll());
await ev(() => { App.tab('reports'); }); await T('Online orders record'); await shot('on-report'); await ev(async () => { await A.repPdf(); }); eq('record as PDF', await ev(() => __out.files.at(-1)[0].startsWith('Online orders record')), true);
// backup carries orders; an older backup without them still restores
eq('backup keeps orders', await ev(() => { const a = Core.dump(), n = DB.val('SELECT COUNT(*) FROM online_orders'); Core.restore(a); return [DB.val('SELECT COUNT(*) FROM online_orders') === n, n > 0]; }), [true, true]);
eq('older backup restores', await ev(() => { const o = JSON.parse(Core.dump()); o.version = 3; delete o.tables.online_orders; for (const p of o.tables.products) delete p.maker; Core.restore(JSON.stringify(o)); return DB.val('SELECT COUNT(*) FROM online_orders'); }), 0);
console.log('passed', ok, 'failed', bad, 'errors', errs); await br.close(); process.exit(0);
