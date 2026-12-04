#!/usr/bin/env python3
"""CoroK 監査: 参照ファイルの存在・版の一致・保存先の名前・外部通信先・firestore.rules を検査する。
使い方: python3 tools/audit.py   （失敗があれば終了コード 1）
VocaAir v1.10.2 の「参照ファイルがリポジトリに無いまま出た」不具合の再発防止が主目的。"""
import hashlib, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
fails, notes = [], []

def exists(rel):
    return os.path.isfile(os.path.join(ROOT, rel))

def check(ok, msg):
    (notes if ok else fails).append(('OK   ' if ok else 'FAIL ') + msg)

def rd(rel):
    # 無いファイルで落ちずに、FAIL として報告する
    if not exists(rel):
        check(False, f'ファイルが無い: {rel}')
        return ''
    with open(os.path.join(ROOT, rel), encoding='utf-8') as f:
        return f.read()

def strip_q(u):
    return u.split('?', 1)[0].split('#', 1)[0]

# ---- 1. 版の一致 ----------------------------------------------------------
m = re.search(r"CK\.VERSION\s*=\s*'([^']+)'", rd('js/core/version.js'))
VER = m.group(1) if m else None
check(bool(VER and re.fullmatch(r'\d+\.\d+\.\d+', VER)), f'js/core/version.js の版: {VER}')
html = rd('index.html'); sw = rd('sw.js'); man = json.loads(rd('manifest.webmanifest') or '{}'); chg = rd('CHANGES.md')

meta = re.search(r'<meta name="corok-build" content="([^"]+)"', html)
check(bool(meta) and meta.group(1) == VER, f'index.html の corok-build = {meta.group(1) if meta else None}')
local_refs = re.findall(r'(?:src|href)="((?:js|css|vendor)[^"]*)"', html)
versioned = [u for u in local_refs if '?v=' in u]
bad = [u for u in versioned if u.split('?v=')[1] != VER]
check(bool(versioned) and not bad, f'index.html の ?v= がすべて {VER}（{len(versioned)}件）' + (f' 不一致: {bad}' if bad else ''))
for u in local_refs:
    if strip_q(u).endswith(('.js', '.css')) and strip_q(u) != 'vendor/xlsx.full.min.js' and '?v=' not in u:
        check(False, f'index.html: {u} に ?v= が無い（キャッシュ更新用に必須）')
v1 = re.search(r"const VERSION = 'corok-shell-v([^']+)'", sw)
v2 = re.search(r"const V = '\?v=([^']+)'", sw)
check(bool(v1) and v1.group(1) == VER, f'sw.js VERSION = corok-shell-v{v1.group(1) if v1 else None}')
check(bool(v2) and v2.group(1) == VER, f"sw.js V = ?v={v2.group(1) if v2 else None}")
check(man.get('corok_version') == VER, f"manifest.webmanifest corok_version = {man.get('corok_version')}")
check(man.get('name') == 'CoroK' and man.get('short_name') == 'CoroK', 'manifest.webmanifest name / short_name = CoroK')
h = re.match(r'#\s*CoroK\s+v(\S+)', chg)
check(bool(h) and h.group(1) == VER, f'CHANGES.md の先頭見出し = v{h.group(1) if h else None}')

# ---- 2. 参照ファイルの存在 ------------------------------------------------
html_local = [strip_q(u) for u in re.findall(r'(?:src|href)="([^"#:]+?)"', html) if not u.startswith(('http', 'data:'))]
html_local = [u for u in html_local if '.' in os.path.basename(u)]
for u in sorted(set(html_local)):
    check(exists(u), f'index.html が参照: {u}')
shell_block = re.search(r'const SHELL = \[(.*?)\];', sw, re.S)
shell = re.findall(r"'([^']+)'(?:\s*\+\s*V)?", shell_block.group(1)) if shell_block else []
check(bool(shell), f'sw.js SHELL を読み取れた（{len(shell)}件）')
for u in shell:
    if u != './':
        check(exists(strip_q(u)), f'sw.js SHELL: {u}')
for icon in man.get('icons', []):
    check(exists(icon['src']), f"manifest icon: {icon['src']}")
check(exists(strip_q(man.get('start_url', 'index.html'))), 'manifest start_url')

