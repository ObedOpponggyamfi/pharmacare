"""Builds the browser version into docs/ (served by GitHub Pages) from www/ plus web/."""
import hashlib, json, pathlib, shutil, re
root = pathlib.Path(__file__).resolve().parent.parent
web, out, sql = root / 'web', root / 'docs', root / 'web' / 'vendor'
shutil.rmtree(out, ignore_errors=True)
shutil.copytree(root / 'www', out)
for f in ('sql-wasm.js', 'sql-wasm.wasm'):
    shutil.copy(sql / f, out / 'vendor' / f)
for f in ('native-web.js', 'web.css', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'):
    shutil.copy(web / f, out / f)
shutil.copy(web / 'index.html', out / 'index.html')
(out / '.nojekyll').write_text('')
files = sorted(str(p.relative_to(out)) for p in out.rglob('*') if p.is_file() and p.name not in ('.nojekyll', 'sw.js'))
stamp = hashlib.sha256(b''.join(f.encode() + (out / f).read_bytes() for f in files)).hexdigest()[:12]
sw = (web / 'sw.js').read_text().replace('__STAMP__', stamp).replace('__FILES__', json.dumps(['./'] + files))
(out / 'sw.js').write_text(sw)
print(len(files), 'files, version', stamp)
