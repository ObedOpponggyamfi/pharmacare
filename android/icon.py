from playwright.sync_api import sync_playwright
mark='''<g transform="translate(256 256) scale({s}) translate(-256 -256)"><rect x="206" y="116" width="100" height="280" rx="50" fill="#C9A24B"/><path d="M116 256a50 50 0 0 1 50-50h180a50 50 0 0 1 50 50v0a50 50 0 0 1-50 50H166a50 50 0 0 1-50-50z" fill="#FBF8F1"/><path d="M256 206h90a50 50 0 0 1 0 100h-90z" fill="#C9A24B"/></g>'''
def svg(s,bg): return f'<body style="margin:0"><svg width="100%" height="100vh" viewBox="0 0 512 512">{bg}{mark.format(s=s)}</svg>'
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    for path,sz,s,bg in [('drawable-xxxhdpi/ic_fg',432,.78,''),('mipmap-xxxhdpi/ic_launcher',192,1.05,'<rect width="512" height="512" rx="110" fill="#0F2147"/>'),('mipmap-xhdpi/ic_launcher',96,1.05,'<rect width="512" height="512" rx="110" fill="#0F2147"/>')]:
        pg=b.new_page(viewport={'width':sz,'height':sz}); pg.set_content(svg(s,bg)); pg.screenshot(path=f'android/res/{path}.png',omit_background=True)
