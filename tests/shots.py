#!/usr/bin/env python3
"""画面の見た目の確認用（開発用）。サンプルの単語帳で各画面を開き、スクリーンショットを撮る。
使い方: python3 tests/shots.py [出力先=/tmp/shots] [風景の画像=/tmp/scene.jpg]
書体: ネットから Google Fonts が取れない環境では、npm の @fontsource/zen-old-mincho と @fontsource/newsreader
（環境変数 FONTS_DIR、既定 /tmp/fontwork/node_modules/@fontsource）を代わりに読み込み、実機に近い字形で撮る。
風景はネットから取れないので、渡した画像を背景に敷いて、写真の上での見え方を確かめる。"""
import functools, http.server, json, os, socketserver, sys, threading, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/shots'
SCENE = sys.argv[2] if len(sys.argv) > 2 else '/tmp/scene.jpg'
os.makedirs(OUT, exist_ok=True)
PORT = 8790
FONTS = os.environ.get('FONTS_DIR', '/tmp/fontwork/node_modules/@fontsource')
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.TCPServer.allow_reuse_address = True
httpd = socketserver.TCPServer(('127.0.0.1', PORT), functools.partial(Q, directory=ROOT))
threading.Thread(target=httpd.serve_forever, daemon=True).start()

NOW = int(time.time() * 1000); DAY = 86400000
colloc = lambda i, ph, tr, ex='', head='decision': {'id': 100 + i, 'deckId': 1, 'kind': 'colloc', 'phrase': ph, 'trans': tr, 'example': ex, 'head': head, 'memo': ''}
items = [colloc(1, '{{make}} a decision', '決断する', 'She had to make a decision quickly.'), colloc(2, '{{reach}} a decision', '結論に達する', 'They reached a decision today.'),
         colloc(3, '{{take}} a decision', '決定を下す'), colloc(4, '{{pay}} attention', '注意を払う', 'Please pay attention to him.', 'attention'),
         colloc(5, '{{draw}} a conclusion', '結論を出す', '', 'conclusion'), colloc(6, '{{make/take}} a note', 'メモを取る', '', 'note')]
words = [{'id': 200 + i, 'deckId': 1, 'word': w, 'trans': t, 'memo': ''} for i, (w, t) in enumerate([('believe', '信じる'), ('achieve', '達成する'), ('reluctant', '気が進まない'), ('mandatory', '義務の'), ('ambiguous', 'あいまいな')])]
for i in (0, 1): words[i].update({'state': 'review', 'ef': 2.2, 'interval': 12, 'reps': 4, 'lapses': 1, 'nextDue': NOW - 3 * DAY})
for w in words[2:]: w.update({'state': 'new', 'ef': 2.5, 'interval': 1, 'reps': 0, 'nextDue': 0, 'lapses': 0, 'learningStep': 0})
decks = [{'id': 1, 'name': '英語コロケーション', 'optFmt': 'choice', 'optDir': 'm2w', 'destCur': 3, 'destNext': 130}, {'id': 2, 'name': '古文単語', 'destCur': 90, 'destNext': 5}]
seed = {'cr_decks': decks, 'cr_words': items + words + [{'id': 300, 'deckId': 2, 'word': 'をかし', 'trans': '趣がある', 'memo': ''}],
        'cr_settings': {'dim': 0.45, 'sessionSize': 8, 'newCardsPerDay': 20, 'reviewMax': 200, 'retention': 0.9, 'leechLimit': 8},
        'cr_journal': [{'t': NOW - i * DAY * 0.7, 'deckId': 1, 'deck': '英語コロケーション', 'idx': 100 + i * 61, 'city': c, 'coord': '35.0°N 135.7°E', 'from': '京都', 'n': 8, 'ok': 6 + i % 3, 'ng': 2 - i % 3, 'fresh': 3} for i, c in enumerate(['屋久島', 'ミルフォード・サウンド', 'ウユニ塩原', '知床', 'グランドキャニオン', 'ヴィーク'])],
        'cr_streak': {'last': time.strftime('%Y-%m-%d'), 'count': 5}}

def photo(pg):
    pg.evaluate("(u)=>{const b=document.getElementById('dest-bg');b.style.backgroundImage=`url(${u})`;b.classList.add('show');document.getElementById('dest-scrim').classList.add('show');}", f'http://127.0.0.1:{PORT}/__scene.jpg')