# ---- 3. 読み込み順（index.html の <script> と sw.js の SHELL を一致させる） ----
scripts = [strip_q(u) for u in re.findall(r'<script src="([^"]+)"', html)]
LAZY = ('vendor/xlsx.full.min.js',)   # Excel を選んだときだけ読み込む（<script> には書かない。オフライン用に SHELL には入れる）
shell_scripts = [strip_q(u) for u in shell if strip_q(u).endswith('.js') and strip_q(u) not in LAZY]
check(scripts == shell_scripts, 'index.html の <script> 順 = sw.js SHELL の .js 順' +
      ('' if scripts == shell_scripts else f'\n       html : {scripts}\n       sw   : {shell_scripts}'))
shell_all = [strip_q(u) for u in shell]
check('index.html' in shell_all and 'css/styles.css' in shell_all, 'sw.js SHELL に index.html / css/styles.css がある')

# ---- 4. 保存先の名前（接頭辞） ---------------------------------------------
code_files = ['js/core/colloc.js', 'js/core/learn.js', 'js/core/term.js', 'js/core/srs.js', 'js/core/budget.js', 'js/core/daily.js', 'js/core/io.js', 'js/core/snapshot.js', 'js/app/store.js', 'js/app/quiz.js', 'js/app/journey.js', 'js/ui/kit.js', 'js/ui/home.js', 'js/ui/session.js', 'js/ui/arrival.js', 'js/ui/journal.js', 'js/ui/words.js', 'js/ui/data.js', 'js/ui/settings.js', 'js/ui/boot.js', 'js/scenery/scenery.js', 'js/sync/sync.js', 'js/sync/sync-firebase.js', 'js/sync/sync-core.js', 'sw.js', 'js/core/version.js']
pat_ls = re.compile(r"(?:localStorage|sessionStorage)\.(?:get|set|remove)Item\(\s*'([^']+)'|\bLS\.(?:get|set)\(\s*'([^']+)'|_KEY\s*=\s*'([^']+)'|PREFIX\s*=\s*'([^']+)'|KEY_[A-Z]+\s*=\s*'([^']+)'")
ALLOWED_FOREIGN = {'temper-firebase-config', 'temper-sync-email'}   # 「Temperと同じ設定を使う」で読むだけ
bad_keys = []
for f in code_files:
    for mm in pat_ls.finditer(rd(f)):
        k = next(g for g in mm.groups() if g)
        if not (k.startswith('cr_') or k.startswith('corok-') or k in ALLOWED_FOREIGN):
            bad_keys.append(f'{f}: {k}')
check(not bad_keys, '保存キーはすべて cr_ / corok- 始まり' + (f' 違反: {bad_keys}' if bad_keys else ''))
legacy = []
for f in code_files + ['index.html', 'css/styles.css']:
    t = rd(f)
    # 'vocaair' は「VocaAir のバックアップ（旧形式）」を表す形式名として io.js / app.js で使う。それ以外では残さない
    if f in ('js/core/io.js', 'js/app/store.js', 'js/app/quiz.js', 'js/app/journey.js', 'js/ui/data.js'):
        t = t.replace("'vocaair'", "''").replace("vocaair:", "")
    for mm in re.finditer(r"\bva_|\bva-|\bvq_|\bVaSync|\bvocaair\b", t):
        legacy.append(f'{f}: {mm.group(0)}')
check(not legacy, 'VocaAir 由来の識別子（va_ / va- / vq_ / VaSync / vocaair）が残っていない' + (f' 残り: {legacy[:5]}' if legacy else ''))
caches_in_sw = re.findall(r"'((?:corok|va|temper)[^']*?-v[0-9][^']*)'", sw)
check(all(c.startswith('corok-') for c in caches_in_sw) and caches_in_sw, f'キャッシュ名はすべて corok-: {sorted(set(caches_in_sw))}')
check("k.indexOf('corok-') === 0" in sw, 'sw.js の掃除は corok- のキャッシュだけ（同じ origin の他アプリを消さない）')
fb = rd('js/sync/sync-firebase.js')
colls = set(re.findall(r"/(cr_[a-z]+)", fb)) | set(re.findall(r"'(cr_[a-z]+)'", fb))
check({'cr_decks', 'cr_items', 'cr_meta'} <= colls and not re.search(r"/(?:va|vq)_", fb), f'Firestore コレクション: {sorted(colls)}')
check("const APP_NAME = 'corok'" in fb, "Firebase アプリ名 = 'corok'（ログイン状態を VocaAir / Temper と分ける）")

