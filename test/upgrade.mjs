// Records made by the version now live (the last commit's docs/) must open in the new build.
import { createRequire } from 'module'; import http from 'http'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), require = createRequire(root + '/lib/x.js'), { chromium } = require('playwright-core');
let D = process.argv[2]; const M = { js: 'application/javascript', css: 'text/css', html: 'text/html', wasm: 'application/wasm' };
http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html'; fs.readFile(D + u, (e, d) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': M[path.extname(u).slice(1)] || 'application/octet-stream', 'cache-control': 'no-store' }); r.end(d); }); }).listen(8127);
const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }), cx = await br.newContext({ serviceWorkers: 'block', viewport: { width: 393, height: 851 } }), p = await cx.newPage(), errs = [];
p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(8000);
const T = async t => { await p.locator('button:visible', { hasText: t }).last().click(); await p.waitForTimeout(150); }, F = (n, v) => p.locator(`[name="${n}"]`).last().fill(v);
await p.goto('http://localhost:8127/'); await p.waitForFunction(() => window.ready);
await F('shop', 'Adom Pharmacy'); await F('phone', '0240000000'); await F('address', 'Kumasi'); await F('name', 'Ama'); await F('pin', '1234'); await F('pin2', '1234'); await T('Create pharmacy'); await T('I have written it down'); await p.waitForSelector('nav');
const before = await p.evaluate(() => { Core.saveProduct(0, { name: 'Paracetamol', price: 50, pack_size: 1, unit: 'Tablet', pack: 'Pack', class: 'OTC', min_stock: 0 }); Core.opening({ product_id: 1, qty: 100, cost: 3000, expiry: addDays(today(), 400), batch_no: 'A' }); Core.sell({ lines: [{ product_id: 1, mode: 'unit', count: 4 }], cash: 200 }); Core.closeDay({ opening: 0, cash: 200, momo: 0 }); return [SCHEMA_VERSION, DB.val('SELECT SUM(total) FROM sales'), Core.product(1).stock]; });
await p.waitForTimeout(800); D = process.argv[3]; await p.reload(); await p.waitForFunction(() => window.ready);
for (const c of '1234') await p.click(`.pad button[data-v="${c}"]`); await T('Sign in'); await p.waitForSelector('nav');
const after = await p.evaluate(() => { const a = [SCHEMA_VERSION, DB.val('SELECT SUM(total) FROM sales'), Core.product(1).stock]; const id = Core.sell({ lines: [{ product_id: 1, mode: 'unit', count: 2 }], card: 100 }); return [a, Core.sale(id).card, Core.closeDay({ opening: 0, cash: 200, momo: 0, card: 100 }), Core.sale(1).total]; });
console.log('old', JSON.stringify(before), 'new', JSON.stringify(after), 'errors', errs); await br.close(); process.exit(0);
