#!/usr/bin/env python3
"""CoroK 起動テスト（フェーズ1の完了条件）: 初回起動 → サービスワーカーが殻をキャッシュ → ネットを切って再読み込みしても起動する。
あわせて、保存キーが cr_ だけであること、他アプリ（VocaAir / Temper）のキャッシュを消さないことも確かめる。
使い方: python3 tests/smoke.py   （要 playwright + chromium）"""
import http.server, os, re, socketserver, sys, threading, functools
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8765
VER = re.search(r"CK\.VERSION = '([^']+)'", open(os.path.join(ROOT, 'js', 'core', 'version.js'), encoding='utf-8').read()).group(1)  # 版は version.js から読む（テストに直書きしない）
results = []
def ok(cond, name, extra=''):
    results.append(bool(cond)); print(('PASS ' if cond else 'FAIL ') + name + (('  ' + str(extra)) if extra else ''))

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
handler = functools.partial(Quiet, directory=ROOT)
socketserver.TCPServer.allow_reuse_address = True
httpd = socketserver.TCPServer(('127.0.0.1', PORT), handler)
threading.Thread(target=httpd.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{PORT}/index.html'

DECKS = [{'id': 1001, 'name': '英単語', 'createdAt': 1700000000000}, {'id': 1002, 'name': '古文', 'createdAt': 1700000000001}]
WORDS = [{'id': 2000 + i + 0.5, 'deckId': 1001 + (i % 2), 'word': f'word{i}', 'trans': f'意味{i}', 'memo': '',
          'ef': 2.5, 'interval': 0, 'reps': 0, 'lapses': 0, 'nextDue': 0, 'state': 'new'} for i in range(6)]

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844})
    errs = []
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    # 外部（フォント・景色）は使えない状態にして、ローカルだけで動くことを確かめる
    pg.route('**/*', lambda r: r.continue_() if r.request.url.startswith(f'http://127.0.0.1:{PORT}') else r.abort())

    pg.goto(URL); pg.wait_for_timeout(800)
    pg.evaluate("([d,w]) => { localStorage.setItem('cr_decks', JSON.stringify(d)); localStorage.setItem('cr_words', JSON.stringify(w)); }", [DECKS, WORDS])
    pg.reload(); pg.wait_for_timeout(1200)

    ok(pg.evaluate("window.CK && CK.VERSION") == VER, f'CK.VERSION = {VER}')
    ok(pg.title() == 'CoroK', 'タイトル = CoroK', pg.title())
    ok(pg.evaluate("document.querySelectorAll('.deck-row').length") == 2, '保存した単語帳 2冊がホームに出る')
    pg.evaluate("showScreen('settings')"); pg.wait_for_timeout(400)
    ok(pg.evaluate("(document.getElementById('app-version')||{}).textContent") == f'CoroK v{VER}', f'設定の版表示 = CoroK v{VER}')
    pg.evaluate("showScreen('home')"); pg.wait_for_timeout(300)
    ok(pg.evaluate("!document.getElementById('corok-fatal')"), 'エラー帯が出ていない')
    ok(pg.evaluate("typeof CK.Sync === 'object' && typeof CK.SyncCore === 'object' && typeof CK.Scenery === 'object'"), 'CK.Sync / CK.SyncCore / CK.Scenery がある')

    # サービスワーカーが殻をキャッシュ
    pg.evaluate("navigator.serviceWorker.ready.then(()=>1)"); pg.wait_for_timeout(1500)
    n = pg.evaluate(f"caches.open('corok-shell-v{VER}').then(c=>c.keys()).then(k=>k.length)")
    ok(n >= 16, 'サービスワーカーが殻をキャッシュした', f'{n}件')

    # 保存キーは cr_ / corok- だけ
    keys = pg.evaluate("Object.keys(localStorage)")
    stray = [k for k in keys if not (k.startswith('cr_') or k.startswith('corok-'))]
    ok(not stray, '保存キーはすべて cr_ / corok- 始まり', keys if stray else '')

    # 他アプリのキャッシュに触れない: 別名のキャッシュを作って、サービスワーカーを入れ直す
    pg.evaluate("Promise.all([caches.open('va-shell-v1.11.0'), caches.open('temper-shell-test')])")
    pg.evaluate("navigator.serviceWorker.getRegistrations().then(rs => Promise.all(rs.map(r => r.unregister())))")
    pg.reload(); pg.wait_for_timeout(1500); pg.evaluate("navigator.serviceWorker.ready.then(()=>1)"); pg.wait_for_timeout(1500)
    names = pg.evaluate("caches.keys()")
    ok('va-shell-v1.11.0' in names and 'temper-shell-test' in names, '入れ直しても VocaAir / Temper のキャッシュを消さない', names)

    # 機内モード: ネットを切って再読み込み
    ctx.set_offline(True)
    pg.reload(); pg.wait_for_timeout(1500)
    ok(pg.title() == 'CoroK', 'オフラインで起動できる（タイトル）')
    ok(pg.evaluate("document.querySelectorAll('.deck-row').length") == 2, 'オフラインで保存済みの単語帳が出る')
    ok(pg.evaluate("!document.getElementById('corok-fatal')"), 'オフラインでエラー帯が出ていない')
    ok(pg.evaluate("window.CK && typeof CK.Sync === 'object'"), 'オフラインでも全スクリプトが読み込まれている')
    ok(not errs, 'ページエラーなし', errs)
    ctx.set_offline(False)
    b.close()

httpd.shutdown()
print(f"\n{sum(results)} passed, {len(results) - sum(results)} failed")
sys.exit(0 if all(results) else 1)
