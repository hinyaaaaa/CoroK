#!/usr/bin/env python3
"""データの出し入れの通し検査（実ブラウザ）: VocaAir バックアップの取り込み → 追加／置き換え → 控えから戻す →
JSON のバックアップ（設定の画面）と、CSV・Excel の取り込み。表で書き出す機能は v1.16.0 で廃止。使い方: python3 tests/test_data.py"""
import functools, http.server, json, os, socketserver, subprocess, sys, tempfile, threading, zipfile, re
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8767
TMP = tempfile.mkdtemp()
res = []
def ok(c, n, x=''):
    res.append(bool(c)); print(('PASS ' if c else 'FAIL ') + n + (('  ' + str(x)) if x != '' else ''))

fx = os.path.join(TMP, 'fx.json'); subprocess.run(['node', os.path.join(ROOT, 'tests', 'fixture.js'), fx], check=True)
data = json.load(open(fx, encoding='utf-8'))
legacy_path = os.path.join(TMP, 'VocaAir_save_data.json')
json.dump({'app': 'VocaAir', 'version': 1, 'appVersion': '1.11.0', 'exportedAt': '2026-11-20T00:00:00Z', **{'decks': data['decks'], 'words': data['words'], 'settings': data['settings']}}, open(legacy_path, 'w', encoding='utf-8'))
junk_path = os.path.join(TMP, 'junk.json'); open(junk_path, 'w').write('これはJSONではありません')
future_path = os.path.join(TMP, 'future.json'); json.dump({'format': 'corok-backup', 'schemaVersion': 99, 'decks': [], 'items': []}, open(future_path, 'w'))

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.TCPServer.allow_reuse_address = True
httpd = socketserver.TCPServer(('127.0.0.1', PORT), functools.partial(Q, directory=ROOT))
threading.Thread(target=httpd.serve_forever, daemon=True).start()

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', accept_downloads=True)
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    pg.add_init_script("delete window.showSaveFilePicker;")
    pg.route('**/*', lambda r: r.continue_() if r.request.url.startswith(f'http://127.0.0.1:{PORT}') else r.abort())
    pg.goto(f'http://127.0.0.1:{PORT}/index.html'); pg.wait_for_timeout(700)
    st = lambda: pg.evaluate("()=>({decks:JSON.parse(localStorage.getItem('cr_decks')||'[]'),words:JSON.parse(localStorage.getItem('cr_words')||'[]')})")
    modal = lambda: pg.inner_text('#import-summary')
    pg.evaluate("showScreen('settings')"); pg.wait_for_timeout(300)

    # 1. VocaAir のバックアップを空の端末へ（プレビュー → 追加）
    pg.set_input_files('#restore-file', legacy_path); pg.wait_for_timeout(500)
    t = modal()
    ok(pg.is_visible('#modal-import') and 'VocaAir のバックアップ（旧形式）' in t, 'プレビューが出て、旧形式と判定される')
    ok('新規 3 冊' in t and '新規 1929 件' in t and '重複 0 件' in t, 'プレビューに件数（単語帳 3・項目 1,929）', t.replace('\n', ' / ')[:160])
    ok('番号が重なった 126 件' not in t and '重複していた項目の id を 126 件振り直しました' in t, '旧データの重複 ID 126 件を知らせる')
    ok(st()['words'] == [], 'プレビューの時点では何も書き換わっていない')
    pg.click('#import-add-btn'); pg.wait_for_timeout(600)
    s = st()
    ok(len(s['decks']) == 3 and len(s['words']) == 1929 and len({str(w['id']) for w in s['words']}) == 1929, '追加後: 3冊・1,929語・ID はすべて一意')
    ok(not pg.is_visible('#modal-import'), '反映後にプレビューが閉じる')
    snaps = pg.evaluate("CK.Snapshots.list()")
    ok(len(snaps) == 1 and snaps[0]['reason'] == '追加の前', '反映前の状態を控えた', snaps)

    # 2. 同じファイルをもう一度（増えない）
    pg.evaluate("showScreen('settings')"); pg.set_input_files('#restore-file', legacy_path); pg.wait_for_timeout(500)
    t = modal()
    ok('重複 1929 件' in t and pg.is_disabled('#import-add-btn'), '同じファイルは全件重複で、「追加」が押せない', t.replace('\n', ' / ')[:140])
    pg.click("#modal-import .btn.ghost"); pg.wait_for_timeout(200)
    ok(len(st()['words']) == 1929, '増えていない')

    # 3. 壊れたファイル・新しすぎるファイル
    pg.set_input_files('#restore-file', junk_path); pg.wait_for_timeout(400)
    ok('JSON として読み取れませんでした' in modal() and not pg.is_visible('#import-add-btn') and not pg.is_visible('#import-replace-btn'), 'JSON でないファイルは理由を示して断る（ボタンなし）')
    pg.click("#modal-import .btn.ghost")
    pg.set_input_files('#restore-file', future_path); pg.wait_for_timeout(400)
    ok('アプリを更新してから' in modal(), '新しい schemaVersion は断る')
    pg.click("#modal-import .btn.ghost"); pg.wait_for_timeout(200)
    ok(len(st()['words']) == 1929, '断ったときはデータが変わらない')

    # 4. 置き換え（確認つき）
    small = pg.evaluate("""CK.IO.buildBackup({decks:[{id:7,name:'置換後',createdAt:1}], items:[
        {id:70.5,deckId:7,word:'alpha',trans:'あ'},{id:71.5,deckId:7,word:'beta',trans:'べ'},{id:72.5,deckId:7,kind:'colloc',phrase:'make a {{decision}}',trans:'決断する'}], settings:{dim:0.3}})""")
    small_path = os.path.join(TMP, 'small.json'); json.dump(small, open(small_path, 'w', encoding='utf-8'))
    pg.evaluate("showScreen('settings')"); pg.set_input_files('#restore-file', small_path); pg.wait_for_timeout(400)
    ok('CoroK のバックアップ' in modal() and '消え、ファイルの内容になります' in modal(), 'CoroK 形式のプレビュー（置き換えると…の説明つき）')
    pg.click('#import-replace-btn'); pg.wait_for_timeout(300)
    ok(pg.is_visible('#modal-confirm') and 'いまのデータをファイルの内容に置き換えます' in pg.inner_text('#confirm-msg'), '置き換えは確認が出る')
    ok(len(st()['words']) == 1929, '確認の時点ではまだ書き換わらない')
    pg.click('#confirm-ok-btn'); pg.wait_for_timeout(600)
    s = st()
    ok(len(s['decks']) == 1 and len(s['words']) == 3 and any(w.get('kind') == 'colloc' for w in s['words']), '置き換え後: ファイルの内容（コロケーション項目も保存される）')
    ok('dim' not in (json.loads(pg.evaluate("localStorage.getItem('cr_settings')")) or {}), '設定は置き換わるが、古い設定値（背景の暗さ）は読み捨てる')
    pg.evaluate("openDeckSheet()"); pg.wait_for_timeout(450)
    ok(pg.evaluate("document.querySelectorAll('.deck-row').length") == 1 and '3 項目' in pg.inner_text('.deck-row') and 'コロケーション 1' in pg.inner_text('.deck-row'), 'ホームに反映（コロケーションも項目に数える＝3 項目・コロケーション 1）', pg.inner_text('.deck-row').replace('\n', ' '))

    # 5. 控えから戻す
    pg.evaluate("showScreen('settings')"); pg.wait_for_timeout(400)
    ok(pg.query_selector('#snapshot-btn') is None, '設定に「直前の状態に戻す」の入口は無い（v1.17.0）')
    pg.evaluate("restoreSnapshot()"); pg.wait_for_timeout(300)
    ok('単語帳 3 冊・項目 1929 件' in pg.inner_text('#confirm-sub'), '戻す前に、控えの中身（3冊・1,929件）を見せる', pg.inner_text('#confirm-sub'))
    pg.click('#confirm-ok-btn'); pg.wait_for_timeout(700)
    s = st()
    ok(len(s['decks']) == 3 and len(s['words']) == 1929, '戻した後: 3冊・1,929語')
    # 控えは 3 世代まで
    for i in range(5): pg.evaluate("(i)=>CK.Snapshots.save({decks:[],items:[]}, '試験'+i)", i)
    lst = pg.evaluate("CK.Snapshots.list()")
    ok(len(lst) == 3 and lst[0]['id'] > lst[1]['id'] > lst[2]['id'] and lst[0]['reason'] == '試験4', '控えは新しい順に 3 世代だけ残る', [x['reason'] for x in lst])
    # 控えを作れない環境では置き換えを止める
    pg.evaluate("() => { window.__save = CK.Snapshots.save; CK.Snapshots.save = () => Promise.reject(new Error('x')); }")
    before = len(st()['words'])
    pg.evaluate("showScreen('settings')"); pg.set_input_files('#restore-file', small_path); pg.wait_for_timeout(400)
    pg.click('#import-replace-btn'); pg.wait_for_timeout(200); pg.click('#confirm-ok-btn'); pg.wait_for_timeout(500)
    ok(len(st()['words']) == before, '控えを保存できないときは、置き換えを中止してデータを変えない')
    pg.evaluate("() => { CK.Snapshots.save = window.__save; closeModal('modal-import'); }")

    # 6. JSON の書き出し → 読み戻し
    with pg.expect_download() as dl:
        pg.evaluate("exportBackup()")
    path = dl.value.path(); exp = json.load(open(path, encoding='utf-8'))
    ok(dl.value.suggested_filename == 'CoroK_save_data.json' and exp['format'] == 'corok-backup' and exp['schemaVersion'] == 2, 'JSON を書き出せる（format / schemaVersion）')
    ok(len(exp['decks']) == 3 and len(exp['items']) == 1929 and all(i['kind'] == 'word' for i in exp['items']) and set(exp) >= {'decks', 'items', 'settings', 'journey', 'exportedAt', 'appVersion'}, '書き出した中身（3冊・1,929件・kind つき）')
    orig = st()
    pg.evaluate("localStorage.removeItem('cr_decks'); localStorage.removeItem('cr_words')"); pg.reload(); pg.wait_for_timeout(700)
    pg.evaluate("showScreen('settings')"); pg.set_input_files('#restore-file', path); pg.wait_for_timeout(500); pg.click('#import-add-btn'); pg.wait_for_timeout(600)
    back = st()
    key = lambda ws: sorted((str(w['id']), w['word'], w['trans'], w['deckId']) for w in ws)
    ok(key(back['words']) == key(orig['words']) and sorted(d['id'] for d in back['decks']) == sorted(d['id'] for d in orig['decks']), '書き出した JSON を読み戻すと、元の中身と一致する')

    # 7. 表で書き出す機能は無い（v1.16.0 で廃止）。バックアップは設定の画面にある
    pg.evaluate("showScreen('decks')"); pg.wait_for_timeout(300)
    ok(pg.query_selector('#export-deck-select') is None and not pg.evaluate("typeof exportTable === 'function'"), '「表で書き出す」は無い')
    ok(pg.inner_text('#screen-decks .page-title') == '単語帳' and pg.query_selector('#screen-decks #restore-file') is None, '単語帳の画面には、バックアップの部品は無い')
    pg.evaluate("showScreen('settings')"); pg.wait_for_timeout(300)
    ok(pg.query_selector('#screen-settings #restore-file') is not None and 'バックアップを書き出す' in pg.inner_text('#screen-settings') and 'JSONファイルから読み込む' in pg.inner_text('#screen-settings'), 'バックアップ（書き出す・読み込む）は設定の画面にある')

    # 8. CSV と Excel を取り込みで読む（Excel の部品は、Excel を選んだときだけ読み込む）
    first = back['decks'][0]
    n_words = 5
    csv_path = os.path.join(TMP, 'in.csv')
    open(csv_path, 'wb').write(('\ufeffNo,単語,意味,メモ\r\n' + ''.join(f'{i},csvword{i},意味{i},\r\n' for i in range(1, n_words + 1))).encode('utf-8'))
    pg.evaluate(f"openWords({first['id']})"); pg.wait_for_timeout(300)
    ok(not pg.evaluate("typeof window.XLSX !== 'undefined'"), 'Excel の部品は、起動時には読み込まない')
    pg.set_input_files('#file-input', csv_path); pg.wait_for_timeout(700)
    ok(f'単語 {n_words} を追加できます' in pg.inner_text('#preview-count'), 'CSV を単語帳の画面で読める（プレビューのシートが開く）', pg.inner_text('#preview-count'))
    ok(not pg.evaluate("typeof window.XLSX !== 'undefined'"), 'CSV では Excel の部品を読み込まない')
    pg.evaluate("importWords()"); pg.wait_for_timeout(400)
    ok(len(st()['words']) == len(back['words']) + n_words, 'CSV から語が追加される')
    import openpyxl
    xl_path = os.path.join(TMP, 'in.xlsx'); wb = openpyxl.Workbook(); ws = wb.active; ws.title = '単語'
    ws.append(['No', '単語', '意味', 'メモ'])
    for i in range(1, 4): ws.append([i, f'xlword{i}', f'意味{i}', ''])
    ws2 = wb.create_sheet('コロケーション'); ws2.append(['No', 'フレーズ', '意味']); ws2.append([1, '{{make}} a decision', '決断する'])
    wb.save(xl_path)
    pg.set_input_files('#file-input', xl_path); pg.wait_for_timeout(1200)
    ok(pg.evaluate("typeof window.XLSX !== 'undefined'") and '単語 3 を追加できます' in pg.inner_text('#preview-count'), 'Excel を選ぶと、その時に部品を読み込んで表を読める', pg.inner_text('#preview-count'))
    pg.click('#import-sheet-tabs button:nth-child(2)'); pg.wait_for_timeout(300)
    ok('コロケーション 1' in pg.inner_text('#preview-count'), 'シートを切り替えられる（コロケーション）', pg.inner_text('#preview-count'))
    pg.evaluate("clearImport()")
    pcsv = os.path.join(TMP, 'pair.csv')
    open(pcsv, 'wb').write(('\ufeffNo,単語,意味,フレーズ,フレーズの意味\r\n1,feed,食べ物を与える,I [am fed up] with you,私はあなたに[うんざりしている]。\r\n2,eat,食べる,,\r\n').encode('utf-8'))
    n0 = len(st()['words'])
    pg.set_input_files('#file-input', pcsv); pg.wait_for_timeout(700)
    ok('単語 2・コロケーション 1' in pg.inner_text('#preview-count'), '単語＋フレーズの表: プレビューに内訳が出る', pg.inner_text('#preview-count'))
    pg.evaluate("importWords()"); pg.wait_for_timeout(400)
    ws_ = st()['words']
    fe = [w for w in ws_ if w.get('word') == 'feed']; co = [w for w in ws_ if w.get('kind') == 'colloc' and w.get('head') == 'feed']
    ok(len(ws_) == n0 + 3 and len(fe) == 1 and fe[0]['trans'] == '食べ物を与える' and len(co) == 1 and co[0]['phrase'] == 'I {{am fed up}} with you' and co[0]['trans'] == '私はあなたに[うんざりしている]。', '1行から、単語（feed）とコロケーション（見出し語 feed）の2項目ができる', [w.get('phrase') for w in co])
    big = os.path.join(TMP, 'big.csv'); open(big, 'wb').write(b'a,b\n' + b'x,y\n' * 2_500_000)
    pg.set_input_files('#file-input', big); pg.wait_for_timeout(500)
    ok('大きすぎます' in pg.inner_text('#toast') and not pg.evaluate("document.getElementById('sheet-table').classList.contains('open')"), '大きすぎる表（8MB超）は読まない')
    ok(not errs, 'ページエラーなし', errs)
    b.close()
httpd.shutdown()
print(f"\n{sum(res)} passed, {len(res) - sum(res)} failed"); sys.exit(0 if all(res) else 1)
