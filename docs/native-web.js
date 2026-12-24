'use strict';
/* The browser version's stand-in for the Android bridge (android/.../Bridge.java): the same calls,
   with SQLite (sql.js) kept in IndexedDB. Records never leave this browser. */
window.WEB = true;
(async () => {
  const SCRIPTS = ['drugs.js', 'core.js', 'guide.js', 'files.js', 'online.js', 'app.js'];
  const stop = (title, text) => { document.getElementById('app').innerHTML = `<div class="wizard"><h1>${title}</h1><p>${text}</p></div>`; };
  if (!window.isSecureContext || !window.indexedDB || !window.WebAssembly || !navigator.locks)
    return stop('This browser cannot run PharmaCare', 'Open it over https in an up-to-date Chrome, Edge, Firefox or Safari.');

  // Two open tabs would each hold a copy of the database and overwrite each other's sales, so only one may run.
  const mine = await new Promise(res => {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 1500);
    navigator.locks.request('pharmacare', { signal: c.signal }, () => { clearTimeout(t); res(true); return new Promise(() => { }); }).catch(() => res(false));
  });
  if (!mine) return stop('PharmaCare is already open', 'Use the other tab or window, or close it and then reload this page.');

  let db, idb;
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const store = (mode, f) => new Promise((res, rej) => {
    const t = idb.transaction('files', mode, { durability: 'strict' }), r = f(t.objectStore('files'));
    t.oncomplete = () => res(r.result); t.onabort = t.onerror = () => rej(t.error);
  });
  const backups = {};
  try {
    const o = indexedDB.open('pharmacare', 1); o.onupgradeneeded = () => o.result.createObjectStore('files');
    idb = await req(o);
    const [SQL, saved] = await Promise.all([initSqlJs({ locateFile: f => 'vendor/' + f }), store('readonly', s => s.get('db'))]);
    for (const k of await store('readonly', s => s.getAllKeys())) if (k.startsWith('backup:')) backups[k.slice(7)] = await store('readonly', s => s.get(k));
    db = new SQL.Database(saved);
  } catch (e) {
    // Never start an empty database over records that could not be read.
    return stop('Your records could not be opened', 'Do not clear the browser data. Close all PharmaCare tabs and try again. Private browsing does not keep records.');
  }
  navigator.storage?.persist?.().catch(() => { });

  // ---- saving ----
  let inTx = false, dirty = false, saving = false;
  const warn = bad => {
    let e = document.getElementById('unsaved');
    if (!bad) return e?.remove();
    if (!e) { e = document.createElement('div'); e.id = 'unsaved'; e.setAttribute('role', 'alert'); document.body.append(e); }
    e.textContent = 'Not saved. The browser storage is full or blocked. Go to More, Backup and save a copy now.';
  };
  const flush = async () => {
    if (saving || inTx || !dirty) return;
    saving = true;
    try { while (dirty && !inTx) { dirty = false; const bytes = db.export(); await store('readwrite', s => s.put(bytes, 'db')); } warn(false); }
    catch (e) { dirty = true; warn(true); }
    finally { saving = false; }
  };
  const touch = () => { dirty = true; queueMicrotask(flush); };
  addEventListener('pagehide', flush);
  addEventListener('beforeunload', e => { if (dirty || saving) { flush(); e.preventDefault(); } });

  // ---- files ----
  const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const MIME = { pdf: 'application/pdf', csv: 'text/csv', json: 'application/json', html: 'text/html', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  const file = (name, b64) => new File([bytes(b64)], name, { type: MIME[name.split('.').pop()] || 'application/octet-stream' });
  const download = f => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  const touchScreen = () => matchMedia('(pointer: coarse)').matches;
  // Phones get the share sheet (WhatsApp, Drive, Print); computers, and file types a phone will not share, get a download.
  const share = f => {
    if (touchScreen() && navigator.canShare?.({ files: [f] })) navigator.share({ files: [f] }).catch(e => { if (e.name !== 'AbortError') download(f); });
    else download(f);
  };

  const json = f => { try { return JSON.stringify(f()); } catch (e) { return JSON.stringify({ error: String(e.message || e) }); } };
  window.Native = {
    query: (sql, p) => json(() => {
      const s = db.prepare(sql);
      try { s.bind(JSON.parse(p)); const rows = []; while (s.step()) rows.push(s.getAsObject()); return { rows }; } finally { s.free(); }
    }),
    run: (sql, p) => json(() => {
      db.run(sql, JSON.parse(p));
      const r = /^\s*insert/i.test(sql) ? { id: db.exec('SELECT last_insert_rowid()')[0].values[0][0] } : {};
      touch(); return r;
    }),
    begin: () => json(() => { db.run('BEGIN'); inTx = true; return {}; }),
    end: ok => json(() => { try { db.run(ok ? 'COMMIT' : 'ROLLBACK'); } finally { inTx = false; } if (ok) touch(); return {}; }),
    backupWrite: (name, text) => {
      backups[name] = text;
      const old = Object.keys(backups).sort().slice(0, -7); old.forEach(n => delete backups[n]);
      store('readwrite', s => { old.forEach(n => s.delete('backup:' + n)); return s.put(text, 'backup:' + name); }).catch(() => warn(true));
      return '{}';
    },
    backupList: () => JSON.stringify(Object.keys(backups).sort().reverse()),
    backupRead: name => backups[name] || '',
    saveFile: (name, b64) => { download(file(name, b64)); setTimeout(() => App.onSaved(true), 50); },
    shareFile: (name, b64) => json(() => { share(file(name, b64)); return {}; }),
    shareText: text => {
      if (touchScreen() && navigator.share) navigator.share({ text }).catch(() => { });
      else navigator.clipboard.writeText(text).then(() => App.toast('Copied. Paste it where you want it'), () => App.toast('Could not copy'));
    },
    printPdf: (name, b64) => {
      const f = file(name + '.pdf', b64);
      if (touchScreen()) { share(f); App.toast('Choose Print, or open the file and print it'); return; }
      document.getElementById('printer')?.remove();
      const i = document.createElement('iframe'); i.id = 'printer'; i.src = URL.createObjectURL(f);
      i.onload = () => { try { i.contentWindow.focus(); i.contentWindow.print(); } catch (e) { download(f); } };
      document.body.append(i);
    }
  };

  for (const src of SCRIPTS) await new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.body.append(s);
  }).catch(() => stop('PharmaCare did not load', 'Check your internet connection and reload the page.'));

  // The browser's back button closes a screen, as Android's does.
  const mark = () => { if (!history.state?.pc) history.pushState({ pc: 1 }, ''); };
  addEventListener('click', mark, true);
  addEventListener('popstate', () => { if (window.App?.back()) mark(); else history.back(); });
  window.ready = true;
})();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
