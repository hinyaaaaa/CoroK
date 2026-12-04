#!/usr/bin/env python3
"""設定画面・起動が、壊れた保存データでも止まらないことの通し検査（v1.16.2）。
長く使った端末の localStorage には、古い版の形式や、途中で壊れた値が残りうる。配列のはずの値が null・数値・オブジェクトになっている、
日ごとの集計に null が混ざる、など。そのどれでも「赤いエラー帯が出ない」「設定画面が開く」「部品の表示失敗の注記が出ない」ことを確かめる。
使い方: python3 tests/test_settings.py   （要 playwright + chromium）"""
import http.server, os, socketserver, sys, threading, functools, json
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8771
results = []
def ok(cond, name, extra=''):
    results.append(bool(cond)); print(('PASS ' if cond else 'FAIL ') + name + (('  ' + str(extra)) if extra else ''))

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.TCPServer.allow_reuse_address = True
httpd = socketserver.TCPServer(('127.0.0.1', PORT), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=httpd.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{PORT}'

DECK = [{'id': 1001, 'name': '英単語', 'createdAt': 1700000000000}]
WORDS = [{'id': 3000 + i + .5, 'deckId': 1001, 'word': f'w{i}', 'trans': f't{i}', 'memo': '', 'ef': 2.5, 'interval': 0, 'reps': 0, 'lapses': 0, 'nextDue': 0, 'state': 'new'} for i in range(30)]
HELD = [dict(w, held=True) for w in WORDS[:3]]
CASES = {
    '正常（保留の項目あり）': {'__words': WORDS + HELD},
    '日ごとの集計に null が混ざる': {'cr_hist': {'2026-12-01': None, '2026-12-02': {'studied': 30}}},
    '日ごとの集計が配列': {'cr_hist': [1, 2, 3]},
    '日ごとの集計の値が文字列・数値': {'cr_hist': {'2026-12-01': {'studied': '30'}, '2026-12-02': 'x', '2026-12-03': 7}},
    '今日の集計が配列・文字列・数値': {'cr_today': [1]},
    '回答の実績が壊れている': {'cr_qstats': {'choice': None}},
    '項目の一覧に null が混ざる': {'__words': [None] + WORDS},
    '項目の一覧に数値・配列が混ざる': {'__words': [5, [1, 2]] + WORDS},
    '項目の一覧がオブジェクト': {'__words': {'a': 1}},
    '単語帳の一覧に null が混ざる': {'__decks': [None] + DECK},
    '単語帳の一覧がオブジェクト': {'__decks': {'a': 1}},
    '保留の項目の値が数値・欠落': {'__words': WORDS + [{'id': 8001.5, 'deckId': 1001, 'word': 123, 'trans': 456, 'held': True}, {'deckId': 1001, 'word': 'noid', 'trans': 'x', 'held': True}]},
    '保留のコロケーション・用語の値が数値': {'__words': WORDS + [{'id': 8002.5, 'deckId': 1001, 'kind': 'colloc', 'phrase': 123, 'trans': 'x', 'held': True}, {'id': 8003.5, 'deckId': 1001, 'kind': 'term', 'term': 99, 'trans': 'x', 'held': True}]},
    '設定が配列・文字列': {'cr_settings': [1]},
    '古い設定（選べた時代の値）': {'cr_settings': {'sessionSize': 20, 'newCardsPerDay': 10, 'dim': 0.5, 'soundOn': True, 'wrongHold': True}},
    '風景の保存がオブジェクト': {'cr_scn_pool': {'a': 1}},
    '風景の保存に null が混ざる': {'cr_scn_pool': [None, 1]},
    '風景の最近の地点が数値': {'cr_scn_recent': 5},
}

with sync_playwright() as p:
    b = p.chromium.launch()
    for name, seed in CASES.items():
        ctx = b.new_context(viewport={'width': 390, 'height': 844})
        pg = ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:120]))
        pg.route('**/*', lambda r: r.continue_() if r.request.url.startswith(BASE) else r.abort())
        pg.goto(BASE + '/index.html'); pg.wait_for_timeout(300)
        words = seed.get('__words', WORDS); decks = seed.get('__decks', DECK)
        extra = {k: v for k, v in seed.items() if not k.startswith('__')}
        pg.evaluate("([d,w,s])=>{localStorage.setItem('cr_decks',JSON.stringify(d));localStorage.setItem('cr_words',JSON.stringify(w));for(const k in s)localStorage.setItem(k,JSON.stringify(s[k]));}", [decks, words, extra])
        pg.reload(); pg.wait_for_timeout(1000)
        boot_fatal = pg.evaluate("!!document.getElementById('corok-fatal')")
        threw = pg.evaluate("()=>{try{showScreen('settings');return null}catch(e){return String(e.message).slice(0,100)}}")
        pg.wait_for_timeout(500)
        note = pg.evaluate("(()=>{const n=document.getElementById('settings-note');return n&&!n.hidden?n.textContent:null})()")
        active = pg.evaluate("(document.querySelector('.screen.active')||{}).id")
        ver = pg.evaluate("(document.getElementById('app-version')||{}).textContent")
        fatal = pg.evaluate("!!document.getElementById('corok-fatal')")
        good = not threw and not note and active == 'screen-settings' and bool(ver) and not boot_fatal and not fatal and not errs
        ok(good, f'設定画面が開く: {name}', '' if good else json.dumps(dict(threw=threw, note=note, active=active, boot_fatal=boot_fatal, fatal=fatal, errs=errs[:2]), ensure_ascii=False))
        ctx.close()
    b.close()
httpd.shutdown()
print(f"\n{sum(results)} passed, {len(results) - sum(results)} failed")
sys.exit(0 if all(results) else 1)
