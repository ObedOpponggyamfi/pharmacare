// Drives the built browser version (docs/) the way GitHub Pages serves it: from a sub-folder.
import { createRequire } from 'module'; import http from 'http'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), require = createRequire(root + '/lib/x.js'), { chromium } = require('playwright-core');
const D = root + '/docs', M = { js: 'application/javascript', css: 'text/css', html: 'text/html', wasm: 'application/wasm', webmanifest: 'application/manifest+json', png: 'image/png' };
const srv = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); if (!u.startsWith('/pharmacare/')) { r.writeHead(404); return r.end(); } u = u.slice(11); if (u === '/') u = '/index.html';
  fs.readFile(D + u, (e, d) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': M[path.extname(u).slice(1)] || 'application/octet-stream', 'cache-control': 'max-age=600' }); r.end(d); }); }).listen(8124);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(process.env.CAM ? ['--use-file-for-fake-video-capture=' + process.env.CAM] : [])] });
const phone = { viewport: { width: 393, height: 851 }, deviceScaleFactor: 1.5, timezoneId: 'Africa/Accra', locale: 'en-GB', hasTouch: true, isMobile: true, permissions: ['camera'], acceptDownloads: true };
const URL0 = 'http://localhost:8124/pharmacare/'; let ok = 0, bad = 0; const errs = [];
const eq = (n, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) ok++; else { bad++; console.log('FAIL', n, 'got', JSON.stringify(a), 'want', JSON.stringify(b)); } };
const watch = p => { p.on('pageerror', e => errs.push('PAGE ' + e.message)); p.on('console', m => m.type() === 'error' && errs.push('CON ' + m.text())); p.setDefaultTimeout(8000); };
let cx = await br.newContext(phone), p = await cx.newPage(); watch(p);
const T = async t => { await p.locator('button:visible', { hasText: t }).last().click(); await p.waitForTimeout(150); }, F = (n, v) => p.locator(`[name="${n}"]`).last().fill(v), ev = (f, a) => p.evaluate(f, a);
const load = async () => { await p.waitForFunction(() => window.ready); };
const signIn = async () => { for (const c of '1234') await p.click(`.pad button[data-v="${c}"]`); await T('Sign in'); await p.waitForSelector('nav'); };
const reload = async () => { await p.waitForTimeout(300); await p.reload(); await load(); await signIn(); };
await p.goto(URL0); await load();
await F('shop', 'Adom Pharmacy'); await F('phone', '0240000000'); await F('address', 'Kumasi'); await F('name', 'Ama'); await F('pin', '1234'); await F('pin2', '1234'); await T('Create pharmacy'); await T('I have written it down'); await p.waitForSelector('nav');
await ev(() => { Core.saveProduct(0, { name: 'Paracetamol', strength: '500mg', form: 'Tablet', price: 50, pack_size: 10, pack_price: 450, barcode: '5012345678900', unit: 'Tablet', pack: 'Strip', class: 'OTC', min_stock: 0 }); Core.opening({ product_id: 1, qty: 100, cost: 3000, expiry: addDays(today(), 400), batch_no: 'A' }); });
await reload(); eq('stock survives reload', await ev(() => Core.product(1).stock), 100);
await ev(() => Core.sell({ lines: [{ product_id: 1, mode: 'pack', count: 2 }], cash: 900 }));
await reload(); eq('sale survives reload', await ev(() => [Core.product(1).stock, DB.val('SELECT SUM(total) FROM sales')]), [80, 900]);
eq('failed sale leaves nothing', await ev(() => { try { Core.sell({ lines: [{ product_id: 1, mode: 'unit', count: 999 }], cash: 1 }); } catch (e) { } return DB.val('SELECT COUNT(*) FROM sales'); }), 1);
await p.waitForTimeout(1200); await reload(); eq('daily copy kept across reload', await ev(() => JSON.parse(Native.backupList()).length), 1);
// a second tab must not get its own copy of the records
const p2 = await cx.newPage(); watch(p2); await p2.goto(URL0); await p2.waitForSelector('text=PharmaCare is already open'); ok++; await p2.close();
// offline
await ev(() => navigator.serviceWorker.ready.then(() => 1)); await p.waitForTimeout(800); await cx.setOffline(true); await reload(); eq('opens offline', await ev(() => Core.product(1).stock), 80);
await p.screenshot({ path: root + '/test/web-home.png' });
// PDF, Excel and receipt are built offline under the page's security policy, then downloaded (no share sheet in this browser)
const dl = async f => { const [d] = await Promise.all([p.waitForEvent('download'), ev(f)]); return [d.suggestedFilename(), fs.statSync(await d.path()).size > 500]; };
eq('receipt pdf', await dl(() => { A.rShare('1'); }), ['Receipt 1.pdf', true]);
await ev(() => { App.tab('reports'); App.go('report', 'profit'); });
eq('report pdf', (await dl(() => { A.repPdf(); }))[1], true); eq('report xlsx', (await dl(() => { A.repXls(); }))[1], true);
eq('drug list csv', (await dl(() => { A.drugCsv(); }))[1], true);
// backup out, then restore it into a new browser
await ev(() => App.tab('home')); await ev(() => App.go('backup'));
eq('backup wording', (await p.innerText('main')).includes('only in this browser'), true);
const [bk] = await Promise.all([p.waitForEvent('download'), T('Save a backup')]); const bkf = '/tmp/pc-backup.json'; await bk.saveAs(bkf); eq('backup file', JSON.parse(fs.readFileSync(bkf)).app, 'PharmaCare');
// back button
await ev(() => App.tab('home')); await ev(() => App.go('backup')); await p.click('header h1'); await p.goBack(); await p.waitForTimeout(300); eq('back returns home', await ev(() => App.cur.v), 'home');
// scanner
await cx.setOffline(false);
if (process.env.CAM) { await ev(() => { App.tab('sell'); App.cart = []; }); await p.click('[data-a=scanSell]'); await p.waitForFunction(() => App.cart.length > 0, null, { timeout: 20000 }); ok++; await ev(() => App.closeAll()); }
await p.close(); await cx.close();
cx = await br.newContext(phone); p = await cx.newPage(); watch(p); await p.goto(URL0); await load();
eq('new browser is empty', await ev(() => DB.val('SELECT COUNT(*) FROM users')), 0);
await ev(t => A.doRestore(t), fs.readFileSync(bkf, 'utf8')); await T('Restore'); await p.waitForTimeout(500);
eq('restored', await ev(() => [Core.product(1).stock, Core.get('shop')]), [80, 'Adom Pharmacy']);
await p.waitForTimeout(300); await p.reload(); await load(); await signIn(); eq('restore persisted', await ev(() => Core.product(1).stock), 80);
// on a computer screen
await cx.close(); cx = await br.newContext({ viewport: { width: 1280, height: 800 } }); p = await cx.newPage(); watch(p); await p.goto(URL0); await load();
await p.screenshot({ path: root + '/test/web-desktop.png' });
console.log('passed', ok, 'failed', bad, 'errors', errs); await br.close(); srv.close(); process.exit(bad || errs.length ? 1 : 0);
