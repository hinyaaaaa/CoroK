#!/usr/bin/env python3
"""表の種類の自動判別の通し検査（実ブラウザ）: コロケーション／単語の一義一答（日本語, 英語）／6列（コロケーション＋単語）／
世界史・古文の用語。「表の書き方」は押すと開く。同じ表をもう一度取り込んでも増えない。使い方: python3 tests/test_autodetect.py"""
import functools, http.server, json, os, socketserver, sys, tempfile, threading
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8771
TMP = tempfile.mkdtemp()
res = []
def ok(c, n, x=''):
    res.append(bool(c)); print(('PASS ' if c else 'FAIL ') + n + (('  ' + str(x)) if x != '' else ''))
def csv(name, lines):
    p = os.path.join(TMP, name); open(p, 'wb').write(('\ufeff' + '\r\n'.join(lines) + '\r\n').encode('utf-8')); return p

colloc = csv('colloc.csv', ['No,コロケーション,意味,例文,元の単語',
    '1,{{create}} new ways of living,新しい生き方を生み出す,Technological change will create new ways of living.,create',
    '2,{{increase}} by 1.9 percent,1.9％増加する,GDP increased.,increase',
    '3,{{false}} information,誤った情報,False information.,FALSE'])
words = csv('words.csv', ['日本語,英語', 'を創り出す,create', 'を引き起こす,create', '増加する（⇔   decrease ⇒ 223）,increase', 'を増やす,increase', 'を所有している,own'])
six = csv('six.csv', ['No,コロケーション,意味,例文,元の単語,単語の意味',
    '1,{{create}} new ways,新しい生き方を生み出す,It will create new ways.,create,を創り出す',
    '2,{{create}} a problem,問題を起こす,It may create a problem.,create,を創り出す',
    '3,{{own}} a hotel,ホテルを所有する,He owns a hotel.,own,を所有している'])
