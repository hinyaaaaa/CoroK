#!/usr/bin/env python3
"""通し検査（実ブラウザ）: 単語／コロケーション／用語の切り替え、用語の追加・取り込み・出題、答え方と向きの自動判断、
自己評価を入力させないこと。使い方: python3 tests/test_kinds.py"""
import functools, http.server, json, os, socketserver, tempfile, threading, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8773
TMP = tempfile.mkdtemp()
res = []
def ok(c, n, x=''):
    res.append(bool(c)); print(('PASS ' if c else 'FAIL ') + n + (('  ' + str(x)) if x != '' else ''))

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.TCPServer.allow_reuse_address = True
httpd = socketserver.TCPServer(('127.0.0.1', PORT), functools.partial(Q, directory=ROOT))
threading.Thread(target=httpd.serve_forever, daemon=True).start()

NOW = int(time.time() * 1000); DAY = 86400000
def card(stab, state=2, due_days=-1):
    return {'due': NOW + due_days * DAY, 'stability': stab, 'difficulty': 5, 'elapsed_days': 0, 'scheduled_days': max(1, int(stab)), 'reps': 3, 'lapses': 0,
            'learning_steps': 0, 'state': state, 'last_review': NOW - (abs(due_days) + stab) * DAY}
words = [{'id': 200 + i, 'deckId': 1, 'kind': 'word', 'word': w, 'trans': t, 'memo': ''} for i, (w, t) in enumerate(
    [('believe', '信じる'), ('achieve', '達成する'), ('reluctant', '気が進まない'), ('mandatory', '義務の'), ('ambiguous', 'あいまいな'), ('inevitable', '避けられない')])]
words[0]['srs'] = {'main': card(30)}      # 定着している → 入力（意味→単語）
words[1]['srs'] = {'main': card(1.5)}     # まだ弱い → 4択（単語→意味）
colloc = [{'id': 100 + i, 'deckId': 1, 'kind': 'colloc', 'phrase': p, 'trans': t, 'example': '', 'head': 'decision', 'memo': ''} for i, (p, t) in enumerate(
    [('{{make}} a decision', '決断する'), ('{{reach}} a decision', '結論に達する'), ('{{take}} a decision', '決定を下す'), ('{{pay}} attention', '注意を払う')])]
terms = [{'id': 300 + i, 'deckId': 1, 'kind': 'term', 'term': t, 'trans': d, 'memo': ''} for i, (t, d) in enumerate([
    ('DNA|デオキシリボ核酸', '遺伝情報を担う二重らせん状の核酸'), ('RNA', 'リボースを含む一本鎖の核酸'), ('ATP', 'エネルギーを受け渡す物質'),
    ('ミトコンドリア', '呼吸でATPをつくる細胞小器官'), ('ゴルジ体', 'タンパク質を加工して送り出す小器官'), ('リボソーム', 'タンパク質を合成する小さな粒')])]
terms[2]['srs'] = {'recall': card(10)}    # 用語を思い出す：定着 → 入力
seed = {'cr_decks': [{'id': 1, 'name': '混合'}, {'id': 2, 'name': '単語だけ'}],
        'cr_words': words + colloc + terms + [{'id': 900, 'deckId': 2, 'kind': 'word', 'word': 'solo', 'trans': 'ひとり', 'memo': ''}],
        'cr_settings': {}}

def current(pg):
    return pg.evaluate("({kind:qQ.kind,key:qQ.key,format:qQ.format,dir:qQ.dir||null,mode:qQ.mode||null,id:qQ.itemId,correct:qQ.correct,n:(qQ.choices||[]).length,label:qQ.label})")
def answer(pg, right=True):
    q = current(pg)
    pg.wait_for_timeout(520)
    if q['format'] == 'choice':
        vals = pg.evaluate("[...document.querySelectorAll('#q-answer-area .choice-btn')].map(b=>b.dataset.value)")
        good = pg.evaluate("(vs)=>vs.filter(v=>judgeQ(qQ,v))", vals)
        pick = good[0] if right else [v for v in vals if v not in good][0]
        pg.evaluate("(v)=>{[...document.querySelectorAll('#q-answer-area .choice-btn')].find(b=>b.dataset.value===v).click()}", pick)
    else:
        ans = pg.evaluate("qQ.kind==='colloc' ? (qQ.key==='pick' ? [qQ.answers[0]] : qQ.answers.map(a=>a[0])) : [qQ.correct]")
        for i in range(pg.evaluate("qInputs.length")):
            pg.fill(f'#q-answer-area input >> nth={i}', ans[i] if right else 'zzz')
        pg.click('#q-check-btn')
    pg.wait_for_timeout(150)
    return q
