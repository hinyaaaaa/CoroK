#!/usr/bin/env python3
"""一部のファイルが読み込めなかったときの自己修復の通し検査（v1.16.3）。
通信が不安定だと、settings.js だけ読み込めず「initSettings is not defined」になることがある。
(1) settings.js が最初の1回だけ読み込めない → 自動で読み込み直し、設定画面が開く
(2) settings.js がずっと読み込めない → 読み込み直しを繰り返さない（60秒に1回まで）
(3) Service Worker: 必要なファイルが欠けたまま有効にならない／版つきファイルは保存済みを先に返す
使い方: python3 tests/test_heal.py   （要 playwright + chromium）"""
import http.server, os, re, socketserver, sys, threading, functools
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8773
results = []
def ok(cond, name, extra=''):
    results.append(bool(cond)); print(('PASS ' if cond else 'FAIL ') + name + (('  ' + str(extra)) if extra else ''))

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.TCPServer.allow_reuse_address = True
httpd = socketserver.TCPServer(('127.0.0.1', PORT), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=httpd.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{PORT}'

def run(fail_times):
    """settings.js を fail_times 回だけ止める（None なら常に止める）。設定画面を開いて結果を返す"""
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block'); pg = ctx.new_page()
        seen = {'n': 0, 'loads': 0}
        def route(r):
            u = r.request.url
            if not u.startswith(BASE): return r.abort()
            if '/js/ui/settings.js' in u:
                seen['n'] += 1
                if fail_times is None or seen['n'] <= fail_times: return r.abort()
            r.continue_()
        pg.route('**/*', route)
        pg.on('load', lambda: seen.__setitem__('loads', seen['loads'] + 1))
        pg.goto(BASE + '/index.html'); pg.wait_for_timeout(800)
        try: pg.click('#nav-settings')   # 実際の操作（押す）。未処理の例外になり、画面のエラー検知が働く
        except Exception: pass
        pg.wait_for_timeout(2500)
        try:
            active = pg.evaluate("(document.querySelector('.screen.active')||{}).id")
            fatal = pg.evaluate("!!document.getElementById('corok-fatal')")
            defined = pg.evaluate("typeof initSettings")
        except Exception as e:
            active, fatal, defined = 'ERR', None, str(e)[:60]
        out = dict(active=active, fatal=fatal, defined=defined, loads=seen['loads'], fetches=seen['n'])
        b.close(); return out

r1 = run(1)
ok(r1['defined'] == 'function' and r1['loads'] >= 2, '1回だけ読み込めない: 自動で読み込み直して復旧', r1)
r2 = run(None)
ok(r2['loads'] <= 3, 'ずっと読み込めない: 読み込み直しを繰り返さない', r2)

sw = open(os.path.join(ROOT, 'sw.js'), encoding='utf-8').read()
ok('Promise.all(SHELL.filter' in sw and 'allSettled(SHELL' not in sw, 'sw.js: 必要なファイルが欠けたら有効にしない')
ok("searchParams.has('v')" in sw, 'sw.js: 版つきファイルは保存済みを先に返す')
httpd.shutdown()
print(f"\n{sum(results)} passed, {len(results) - sum(results)} failed")
sys.exit(0 if all(results) else 1)
