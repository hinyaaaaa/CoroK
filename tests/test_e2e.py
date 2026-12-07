#!/usr/bin/env python3
"""通し検査（実ブラウザ）: コロケーションの追加・取り込み → 今日の旅程 → 3種類の出題と採点 → FSRS の保存 →
間違えた問題の再出題 → 1日の量 → 保留 → 旅の手帳・cr_daily。使い方: python3 tests/test_e2e.py"""
import functools, http.server, json, os, socketserver, tempfile, threading, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8771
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
colloc = lambda i, ph, tr, ex='', head='decision': {'id': 100 + i, 'deckId': 1, 'kind': 'colloc', 'phrase': ph, 'trans': tr, 'example': ex, 'head': head, 'memo': ''}
items = [
    colloc(1, '{{make}} a decision', '決断する', 'She had to make a decision quickly.'),
    colloc(2, '{{reach}} a decision', '結論に達する', 'They reached a decision today.'),
    colloc(3, '{{take}} a decision', '決定を下す', ''),
    colloc(4, '{{pay}} attention', '注意を払う', 'Please pay attention to him.', 'attention'),
    colloc(5, '{{draw}} a conclusion', '結論を出す', '', 'conclusion'),
    colloc(6, '{{make/take}} a note', 'メモを取る', '', 'note'),
]
# 旧形式の単語（学習済み2・期限切れ、新規3）
words = [{'id': 200 + i, 'deckId': 1, 'word': w, 'trans': t, 'memo': ''} for i, (w, t) in enumerate([('believe', '信じる'), ('achieve', '達成する'), ('reluctant', '気が進まない'), ('mandatory', '義務の'), ('ambiguous', 'あいまいな')])]
for i in (0, 1):
    words[i].update({'state': 'review', 'ef': 2.2, 'interval': 12, 'reps': 4, 'lapses': 1, 'nextDue': NOW - 3 * DAY})
for w in words[2:]:
    w.update({'state': 'new', 'ef': 2.5, 'interval': 1, 'reps': 0, 'nextDue': 0, 'lapses': 0, 'learningStep': 0})
seed = {'cr_decks': [{'id': 1, 'name': '英語テスト', 'optFmt': 'input', 'optDir': 'm2w'}], 'cr_words': items + words, 'cr_settings': {}}
# 学習量は自動（js/core/load.js）。決まった量で確かめるため、テストだけ上限を差し込む
OVERRIDE = "window.__CK_LOAD_OVERRIDE={sessionSize:6,newCardsPerDay:20,reviewMax:200,retention:0.9,leechLimit:3,dailyCap:100000,kind:'all'}"