# ---- 4b. Firestore の書き込み上限 --------------------------------------------
mb = re.search(r"const BATCH = (\d+)", fb)
check(bool(mb) and int(mb.group(1)) <= 500, f'Firestore の1バッチは500件以下に分割（BATCH = {mb.group(1) if mb else None}）')

# ---- 5. 外部通信先（広告・解析なし） -------------------------------------------
ALLOWED_HOSTS = {
    'fonts.googleapis.com', 'fonts.gstatic.com',          # 明朝体（Zen Old Mincho）と英文の書体（Newsreader）
    'commons.wikimedia.org', 'upload.wikimedia.org',      # 景色の取得先（既存）
    'www.gstatic.com',                                    # Firebase SDK（既存）
    'cdn.jsdelivr.net',                                   # 参考資料URL（コメント・文書内のみ）
}
hosts = {}
for f in code_files + ['index.html', 'css/styles.css', 'js/scenery/scenery-data.js']:
    t = re.sub(r'data:[a-z/+-]+;base64,[A-Za-z0-9+/=]+', '', rd(f))
    for hh in re.findall(r'https?://([A-Za-z0-9.-]+)', t):
        hosts.setdefault(hh, []).append(f)
foreign = {h_: fs for h_, fs in hosts.items() if h_ not in ALLOWED_HOSTS and not h_.endswith(('.firebaseapp.com', '.googleapis.com', '.wikimedia.org', 'w3.org'))}
check(not foreign, f'外部ホストは許可リスト内のみ（検出 {sorted(hosts)}）' + (f' 想定外: {foreign}' if foreign else ''))
check(not re.search(r'google-analytics|googletagmanager|doubleclick|gtag\(|sentry|mixpanel|adsbygoogle', html + rd('js/app/store.js') + rd('js/app/quiz.js') + rd('js/ui/boot.js')), '広告・解析のコードが無い')

# ---- 5b. CSP と Firebase の整合（v1.16.0 の設定画面エラーの再発防止） ---------------------------
# v1.16.0 は CSP を足したが、Firebase の getAuth() は iPhone・Android で起動時に apis.google.com のスクリプトを読みにいき、CSP に止められた。
# メール／パスワードだけなので、ポップアップ用の部品は付けない（initializeAuth）。script-src に無いホストを要る部品を、うっかり戻さないための検査。
fb = rd('js/sync/sync-firebase.js')
m = re.search(r'script-src([^;"]*)', html)
script_src = m.group(1) if m else ''
check(bool(m) and 'apis.google.com' not in script_src, 'CSP の script-src に apis.google.com を足していない（足すより、読み込む部品をやめる）')
check('initializeAuth(' in fb and 'popupRedirectResolver' not in fb and 'browserPopupRedirectResolver' not in fb, 'Firebase Auth はポップアップ用の部品なしで初期化している（initializeAuth）')
check(len(re.findall(r'\bgetAuth\(', fb)) == 1 and "auth/already-initialized" in fb, 'getAuth は「すでに初期化済み」のときの取り直しにだけ使っている')

# ---- 6. ビルド工程なし・firestore.rules 不変 -----------------------------------
build_files = [f for f in ('package.json', 'webpack.config.js', 'vite.config.js', 'rollup.config.js', 'tsconfig.json') if exists(f)]
check(not build_files, 'ビルド工程のファイルが無い' + (f' 検出: {build_files}' if build_files else ''))
RULES_SHA = '864cd35c1f8b134efb0fd6f528b3770e2ba6f9728edb1ea76b0e3a3fd20154a6'
sha = hashlib.sha256(open(os.path.join(ROOT, 'firestore.rules'), 'rb').read()).hexdigest()
check(sha == RULES_SHA, f'firestore.rules が VocaAir v1.11.0 / Temper と同一（sha256 {sha[:12]}…）')

# ---- 7. 文書 -----------------------------------------------------------------
for d in ('docs/IMPLEMENTATION.md', 'docs/HANDOFF_CoroK.md', 'docs/SYNC_SETUP.md', 'CHANGES.md'):
    check(exists(d), f'文書: {d}')

print('\n'.join(notes + fails))
print(f'\n監査: {len(notes)} 件 OK / {len(fails)} 件 FAIL')
sys.exit(1 if fails else 0)
