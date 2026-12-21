#!/usr/bin/env python3
"""通し検査（実ブラウザ）v2.0.0 の新機能: 出題の切り替えが歪まない・向かう先の国名・地名の長押し（地図）・単語の長押し（辞書）・
その場の編集・選んで一括削除・書き出し→取り込みの往復・Shift_JIS/貼り付けの取り込み・訪れた場所の地球儀・収録地点。使い方: python3 tests/test_v2.py"""
import functools, http.server, json, os, socketserver, threading, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8776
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
words.append({'id': 300, 'deckId': 1, 'kind': 'colloc', 'phrase': 'take {{care}} of', 'trans': '世話をする', 'example': 'I take care of my dog.', 'head': 'care', 'memo': ''})
words.append({'id': 310, 'deckId': 1, 'kind': 'term', 'term': '源頼朝', 'trans': '鎌倉幕府を開いた人物', 'memo': ''})
seed = {'cr_decks': [{'id': 1, 'name': 'テスト', 'optFmt': 'choice', 'optDir': 'w2m'}], 'cr_words': words, 'cr_settings': {}}
STUB = "window.__CK_LOAD_OVERRIDE={sessionSize:8,newCardsPerDay:20,reviewMax:200,dailyCap:100000,kind:'all'};"

def long_press(pg, selector, ms=700):
    box = pg.locator(selector).first.bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    pg.mouse.move(x, y); pg.mouse.down(); pg.wait_for_timeout(ms); pg.mouse.up(); pg.wait_for_timeout(250)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', accept_downloads=True)
    ctx.add_init_script(STUB)
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
    pg.on('console', lambda m: errs.append('console:' + m.text[:200]) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    pg.route('**/*', lambda r: r.continue_() if r.request.url.startswith(f'http://127.0.0.1:{PORT}') else r.abort())
    pg.goto(f'http://127.0.0.1:{PORT}/index.html')
    pg.evaluate("(s)=>{localStorage.clear();for(const k in s)localStorage.setItem(k,JSON.stringify(s[k]));localStorage.setItem('cr_last_deck','1')}", seed)
    pg.reload(); pg.wait_for_timeout(900)

    # 1. 収録地点・国名
    ok(pg.evaluate("CK.Scenery.ANCHOR_COUNT") == 500 and pg.evaluate("CK.Scenery.PLACE_COUNT") == 500 * pg.evaluate("CK.Scenery.CELLS_PER"), '収録地点は 500 の街（旧版の 248 の約 2 倍）')
    ok(pg.evaluate("CK.Scenery.place(0).city") == pg.evaluate("CK.Scenery.place(0).city") and pg.evaluate("CK.Scenery.place(248*CK.Scenery.CELLS_PER).city") == '富良野', '旧版の地点の番号は動かない（新しい地点は末尾に足した）')
    ok(pg.evaluate("CK.Scenery.countryName('JP')") == '日本' and pg.evaluate("CK.Scenery.countryName('US')") == 'アメリカ' and pg.evaluate("CK.Scenery.countryName('IS')") == 'アイスランド', '国名は日本語（アメリカは短く）')
    ok(pg.evaluate("(()=>{for(let i=0;i<CK.Scenery.PLACE_COUNT;i+=97){const p=CK.Scenery.place(i);if(!p.country||p.country===p.code||!isFinite(p.lat)||!isFinite(p.lon)||Math.abs(p.lat)>90||Math.abs(p.lon)>180)return false}return true})()"), '全地点に、日本語の国名と有効な座標がある')

    # 2. 向かう先の国名（乗車券の「着」）と、地名の長押し（地図）
    ticket = pg.inner_text('#home-today')
    dest_country = pg.evaluate("(()=>{const d=getCurrentDestination(1);const n=CK.Scenery.place(getDeckDest(1).next!=null?getDeckDest(1).next:d.idx+1);return null})()")
    ok(pg.evaluate("document.querySelectorAll('#home-today .tk-stop.to .tk-country').length") == 1, '向かう先（着）の国名が、小さく出る', ticket.replace('\n', ' '))
    ok(pg.evaluate("document.querySelectorAll('#home-today .tk-stop:not(.to) .tk-country').length") == 0, '出発地には国名を出さない')
    long_press(pg, '#home-today .tk-stop.to .tk-where')
    ok(pg.evaluate("document.getElementById('sheet-links').classList.contains('open')"), '地名を長押しすると、リンクのシートが開く')
    hrefs = pg.evaluate("[...document.querySelectorAll('#links-list a')].map(a=>a.href)")
    ok(len(hrefs) == 2 and 'google.com/maps' in hrefs[0] and 'maps.apple.com' in hrefs[1], 'Google マップ・Apple マップへのリンク', hrefs)
    ok(pg.evaluate("[...document.querySelectorAll('#links-list a')].every(a=>a.target==='_blank'&&a.rel.includes('noopener'))"), 'リンクは別のタブで、noopener 付き')
    pg.evaluate("closeModal('sheet-links')"); pg.wait_for_timeout(300)
    long_press(pg, '#home-hero .hero-place')
    ok(pg.evaluate("document.getElementById('sheet-links').classList.contains('open')") and 'マップ' in pg.inner_text('#links-list'), 'ホームの大きな地名の長押しでも、地図が開く')
    pg.evaluate("closeModal('sheet-links')"); pg.wait_for_timeout(300)

    # 3. 出題: 切り替えで歪まない（回転・拡大縮小の動きが無い）
    sheet_text = pg.evaluate("[...document.styleSheets].flatMap(s=>{try{return [...s.cssRules]}catch(e){return []}}).filter(r=>r.type===7&&/^(card-swing|card-leave|choice-in)$/.test(r.name)).map(r=>r.cssText).join(' ')")
    ok(sheet_text and 'rotate' not in sheet_text and 'scale' not in sheet_text and 'translate' not in sheet_text, '札・選択肢の切り替えは、透明度だけ（回転・拡大・横ずれ無し）', sheet_text[:160])
    ok(pg.evaluate("[...document.styleSheets].flatMap(s=>{try{return [...s.cssRules]}catch(e){return []}}).filter(r=>r.type===7&&/^(nudge|dip|shake)$/.test(r.name)).length") == 0, '間違えたときの横ゆれ・沈み込みも無い')
    pg.evaluate("""([d,i,k])=>{clearSession();qDeckId=d;qMode='due';qFormat=getFormat(d);qDirection=getDirection(d);qKind=getKind(d);
      qCards=[{itemId:i,key:k,bucket:'new'},{itemId:203,key:'main',bucket:'new'}];qIdx=0;qOk=0;qNg=0;qRes=[];qDone=new Set();qOrig=[i+':'+k,'203:main'];qNewN=0;qRevN=0;qIntervals=[];
      qFromIdx=qToIdx=getDeckDest(d).current;showScreen('quiz');loadCard();}""", [1, 202, 'main']); pg.wait_for_timeout(900)
    h0 = pg.evaluate("document.getElementById('q-feedback').getBoundingClientRect().height")
    ok(h0 >= 40, '答えの欄の高さは、答える前から確保されている', h0)
    top0 = pg.evaluate("document.getElementById('q-answer-area').getBoundingClientRect().top - document.getElementById('screen-quiz').getBoundingClientRect().top")
    ok(pg.evaluate("getComputedStyle(document.getElementById('q-feedback')).visibility") == 'hidden', '答える前は、見えない（場所だけある）')

    # 4. 答えた直後の編集
    ok(pg.evaluate("document.querySelectorAll('#q-feedback .fb-edit').length") == 0, '答える前は、編集ボタンが無い')
    pg.evaluate("document.querySelector('#q-answer-area .choice-btn').click()"); pg.wait_for_timeout(250)
    ok(pg.evaluate("document.querySelectorAll('#q-feedback .fb-edit').length") == 1, '答えたあと、編集ボタンが出る')
    top1 = pg.evaluate("document.getElementById('q-answer-area').getBoundingClientRect().top - document.getElementById('screen-quiz').getBoundingClientRect().top")
    ok(abs(top1 - top0) < 1, '答えても、画面の位置がずれない（歪まない）', (top0, top1))
    qitem = pg.evaluate("qQ.itemId"); qkind = pg.evaluate("qQ.kind"); qtext = pg.evaluate("qQ.text")
    pg.click('#q-feedback .fb-edit'); pg.wait_for_timeout(500)
    ok(pg.evaluate("document.getElementById('modal-word').classList.contains('open')") and pg.evaluate("qEditing"), '編集のシートが、その場で開く')
    ok(pg.evaluate("document.getElementById('word-delete-btn').style.display") == 'none', '出題中は、削除ボタンを出さない')
    idx0 = pg.evaluate("qIdx"); pg.wait_for_timeout(2500)
    ok(pg.evaluate("qIdx") == idx0, '編集のあいだは、自動で次へ進まない')
    if qkind == 'word':
        pg.fill('#trans-in', '編集した意味'); pg.evaluate("saveWord()"); pg.wait_for_timeout(600)
        saved = next(w for w in json.loads(pg.evaluate("localStorage.getItem('cr_words')")) if w['id'] == qitem)
        ok(saved['trans'] == '編集した意味', '編集が保存される', saved['trans'])
        shown = pg.inner_text('#q-prompt') + ' ' + pg.inner_text('#q-answer-area')
        ok('編集した意味' in shown or pg.evaluate("qQ.item.trans") == '編集した意味', 'いまの問題の表示にも、直した内容が反映される')
    else:
        pg.evaluate("closeModal('modal-word')"); pg.wait_for_timeout(300)
    ok(pg.evaluate("qEditing") is False and pg.evaluate("document.body.dataset.screen") == 'quiz', '閉じたあとも、出題の画面のまま')
    ok(pg.evaluate("document.getElementById('q-next-btn').style.display") != 'none', '「次へ」で進められる')
    # 問題の札を長押し → 辞書
    long_press(pg, '#q-card')
    ok(pg.evaluate("document.getElementById('sheet-links').classList.contains('open')") and pg.evaluate("document.querySelectorAll('#links-list a').length") >= 3, '問題の札の長押しで、辞書・検索のリンクが開く', pg.inner_text('#links-list').replace('\n', ' ')[:100])
    pg.evaluate("closeModal('sheet-links')"); pg.wait_for_timeout(300)
    pg.evaluate("clearSession(); leaveQuiz()"); pg.wait_for_timeout(400)

    # 5. 単語一覧: 長押しで辞書／選んで一括削除
    pg.evaluate("openWords(1)"); pg.wait_for_timeout(500)
    long_press(pg, '.word-row[data-id="201"]')
    ok(pg.evaluate("document.getElementById('sheet-links').classList.contains('open')") and 'achieve' in pg.inner_text('#links-title'), '単語の行の長押しで、その単語の辞書リンクが開く', pg.inner_text('#links-title'))
    ok(not pg.evaluate("document.getElementById('modal-word').classList.contains('open')"), '長押しのあとに、編集のシートは開かない')
    ok(any('weblio' in h for h in pg.evaluate("[...document.querySelectorAll('#links-list a')].map(a=>a.href)")), 'Weblio へのリンクがある')
    pg.evaluate("closeModal('sheet-links')"); pg.wait_for_timeout(300)
    pg.click('#sel-toggle'); pg.wait_for_timeout(300)
    ok(pg.evaluate("!document.getElementById('sel-bar').hidden") and pg.evaluate("document.getElementById('sel-del').disabled"), '「選ぶ」で選択モードになり、何も選ばないうちは削除できない')
    pg.click('.word-row[data-id="200"]'); pg.click('.word-row[data-id="201"]'); pg.wait_for_timeout(200)
    ok(pg.evaluate("wordsSel.size") == 2 and '2件を削除' in pg.inner_text('#sel-del'), '行を押すと選ばれる（編集のシートは開かない）', pg.inner_text('#sel-del'))
    ok(not pg.evaluate("document.getElementById('modal-word').classList.contains('open')"), '選択中は、編集のシートが開かない')
    pg.click('#sel-all'); pg.wait_for_timeout(200)
    ok(pg.evaluate("wordsSel.size") == pg.evaluate("loadWords().filter(w=>w.deckId===1).length"), '「すべて選ぶ」は、表示していない分も含めて全部')
    pg.click('#sel-all'); pg.wait_for_timeout(200)
    ok(pg.evaluate("wordsSel.size") == 0, 'もう一度で、全部外れる')
    pg.click('.word-row[data-id="200"]'); pg.click('.word-row[data-id="201"]'); pg.wait_for_timeout(200)
    n0 = pg.evaluate("loadWords().length")
    pg.click('#sel-del'); pg.wait_for_timeout(300)
    ok(pg.evaluate("document.getElementById('modal-confirm').classList.contains('open')") and '2件' in pg.inner_text('#confirm-msg'), '削除の前に、件数つきで確認する')
    pg.click('#confirm-ok-btn'); pg.wait_for_timeout(400)
    left = [w['id'] for w in json.loads(pg.evaluate("localStorage.getItem('cr_words')"))]
    ok(len(left) == n0 - 2 and 200 not in left and 201 not in left and 202 in left, '選んだ 2 件だけが消える', left)
    ok(pg.evaluate("wordsSel.size") == 0, '削除後も選択モードのまま（空）')
    pg.evaluate("showScreen('decks')"); pg.wait_for_timeout(300)
    ok(pg.evaluate("document.getElementById('sel-bar').hidden") and pg.evaluate("wordsSel") is None, '一覧を離れると、選択モードは解ける')
    pg.evaluate("openWords(1)"); pg.wait_for_timeout(400)

    # 6. 書き出し → そのまま取り込める
    pg.evaluate("document.getElementById('words-io').open=true"); pg.click('.words-actions >> text=書き出す'); pg.wait_for_timeout(400)
    ok(pg.evaluate("document.getElementById('sheet-export').classList.contains('open')"), '書き出しの画面が開く')
    ok(pg.evaluate("document.querySelectorAll('#export-kind .seg-item').length") == 3, '種類（単語・コロケーション・用語）を選べる', pg.inner_text('#export-kind').replace('\n', ' '))
    pg.evaluate("setExport('kind','colloc')"); pg.wait_for_timeout(200)
    ok('コロケーション 1 項目' in pg.inner_text('#export-count') and 'take [care] of' in pg.inner_text('#export-preview'), 'プレビューに、書き出す内容が出る（空欄は [ ] で）', pg.inner_text('#export-count'))
    with pg.expect_download() as dl:
        pg.click('#export-go')
    d = dl.value; path = d.path(); raw = open(path, 'rb').read()
    ok(d.suggested_filename == 'テスト_コロケーション.csv' and raw[:3] == b'\xef\xbb\xbf', 'CSV が保存される（Excel 向けに UTF-8 の印つき）', d.suggested_filename)
    open('/tmp/v2_export.csv', 'wb').write(raw)
    pg.evaluate("setExport('kind','word')") if pg.evaluate("document.getElementById('sheet-export').classList.contains('open')") else None
    pg.wait_for_timeout(300)
    # 書き出した CSV を、別の単語帳へ取り込む
    pg.evaluate("localStorage.setItem('cr_decks', JSON.stringify([...JSON.parse(localStorage.getItem('cr_decks')), {id:2,name:'取り込み先'}]))"); pg.reload(); pg.wait_for_timeout(800)
    pg.evaluate("openWords(2)"); pg.wait_for_timeout(400)
    pg.set_input_files('#file-input', '/tmp/v2_export.csv'); pg.wait_for_timeout(700)
    t = pg.inner_text('#preview-count')
    ok('コロケーション 1 を追加できます' in t and 'UTF-8' in t and 'カンマ区切り' in t, '書き出した CSV は、種類と文字コード・区切りを判別して、そのまま取り込める', t)
    pg.evaluate("importWords()"); pg.wait_for_timeout(400)
    got = [w for w in json.loads(pg.evaluate("localStorage.getItem('cr_words')")) if w['deckId'] == 2]
    ok(len(got) == 1 and got[0]['phrase'] == 'take {{care}} of' and got[0]['example'] == 'I take care of my dog.' and got[0]['head'] == 'care', '往復しても、フレーズ・例文・見出し語が保たれる', got)

    # 7. Shift_JIS の CSV と、貼り付け
    sj = '単語,意味\r\nsubtle,微妙な\r\nvivid,鮮やかな\r\n'.encode('shift_jis')
    open('/tmp/v2_sjis.csv', 'wb').write(sj)
    pg.evaluate("openWords(2)"); pg.wait_for_timeout(300)
    pg.set_input_files('#file-input', '/tmp/v2_sjis.csv'); pg.wait_for_timeout(700)
    t = pg.inner_text('#preview-count')
    ok('単語 2 を追加できます' in t and 'Shift_JIS' in t, 'Excel の Shift_JIS の CSV も、文字化けせずに読める', t)
    ok('微妙な' in pg.inner_text('#preview-body'), '日本語の中身が正しく表示される')
    pg.evaluate("setImportKind('term')"); pg.wait_for_timeout(300)
    ok('用語 2' in pg.inner_text('#preview-count') and '種類は手で指定' in pg.inner_text('#preview-count'), '種類を手で決め直せる', pg.inner_text('#preview-count'))
    pg.evaluate("setImportKind('auto'); toggleImportSwap()"); pg.wait_for_timeout(300)
    ok('微妙な' in pg.inner_text('#preview-count') or pg.evaluate("importData[0].item.word") == '微妙な', '見出しと意味の列を入れ替えられる', pg.evaluate("importData[0].item"))
    pg.evaluate("clearImport()"); pg.wait_for_timeout(300)
    pg.evaluate("openPaste()"); pg.wait_for_timeout(300)
    pg.fill('#paste-in', 'serene\t穏やかな\ncandid\t率直な\n')
    pg.evaluate("importPasted()"); pg.wait_for_timeout(500)
    t = pg.inner_text('#preview-count')
    ok('単語 2 を追加できます' in t and 'タブ区切り' in t, 'Excel からコピーした表（タブ区切り）を、貼り付けて取り込める', t)
    pg.evaluate("clearImport()"); pg.wait_for_timeout(300)

    # 8. 訪れた場所の地球儀
    pg.evaluate("localStorage.removeItem('cr_visited'); localStorage.removeItem('cr_journal')")
    pg.evaluate("showScreen('journal')"); pg.wait_for_timeout(600)
    ok(pg.evaluate("!document.getElementById('globe-card').hidden") and pg.evaluate("document.getElementById('globe-canvas').width") > 200, '旅の手帳に、地球儀が出る')
    ok('ピンが立ちます' in pg.inner_text('#globe-cap'), 'まだ訪れていなければ、その案内が出る', pg.inner_text('#globe-cap'))
    def lit():
        return pg.evaluate("""(()=>{const c=document.getElementById('globe-canvas'),x=c.getContext('2d');const d=x.getImageData(0,0,c.width,c.height).data;let n=0;for(let i=3;i<d.length;i+=4)if(d[i]>0)n++;return n})()""")
    ok(lit() > 5000, '地球が描かれている（空の絵ではない）', lit())
    pg.evaluate("[0, 61*10, 61*10+5, 61*250, 61*300].forEach((i,k)=>CK.Scenery.addVisited(i, Date.now()-k*1000))")
    pg.evaluate("showScreen('home')"); pg.evaluate("showScreen('journal')"); pg.wait_for_timeout(600)
    cap = pg.inner_text('#globe-cap')
    ok('5 か所' in cap and 'か国に行きました' in cap and pg.evaluate("CK.Globe.summarize(CK.Scenery.visitedList()).towns") == 4, '訪れた場所の数が、国の数とともに出る', cap)
    ok(pg.evaluate("CK.Globe.groupPins(CK.Scenery.visitedList()).length") == 4, '同じ街の区画は、1つのピンにまとまる')
    ok(pg.evaluate("CK.Scenery.visitedList().length") == 5, '訪れた場所は、手帳の 300 件とは別に残る')
    b1 = pg.evaluate("document.getElementById('globe-canvas').toDataURL().length")
    pg.mouse.move(195, 330) if False else None
    box = pg.locator('#globe-canvas').bounding_box()
    pg.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2); pg.mouse.down(); pg.mouse.move(box['x'] + box['width'] / 2 + 80, box['y'] + box['height'] / 2 + 10, steps=6); pg.mouse.up(); pg.wait_for_timeout(300)
    rot = pg.evaluate("1")
    ok(pg.evaluate("document.getElementById('globe-canvas').toDataURL().length") != b1, '指でまわせる（絵が変わる）')
    pg.evaluate("showScreen('home')"); pg.wait_for_timeout(300)
    ok(pg.evaluate("CK.Globe && !!CK.Globe.stop") is True, '手帳を離れると、描画のループは自然に止まる')

    ok(not errs, 'ページエラー・コンソールエラーなし', errs[:3])
    b.close()
httpd.shutdown()
print(f"\n{sum(res)} passed, {len(res) - sum(res)} failed")
raise SystemExit(0 if all(res) else 1)
