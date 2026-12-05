#!/usr/bin/env python3
"""画面が .app の中にあり、実際に見えることの検査（v1.16.4）。
v1.16.x で index.html に余分な </div> があり、設定画面が .app の外に出て、背景の下に隠れていた（active クラスだけ見る検査では見つからなかった）。
(1) すべての .screen が .app の中にある (2) 設定など各画面を開くと、中身が実際に見える（見出しが画面内・手前にある）
使い方: python3 tests/test_layout.py   （要 playwright + chromium）"""
import http.server, os, socketserver, sys, threading, functools
from html.parser import HTMLParser
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8774
results = []
def ok(c, n, e=''):
    results.append(bool(c)); print(('PASS ' if c else 'FAIL ') + n + (('  ' + str(e)) if e else ''))

class P(HTMLParser):
    void = {'meta','link','img','br','input','hr','source','path','circle','rect','line','use','polyline','polygon','ellipse','stop'}
    def __init__(s): super().__init__(); s.st = []; s.err = []
    def handle_starttag(s, t, a):
        if t not in s.void: s.st.append(t)
    def handle_endtag(s, t):
        if t in s.void: return
        if s.st and s.st[-1] == t: s.st.pop()
        else: s.err.append((t, s.getpos()[0]))
p = P(); p.feed(open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read())
ok(not p.err and not p.st, 'index.html のタグの開閉が合っている', p.err[:3])

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.TCPServer.allow_reuse_address = True
httpd = socketserver.TCPServer(('127.0.0.1', PORT), functools.partial(Q, directory=ROOT))
threading.Thread(target=httpd.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{PORT}'
with sync_playwright() as pw:
    b = pw.chromium.launch(); pg = b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block').new_page()
    pg.route('**/*', lambda r: r.continue_() if r.request.url.startswith(BASE) else r.abort())
    pg.goto(BASE + '/index.html'); pg.wait_for_timeout(800)
    out = pg.evaluate("[...document.querySelectorAll('.screen')].filter(s=>!s.closest('.app')).map(s=>s.id)")
    ok(not out, 'すべての画面が .app の中にある', out)
    for sid in ['home', 'journal', 'decks', 'settings']:   # words は単語帳の選択が要るので対象外
        pg.evaluate(f"showScreen('{sid}')"); pg.wait_for_timeout(500)
        r = pg.evaluate(f"""(()=>{{const s=document.getElementById('screen-{sid}');const h=[...s.querySelectorAll('h1,h2,h3,button,p,div')].find(x=>{{const q=x.getBoundingClientRect();return q.width>8&&q.height>8&&q.top>=0&&q.top<800}});if(!h)return {{noh:1}};
          const b=h.getBoundingClientRect();const e=document.elementFromPoint(b.left+Math.min(b.width/2,40),b.top+b.height/2);
          return {{onTop:!!e&&s.contains(e),w:b.width,h:b.height}}}})()""")
        ok(r.get('onTop') and r.get('w', 0) > 0, f'{sid} 画面の見出しが実際に見える（手前にある）', r)
    b.close()
httpd.shutdown()
print(f"\n{sum(results)} passed, {len(results) - sum(results)} failed"); sys.exit(0 if all(results) else 1)