with sync_playwright() as p:
    b = p.chromium.launch()
    for W, H, tag in [(390, 844, 'm'), (768, 1024, 't')]:
        ctx = b.new_context(viewport={'width': W, 'height': H}, device_scale_factor=2, service_workers='block', has_touch=(W < 600), is_mobile=(W < 600))
        pg = ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        def route(r):
            u = r.request.url
            if '/__fonts/' in u and os.path.isdir(FONTS):
                return r.fulfill(path=os.path.join(FONTS, u.split('/__fonts/')[1].split('?')[0]), content_type='font/woff2')
            if 'fonts.googleapis.com' in u and os.path.isdir(FONTS):
                pkg, ws, its = ('zen-old-mincho', (400, 500, 600, 700, 900), ('',)) if 'Zen' in u else ('newsreader', (400, 500, 600), ('', '-italic'))
                css = ''
                for w in ws:
                    for it in its:
                        f = os.path.join(FONTS, pkg, f'{w}{it}.css')
                        if os.path.exists(f): css += open(f, encoding='utf-8').read().replace('url(./files/', f'url(http://127.0.0.1:{PORT}/__fonts/{pkg}/files/')
                return r.fulfill(body=css, content_type='text/css')
            if u.endswith('/__scene.jpg'): return r.fulfill(path=SCENE, content_type='image/jpeg')
            r.continue_() if u.startswith(f'http://127.0.0.1:{PORT}') else r.abort()
        pg.route('**/*', route)
        pg.goto(f'http://127.0.0.1:{PORT}/index.html')
        pg.evaluate("(s)=>{localStorage.clear();for(const k in s)localStorage.setItem(k,JSON.stringify(s[k]));}", seed)
        pg.reload(); pg.wait_for_timeout(800); photo(pg); pg.wait_for_timeout(900)
        shot = lambda n: pg.screenshot(path=f'{OUT}/{tag}-{n}.png')
        shot('1-home')
        pg.evaluate("(()=>{const o=planFor;window.__pf=o;window.planFor=()=>({cards:[],counts:{retry:0,review:0,new:0},deferred:0,estMinutes:0,newLimit:0,overdue:0,sessionSize:8});renderHome();})()"); pg.wait_for_timeout(300); shot('1b-home-done')
        pg.evaluate("window.planFor=window.__pf;setDeckOpt(1,'optMode','random');renderHome()"); pg.wait_for_timeout(300); shot('1c-home-practice')
        pg.evaluate("setDeckOpt(1,'optMode','due');renderHome()")
        pg.evaluate("""(()=>{let best=0,bl=0;for(let i=0;i<CK.Scenery.PLACE_COUNT;i+=61){const n=CK.Scenery.place(i).city.length;if(n>bl){bl=n;best=i;}}
          const ds=loadDecks();ds[0].destCur=best;ds[0].destNext=best+61*3;saveDecks(ds);renderHome();})()"""); pg.wait_for_timeout(300); shot('1d-home-long')
        pg.evaluate("(()=>{const ds=loadDecks();ds[0].destCur=3;ds[0].destNext=130;saveDecks(ds);renderHome();})()")
        pg.evaluate("openDeckSheet()"); pg.wait_for_timeout(500); shot('2-decks'); pg.evaluate("closeModal('sheet-decks')")
        pg.evaluate("openBoarding(1)"); pg.wait_for_timeout(500); shot('3-board'); pg.evaluate("closeModal('sheet-board')")
        pg.evaluate("setDeckOpt(1,'optFmt','choice');startQuizDeck(1,true)"); pg.wait_for_timeout(900); photo(pg); pg.wait_for_timeout(300); shot('4-quiz')
        q = pg.evaluate("({f:qQ.format,key:qQ.key})")
        pg.wait_for_timeout(300)
        pg.evaluate("document.querySelector('#q-answer-area .choice-btn') && document.querySelector('#q-answer-area .choice-btn').click()"); pg.wait_for_timeout(500); shot('5-answered')
        pg.evaluate("qCards=[{itemId:101,key:'cloze',bucket:'review'}];qIdx=0;qRes=[];loadCard()"); pg.wait_for_timeout(700); shot('4c-cloze')
        pg.evaluate("setDeckOpt(1,'optFmt','input');startQuizDeck(1,true);qCards=[{itemId:101,key:'recall',bucket:'review'},{itemId:104,key:'cloze',bucket:'review'}];qIdx=0;qRes=[];loadCard()"); pg.wait_for_timeout(700)
        pg.fill('#q-answer-area input','mak'); shot('4d-recall-input')
        pg.evaluate("setDeckOpt(1,'optFmt','choice');clearSession()")
        pg.evaluate("startQuizDeck(1,true)"); pg.wait_for_timeout(500)
        pg.evaluate("leaveQuiz()"); pg.wait_for_timeout(400); shot('4b-home-resume')
        pg.evaluate("startQuizDeck(1)"); pg.wait_for_timeout(600)
        pg.evaluate("clearSession();qCards.slice(0,0);showResult()"); pg.wait_for_timeout(2600); photo(pg); pg.wait_for_timeout(300); shot('6-arrival')
        pg.evaluate("showScreen('journal')"); pg.wait_for_timeout(600); shot('7-journal')
        pg.evaluate("openWords(1)"); pg.wait_for_timeout(500); shot('8-words')
        pg.evaluate("openWordModal()"); pg.wait_for_timeout(400); pg.evaluate("setEditKind('colloc')"); pg.fill('#phrase-in', '{{make}} a decision'); pg.evaluate("document.getElementById('opt-more').open=true"); pg.fill('#example-in', 'She had to make a decision quickly.'); pg.fill('#trans-in', '決断する'); pg.wait_for_timeout(400); shot('9-editor'); pg.evaluate("closeModal('modal-word')")
        pg.evaluate("showScreen('decks')"); pg.wait_for_timeout(500); shot('10-decks')
        pg.evaluate("showScreen('settings')"); pg.wait_for_timeout(500); shot('11-settings')
        print(tag, 'errors:', errs)
        ctx.close()
    b.close()
httpd.shutdown()
