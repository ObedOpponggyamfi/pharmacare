'use strict';
/* PDF, Excel and receipt output */
const load = src => load[src] = load[src] || new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not load ' + src)); document.head.append(s); });
const b64 = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
const b64text = t => b64(new TextEncoder().encode(t));
const niceDate = s => s ? new Date(s.slice(0, 10) + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const cell = (v, t) => v == null ? '' : t === 'm' ? cedis(v) : t === 'i' ? Number(v).toLocaleString('en-GB') : t === 'p' ? v + '%' : t === 'd' ? niceDate(v) : String(v);
const sums = r => r.sum && r.rows.length ? r.cols.map(([, t], i) => i === 0 ? 'Total' : 'mi'.includes(t) && !(r.nosum || []).includes(i) ? r.rows.reduce((a, x) => a + (x[i] || 0), 0) : null) : null;

const Files = {
  async doc(opt) {
    await load('vendor/jspdf.js'); await load('vendor/autotable.js');
    const d = new jspdf.jsPDF(opt);
    for (const [w, n] of [[400, 'normal'], [700, 'bold']]) {
      Files['f' + w] = Files['f' + w] || b64(await (await fetch(`vendor/pdf-${w}.ttf`)).arrayBuffer());
      d.addFileToVFS(`p${w}.ttf`, Files['f' + w]); d.addFont(`p${w}.ttf`, "Body", n);
    }
    d.setFont("Body", 'normal'); return d;
  },
  async report(r, title, sub) {
    const d = await Files.doc({ orientation: r.cols.length > 6 ? 'landscape' : 'portrait', compress: true }), W = d.internal.pageSize.getWidth();
    d.setFont("Body", 'bold').setFontSize(16).setTextColor(15, 33, 71).text(Core.get('shop'), 14, 18);
    d.setFontSize(13).text(title, 14, 26); d.setFont("Body", 'normal').setFontSize(10).setTextColor(90).text(`${sub ? sub + '. ' : ''}${r.cols.some(c => c[1] === 'm') ? 'Amounts in GH₵. ' : ''}Printed ${niceDate(today())}.`, 14, 32);
    if (r.head) d.text(r.head, 14, 37);
    const t = sums(r), num = i => 'mip'.includes(r.cols[i][1]);
    d.autoTable({
      startY: r.head ? 42 : 37, head: [r.cols.map(c => c[0])], body: r.rows.map(x => x.map((v, i) => cell(v, r.cols[i][1]))), foot: t ? [t.map((v, i) => i ? cell(v, r.cols[i][1]) : v)] : [], showFoot: 'lastPage',
      theme: 'plain', styles: { font: "Body", fontSize: 9, cellPadding: 1.8, lineColor: [228, 221, 205], lineWidth: { bottom: .2 } }, headStyles: { fillColor: [15, 33, 71], textColor: 255, fontStyle: 'bold' }, footStyles: { fontStyle: 'bold' },
      didParseCell: c => { if (num(c.column.index)) c.cell.styles.halign = 'right'; if (c.section === 'body' && (r.strong || []).includes(c.row.index)) c.cell.styles.fontStyle = 'bold'; }
    });
    const n = d.getNumberOfPages(); for (let i = 1; i <= n; i++) d.setPage(i).setFontSize(9).text(`Page ${i} of ${n}`, W - 14, d.internal.pageSize.getHeight() - 8, { align: 'right' });
    return b64(d.output('arraybuffer'));
  },
  receiptLines(s) {
    const L = [];
    s.items.forEach(i => L.push([`${i.name}`, ''], [`  ${i.count} ${i.unit} x ${cedis(i.price)}`, cedis(i.total)]));
    return L;
  },
  receiptTail(s) {
    const t = []; if (s.discount) t.push(['Subtotal', cedis(s.subtotal)], ['Discount', '-' + cedis(s.discount)]);
    t.push(['TOTAL GH₵', cedis(s.total)]); if (s.tendered) t.push(['Cash', cedis(s.tendered)]); if (s.momo) t.push(['Mobile money', cedis(s.momo)]);
    if (s.card) t.push(['Card', cedis(s.card)]); if (s.card && s.card_ref) t.push(['Card approval', s.card_ref]);
    if (s.change) t.push(['Change', cedis(s.change)]); if (s.credit) t.push(['On credit', cedis(s.credit)]); if (s.refunded) t.push(['Refunded since', cedis(s.refunded)]); return t;
  },
  receiptText(s) {
    return [Core.get('shop'), Core.get('address'), Core.get('phone'), '', `Receipt ${s.id}, ${niceDate(s.ts)} ${s.ts.slice(11, 16)}`, `Served by ${s.staff}`, '', ...s.items.map(i => `${i.name}: ${i.count} ${i.unit} x ${cedis(i.price)} = ${cedis(i.total)}`), '', ...Files.receiptTail(s).map(x => x.join(': ')), '', Core.get('footer')].filter((x, i, a) => x || a[i - 1]).join('\n');
  },
  async roll(W, draw) { // 80 or 58 mm roll, as long as it needs to be
    const M = W < 70 ? 3 : 5, k = W < 70 ? .88 : 1, inner = W - 2 * M, m = await Files.doc({ unit: 'mm', format: [W, W] }); m.setFontSize(9 * k);
    const wrap = (t, w = inner) => t ? m.splitTextToSize(t, w) : [], ops = []; let y = 8;
    const mid = (t, z, b) => { z *= k; m.setFont("Body", b ? 'bold' : 'normal').setFontSize(z); wrap(t).forEach(x => { ops.push([x, W / 2, y, z, b, 'center']); y += z * .45; }); };
    const pair = (a, b, bold, z = 9) => { z *= k; m.setFont("Body", bold ? 'bold' : 'normal').setFontSize(z); const w = wrap(a, b ? inner - 22 * k : inner); if (b) ops.push([b, W - M, y, z, bold, 'right']); (w.length ? w : ['']).forEach(x => { ops.push([x, M, y, z, bold]); y += z * .47; }); };
    const rule = () => { ops.push([null, y - 2]); y += 3; }, gap = n => { y += n; };
    draw({ mid, pair, rule, gap });
    const d = await Files.doc({ unit: 'mm', format: [W, Math.max(W + 1, y + 6)] });
    ops.forEach(o => { if (o[0] === null) d.setDrawColor(150).line(M, o[1], W - M, o[1]); else d.setFont("Body", o[4] ? 'bold' : 'normal').setFontSize(o[3]).text(o[0], o[1], o[2], { align: o[5] || 'left' }); });
    return b64(d.output('arraybuffer'));
  },
  receipt: (s, W = +Core.get('paper', '80')) => Files.roll(W, ({ mid, pair, rule, gap }) => {
    mid(Core.get('shop'), 13, 1); mid(Core.get('address'), 9); mid(Core.get('phone'), 9); gap(2);
    pair(`Receipt ${s.id}`, `${niceDate(s.ts)} ${s.ts.slice(11, 16)}`); pair(`Served by ${s.staff || ''}`, ''); if (s.customer) pair(`Customer: ${s.customer}`, ''); gap(1); rule();
    Files.receiptLines(s).forEach(l => pair(...l)); rule();
    Files.receiptTail(s).forEach(l => pair(l[0], l[1], /^TOTAL/.test(l[0]), /^TOTAL/.test(l[0]) ? 12 : 9)); gap(3); mid(Core.get('footer'), 9);
  }),
  // the label that goes on a parcel: who sent it, how to reach them, who it is for
  labelParts(o) {
    return { from: [Core.get('address'), Core.get('phone'), Core.get('email')].filter(Boolean), to: [o.name, o.phone, o.fulfil === 'delivery' ? o.address : 'Pickup at the pharmacy'], items: o.items.filter(i => i.p).map(i => `${i.count} x ${Core.label(i.p)} (${i.mode === 'pack' ? i.p.pack : i.p.unit})`), no: `Order ${o.id}${o.ref ? `, ${o.source} ${o.ref}` : ''}`, end: ['Our pharmacist will phone you about your medicines.', 'Read the leaflet before you use them.'] };
  },
  label: (o, W = +Core.get('paper', '80')) => Files.roll(W, ({ mid, pair, rule, gap }) => {
    const x = Files.labelParts(o); mid(Core.get('shop'), 13, 1); x.from.forEach(t => mid(t, 9)); gap(2); rule(); pair(x.no, ''); x.to.forEach((t, i) => pair(t, '', !i, i ? 10 : 12)); gap(1); rule(); x.items.forEach(t => pair(t, '')); gap(2); x.end.forEach(t => mid(t, 8));
  }),
  labelSlip(o) {
    const x = Files.labelParts(o), mid = (t, c = '') => `<div class="c ${c}">${h(t)}</div>`;
    return mid(Core.get('shop'), 'shop') + x.from.map(t => mid(t)).join('') + `<hr><div>${h(x.no)}</div>` + x.to.map((t, i) => `<div class="${i ? '' : 'tot'}">${h(t)}</div>`).join('') + '<hr>' + x.items.map(t => `<div>${h(t)}</div>`).join('') + x.end.map(t => mid(t, 'end')).join('');
  },
  // The same receipt as a web page, for a computer's receipt printer.
  slip(s) {
    const row = (a, b, c = '') => `<div class="r ${c}"><span>${h(a)}</span><span>${h(b)}</span></div>`, mid = (t, c = '') => t ? `<div class="c ${c}">${h(t)}</div>` : '';
    return mid(Core.get('shop'), 'shop') + mid(Core.get('address')) + mid(Core.get('phone')) + row(`Receipt ${s.id}`, `${niceDate(s.ts)} ${s.ts.slice(11, 16)}`) + `<div>Served by ${h(s.staff || '')}</div>${s.customer ? `<div>Customer: ${h(s.customer)}</div>` : ''}<hr>` +
      s.items.map(i => `<div>${h(i.name)}</div>${row(`${i.count} ${i.unit} x ${cedis(i.price)}`, cedis(i.total), 'in')}`).join('') + '<hr>' + Files.receiptTail(s).map(([a, b]) => row(a, b, /^TOTAL/.test(a) ? 'tot' : '')).join('') + mid(Core.get('footer'), 'end');
  },
  printSlip(html, W) {
    $('#slip')?.remove(); const e = document.createElement('div'); e.id = 'slip'; e.className = W < 70 ? 'w58' : 'w80'; e.innerHTML = html; document.body.append(e);
    const st = $('#slipsize') || document.head.appendChild(Object.assign(document.createElement('style'), { id: 'slipsize' }));
    st.textContent = `@page{size:${W}mm ${Math.max(W + 1, Math.ceil(e.offsetHeight * 25.4 / 96) + 8)}mm;margin:0}`; // paper only as long as the receipt
    document.body.classList.add('printing'); addEventListener('afterprint', () => document.body.classList.remove('printing'), { once: true }); window.print();
  },

  // ---- minimal .xlsx (stored zip) ----
  zip(files) {
    const T = Files.crcT = Files.crcT || Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
    const out = [], cen = []; let off = 0, e = new TextEncoder();
    const rec = (sig, f) => { const a = new Uint8Array(f.reduce((s, x) => s + x[1], 0) + 4), v = new DataView(a.buffer); v.setUint32(0, sig, true); let p = 4; for (const [val, n] of f) { n === 2 ? v.setUint16(p, val, true) : v.setUint32(p, val, true); p += n; } return a; };
    for (const [name, text] of files) {
      const n = e.encode(name), d = e.encode(text); let c = ~0; for (const b of d) c = T[(c ^ b) & 255] ^ (c >>> 8); c = ~c >>> 0;
      const common = [[20, 2], [0x800, 2], [0, 2], [0, 2], [0x5A21, 2], [c, 4], [d.length, 4], [d.length, 4], [n.length, 2], [0, 2]];
      const l = rec(0x04034b50, common); out.push(l, n, d); cen.push(rec(0x02014b50, [[20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [off, 4]]), n); off += l.length + n.length + d.length;
    }
    const cs = cen.reduce((s, x) => s + x.length, 0); const all = [...out, ...cen, rec(0x06054b50, [[0, 2], [0, 2], [files.length, 2], [files.length, 2], [cs, 4], [off, 4], [0, 2]])];
    const r = new Uint8Array(all.reduce((s, x) => s + x.length, 0)); let p = 0; all.forEach(x => { r.set(x, p); p += x.length; }); return r;
  },
  xlsx(r, title, sub) {
    const x = s => String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const col = i => String.fromCharCode(65 + i), str = (ref, v, s = 0) => `<c r="${ref}" t="inlineStr" s="${s}"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
    const day = s => Math.round((Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 864e5);
    const val = (v, t, ref, bold) => v == null || v === '' ? '' : t === 'm' ? `<c r="${ref}" s="${bold ? 4 : 2}"><v>${v / 100}</v></c>` : t === 'p' ? `<c r="${ref}" s="6"><v>${v / 100}</v></c>` : t === 'i' ? `<c r="${ref}" s="${bold ? 5 : 3}"><v>${v}</v></c>` : t === 'd' ? `<c r="${ref}" s="7"><v>${day(v)}</v></c>` : str(ref, v, bold ? 1 : 0);
    const rows = [`<row r="1">${str('A1', Core.get('shop'), 1)}</row>`, `<row r="2">${str('A2', title, 1)}</row>`, `<row r="3">${str('A3', (sub ? sub + '. ' : '') + 'Amounts in Ghana cedis.')}</row>`, `<row r="5">${r.cols.map((c, i) => str(col(i) + 5, c[0], 1)).join('')}</row>`];
    let n = 6; r.rows.forEach((w, k) => { rows.push(`<row r="${n}">${w.map((v, i) => val(v, r.cols[i][1], col(i) + n, (r.strong || []).includes(k))).join('')}</row>`); n++; });
    const t = sums(r); if (t) rows.push(`<row r="${n}">${t.map((v, i) => i === 0 ? str('A' + n, 'Total', 1) : v == null ? '' : `<c r="${col(i)}${n}" s="${r.cols[i][1] === 'm' ? 4 : 5}"><f>SUM(${col(i)}6:${col(i)}${n - 1})</f><v>${r.cols[i][1] === 'm' ? v / 100 : v}</v></c>`).join('')}</row>`);
    const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', NS = 'http://schemas.openxmlformats.org/', M = NS + 'spreadsheetml/2006/main', RT = NS + 'officeDocument/2006/relationships';
    const xf = (nf, f) => `<xf numFmtId="${nf}" fontId="${f}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>`;
    return b64(Files.zip([
      ['[Content_Types].xml', `${H}<Types xmlns="${NS}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
      ['_rels/.rels', `${H}<Relationships xmlns="${NS}package/2006/relationships"><Relationship Id="r1" Type="${RT}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `${H}<workbook xmlns="${M}" xmlns:r="${RT}"><sheets><sheet name="${x(title.slice(0, 31))}" sheetId="1" r:id="r1"/></sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `${H}<Relationships xmlns="${NS}package/2006/relationships"><Relationship Id="r1" Type="${RT}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="${RT}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', `${H}<styleSheet xmlns="${M}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="8">${xf(0, 0)}${xf(0, 1)}${xf(4, 0)}${xf(3, 0)}${xf(4, 1)}${xf(3, 1)}${xf(10, 0)}${xf(14, 0)}</cellXfs></styleSheet>`],
      ['xl/worksheets/sheet1.xml', `${H}<worksheet xmlns="${M}"><cols>${r.cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${i ? (c[1] === 't' ? 20 : 15) : 34}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.join('')}</sheetData></worksheet>`]
    ]));
  },
  csv(text) {
    const rows = []; let r = [], c = '', q = false; text = text.replace(/^\ufeff/, '');
    const first = text.split('\n')[0], sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
    for (let i = 0; i < text.length; i++) { const ch = text[i]; if (q) { if (ch === '"') { if (text[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; } else if (ch === '"') q = true; else if (ch === sep) { r.push(c); c = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; r.push(c); rows.push(r); r = []; c = ''; } else c += ch; }
    if (c || r.length) { r.push(c); rows.push(r); }
    const h = (rows.shift() || []).map(x => x.trim().toLowerCase().replace(/ /g, '_'));
    return rows.filter(x => x.some(v => v.trim())).map(x => Object.fromEntries(h.map((k, i) => [k, (x[i] || '').trim()])));
  },
  TEMPLATE: 'name,generic,strength,form,category,class,barcode,unit,pack,units_per_pack,unit_price,pack_price,unit_cost,reorder_level,quantity,batch,expiry\nExample Paracetamol,Paracetamol,500mg,Tablet,"Pain, Fever & Inflammation",OTC,,Tablet,Strip,10,0.50,4.50,0.30,100,500,B001,2028-06\n'
};