def ask(pg, deck, item, key, **opt):
    """指定した1枚だけを出題する（採点・保存は本番と同じ道を通る）"""
    pg.evaluate("""([d,i,k])=>{clearSession();qDeckId=d;qMode='due';qFormat=getFormat(d);qDirection=getDirection(d);qKind=getKind(d);
      qCards=[{itemId:i,key:k,bucket:'review'}];qIdx=0;qOk=0;qNg=0;qRes=[];qDone=new Set();qOrig=[i+':'+k];qNewN=0;qRevN=0;qIntervals=[];
      qFromIdx=qToIdx=getDeckDest(d).current;showScreen('quiz');loadCard();}""", [deck, item, key])
    pg.wait_for_timeout(450)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
    ctx.add_init_script("window.__CK_LOAD_OVERRIDE={sessionSize:20,newCardsPerDay:50,reviewMax:200,dailyCap:100000}")
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
    pg.on('console', lambda m: errs.append('console:' + m.text[:200]) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    pg.route('**/*', lambda r: r.continue_() if r.request.url.startswith(f'http://127.0.0.1:{PORT}') else r.abort())
    pg.goto(f'http://127.0.0.1:{PORT}/index.html')
    pg.evaluate("(s)=>{localStorage.clear();for(const k in s)localStorage.setItem(k,JSON.stringify(s[k]));localStorage.setItem('cr_last_deck','1')}", seed)
    pg.reload(); pg.wait_for_timeout(800)
    ls = lambda k: pg.evaluate("(k)=>JSON.parse(localStorage.getItem(k)||'null')", k)

    # 1. 学習のモード切り替え（ホーム）: 暗記（単語＋用語）／コロケーション
    kinds = pg.evaluate("[...document.querySelectorAll('.kind-seg .kind-item')].map(b=>b.textContent)")
    ok(kinds == ['暗記', 'コロケーション'], 'ホーム: 暗記／コロケーション の切り替えが出る', kinds)
    ok(pg.evaluate("[...document.querySelectorAll('.kind-seg .kind-item')].every(b=>b.getBoundingClientRect().height>=44)"), '切り替えの高さは 44px 以上')
    ok(pg.evaluate("document.querySelector('.kind-item.active').dataset.kind") == 'memo', '未選択のときは、項目の多いほう（暗記: 単語6＋用語6）')
    cards = pg.evaluate("planFor(1).cards")
    ok(cards and all(200 <= c['itemId'] < 100000 and not (100 <= c['itemId'] < 200) for c in cards), '暗記モード: コロケーションは出ない')
    pg.click('.kind-item[data-kind="colloc"]'); pg.wait_for_timeout(300)
    ok(ls('cr_decks')[0].get('optKind') == 'colloc', 'コロケーションを選ぶと単語帳に保存される')
    cards = pg.evaluate("planFor(1).cards")
    ok(len(cards) == 4 and all(100 <= c['itemId'] < 200 for c in cards), 'コロケーションだけで今日の旅程を組む（4項目）', len(cards))
    ok(pg.evaluate("document.querySelectorAll('#home-today .dots i').length") == 4 and pg.evaluate("document.querySelector('.kind-item.active').dataset.kind") == 'colloc', 'チケットの印がコロケーションの数・選択中の表示')
    pg.click('.kind-item[data-kind="memo"]'); pg.wait_for_timeout(250)
    ok(all(not (100 <= c['itemId'] < 200) for c in pg.evaluate("planFor(1).cards")), '暗記に戻すと、単語と用語だけ')
    pg.evaluate("selectDeck(2)"); pg.wait_for_timeout(300)
    ok(pg.evaluate("document.querySelectorAll('.kind-seg').length") == 1, '単語しかない単語帳にも、切り替えを出す')
    pg.click('.kind-item[data-kind="colloc"]'); pg.wait_for_timeout(300)
    ok('コロケーションの項目は、まだありません' in pg.inner_text('#home-today'), '項目の無いモードは、その旨を出す', pg.inner_text('#home-today').replace('\n', ' '))
    pg.evaluate("setDeckOpt(2,'optKind','memo'); selectDeck(1)"); pg.wait_for_timeout(300)
    # 以降は種類を細かく指定して確かめる（テスト専用の差し込み。画面では選べない）
    pg.evaluate("window.__CK_LOAD_OVERRIDE.kind='all'")

    # 2. 用語の出題（新規: 説明を選ぶ・4択）。自己評価は入力させない
    pg.evaluate("window.__CK_LOAD_OVERRIDE.kind='term'")
    pg.evaluate("clearSession(); startQuizDeck(1,true)"); pg.wait_for_timeout(700)
    q = current(pg)
    ok(q['kind'] == 'term' and q['key'] == 'define' and q['format'] == 'choice' and q['n'] == 4 and q['mode'] == 'define', '新しい用語は「説明を選ぶ」の4択', q)
    ok(pg.evaluate("document.querySelectorAll('#q-prompt').length") == 1 and pg.evaluate("document.getElementById('q-prompt').textContent.length") > 0, '用語が問題として表示される', pg.inner_text('#q-prompt'))
    ids = pg.evaluate("qCards.map(c=>c.itemId)")
    ok(set(ids) == {300, 301, 302, 303, 304, 305}, '用語6項目すべてが旅程に入る', ids)
    ui_text = pg.inner_text('#screen-quiz')
    ok(not any(w in ui_text for w in ['自信', 'わかった', 'わからない', '簡単', '難しい', 'Easy', 'Hard']), '出題画面に自己評価の入力欄・文言が無い')
    ok(pg.evaluate("document.querySelectorAll('#screen-quiz input[type=range], #screen-quiz [data-grade], #screen-quiz .grade-btn').length") == 0, '評価ボタン・スライダーが無い（問題を解くだけ）')
    ans = answer(pg, True); pg.wait_for_timeout(300)
    saved = next(w for w in ls('cr_words') if w['id'] == ans['id'])
    st = saved['srs']['define']
    ok(st['state'] != 0 and st['reps'] >= 1 and 'recall' not in saved['srs'], '正解 → srs.define に FSRS の状態が保存される（recall は別）', {k: st[k] for k in ('state', 'reps', 'stability')})
    ok(ls('cr_qstats').get('speed:choice', {}).get('n') == 1, '回答時間の速さが記録される（採点を、その人の速さで補正するため）', ls('cr_qstats'))
    # 評価は自動: 新規の4択は Easy にならない（当てずっぽうを高く評価しない）
    from math import isfinite
    ok(isfinite(st['stability']) and st['stability'] < 12, '新規の4択の正解は Easy 扱いにならない（安定性が大きく伸びない）', round(st['stability'], 2))
    pg.evaluate("clearSession(); leaveQuiz()")

    # 3. 答え方・向きの自動判断（単語）
    pg.evaluate("window.__CK_LOAD_OVERRIDE.kind='all'")
    ask(pg, 1, 200, 'main'); q = current(pg)       # 定着（安定性 30 日）
    ok(q['format'] == 'input' and q['dir'] == 'm2w' and q['label'] == '意味', '定着した単語は 入力・意味→単語', q)
    ask(pg, 1, 201, 'main'); q = current(pg)       # まだ弱い（1.5 日）
    ok(q['format'] == 'choice' and q['dir'] == 'w2m' and q['label'] == '単語' and q['n'] == 4, '弱い単語は 4択・単語→意味', q)
    ask(pg, 1, 202, 'main'); q = current(pg)       # 新規
    ok(q['format'] == 'choice' and q['dir'] == 'w2m', '新しい単語は 4択・単語→意味', q)
    # 間違えたあとは、定着していた単語でも 4択に戻る
    ask(pg, 1, 200, 'main'); answer(pg, False); pg.wait_for_timeout(300)
    w0 = next(w for w in ls('cr_words') if w['id'] == 200)
    ok(w0['srs']['main']['retry'] == 1 and w0['srs']['main']['miss'] == 1, '入力で間違えると retry が付く')
    ask(pg, 1, 200, 'main'); q = current(pg)
    ok(q['format'] == 'choice', '間違えたあとの出し直しは 4択（見分ける）に戻る', q)
    # 選択肢は長さが近いものから選ばれる
    ask(pg, 1, 201, 'main'); lens = pg.evaluate("qQ.choices.map(c=>Array.from(c).length)")
    ok(max(lens) - min(lens) <= 6, '4択の選択肢は長さが近い（長さだけで当てられない）', lens)

    # 4. 用語を思い出す（入力）と、別の言い方
    ask(pg, 1, 302, 'recall'); q = current(pg)
    ok(q['kind'] == 'term' and q['key'] == 'recall' and q['format'] == 'input', '定着した用語の「用語を思い出す」は入力', q)
    ask(pg, 1, 300, 'recall'); q = current(pg)
    ok(q['format'] == 'choice' and q['n'] == 4 and q['mode'] == 'recall', '新しい「用語を思い出す」は4択', q)
    # 入力式でも、別の言い方（|）で答えて正解
    pg.evaluate("setDeckOpt(1,'optFmt','input')")
    ask(pg, 1, 300, 'recall'); q = current(pg)
    ok(q['format'] == 'input', '「入力」に固定すると、用語も入力で出る', q)
    pg.wait_for_timeout(520); pg.fill('#q-answer-area input', 'ｄｎａ'); pg.click('#q-check-btn'); pg.wait_for_timeout(200)
    ok(pg.evaluate("qRes[0]") is True, '全角・小文字でも正解（DNA）')
    ask(pg, 1, 300, 'recall'); pg.wait_for_timeout(520); pg.fill('#q-answer-area input', 'デオキシ リボ核酸'); pg.click('#q-check-btn'); pg.wait_for_timeout(200)
    ok(pg.evaluate("qRes[0]") is True, '別の言い方（デオキシリボ核酸）でも正解')
    ask(pg, 1, 300, 'recall'); pg.wait_for_timeout(520); pg.fill('#q-answer-area input', 'RNA'); pg.click('#q-check-btn'); pg.wait_for_timeout(200)
    ok(pg.evaluate("qRes[0]") is False and '正解' not in '' and 'DNA' in pg.inner_text('#q-feedback'), '誤答のとき正解（DNA）を見せる', pg.inner_text('#q-feedback'))
    ask(pg, 1, 300, 'define'); q = current(pg)
    ok(q['format'] == 'choice' and q['mode'] == 'define', '「説明を選ぶ」は、入力に固定しても4択（長い説明を打たせない）', q)
    pg.evaluate("setDeckOpt(1,'optFmt','auto')")

    # 5. 「4択に固定」の設定（くわしい設定の中）
    pg.evaluate("showScreen('home')"); pg.wait_for_timeout(300)
    pg.evaluate("openBoarding(1)"); pg.wait_for_timeout(500)
    ok(pg.evaluate("!!document.querySelector('#board-pass details.more')") and '答え方・向きを固定する' in pg.inner_text('#board-pass'), '学習のしかた: 答え方・向きは「固定する」にたたまれている')
    labels = pg.evaluate("[...document.querySelectorAll('#fmt-1 .seg-item')].map(b=>b.textContent.trim())")
    ok(labels == ['自動', '4択', '入力'] and pg.evaluate("document.querySelector('#fmt-1 .seg-item.active').textContent.trim()") == '自動', '答え方は 自動／4択／入力（既定は自動）', labels)
    pg.evaluate("document.querySelector('#board-pass details.more').open=true")
    pg.click('#fmt-1 .seg-item:nth-child(2)'); pg.wait_for_timeout(250)
    ok(ls('cr_decks')[0]['optFmt'] == 'choice', '4択に固定できる')
    pg.evaluate("closeModal('sheet-board')")
    ask(pg, 1, 200, 'main')
    pg.evaluate("setDeckOpt(1,'optFmt','choice')")
    # 固定の 4択でも、向きは自動で決まる
    pg.evaluate("(()=>{const ws=JSON.parse(localStorage.getItem('cr_words'));const w=ws.find(x=>x.id===200);delete w.srs.main.retry;w.srs.main.state=2;w.srs.main.stability=30;localStorage.setItem('cr_words',JSON.stringify(ws))})()")
    ask(pg, 1, 200, 'main'); q = current(pg)
    ok(q['format'] == 'choice' and q['dir'] == 'm2w', '4択に固定しても、定着した単語は 意味→単語（4択）', q)
    pg.evaluate("setDeckOpt(1,'optFmt','auto')")

    # 6. 用語を追加（シート）
    pg.evaluate("clearSession(); openWords(1)"); pg.wait_for_timeout(400)
    ok('用語' in pg.inner_text('#word-filters'), '項目の管理: 「用語」で絞り込める')
    pg.evaluate("setWordsFilter('term')"); pg.wait_for_timeout(200)
    ok(pg.evaluate("document.querySelectorAll('#word-list .word-row').length") == 6, '用語の絞り込み（6件）')
    pg.evaluate("openWordModal()"); pg.wait_for_timeout(450)
    ok(pg.evaluate("[...document.querySelectorAll('#edit-kind .seg-item')].map(b=>b.textContent.trim())") == ['単語', 'コロケーション', '用語'], '追加シート: 単語／コロケーション／用語')
    pg.click('#edit-kind .seg-item[data-kind="term"]'); pg.wait_for_timeout(150)
    ok(pg.is_visible('#term-in') and not pg.is_visible('#word-in') and pg.inner_text('#trans-label') == '説明', '用語を選ぶと 用語・説明 の入力欄になる')
    pg.fill('#term-in', 'ライソソーム'); pg.fill('#trans-in', '')
    pg.click('#modal-word .btn.primary'); pg.wait_for_timeout(200)
    ok(not any(w.get('term') == 'ライソソーム' for w in ls('cr_words')), '説明が空の用語は保存できない')
    pg.fill('#trans-in', '不要な物質を分解する細胞小器官'); pg.click('#modal-word .btn.primary'); pg.wait_for_timeout(300)
    added = [w for w in ls('cr_words') if w.get('term') == 'ライソソーム']
    ok(len(added) == 1 and added[0]['kind'] == 'term' and added[0]['trans'].startswith('不要') and 'word' not in added[0] and added[0]['createdAt'], '用語を保存（kind・term・trans）')
    pg.evaluate("openWordModal(%s)" % added[0]['id']); pg.wait_for_timeout(400)
    ok(pg.input_value('#term-in') == 'ライソソーム' and not pg.is_visible('#edit-kind'), '編集シートに用語が入る（種類は変えられない）')
    pg.evaluate("closeModal('modal-word')")

    # 7. 用語の表（CSV）を取り込む
    csv = '\ufeffNo,用語,説明,メモ\r\n1,TCP/IP,インターネットの基本的な通信規約,\r\n2,HTTP|ハイパーテキスト転送プロトコル,Web でデータをやり取りする規約,\r\n3,説明なし,,\r\n'
    path = os.path.join(TMP, 'terms.csv'); open(path, 'w', encoding='utf-8').write(csv)
    pg.evaluate("showScreen('data')"); pg.wait_for_timeout(400)
    pg.set_input_files('#file-input', path); pg.wait_for_timeout(900)
    pv = pg.inner_text('#preview-count')
    ok('用語' in pv and '2 用語' in pv and '1 行は取り込めません' in pv, '取り込みプレビュー: 用語の表として読む（2件取込・1行不可）', pv)
    before = len(ls('cr_words'))
    pg.evaluate("document.getElementById('import-deck-select').value='1'")
    pg.click('#import-preview .btn.primary'); pg.wait_for_timeout(500)
    after = ls('cr_words')
    imp = [w for w in after if w.get('term') in ('TCP/IP', 'HTTP|ハイパーテキスト転送プロトコル')]
    ok(len(after) == before + 2 and len(imp) == 2 and all(w['kind'] == 'term' for w in imp), '用語2件を取り込み（TCP/IP の / はそのまま）', len(after) - before)

    # 8. 表で書き出す機能は無い（v1.16.0 で廃止）
    ok(not pg.evaluate("typeof CK.IO.tablesForExport === 'function' || typeof exportTable === 'function'"), '表で書き出す部品は無い')

    ok(not errs, 'ページエラーなし', errs[:3])
    b.close()

bad = [i for i, r in enumerate(res) if not r]
print(f"\n{len(res) - len(bad)} passed, {len(bad)} failed")
raise SystemExit(1 if bad else 0)