terms = csv('terms.csv', ['No,用語,説明', '1,ポツダム宣言,1945年に日本へ無条件降伏を求めた共同宣言', '2,桶狭間の戦い,織田信長が今川義元を破った'])
kogo = csv('kogo.csv', ['古語,現代語訳', 'いと,とても', 'あはれなり,しみじみとした趣がある'])

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.TCPServer.allow_reuse_address = True
httpd = socketserver.TCPServer(('127.0.0.1', PORT), functools.partial(Q, directory=ROOT))
threading.Thread(target=httpd.serve_forever, daemon=True).start()

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, service_workers='block')
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    pg.route('**/*', lambda r: r.continue_() if r.request.url.startswith(f'http://127.0.0.1:{PORT}') else r.abort())
    pg.goto(f'http://127.0.0.1:{PORT}/index.html'); pg.wait_for_timeout(700)
    pg.evaluate("localStorage.setItem('cr_decks', JSON.stringify([{id:1,name:'テスト',createdAt:1,kind:'mixed'}]))"); pg.reload(); pg.wait_for_timeout(700)
    words_ = lambda: pg.evaluate("JSON.parse(localStorage.getItem('cr_words')||'[]')")
    preview = lambda f: (pg.set_input_files('#file-input', f), pg.wait_for_timeout(600), pg.inner_text('#preview-count'))[2]
    def do_import():
        pg.evaluate("importWords()"); pg.wait_for_timeout(400)

    # 「表の書き方」: 単語帳のタブと、単語帳の中。押すと開く
    pg.evaluate("showScreen('decks')"); pg.wait_for_timeout(300)
    ok(pg.evaluate("!document.querySelector('#guide-decks details').open"), '単語帳のタブ: 表の書き方は、はじめは閉じている')
    pg.click('#guide-decks summary'); pg.wait_for_timeout(250)
    ok(pg.evaluate("document.querySelector('#guide-decks details').open") and '元の単語' in pg.inner_text('#guide-decks') and '日本語' in pg.inner_text('#guide-decks'), '単語帳のタブ: 押すと表の例が開く')
    pg.screenshot(path=os.path.join(TMP, 'guide.png'), full_page=True)
    pg.evaluate("openWords(1)"); pg.wait_for_timeout(300)
    ok(pg.query_selector('#guide-words details') is not None and not pg.evaluate("document.querySelector('#guide-words details').open"), '単語帳の中: 表の書き方がある（閉じている）')
    ok(pg.query_selector('#table-guide') is None, '取り込みのプレビューには、表の書き方を置かない')

    # コロケーション
    t = preview(colloc)
    ok('コロケーション 3 を追加できます' in t and 'コロケーション。見出しから判別' in t, '修正版コロケーションCSVは、コロケーションと判別する', t)
    do_import(); w = words_()
    ok(len(w) == 3 and all(x['kind'] == 'colloc' for x in w) and w[0]['head'] == 'create' and w[0]['example'].startswith('Technological'), 'コロケーション3件（例文・元の単語つき）', [x['kind'] for x in w])
    ok(any(x.get('head') == 'false' for x in w), 'Excel が変えた FALSE は false に戻る', [x.get('head') for x in w])
    t = preview(colloc); ok('重複 3 件は除きます' in t and 'コロケーション 0' in t, '同じCSVをもう一度選んでも、重複は取り込まない', t)
    pg.evaluate("clearImport()")

    # 単語の一義一答（日本語, 英語）
    t = preview(words)
    ok('単語 5 を追加できます' in t and '単語（一義一答）。見出しから判別' in t, '分割済み単語リスト（日本語, 英語）は、単語の一義一答と判別する', t)
    do_import(); w = [x for x in words_() if x['kind'] == 'word']
    cr = [x for x in w if x['word'] == 'create']
    ok(len(w) == 5 and len(cr) == 2 and {x['trans'] for x in cr} == {'を創り出す', 'を引き起こす'}, '同じ単語の別の意味が、別の項目として入る', [(x['word'], x['trans']) for x in w])
    ok(any(x['trans'] == '増加する（⇔ decrease ⇒ 223）' for x in w), '連続する空白は1つになる')
    # 誤答の選択肢に、同じ単語の別の意味を出さない
    ds = pg.evaluate("(() => { const c = loadWords().find(w => w.word === 'create' && w.trans === 'を創り出す'); const out = new Set(); for (let i = 0; i < 40; i++) getDistractors(c.deckId, c.id, 'trans', c.trans, 3).forEach(x => out.add(x)); return [...out]; })()")
    ok('を引き起こす' not in ds and len(ds) > 0, '4択の誤答に、同じ単語の別の意味（を引き起こす）は出ない', ds)
    pg.evaluate("clearImport()")

    # 6列: コロケーション＋単語（まっさらな単語帳に入れる）
    pg.evaluate("saveDecks(loadDecks().concat([{id:2,name:'6列',createdAt:2,kind:'mixed'}])); openWords(2)"); pg.wait_for_timeout(300)
    t = preview(six)
    ok('単語 2・コロケーション 3 を追加できます' in t and '単語＋コロケーション' in t and '重複 1 件' in t, '6列の表は、コロケーションと単語の両方と判別する（同じ単語・意味は1つ）', t)
    do_import(); w = [x for x in words_() if x['deckId'] == 2]
    new_w = [x for x in w if x['kind'] == 'word' and x['word'] == 'create']
    co = [x for x in w if x['kind'] == 'colloc']
    ok(len(w) == 5 and len(new_w) == 1 and new_w[0]['trans'] == 'を創り出す' and len(co) == 3 and all(x['head'] in ('create', 'own') for x in co), '元の単語は単語（create ⇔ を創り出す）として1つ、コロケーションは3つ入る', [(x['kind'], x.get('word') or x.get('phrase')) for x in w])
    pg.evaluate("clearImport(); openWords(1)"); pg.wait_for_timeout(200)

    # 世界史・古文
    t = preview(terms); ok('用語 2 を追加できます' in t, '世界史の用語（用語・説明）は用語と判別する', t); do_import()
    ok(len([x for x in words_() if x['kind'] == 'term']) == 2, '用語が2件入る')
    t = preview(kogo); ok('単語 2 を追加できます' in t, '古文（古語・現代語訳）は単語の一義一答と判別する', t); do_import()
    ok(any(x['kind'] == 'word' and x['word'] == 'いと' for x in words_()), '古語が単語として入る')

    # 見た目: 表の書き方（開いた状態）
    pg.evaluate("showScreen('decks')"); pg.wait_for_timeout(200)
    ok(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), '単語帳のタブ: 横にはみ出さない（表の書き方を開いたとき）')
    ok(not errs, 'ページエラーなし', errs)
    print(os.path.join(TMP, 'guide.png'))
    b.close()
httpd.shutdown()
n_ok = sum(res); print(f'\n{n_ok} passed, {len(res) - n_ok} failed'); sys.exit(0 if all(res) else 1)
