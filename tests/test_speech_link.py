#!/usr/bin/env python3
"""通し検査（実ブラウザ）: 読み上げボタン・自動で次へ・Temper の設定の自動発見・CSP が画面を壊さないこと。使い方: python3 tests/test_speech_link.py"""
import functools, http.server, json, os, socketserver, threading, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8775
res = []
def ok(c, n, x=''):
    res.append(bool(c)); print(('PASS ' if c else 'FAIL ') + n + (('  ' + str(x)) if x != '' else ''))
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.TCPServer.allow_reuse_address = True
httpd = socketserver.TCPServer(('127.0.0.1', PORT), functools.partial(Q, directory=ROOT))
threading.Thread(target=httpd.serve_forever, daemon=True).start()

words = [{'id': 200 + i, 'deckId': 1, 'kind': 'word', 'word': w, 'trans': t, 'memo': ''} for i, (w, t) in enumerate(
    [('believe', '信じる'), ('achieve', '達成する'), ('reluctant', '気が進まない'), ('mandatory', '義務の'), ('ambiguous', 'あいまいな'), ('inevitable', '避けられない')])]
seed = {'cr_decks': [{'id': 1, 'name': 'テスト', 'optFmt': 'choice', 'optDir': 'w2m', 'optMode': 'random', 'optRand': 5}], 'cr_words': words, 'cr_settings': {}}
STUB = """window.__spoken=[];
Object.defineProperty(window,'speechSynthesis',{value:{speak:u=>window.__spoken.push({t:u.text,l:u.lang}),cancel(){},getVoices:()=>[],addEventListener(){}},configurable:true});
window.SpeechSynthesisUtterance=function(t){this.text=t};
window.__CK_LOAD_OVERRIDE={sessionSize:6,newCardsPerDay:20,reviewMax:200,dailyCap:100000,kind:'all'};"""
CFG = {'apiKey': 'AIzaSyA-test_test_test_test_test_12345', 'authDomain': 'demo-proj.firebaseapp.com', 'projectId': 'demo-proj', 'appId': '1:123456789:web:abcdef'}

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
    ctx.add_init_script(STUB)
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
    pg.on('console', lambda m: errs.append('console:' + m.text[:200]) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    state = {'cfg': CFG}
    def route(r):
        u = r.request.url
        if u.startswith(f'http://127.0.0.1:{PORT}/Temper/sync-config.json'):
            return r.fulfill(status=200, content_type='application/json', body=json.dumps(state['cfg'])) if state['cfg'] else r.fulfill(status=404, body='')
        return r.continue_() if u.startswith(f'http://127.0.0.1:{PORT}') else r.abort()
    pg.route('**/*', route)
    pg.goto(f'http://127.0.0.1:{PORT}/index.html')
    pg.evaluate("(s)=>{localStorage.clear();for(const k in s)localStorage.setItem(k,JSON.stringify(s[k]));localStorage.setItem('cr_last_deck','1')}", seed)
    pg.reload(); pg.wait_for_timeout(800)

    # 1. 読み上げ
    pg.evaluate("clearSession(); startQuizDeck(1,true,'random')"); pg.wait_for_timeout(800)
    ok(pg.query_selector('#q-spk') is not None and pg.evaluate("document.getElementById('q-spk').getBoundingClientRect().width") >= 44, '問題の横に読み上げボタン（44px以上）')
    ok(float(pg.evaluate("getComputedStyle(document.getElementById('q-spk')).opacity")) < 0.5, 'ボタンはうっすら')
    q = pg.evaluate("({text:qQ.text,kind:qQ.kind})")
    pg.click('#q-spk'); pg.wait_for_timeout(200)
    sp = pg.evaluate("window.__spoken")
    ok(len(sp) == 1 and sp[0]['t'] == q['text'] and sp[0]['l'] == 'en-US', '押すと問題の英語を読む', sp)
    ok(pg.evaluate("qIdx === 0 && !qAnswered"), '読み上げのボタンで答えた扱いにならない')
    if pg.evaluate("qQ.format") == 'choice' and pg.evaluate("document.querySelectorAll('.choice-btn .spk').length") > 0:
        pg.click('.choice-btn .spk >> nth=0'); pg.wait_for_timeout(200)
        ok(pg.evaluate("!qAnswered") and len(pg.evaluate("window.__spoken")) == 2, '選択肢のボタンは読むだけで、選んだことにならない')
    else:
        ok(True, '（この問題は選択肢が日本語。選択肢のボタンは出さない）')
    ok(pg.evaluate("document.querySelectorAll('.choice-btn .spk').length === [...document.querySelectorAll('.choice-btn')].filter(b=>/[A-Za-z]{2,}/.test(b.dataset.value)).length"), '英語の選択肢にだけボタンが出る')
    # 答えたあと: 答えの読み上げ（意味→単語の向きなら答えが英語）。ボタンを押すと自動で進むのを待つ
    pg.evaluate("clearSession(); setDeckOpt(1,'optDir','m2w'); startQuizDeck(1,true,'random')"); pg.wait_for_timeout(800)
    ok(pg.query_selector('#q-spk') is None, '日本語の問題には、読み上げボタンを出さない')
    pg.evaluate("document.querySelectorAll('.choice-btn').length"); pg.wait_for_timeout(500)
    vals = pg.evaluate("[...document.querySelectorAll('#q-answer-area .choice-btn')].map(b=>b.dataset.value)")
    bad = [v for v in vals if not pg.evaluate("(v)=>judgeQ(qQ,v)", v)][0]
    pg.click(f'#q-answer-area .choice-btn[data-value="{bad}"]'); pg.wait_for_timeout(300)
    ok(pg.query_selector('#q-feedback .spk') is not None, '答えたあと、答えの発音ボタンが出る')
    t0 = time.time(); pg.click('#q-feedback .spk'); pg.wait_for_timeout(2300)
    ok(pg.evaluate("qIdx === 0"), '発音ボタンを押すと、自動で進むのをしばらく待つ')
    pg.wait_for_timeout(3000)
    ok(pg.evaluate("qIdx === 1"), 'そのあと自動で次へ進む（不正解でも）')
    pg.evaluate("clearSession(); leaveQuiz()")

    # 2. Temper の設定の自動発見（起動時に見つけて、保存する。この検査は外部に出られないので、Firebase の読み込みの失敗は想定内）
    ok(pg.evaluate("JSON.parse(localStorage.getItem('corok-firebase-config')||'null')?.projectId") == 'demo-proj' and pg.evaluate("localStorage.getItem('corok-sync-linked')") == '1', '起動時に Temper の設定を自動で見つけて使う')
    pg.evaluate("localStorage.removeItem('corok-firebase-config');localStorage.removeItem('corok-sync-linked')")
    got = pg.evaluate("CK.Sync.discoverLinkedConfig().then(c=>c)")
    ok(got and got['projectId'] == 'demo-proj', '同じサイトの Temper/sync-config.json から設定を見つける', got)
    state['cfg'] = dict(CFG, authDomain='evil.example.com')
    ok(pg.evaluate("CK.Sync.discoverLinkedConfig().then(c=>c)") is None, 'authDomain が projectId と食い違う設定は受け付けない')
    state['cfg'] = {'apiKey': '<script>', 'projectId': 'x'}
    ok(pg.evaluate("CK.Sync.discoverLinkedConfig().then(c=>c)") is None, '形の違う設定は受け付けない')
    state['cfg'] = None
    ok(pg.evaluate("CK.Sync.discoverLinkedConfig().then(c=>c)") is None, 'ファイルが無ければ何もしない')

    # 3. 設定の画面
    pg.evaluate("showScreen('settings'); CK.Sync.renderCard()"); pg.wait_for_timeout(400)
    ok(pg.query_selector('#sync-config') is not None, '見つからないときは、手で貼り付ける欄が出る')
    errs = [e for e in errs if 'sync init failed' not in e]
    ok(not errs, 'ページエラー・CSP違反なし', errs[:3])
    b.close()
httpd.shutdown()
print(f"\n{sum(res)} passed, {len(res) - sum(res)} failed"); raise SystemExit(0 if all(res) else 1)