def answer_current(pg, right=True, fmt='input'):
    """いま出ている問題に答える。right=False なら必ず誤答"""
    q = pg.evaluate("({kind:qQ.kind,key:qQ.key,format:qQ.format,answers:qQ.answers,correct:qQ.correct,display:qQ.display,id:qQ.itemId})")
    pg.wait_for_timeout(520)   # 表示直後の誤タップ防止ロック（450ms）を待つ
    if q['format'] == 'choice':
        vals = pg.evaluate("[...document.querySelectorAll('#q-answer-area .choice-btn')].map(b=>b.dataset.value)")
        good = pg.evaluate("(vs)=>vs.filter(v=>judgeQ(qQ,v))", vals)
        pick = good[0] if right else [v for v in vals if v not in good][0]
        pg.click(f'#q-answer-area .choice-btn[data-value="{pick}"]')
    else:
        n = pg.evaluate("qInputs.length")
        if q['kind'] == 'word': ans = [q['correct']]
        elif q['key'] == 'pick': ans = [q['answers'][0]]
        else: ans = [a[0] for a in q['answers']]
        for i in range(n):
            pg.fill(f'#q-answer-area input >> nth={i}', ans[i] if right else 'zzz')
        pg.click('#q-check-btn')
    pg.wait_for_timeout(150)
    return q

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
    ctx.add_init_script(OVERRIDE)
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
    pg.on('console', lambda m: errs.append('console:' + m.text[:200]) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    pg.route('**/*', lambda r: r.continue_() if r.request.url.startswith(f'http://127.0.0.1:{PORT}') else r.abort())
    pg.goto(f'http://127.0.0.1:{PORT}/index.html')
    pg.evaluate("(s)=>{localStorage.clear();for(const k in s)localStorage.setItem(k,JSON.stringify(s[k]));}", seed)
    pg.reload(); pg.wait_for_timeout(700)
    ls = lambda k: pg.evaluate("(k)=>JSON.parse(localStorage.getItem(k)||'null')", k)

    # 1. ホーム: 今日の旅程
    home = pg.inner_text('#home-today')
    ok('6' in home and pg.evaluate("document.querySelectorAll('#home-today .dots i').length") == 6, 'ホーム: 今日の旅程（6問＝印が6つ）', home.replace('\n', ' '))
    pg.evaluate("openDeckSheet()"); pg.wait_for_timeout(450)
    row = pg.inner_text('.deck-row')
    ok('11 項目' in row and 'コロケーション 6' in row and '復習 2' in row, 'ホーム: 項目数・コロケーション数・復習待ち', row.replace('\n', ' '))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(350)
    ok(not pg.evaluate("document.getElementById('sheet-decks').classList.contains('open')"), 'Esc でシートが閉じる')

    # 2. 旅程の中身（復習2語が先に入り、同じ項目の別種類は出ない）
    pg.evaluate("openBoarding(1)"); pg.wait_for_timeout(400)
    board = pg.inner_text('#board-pass')
    hero = pg.inner_text('#home-hero')
    ok('4択' in board and '入力' in board and '自動' in board and '項目を管理' not in board and '削除' not in board and '今日の旅程' not in board, '答え方のシート: 答え方だけ（削除・管理の入口は単語帳のタブ）', board.replace('\n', ' ')[:200])
    ok(pg.evaluate("document.querySelectorAll('#home-today .dots i.review').length") == 2 and pg.evaluate("document.querySelectorAll('#home-today .dots i.new').length") == 4, 'ホームの乗車券: 復習2・新規4を印の並びで示す', hero.replace('\n', ' ')[:200])
    plan = pg.evaluate("planFor(1)")
    ok(len(plan['cards']) == 6 and len({c['itemId'] for c in plan['cards']}) == 6, '旅程: 6問・同じ項目の別種類なし')
    ok(plan['estMinutes'] >= 1, '旅程: 想定時間', plan['estMinutes'])

    # 3. 学習: 入力式で全問正解
    pg.evaluate("closeModal('sheet-board')"); pg.wait_for_timeout(350)
    pg.click('text=出発する'); pg.wait_for_timeout(600)
    seen = []
    for _ in range(6):
        q = answer_current(pg, True); seen.append((q['kind'], q['key']))
        fb = pg.inner_text('#q-feedback')
        ok(pg.evaluate("document.getElementById('stampEl').className.includes('correct')"), f"正解の印 {q['kind']}/{q['key']}", fb.replace('\n', ' '))
        pg.wait_for_timeout(700)
        if pg.evaluate("document.getElementById('screen-result').classList.contains('active')"): break
        pg.wait_for_timeout(1900)
    pg.wait_for_timeout(1500)
    ok(pg.evaluate("document.getElementById('screen-result').classList.contains('active')"), '6問で結果画面へ')
    ok(sorted(set(k for _, k in seen)) == ['main', 'recall'] or 'recall' in {k for _, k in seen}, '出題の種類', seen)

    # 4. 保存の確認（FSRS・legacy・今日の集計）
    st = ls('cr_words')
    w0 = next(w for w in st if w['id'] == 200)
    ok('srs' in w0 and w0['srs']['main']['state'] == 2 and w0['legacy']['ef'] == 2.2 and w0['legacy']['interval'] == 12 and 'nextDue' not in w0 and 'ef' not in w0, '旧データの単語: srs.main ができ、旧項目は legacy へ', {k: w0[k] for k in ('srs', 'legacy')})
    ok(w0['srs']['main']['due'] > NOW + 5 * DAY, '正解した復習語の次回は数日先', (w0['srs']['main']['due'] - NOW) / DAY)
    cs = [w for w in st if w.get('kind') == 'colloc' and 'srs' in w]
    ok(len(cs) >= 1 and all(list(c['srs'].keys())[0] in ('recall', 'cloze', 'pick') for c in cs), 'コロケーション: srs.recall などに保存', [list(c['srs'].keys()) for c in cs])
    today = ls('cr_today')
    ok(today['studied'] == 6 and today['newLearned'] == 4 and today['reviewed'] == 2 and today['correct'] == 6, '今日の集計（学習6・新規4・復習2）', today)
    ok(ls('cr_streak')['count'] == 1, '連続日数 1')
    pend = ls('cr_daily_pending')
    rec = next(iter(pend.values())) if pend else None
    ok(rec and rec['studied'] == 6 and rec['newLearned'] == 4 and sorted(rec.keys()) == ['date', 'due', 'minutes', 'minutesLeft', 'newLearned', 'planned', 'remaining', 'streak', 'studied', 'updatedAt'] and rec['remaining'] == rec['planned'] - 6, 'cr_daily: ログインなしでも端末に残る（今日の目安・残り・かかる分つき）', rec)
    jr = ls('cr_journal')
    ok(jr and jr[-1]['n'] == 6 and jr[-1]['city'], '旅の手帳に1件', jr and jr[-1])
    res_txt = pg.inner_text('#screen-result')
    pg.wait_for_timeout(2400); res_txt = pg.inner_text('#screen-result')   # 正解率は、印が押されたあとに数え上がる
    ok('100%' in res_txt, '結果画面: 100%', res_txt.replace('\n', ' ')[:120])
    ok(pg.evaluate("!!document.querySelector('#res-seal .seal-city') && qFromIdx >= 0 && qToIdx >= 0 && qFromIdx !== qToIdx"), '到着: 出発地と目的地が違い、朱印が出る')
    ok(jr[-1].get('from') and jr[-1]['from'] != jr[-1]['city'], '手帳に「どこから」が残る', jr[-1])

    # 5. 上限: 新規は今日4件使用済み → もう一度では新規が出ない・同日の別種類も出ない
    plan2 = pg.evaluate("planFor(1)")
    ok(plan2['counts']['new'] <= 16, '2回目の旅程（新規の残り枠を差し引く）', plan2['counts'])
    studied_items = {w['id'] for w in ls('cr_words') if w.get('srs')}
    ok(all(c['itemId'] not in studied_items for c in plan2['cards']), '同じ日に学習した項目は、期限が来るまで旅程に入らない', [c['itemId'] for c in plan2['cards']])

    # 6. 間違い: 選択式で1問わざと間違える → retry で次回の最初に出る
    pg.evaluate("setDeckOpt(1,'optFmt','choice')")
    # 6問目以降のカードを作るため、期限を過去にして復習へ
    pg.evaluate("""()=>{const ws=JSON.parse(localStorage.getItem('cr_words'));ws.forEach(w=>{if(w.srs)for(const k in w.srs){w.srs[k].due=Date.now()-86400000;w.srs[k].last_review=Date.now()-3*86400000}});localStorage.setItem('cr_words',JSON.stringify(ws));
      const t=JSON.parse(localStorage.getItem('cr_today'));t.newLearned=0;localStorage.setItem('cr_today',JSON.stringify(t));}""")
    pg.evaluate("clearSession(); startQuizDeck(1,true)"); pg.wait_for_timeout(700)
    fmts = set()
    first = pg.evaluate("({id:qCards[0].itemId,key:qCards[0].key})")
    q = answer_current(pg, False, 'choice'); fmts.add(q['format'])
    ok(pg.evaluate("!!document.querySelector('.choice-btn.correct') && !!document.querySelector('.choice-btn.wrong')"), '誤答の表示（正解の選択肢と、選んだ選択肢に色がつく）')
    ok(pg.evaluate("document.getElementById('stampEl').className.includes('wrong')"), '誤答の印')
    wrong = next(w for w in ls('cr_words') if w['id'] == first['id'])
    sk = wrong['srs'][first['key']]
    ok(sk.get('retry') == 1 and sk['miss'] >= 1 and sk['due'] <= int(time.time() * 1000), '誤答: retry=1・期限=いま・miss 加算', sk)
    pg.evaluate("clearSession(); leaveQuiz()"); pg.wait_for_timeout(300)
    nplan = pg.evaluate("planFor(1)")
    ok(any(c['itemId'] == first['id'] and c['bucket'] == 'retry' for c in nplan['cards']), '間違えた問題は、次の旅程に「やり直し」として入る（並びは常にランダム）', [c['bucket'] for c in nplan['cards']][:5])

    # 7. 選択式の出題（コロケーションの4択）
    pg.evaluate("clearSession(); startQuizDeck(1,true)"); pg.wait_for_timeout(700)
    q = pg.evaluate("({kind:qQ.kind,key:qQ.key,format:qQ.format})")
    nch = pg.evaluate("document.querySelectorAll('#q-answer-area .choice-btn').length")
    ok((q['format'] == 'choice' and nch == 4) or (q['format'] == 'input' and nch == 0), '4択（または選択肢不足なら入力式）', (q, nch))
    prompt = pg.inner_text('#q-prompt')
    ok(prompt.strip() != '', '問題文が出る', prompt.replace('\n', ' '))
    pg.evaluate("clearSession(); showScreen('home')")

    # 8. 編集画面: コロケーションの追加・プレビュー・検証
    pg.evaluate("openWords(1)"); pg.wait_for_timeout(300)
    ok(pg.evaluate("document.querySelectorAll('#word-list .wr-blank').length > 0") and 'make' in pg.inner_text('#word-list') and pg.evaluate("document.querySelectorAll('#word-list .icon-btn').length === 0"), '管理画面: 単語とコロケーションが並ぶ（行ごとの編集・削除ボタンは無い）')
    pg.evaluate("openWordModal()")
    pg.wait_for_timeout(300)
    pg.click('#edit-kind [data-kind=colloc]')
    pg.fill('#phrase-in', 'take a break'); pg.fill('#trans-in', '休憩する'); pg.wait_for_timeout(100)
    ok('隠す部分がありません' in pg.inner_text('#edit-preview'), '空欄なしは警告')
    pg.evaluate("document.getElementById('phrase-in').setSelectionRange(0,4)"); pg.click('#fg-colloc .phrase-row button'); pg.wait_for_timeout(100)
    ok(pg.input_value('#phrase-in') == '{{take}} a break' and '出題のプレビュー' in pg.inner_text('#edit-preview'), '「隠す」で {{ }} を付け、プレビューが出る', pg.input_value('#phrase-in'))
    pg.evaluate("document.getElementById('opt-more').open=true"); pg.fill('#example-in', 'I take a break at noon.'); pg.wait_for_timeout(100)
    ok('I ' in pg.inner_text('#edit-preview'), '例文からの空欄がプレビューに出る', pg.inner_text('#edit-preview').replace('\n', ' ')[:160])
    pg.click('#modal-word .btn.primary'); pg.wait_for_timeout(300)
    added = [w for w in ls('cr_words') if w.get('phrase') == '{{take}} a break']
    ok(len(added) == 1 and added[0]['kind'] == 'colloc' and added[0]['example'] and added[0]['createdAt'], 'コロケーションを保存（kind・phrase・example・createdAt）')
    # 空欄なしで保存しようとすると止める
    pg.evaluate("openWordModal()"); pg.click('#edit-kind [data-kind=colloc]'); pg.fill('#phrase-in', 'no blank'); pg.fill('#trans-in', 'x'); pg.click('#modal-word .btn.primary'); pg.wait_for_timeout(200)
    ok(not any(w.get('phrase') == 'no blank' for w in ls('cr_words')), '空欄のないコロケーションは保存できない')
    pg.evaluate("closeModal('modal-word')")

    # 9. Excel/CSV の取り込み（コロケーションの表）
    csv = os.path.join(TMP, 'colloc.csv')
    open(csv, 'w', encoding='utf-8').write('No,フレーズ,意味,例文,見出し語,メモ\n1,{{give}} a speech,演説をする,He gave a speech.,speech,\n2,{{deliver}} a speech,演説を行う,,speech,\n3,missing blank,だめ,,,\n')
    before = len(ls('cr_words'))
    pg.evaluate("openWords(1)"); pg.wait_for_timeout(300)
    pg.set_input_files('#file-input', csv); pg.wait_for_timeout(700)
    pv = pg.inner_text('#preview-count')
    ok('コロケーション 2' in pv and '1 行は追加できません' in pv, '取り込みプレビュー: 2件取込・1行不可', pv)
    pg.click('#sheet-table .btn.primary'); pg.wait_for_timeout(400)
    after = ls('cr_words')
    ok(len(after) == before + 2 and sum(1 for w in after if w.get('phrase', '').endswith('a speech')) == 2, 'コロケーション2件を取り込み', len(after) - before)

    # 10. 保留（leechLimit=3）
    pg.evaluate("""()=>{const ws=JSON.parse(localStorage.getItem('cr_words'));const w=ws.find(x=>x.id===200);w.srs.main.miss=2;w.srs.main.due=Date.now()-1000;w.srs.main.last_review=Date.now()-5*86400000;localStorage.setItem('cr_words',JSON.stringify(ws));}""")
    pg.evaluate("setDeckOpt(1,'optFmt','input')")
    pg.evaluate("""()=>{const t=JSON.parse(localStorage.getItem('cr_today'));t.studied=0;localStorage.setItem('cr_today',JSON.stringify(t));
      qDeckId=1;qMode='due';qCards=[{itemId:200,key:'main',bucket:'review'}];qIdx=0;qDone=new Set();qOrig=['200:main'];qFormat='input';qDirection='m2w';showScreen('quiz');loadCard();}""")
    pg.wait_for_timeout(600)
    answer_current(pg, False)
    held = next(w for w in ls('cr_words') if w['id'] == 200)
    ok(held.get('held') is True, '3回目の不正解で保留になる', held.get('held'))
    ok(200 not in [c['itemId'] for c in pg.evaluate("planFor(1)")['cards']], '保留の項目は旅程に入らない')
    pg.evaluate("clearSession(); showScreen('settings')"); pg.wait_for_timeout(400)
    ok('believe' in pg.inner_text('#held-list') or 'achieve' in pg.inner_text('#held-list') or '保留中' in pg.inner_text('#screen-settings'), '設定: 保留中の項目が見える', pg.inner_text('#held-list').replace('\n', ' ')[:80])
    pg.click('#held-list .link'); pg.wait_for_timeout(300)
    back = next(w for w in ls('cr_words') if w['id'] == 200)
    ok('held' not in back and back['srs']['main']['miss'] == 0, '「戻す」で出題に戻り、数え直す')

    # 11. 学習量は自動。設定に選ぶ部品は無く、値を見せるだけ
    pg.evaluate("showScreen('settings')"); pg.wait_for_timeout(300)
    ok(pg.query_selector('#ls-sessionSize') is None and pg.query_selector('#ls-retention') is None and pg.query_selector('#learn-more') is None, '設定: 学習量を選ぶ部品は無い')
    ok(pg.query_selector('#learn-settings') is None and '1日の目安' not in pg.inner_text('#screen-settings'), '設定: 学習量の欄は無い（v1.17.0）')
    ok(pg.evaluate("planFor(1).sessionSize") == 6, '（テストの上限が旅程に反映）')

    # 12. 旅の手帳・ナビ
    pg.click('#nav-journal'); pg.wait_for_timeout(300)
    ok(pg.evaluate("document.querySelectorAll('#journal-list .jr-entry .dots i.ok').length") >= 6, '旅の手帳に今日の旅（正解の丸が6）', pg.inner_text('#journal-list').replace('\n', ' ')[:100])

    # 13. 先取り（v2.0.0）: 今日の分のあとも、まだ学んでいない単語を学べる。「自由に練習」は無い
    ok(not pg.evaluate("typeof getRandomCount !== 'undefined'") and 'random' not in pg.evaluate("getMode(1)"), '自由に練習の部品は無い')
    ex = pg.evaluate("planFor(1, true)")
    ok(all(c['bucket'] == 'new' for c in ex['cards']), '先取りは、新規（まだ学んでいない項目）だけを出す', [c['bucket'] for c in ex['cards']][:5])
    if ex['cards']:
        t0 = ls('cr_today')['studied']
        pg.evaluate("clearSession(); startQuizDeck(1,true,'extra')"); pg.wait_for_timeout(600)
        ok(pg.evaluate("qExtra === true && qMode === 'due'"), '先取りの回は、記録に残る旅程として始まる')
        answer_current(pg, True); pg.wait_for_timeout(300)
        ok(ls('cr_today')['studied'] == t0 + 1, '先取りの学習も、今日の集計に入る')

    # 14. 不正解のあとも自動で進む（選べない）。路線に結果が色で残る。読み上げボタンを押すと、聞き終わるぶん待つ
    pg.evaluate("clearSession(); setDeckOpt(1,'optFmt','choice'); startQuizDeck(1,true)"); pg.wait_for_timeout(700)
    ok(pg.evaluate("document.querySelectorAll('#q-route .route-track .seg').length === qCards.length"), '路線: 1問が1区間')
    answer_current(pg, False, 'choice'); pg.wait_for_timeout(600)
    ok(pg.evaluate("qIdx === 0 && qAnswered"), '不正解の直後は、答えを読める間そのまま')
    ok(pg.evaluate("document.querySelectorAll('#q-route .seg.ng').length === 1"), '路線: 間違えた区間が色で残る')
    pg.wait_for_timeout(4200)
    ok(pg.evaluate("qIdx === 1"), '不正解のあとも自動で次へ進む')
    pg.evaluate("clearSession(); leaveQuiz()")

    # 15. 表示と音の設定は無い（固定）
    pg.evaluate("showScreen('settings')"); pg.wait_for_timeout(300)
    ok(pg.query_selector('#ls-dim') is None and pg.query_selector('#ls-sound') is None and pg.query_selector('#ls-wrong') is None and pg.query_selector('#scn-n') is None, '設定: 背景の暗さ・音・次へ進む方法・風景の枚数を選ぶ部品は無い')
    ok(pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--dim').trim()") in ('.45', '0.45'), '背景の暗さは固定（0.45）')
    ok(not pg.evaluate("typeof playTone !== 'undefined' || typeof applyDim !== 'undefined'"), '音を鳴らす部品は無い')
    ok('80' in pg.inner_text('#scn-saved'), '風景のオフライン保存は 80 枚が目標（自動）', pg.inner_text('#scn-saved'))
    ok(not errs, 'ページエラーなし', errs[:3])
    b.close()

bad = [i for i, r in enumerate(res) if not r]
print(f"\n{len(res) - len(bad)} passed, {len(bad)} failed")
raise SystemExit(1 if bad else 0)
