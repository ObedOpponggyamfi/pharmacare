import re, pathlib
from playwright.sync_api import sync_playwright
here = pathlib.Path(__file__).resolve().parent
mark = re.search(r"mark='''(.*?)'''", (here.parent / 'android/icon.py').read_text(), re.S).group(1)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for name, size, scale, radius in [('icon-192', 192, 1.05, 110), ('icon-512', 512, 1.05, 110), ('icon-maskable-512', 512, .82, 0), ('apple-touch-icon', 180, .95, 0)]:
        pg = b.new_page(viewport={'width': size, 'height': size})
        pg.set_content(f'<body style="margin:0"><svg width="100%" height="100vh" viewBox="0 0 512 512"><rect width="512" height="512" rx="{radius}" fill="#0F2147"/>{mark.format(s=scale)}</svg>')
        pg.screenshot(path=str(here / f'{name}.png'), omit_background=True)
