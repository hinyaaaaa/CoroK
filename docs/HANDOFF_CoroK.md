# HANDOFF — CoroK

CoroK（コロケーションー）は、VocaAir v1.11.0 の後継アプリ。英語・古典などを **コロケーション（相性のよい語のつながり）** で覚えられ、普通の暗記も同じアプリでできる。iPhone のホーム画面に追加して使う PWA（SPA）で、オフラインで動き、Firebase 経由で PC とスマホを同期する。
実装の指示書は `docs/IMPLEMENTATION.md`。このファイルは「いまどうなっているか」と「次の人が迷わないための決まりごと」を書く。

リポジトリ: `hinyaaaaa/CoroK`


## v2.1.0 で変わったこと（見た目の決まり。下の「画面案（v1.14.0）」のうち、モチーフ・書体・「ガラスは使わない」の記述は**この節が優先**）
- 面はリキッドグラス。`css/styles.css` 末尾の「v2.1.0 リキッドグラス」に集約（`--glass-fill` `--glass-blur` `--glass-edge` など）。**ガラスの上にガラスを重ねない**: 入れ子（`.panel-sheet *` など）は `backdrop-filter:none` で、平らな半透明（`--flat`）にする。新しい面を足すときも同じ
- 旧「紙」の変数（`--ink` `--paper` `--shu` `--jade`）は名前だけ残し、ガラスの上の文字色（白）・誤答の赤・正解の緑として使う。`--accent` は塗り、文字・アイコンは `--accent-text`
- 書体はシステム書体（`--font` `--latin`）。外部フォントは使わない（CSP・SW・audit からも外した）
- タブバーの光のつぶ `#tab-dot` は幅も持つ（`--tx` `--tw`。`moveTabDot`）
- シートの暗幕は `.scrim`（`touch.js` が各 `.overlay.sheet` の先頭に差し込む）。持ち手 `.grab` と `.sheet-head` が引き下ろしの面。閉じたあとの位置戻しは `openModal` が `_sheetReset` を呼ぶ
- `js/ui/touch.js`: `CK.Motion.spring/project/rubber`、`CK.Haptic.tap/ok/ng`。出題の正誤は `handleAnswered` から `CK.Haptic` を呼ぶ。新しい `<script>` なので `sw.js` の `SHELL` にも入れてある
- 実機でしか確かめられないもの: 触覚・バックドロップのぼかしの重さ（古い iPhone）・ホーム画面に追加した状態の見え方

## v2.0.0 で変わったこと
- 出題の切り替えは**透明度だけ**。`transform`（回転・拡大・横ずれ）を出題の画面に足さない。答えの欄（`#q-feedback`）と `.quiz-actions` の高さは先に確保してある（選択肢が押し上げられないように）。`tests/test_v2.py` が検査する
- 出題は常にランダム（`Budget.plan` の最後で全体をシャッフル）。**「自由に練習」は無い**。今日の分が終わったあとは先取り（`planFor(id, true)` → `startQuizDeck(id, true, 'extra')`）。記録に残り、場所も進む
- 学習量: `load.js` の `START_CAP 80 / MIN_CAP 40 / MAX_CAP 1000 / SESSION_SEC 900 / SESSION_MIN 20 / SESSION_MAX 50`
- 地点は **500 の街**。`scenery-data.js` は**末尾に足すだけ**（地点の番号 = 街の順 × 61 + 区画。並びを変えると、旅の手帳・訪れた場所がずれる）。国名は `CK.Scenery.countryName`（端末の `Intl.DisplayNames`）
- 訪れた場所は `cr_visited`（`{ 地点の番号: 到着した時刻 }`。到着の画面で `addVisited`）。地球儀は `js/ui/globe.js` + `vendor/globe-lib.js`（d3-geo と陸地データを esbuild で1つにまとめたもの。作り直すときは `d3-geo@3 topojson-client@3 world-atlas@2` の `land-110m.json`）
- 長押しは `data-hold="place|lookup"` を付けるだけ（`js/ui/links.js`）。リンクの組み立ては画面に依存せず `tests/test_links.js` で検査する
- 表: 取り込みは `decodeText`（文字コード）→ `detectDelimiter` → `parseCsv(text, delim)` → `parseTable(rows, {kind, swap})`。書き出しは `exportTable` → `toCsv`
- 出題中の編集は `editCurrentItem` / `onWordModalClosed`（`quiz.js`）。`closeModal('modal-word')` が呼ぶ。出題中は削除させない
- Temper 共有: 実装は両側にある（Temper v1.14.0 が `cr_daily` を読む）。動くかどうかは設定の画面の「最後に送った記録」で確かめる。自動連携には `sync-config.json`（Firebase の Web 設定。公開してよい値）が Temper か CoroK のフォルダに必要

## v1.18.0 で変わったこと
- 表（CSV/Excel）の種類は `CK.IO.parseTable`（`js/core/io.js`）が自動で決める。順に: 旧い1行形式（`pairOffset`）→ 見出しの言葉（`headerLayout`。言葉の一覧は `ROLE_WORDS`）→ 列の中身（`guessLayout`）。種類は `word`（一義一答）・`colloc`・`term`・`pair`（コロケーション＋元の単語。6列の形）。**見出しの言葉を足すときは `ROLE_WORDS` に書く**
- 表 → 項目の変換は `CK.IO.buildImportItems(rows, 単語帳の既存項目)`。画面（`data.js` の `importWords`・プレビューの件数）は、どちらもこれを通す。重複（種類・見出し・意味が同じ）は入れない
- 「表の書き方」は `index.html` の `<template id="tpl-table-guide">` を `mountTableGuides()`（`data.js`）が単語帳のタブと単語帳の中に差し込む
- `getDistractors`（`quiz.js`）は、同じ単語の別の意味を誤答にしない

## v1.16.4 で変わったこと
- index.html の余分な `</div>` を削除（設定画面が `.app` の外に出て見えなかった）。画面を足すときは `tests/test_layout.py` の一覧に加える。「active が付いた」だけでは表示の確認にならない

## v1.16.3 で変わったこと
- Service Worker（`sw.js`）: 必要なファイルが1つでも保存できなければ、その版は有効にしない（`OPTIONAL` の xlsx・アイコンだけ例外）。版つき（`?v=`）のファイルは保存済みを先に返す。新しいファイルを足すときは、`index.html` と `SHELL` の両方に書く（audit が検査）
- `store.js` の `healOnce(flag)`: 古い保存分を消して読み込み直す。60秒に1回まで。「○○ is not defined」でも動く。`tests/test_heal.py` が検査
- 「X is not defined」の報告が来たら、まず `node` で index.html の順に全ファイルを読み込んで定義を確かめる（コード側の欠落か、端末側で読み込めていないかを分けられる）

## v1.16.2 で変わったこと
- 保存データを読む関数（`loadDecks` `loadWords` `loadSettings` `loadHist`、`CK.Scenery` の `ls.list/dict/pool`）は、形の合わない要素を捨てて返す。新しい保存値を読むときも、同じ作りにする（`tests/test_settings.py` に壊れた形を足す）
- Firebase Auth は `initializeAuth`（ポップアップ用の部品なし）。`getAuth` を足すと CSP が止める Google のスクリプトを読みにいく（`tools/audit.py` が検査）

## v1.16.0 で変わったこと（まずここ）
- 設定で選べるものを無くした: 学習量（`js/core/load.js` が自動）、背景の暗さ（固定。v2.1.0 で 0.45 → 0.32）、音（鳴らさない。コードも無い）、不正解のあとの動き（常に自動で進む）、風景の保存枚数（80固定）。古い値は `io.cleanSettings` が読み捨てる
- テスト専用の差し込み `window.__CK_LOAD_OVERRIDE`（量・種類を固定する）。アプリ本体は設定しない。ブラウザ検査はこれで決まった量にしている
- モード: 暗記（単語＋用語）／コロケーション。`optKind` は `memo` | `colloc`（古い `all` などは項目の多いほうにする）
- 表で書き出す機能は削除。取り込み（CSV/Excel）は残る。Excel の部品は選んだときだけ読み込む（`js/ui/data.js` の `loadXlsx`）
- Temper 連携: `docs/SYNC_SETUP.md` の最後。Temper 側で `cr_daily` を読む処理は **未実装**（Temper のリポジトリで行う）

## v1.15.0 で変わったこと（先に読む）
- 項目の種類が3つに: `word` / `colloc` / **`term`（用語: `term`・`trans`。別の言い方は `|`）**。用語の記録キーは `srs.define` / `srs.recall`。**設計の根拠と自動判断の決まりは `docs/MEMORY_DESIGN.md`**
- 答え方（`optFmt`）・単語の向き（`optDir`）の既定は **`'auto'`**。実際の4択／入力・向きは、問題を作る時点（`buildQuestion`）に `CK.Learn`（`js/core/learn.js`）が記録から決める。`'choice'`/`'input'`・`'m2w'`/`'w2m'` は固定の指定として残る
- 出題する種類 `optKind`（`'all'|'word'|'colloc'|'term'`）。ホームの切り替えは `kindSwitchHtml`（`home.js`）。`getKind()` は、その種類の項目がもう無ければ `'all'` を返す
- 評価（Hard/Good/Easy）は `CK.Learn.autoGrade`。ユーザーに自己評価を入力させない（画面に評価の部品を足さないこと）。速さの記録は `cr_qstats['speed:choice'|'speed:input']`
- バックアップ JSON の schemaVersion は **2**（`MIGRATIONS[0]` は恒等）。表（CSV/Excel）に「用語」の形式を追加（B=用語・C=説明・D=メモ。1行目が「用語」「説明」）
- 新しい `<script>`: `js/core/learn.js`・`js/core/term.js`（`colloc.js` の次。`sw.js` の `SHELL` にも同じ順で入れてある）。新しい検査: `tests/test_learn.js`・`tests/test_kinds.py`

## 現在の状態（v1.14.0 時点。上の v1.15.0 の変更を足して読むこと）
- **フェーズ3（コロケーション）・4（FSRS と1日の量）・5（UI の全面的な作り直し）まで完了**。**未了**: フェーズ6の実機確認（iPhone での見た目・オフライン・2台同期）、Temper が `cr_daily` を読む側。画面案は下の「画面案（v1.14.0）」
- 端末の保存形式は `cr_decks` / `cr_words` のまま。項目は `kind`（なければ単語）。学習状態は項目の `srs.<種類>`（単語は `main`、コロケーションは `recall` / `cloze` / `pick`）に FSRS の値を数値だけで持つ。旧データ（`ef` `interval` `nextDue` `state` など）は、**最初に採点するときに** `legacy` へ移す。それまでは触らない（同期で全件を再送しないため）。形式更新の一括変換はしていないので、控えは取っていない
- 計算は `js/core/srs.js`（FSRS: `vendor/ts-fsrs.umd.js`）、量の制御は `js/core/budget.js`、1日の記録は `js/core/daily.js`、コロケーションの出題は `js/core/colloc.js`。どれも画面・保存先に依存しない純粋なロジックで、`tests/test_*.js` が node で検査する。画面とのつなぎは `js/legacy/app.js`
- 学習ステップは使わない（`enable_short_term:false`）。間違えた問題は `srs.<種類>.retry = 1`・期限=いま にして、次の旅程の先頭に出す。`miss`（不正解の累計）が `leechLimit`（既定8）に達した項目は `held = true` で保留
- 端末だけの記録: `cr_today`（今日の集計）・`cr_streak`・`cr_qstats`（回答時間の実績）・`cr_journal`（旅の手帳）・`cr_daily_pending`（送れなかった `cr_daily`）。同期するのは `cr_decks` / `cr_items` / 設定のみ。`cr_daily/{yyyy-mm-dd}` は書くだけ（`CK.Sync.pushDaily`）
- 設定（`cr_settings`）: `sessionSize` `newCardsPerDay` `reviewMax` `retention` `leechLimit` `soundOn` `dim`（背景の暗さ 0.25〜0.75） `wrongHold`（不正解のあとタップで進むか。既定 true）
- 次: フェーズ6（実機検証）

## 画面案（v1.14.0）
- **モチーフ**: 1回の学習 ＝ 1区間（出発地 → 目的地）。到着すると手帳の頁に朱印が押され、旅の手帳に並ぶ。**紙**（乗車券 `.ticket`・問題の札 `.sentence-box`・手帳の頁 `.leaf`・貼り込み帳 `.jr-entry`）は和紙色に墨、**それ以外**はぼかしのない濃紺の面（`--panel`）。砂色（`--accent`）は暗い面の上の主役、朱（`--shu`）は**紙の上の印のためだけ**（他の用途に使わない）。丸いタグ・丸いボタン・輪の図・ガラス（backdrop-filter）は使わない（`--pill` は 8px）
- **書体**: 日本語は Zen Old Mincho、英語は Newsreader（`.lat`）。判定は `isLatin()`（`js/ui/kit.js`）
- **ホームの乗車券**: `ticketHtml()`（`js/ui/home.js`）。切り欠きは CSS の `mask`、点線は半券の `::before`。状態は4つ（今日の旅程・途中の旅程・自由に練習・済）
- **地名の組版**: 長い地名は `cityHtml()`（「・」で区切って折り返す）と `placeFont()`（長さで大きさを変える）を必ず通す
- **画面**: ホーム／出題／到着／旅の手帳／項目の管理（＋編集シート）／取り込み・書き出し／設定。画面ID: `home` `quiz` `result` `journal` `words` `data` `settings`。タブは 4つ（ホーム・手帳・データ・設定）。出題と到着はタブを隠す（`body.focus`）
- **シート**（`.overlay.sheet`）: 単語帳の切り替え `sheet-decks`、学習のしかた `sheet-board`、項目の追加・編集 `modal-word`、取り込みのプレビュー `modal-import`。小さなダイアログ（`.overlay.dialog`）: `modal-new-deck`・`modal-confirm`。開閉は `openModal` / `closeModal`（`kit.js`）。操作ボタンはシートの下に固定する
- **路線**: 出題の `#q-route`。出発地・目的地は、学習をはじめるときに `qFromIdx` / `qToIdx` に決まり、中断しても `cr_session_v2`（`from` `to` `res`）で戻る。「自由に練習」は場所を動かさない（出発地＝目的地）
- **朱印**: `sealHtml(city, {size, animate, date})`。文字は縦書きの機能を使わず、1文字ずつ縦に積む（フォントによる字送りの差を避けるため）。かすれは SVG フィルター `#ink`（対応しない環境ではきれいな印のまま）
- **背景の切り替え**: `scenery.js` の `swapBackground`（前の絵を `.dest-ghost` として重ねて消す）。目的地の写真は `CK.Scenery.preload(idx)` で先に端末へ保存する。手帳のサムネイルは `CK.Scenery.thumb(idx)`（保存済みだけ・通信しない）

### データの出し入れ（フェーズ2）の決まりごと
- バックアップ JSON: `{format:'corok-backup', schemaVersion, appVersion, exportedAt, decks, items, settings, journey}`。`items[].kind` は `word`（`word`）か `colloc`（`phrase`・`example`・`head`）。知らないフィールドは捨てずに保持する
- **版を上げる手順**（バックアップの形を変えるとき）: `js/core/io.js` の `SCHEMA` を 1 上げ、`MIGRATIONS[旧版-1]` に「旧版 → 次の版」の変換を足し、`tests/test_io.js` に往復を足す。古いファイルは順に変換して読む。新しすぎるファイルは断る
- 取り込みは「プレビュー → 追加（既定）／置き換え（確認つき）」。追加は既存に触れず、同じ中身は重複として入れず、ID だけ重なって中身が違うものは振り直す。反映の直前に `CK.Snapshots` へ控える（3世代）。控えを作れない環境では、置き換えを中止する
- 表（CSV / Excel）は取り込みと同じ列構成（単語: No/単語/意味/メモ、コロケーション: No/フレーズ/意味/例文/見出し語/メモ）。学習の進み具合は含めない。CSV は BOM つき UTF-8・CRLF。取り込み側は、数字・日付に変換されないよう文字列のまま読む
- 表の書き出しでは、`=` `+` `@` で始まるセルを加工していない（往復で値が変わるため）。他人から受け取ったデータを書き出して Excel で開くときは、数式として解釈されうる点に注意
- コロケーション項目は、単語と同じく一覧・出題・同期・書き出しの対象（v0.3 以降）
- 画面の取り込みは、表の種類（単語／コロケーション）を `CK.IO.parseTable` で判定して取り込む
- 実機（iPhone）でしか確かめられないことは **未確認**（下の「未検証」を参照）
- 画面を足したら、`tests/ui_audit.py` の `steps` にも足す（44px・横スクロールの検査）。見た目は `python3 tests/shots.py` で全画面を撮って確認する

## 識別子と保存先（VocaAir・Temper と混ぜない）
同じ origin（`hinyaaaaa.github.io`）で VocaAir・Temper も動くため、名前を分けてある。

| 種類 | VocaAir v1.11.0 | CoroK |
|---|---|---|
| 端末の保存キー（localStorage） | `vq_*` / `va_*` | `cr_*`（同期・設定の保存キーは `corok-*`） |
| Cache Storage | `va-shell-v…` / `va-photos-v2` / `va-runtime-v1` | `corok-shell-v…` / `corok-photos-v1` / `corok-runtime-v1` |
| Firestore（`users/{uid}/…`） | `va_decks` / `va_words` / `va_meta` | `cr_decks` / `cr_items` / `cr_meta` |
| Firebase アプリ名 | `vocaair` | `corok` |
| グローバル | `VaSync` / `VaSyncCore` / `VaSyncFirebase` / `Scenery` | `CK.Sync` / `CK.SyncCore` / `CK.SyncFirebase` / `CK.Scenery`（`window.CK` の下） |
| HTML のメタ | `va-build` | `corok-build` |

- サービスワーカーの掃除・自己修復は **`corok-` で始まるキャッシュだけ** を対象にする（他アプリのキャッシュを消さない）。`tools/audit.py` と `tests/smoke.py` が確認する
- `firestore.rules`（`users/{uid}/**`）は変更しない（`tools/audit.py` が内容のハッシュで確認する）
- VocaAir の旧データには触れない。移行はバックアップ JSON の取り込み（フェーズ2）で行う

## 画面を作るときの決まり（v1.14.0 で追加）
- **同じことを2か所で言わない**: 今日の問題数・時間・内訳はホームの乗車券だけ。場所の名前はホームと到着だけ。正誤は、選択肢の色・印・空欄の中身で伝わっているので、文章で繰り返さない
- **出題は、答える部品を下に**（親指の届く場所）。上は「×・区間の帯・何問目か」の1段だけ
- **一覧は、1枚の面に罫線で区切る**（枠つきカードの積み重ねにしない）。行は押せば編集。行ごとに小さなボタンを並べない（押し間違える）。削除は、開いた先の画面に置く
- **ふだん触らないものは、`<details class="more">` にたたむ**（設定の「くわしい設定」、編集シートの「例文・見出し語・メモ」）
- 出す理由のない状態（「未学習」など）は、行に出さない。例外のときだけ一言添える
- スクリーンショットは **`python3 tests/shots.py`（タッチ端末で撮る）** で撮って見る。PC のポインタで撮ると、iPhone には出ないものが写る

## ファイル構成（v1.14.0）
```
index.html / css/styles.css / manifest.webmanifest / sw.js / firestore.rules / icons/ / vendor/
js/core/version.js        … 版と識別子の唯一の定義（CK.VERSION など）
js/core/learn.js          … 段階・答え方・向き・採点・紛らわしい誤答の自動判断（CK.Learn）
js/core/term.js           … 用語の解析・出題・判定（CK.Term）
js/core/io.js             … バックアップ JSON・取り込みの計画・表（CSV）の純粋なロジック（CK.IO）
js/core/snapshot.js       … 取り込み前の控え（IndexedDB `corok-snapshots`、3世代。CK.Snapshots）
js/ui/kit.js              … 画面の共通部品（アイコン・通知・シート・確認・画面遷移・朱印とリングの描画）
js/ui/home.js / session.js / arrival.js / journal.js / words.js / data.js / settings.js / boot.js … 画面ごとの描画と操作
js/app/store.js, quiz.js, journey.js … 保存と設定／出題エンジン／旅と背景（v1.16.0 で js/legacy/app.js を分けた）
js/sync/sync-core.js      … 同期エンジン（CK.SyncCore）
js/sync/sync-firebase.js  … Firebase 接続（CK.SyncFirebase）
js/sync/sync.js           … 同期の画面・ログイン（CK.Sync）
js/scenery/scenery.js, scenery-data.js … 景色（CK.Scenery）
tools/audit.py            … 参照ファイル・版・保存先の名前・外部通信先・rules の検査
tools/check.sh            … 監査 + 構文検査 + 全テスト（push 時の自動検査と同じ）
tests/                    … test_io.js（出し入れの単体）/ test_data.py（出し入れの通し・実ブラウザ）/ test_sync.js（同期の模擬）/ smoke.py（オフライン起動）/ ui_audit.py（44px・横スクロール）/ fixture.js（サンプルデータ）
docs/                     … IMPLEMENTATION.md / HANDOFF_CoroK.md（このファイル）/ SYNC_SETUP.md
.github/workflows/check.yml … push・PR で tools/check.sh を実行
```

## 版を上げる手順
1. `js/core/version.js` の `CK.VERSION`
2. `index.html` の `<meta name="corok-build">` と、全 `<script>`・`<link>` の `?v=`
3. `sw.js` の `VERSION`（`corok-shell-vX.Y.Z`）と `V`（`?v=X.Y.Z`）。`SHELL` の並びは `index.html` の `<script>` と同じ順
4. `manifest.webmanifest` の `corok_version`
5. `CHANGES.md` の先頭見出し（`# CoroK vX.Y.Z`）
6. `bash tools/check.sh` が通ること

## 検査とテスト
- `python3 tools/audit.py` … 参照ファイルが無いまま出る不具合（VocaAir v1.10.2）の再発防止。新しい `<script>` を足したら `sw.js` の `SHELL` にも足す
- `node tests/test_io.js` … 往復の一致、VocaAir 旧形式、危険な入力、版の変換、取り込み計画、CSV
- `python3 tests/test_data.py` … 実ブラウザで、プレビュー→追加／置き換え→控えから戻す→JSON・CSV・Excel の書き出しと読み戻し
- `node tests/test_sync.js` … 同期の模擬（2端末・一部失敗・全件照合）。実データ不要（`tests/fixture.js`）
- `python3 tests/smoke.py` … 初回起動→殻をキャッシュ→ネットを切って再読み込みしても起動する／保存キー／他アプリのキャッシュを消さない
- `python3 tests/ui_audit.py` … 3つの画面幅で、横スクロールの超過と 44px 未満の操作要素を調べる
- VocaAir 版にあった `heal.py`（旧 index.html との混在の再現）、`test_scenery.py`（景色の絞り込み）、`test_sync_ui.py` は、旧キー・実データ・絶対パスに依存していたため **未移植**。景色・同期の画面に手を入れるフェーズで作り直す

## 未検証（実機が必要）
- **v1.14.0 の見た目は、PC のヘッドレスブラウザ（Chromium。タッチ端末として撮影）でのみ確認**。書体（Zen Old Mincho・Newsreader）はネットから取れない環境だったので代替書体で、風景は合成画像で確かめた。iPhone Safari では、朱印のかすれ（SVG フィルター）・書体・シートの動き・キーボードを出したときの入力欄の見え方を、実機で見る
- 景色の先読み・クロスフェード・手帳のサムネイルは、Wikimedia に届く環境で確かめていない（`preload` / `thumb` は失敗しても何も起きない作り）
- **VocaAir の実際のバックアップ（`VocaAir_save_data.json`）の取り込み**: この環境には実データがなく、同じ形のサンプル（3冊・1,929語・重複 ID 126 件）で確認した。実ファイルは、設定の「ファイルから取り込む」でプレビューを見てから反映する（反映前に自動で控える）
- iPhone Safari での CSV / Excel の保存（ダウンロードの挙動は端末依存）
- iPhone でのホーム画面追加、機内モードでの学習、2台での同期、景色のオフライン表示（フェーズ6のチェックリスト）
- Firebase 実機での同期（コレクション名を `cr_*` に変えただけだが、実環境では未確認）
- GitHub Actions の実行（`.github/workflows/check.yml` はこの環境では走らせていない。同じ内容の `tools/check.sh` は手元で通っている）

## 既知のリスク
- 同じ origin の **VocaAir v1.11.0 のサービスワーカーは、自分の名前以外のキャッシュを消す**（`corok-*` も対象）。VocaAir を更新・再有効化した直後は CoroK の殻キャッシュが消えることがあり、次にオンラインで開くと再取得される。気になる場合は VocaAir 側の `sw.js` の掃除を `va-` 始まりに限る修正を入れる（別作業）

---

# 以降は VocaAir v1.11.0 時点の記録（参考）
上の対応表で名前を読み替えること（`app.js` → `js/app/`、`sync*.js` → `js/sync/`、`vq_`/`va_` → `cr_`、`VaSync` → `CK.Sync` など）。


このドキュメントは、VocaAir（世界各地を旅するように学ぶ単語帳アプリ）のUI作業の引き継ぎメモです。次にこのプロジェクトを触る人（未来のhinya、または別のセッションのClaude）が、方針を再確認せずに続きから作業できることを目的としています。

リポジトリ: `hinyaaaaa/VocaAir`

## 変更履歴

- **v1.11.0** 学習の仕組みと設定・取り込み画面の見直し
  - 学習中に問題数が増えない: セッション内の再出題（`applyGrade` の差し込み）を廃止。間違い・うろ覚えの語は `nextDue = 今` にして、次に学習をはじめた時の最初の出題に回す
  - 復習（「復習する語」）でも出題数を選べる（10/20/30/50/すべて。期限が古い語から選ぶ）。`getDueCount`
  - 学習状況の同期: 単語ごとの学習状態（間隔・次回日など）は従来から同期されていた。今回、単語帳ごとの「いまの場所/次の場所」（`destCur`/`destNext`）と学習の選択（`optMode`/`optRand`/`optDue`/`optDir`/`optFmt`）を **単語帳の文書に載せて** 同期するようにした（`getDeckOpt`/`setDeckOpt`）。端末だけにあった `vq_dest_progress_v2` は、最初に見つけた時に単語帳へ移す
  - 「自動で次へ進む」は常にオン（設定項目と `setAutoAdvance` を廃止）
  - 設定画面を、罫線で区切った行の一覧に整理（ボタンの塊と長い説明を減らした）
  - 取り込み: 書き方の例とプレビューを Excel の見た目（列 A〜D・行番号・罫線・シート見出し）に変更。行番号は Excel と同じ。1行目の見出し（B=単語 / C=意味）はNoの有無にかかわらず取り込まない
- **v1.10.2** 「画面の表示でエラーが起きました … undefined is not iterable（app.js:1295）」の修正。**原因を特定した**
  - 原因: リポジトリに `scenery-data.js`（景色の基準地点248件）が入っておらず、地点が0件のまま `Scenery.place()` が `ANCHORS[NaN]` を分解して落ちた（`renderHome` → `getCurrentDestination`）。同様に `manifest.webmanifest` / `vendor/xlsx.full.min.js` / `firestore.rules` / `SYNC_SETUP.md` も未登録だった
  - `scenery-data.js` を再作成（248地点。風景写真が取れる自然・名所中心。都市写真は人物・乗り物が混ざりやすいので絞った）。`manifest.webmanifest`・`firestore.rules`（Temper と同一）・`SYNC_SETUP.md`・`vendor/xlsx.full.min.js` も追加
  - `scenery.js`: 地点データが読めなかった場合でも落ちないよう、5地点のフォールバックを持たせた
  - `vendor/xlsx.full.min.js` は SheetJS **0.18.5**（npm 最終版）。0.20.3 を使う場合は vendor/README.md の手順で差し替える
- **v1.10.1** 更新直後に画面が崩れる・単語帳が出ない、という報告への対策（原因は未特定。クリーンな更新では再現せず）
  - HTML が読み込むファイル名に版を付けた（`app.js?v=1.10.1` など。`sw.js` の `SHELL` と必ず同じにする）。新旧のファイルが混ざらない
  - `index.html` の `<meta name="va-build">` と `app.js` の `BUILD_ID` が食い違ったら、古い保存分（サービスワーカーとキャッシュ。景色の写真は残す）を消して1回だけ読み込み直す
  - 画面の表示でエラーが起きたら、原因を画面の上に赤い枠で出す（`startupGuard`）
  - サービスワーカーが自分のファイルを取る時は、ブラウザの10分キャッシュを使わず、毎回確認する（`cache: 'no-cache'`）
  - **版を上げる時の手順**: `index.html` の `va-build` とファイル名の `?v=`、`app.js` の `BUILD_ID` と `APP_VERSION`、`sw.js` の `VERSION` と `V` を、すべて同じ版に揃える
- **v1.10.0** UIの整理: モチーフを「世界を旅する」へ。v1.9.1 の内容を含む（v1.9.0 の上に重ねる）
  - 航空の表現（搭乗券・空港コード・紙飛行機・「TODAY'S ITINERARY」）を廃止。単語帳ごとの「いまの場所」と座標、風景写真を中心にした
  - 風景写真を**全画面の背景**に（以前は詳細・出題・結果のみ）。場所と座標は左上、出典は右上
  - タブを3つに（単語帳 / 取り込み / 設定）。中央の「＋」は「新しい単語帳」の行へ統合
  - 設定を4グループに整理、同期カードのボタンを主操作と副操作に分けた
  - `styles.css` を全面整理（トークン化、後付けの上書きを廃止）。絵文字アイコンをすべて線画に。アプリアイコンを更新
  - 見つけて直した不具合: 取り込みのプレビューで未定義の色変数を使っていた、出題ラベルに全角スペースが入っていた
- **v1.9.1** 同期の取りこぼし修正と、景色を「風景だけ」に限定
  - **不具合修正: 同期で一部の単語が届かない**。以前は「送った」と先に記録してから送信していたため、書き込みが1回失敗する（通信の瞬断・ルール未公開の間など）と、その語は記録上「送信済み」のまま二度と送られなかった。1,929語のデータで、1バッチ（400語）失敗＝1,529語しか届かないことをテストで再現。今は送信の成否を見て、**失敗した分の記録を取り消し、3秒から最大60秒まで間隔を空けて自動で再送**する（`sync-core.js` の `sendItems` / `rollback`、`sync-firebase.js` の `push` は失敗分を返す）
  - **追加: 設定画面の「全件を照合」**。クラウドの全件をサーバーから読み、端末と突き合わせて、足りない分を双方向に補う（`reconcile` / `fetchAll`）。旧版で既に欠けたままの端末も、これで直る。読み取りは語数ぶん（1,929語なら約1,930件。無料枠は1日5万件）
  - **景色: 風景だけを表示**。旧基準は「題名に禁止語（旗・地図・人物…）を含まない」だけだったため、街路・建物・動物・室内などが混ざった。今は **Commons のカテゴリに風景を示す語（Landscapes of… / Mount… / Beaches of… / Views of… など）があり、人物・生き物・室内・建物・乗り物・地図などのカテゴリが無い写真だけ**を採用（`scenery.js` の `acceptPage`、`LAND_OK` / `LAND_NG`）。カテゴリを取れない場合は、題名・説明に風景の語がある写真に限る。旧基準で選ばれた記録と保存分は破棄（キーを `va_scn_pick_v2` / `va_scn_pool_v2`、キャッシュを `va-photos-v2` に変更）。「この写真は表示しない」は従来どおり使える
- **v1.9.0** 複数端末の同期を追加（Temper と同じ方式。詳細は §6.7、設定手順は `SYNC_SETUP.md`）
  - 新規: `sync-core.js`（同期エンジン）/ `sync-firebase.js`（Firebase 接続）/ `sync.js`（画面・アプリ連携）/ `firestore.rules` / `SYNC_SETUP.md`
  - `app.js`: 保存関数（`saveDecks` / `saveWords` / `saveSettings`）に同期フック、検証関数 `cleanDeck` / `cleanWord` / `cleanSettings` を切り出し（バックアップ復元と同期で共通利用）
  - 設定画面に「複数端末の同期」カードを追加
  - **不具合修正: 単語IDの重複**。以前の `Date.now()+Math.random()` は小数部が約4千通りしかなく、一括インポートで同じミリ秒に作った語のIDが衝突していた（実データ 1,929語中126個のIDが重複、132語分）。衝突すると、採点が別の語の内容を上書きする・削除が巻き添えになる・同期でクラウドに1語しか残らない、が起きる。`newWordId()`（必ず増えるID）に変更し、起動時と復元時に `repairDuplicateWordIds()` で既存の重複を振り直す（最初の1語は元のID、並び順だけで決まるので端末が違っても同じ結果）
- **v1.8.0**（バージョン管理の開始点。以降は `app.js` の `APP_VERSION` と `sw.js` の `VERSION` を同時に更新する）
  - 通知機能を全廃（`notify.js` / `config.js` / `worker/` を削除、設定画面の通知カードと Service Worker の Push 処理を削除）。Service Worker の登録は `app.js`（`setupServiceWorker`）へ移設。以前の通知設定（`va_notify`）と Push 購読は起動時に自動で片付ける
  - セキュリティ: バックアップ復元時に型を検証（`sanitizeBackup`）／`onclick` への ID 埋め込みを数値化／`xlsx` を既知脆弱性のない 0.20.3 に更新しローカル同梱（外部 CDN 読み込みを廃止）
  - 設定画面に「このアプリについて」（バージョン表示）を追加

## 1. 全体像

VocaAirは、Excelから単語をインポートしてSRS（間隔反復）で復習する単語帳アプリ。UIのモチーフは **「世界各地を旅する」**（v1.10.0 で、航空会社・搭乗体験のモチーフをやめて変更）。

- 単語帳ごとに「いまの場所」（実在の都市・地域）を持つ。その場所の風景写真が、**どの画面でも**背景になる（最後に開いた単語帳の場所。単語帳が無い間は保存した場所）
- 学習を**はじめるたびに**、その単語帳の場所が次の場所へ移る。結果画面は「この学習の場所」と「次に移る場所」を伝える
- 画面左上に、場所の名前と座標（地点データの緯度経度）を表示。右上に写真の出典と「この写真は表示しない」
- 搭乗券・航空コード・紙飛行機のような航空の表現は使わない（アプリアイコンも「場所の目印」に変更）

デザイン言語は「濃紺の半透明の面（`--glass`）を、風景写真の上に載せる」。色はアクセント1色（砂色 `--accent`）、書体は明朝1種（数字と座標だけ等幅）、角丸は2種（`--r` / `--r-l`）、余白は4pxの倍数（`--s1`〜`--s7`）。

## 2. ファイル構成

**同じフォルダに全て置くこと。** `<script src>`のみ（`type="module"`なし）。ただしService WorkerはHTTPS（GitHub Pages等）でのみ動く（`file://`では景色の取得とオフライン保存以外は無効）。

```
index.html            … 構造のみ
css/styles.css        … 全スタイル（フォントは明朝体 Zen Old Mincho、太字は最大600）
app.js                … データ層・SRS・インポート・出題エンジン・目的地(current/next)管理
sync-core.js          … 同期エンジン（Firebase に依存しない純粋なロジック。window.VaSyncCore）
sync-firebase.js      … Firebase(Auth+Firestore) への接続（SDK は同期設定時だけ gstatic から動的に読み込む。window.VaSyncFirebase）
sync.js               … 同期の画面（設定カード）・ログイン・状態表示・他端末の内容の取り込み後の再描画（window.VaSync）
firestore.rules       … Firestore のセキュリティルール（Temper と同一。Firebase コンソールへ手動で貼る）
SYNC_SETUP.md         … 同期の設定手順（Firebase の画面操作）
js/scenery/scenery-data.js … 景色の基準地点248件（名前・飾りコード・緯度経度）。自動生成物
scenery.js            … 景色の取得/絞り込み/オフライン保存/表示（window.Scenery）
sw.js                 … Service Worker（オフライン動作）
manifest.webmanifest  … ホーム画面追加用。icons/ にアイコン
```

外部依存: `vendor/xlsx.full.min.js`（SheetJS 0.18.5 を同梱（v1.10.2 で復旧。0.20.3 に差し替え可）, Excelインポート用。詳細は vendor/README.md）、Firebase SDK 11.0.2（gstatic。同期を設定したときだけ読み込む。Temper と同じ版に揃えること）、Google Fonts（Zen Old Mincho / Space Mono）。いずれもSWが初回取得後にキャッシュする。

## 3. デザインシステム（styles.css、v1.10.0 で全面整理）

- トークンは `:root` に集約: 色（`--glass` `--glass-2` `--line` `--text` `--text-2` `--text-3` `--accent` `--ok` `--ng` `--warn`）、形（`--r` `--r-l`）、余白（`--s1`〜`--s7`）、書体（`--font` `--mono`）。旧バージョンの別名トークン（`--ink` `--cream` `--gold` など）と、後から足した上書きルールは廃止した
- 面は `.glass` 系のセレクタを1か所にまとめて定義（`.card` `.panel` `.today` `.deck-row` `.sentence-box` `.result-card` など）
- 文字のコントラスト: 真っ白な写真の上でも、面の上の文字は 7:1 以上（本文 14:1、`--text-3` 8.3:1）。`--glass` や `--text-3` を薄くする時は再計算すること
- 操作要素は 44px 以上（出典の「この写真は表示しない」だけ 24px。写真の権利表示のため小さく出している）
- `hover` は `@media (hover:hover)` の中だけ。`prefers-reduced-motion` に対応

## 4. 画面とナビゲーション

- 下部の `.tabbar`（3タブ: 単語帳 / 取り込み / 設定）。中央の「＋」ボタンは廃止し、「新しい単語帳」は単語帳一覧の末尾の行（`.deck-add`）に置いた
- 単語帳（ホーム）: 今日の復習（`.today`）＋ 単語帳の行（`.deck-row`、場所名・語数・復習・定着）。行全体が `openBoarding(deckId)`、削除ボタンだけ `event.stopPropagation()`
- 単語帳の詳細（画面ID `board`、関数名 `openBoarding` / `renderBoardScreen` は旧名のまま）: 語数・復習待ち、出題する語・向き・答え方（`.seg`）、「学習をはじめる」と「単語を管理する」
- 設定: 学習 / 世界の風景 / データ（同期・バックアップ）/ アプリ の4グループ。同期カードの中身は `sync.js` の `renderCard` が作る
- 通知（`#toast`）はタブバーの上に出す。出題中（`body.focus`）はタブバーが隠れるので、下端に出す
- 絵文字はアイコンとして使わない。線画は `app.js` の `ICON` に集約（`stroke-width=2`、丸い端）

## 5. アイコン

アプリアイコン（`icons/` と `index.html` の head に埋め込んだ base64）は、深い紺の地に砂色の「場所の目印（ピン）」と地平線。Pillow で生成した（旧: 紙飛行機）。

## 6. 景色システム（scenery.js / app.js "DESTINATIONS" セクション）

- **地点**: 基準地点500 × 61区画（中心+周囲4/9/16/25kmの同心円）= **30,500通り**（v1.18.0 までは248・15,128通り）。`Scenery.place(idx)`が{city, code, lat, lon, radius}を返す。`code`は旧デザインの飾りで、v1.10.0 以降は画面に出さない。画面の座標表記（`coordLabel`）は `lat` / `lon` から作る
- **写真**: Wikimedia Commons の `generator=geosearch`（File名前空間、半径≤10km）で位置情報つき写真を取得。旧実装のWikipedia記事サムネイル(pageimages)は**国旗・地図が選ばれる原因だったので廃止**
- **絞り込み**（`acceptPage`、v1.9.1 で風景カテゴリ必須に変更）: JPEGのみ／横長(1.25〜2.4)／幅1800px以上／ライセンスがCC・PD系／タイトル・説明に旗・地図・紋章・ロゴ・人物・室内・乗り物・看板などを含まない／**カテゴリに風景を示す語があり、人物・生き物・室内・建物・乗り物・地図等を示すカテゴリが無い**。それでも混ざる写真は、画面右上の「この写真は表示しない」で恒久的に除外できる（`va_scn_block`）
- **出典表示**: CC-BY(-SA)のため、作者・ライセンス・元ページへのリンクを画面右上に常時表示（削除しないこと）
- **選択方式**: 単語帳ごとに `localStorage['vq_dest_progress_v2'] = { [deckId]: { current, next } }`（値は地点index）。`advanceDeckLap` が「学習をはじめる」時（再開時は除く）に next へ移動。直近60地点は避ける
- **オフライン**: 表示した写真は Cache Storage `va-photos-v1` に保存（上限80枚、古い順に削除）。起動6秒後に保存が12枚未満なら自動で12枚ダウンロード（通信量節約モード時は行わない）。設定画面で20/40/80枚を手動保存・削除。通信できない時は保存済みの景色からランダム表示、何も無ければグラデーション
- 地点→写真の対応は `va_scn_pick` に最大250件キャッシュ（同じ地点は同じ写真・再通信なし）

## 6.6 出題の取りこぼし防止（app.js "QUIZ" セクション）

`qCardSeq`（カード通し番号）・`qLockUntil`（表示直後0.45秒は回答不可）・`qNavAt`（次へ連打の無視）・`qDone/qOrigIds`（回答済み台帳）で、前カードの連打やタイマー競合、バックグラウンド復帰で問題が飛ばないようにしている。最後に未回答の単語が残っていれば結果画面の前に出し直す。挙動を変える時は下記テストを必ず通すこと。

テスト（開発用・リポジトリ外 /tmp/t にあった jsdom ベース）の観点: 通常進行／同一カード連打／新カード直後のゴーストタップ／手動+自動の二重送り／未回答で進まない／別カード由来の呼び出し／終端への飛び→出し直し／バックグラウンド／中断再開／入力式。

## 6.7 複数端末の同期（v1.9.0）

Temper の同期（`sync-core.js` / `sync-firebase.js`）と同じ方式を、VocaAir のデータ向けに移植したもの。Firebase の無料枠（Spark）で動く。

- **方式**: 1件ごと（単語帳1冊・単語1語・設定1つ）を1文書にする。前回送った内容のハッシュ（`va-sync-meta-<uid>`）と比べて、変わった分だけ送る。同じ文書を複数端末で触ったら `updatedAt` が新しい方が残る（後勝ち）。削除は墓標（`deletedAt`）で伝える。手元の未送信の変更は、届いた内容より優先する
- **保存先（Firestore）**: `users/{uid}/va_decks/{id}`、`va_words/{id}`、`va_meta/settings`。接頭辞 `va_` で Temper のコレクションと分かれる。ルールは Temper と同一（`users/{uid}/**` を本人のみ）なので、Temper のルールを公開済みなら追加作業なし
- **Temper との違い**: ①Firebase アプリを別名（`vocaair`）で初期化＝ログイン状態・オフライン用キャッシュも独立（メール・パスワードは同じものを使える）②初回の取り込み（単語帳・単語・設定の3つ）が終わるまで送信しない（新端末の初期値でクラウドの設定を上書きしないため。対照実験で確認済み）③書き込みは 400 件ずつのバッチ
- **単語IDは必ず一意であること**が同期の前提（IDで1文書に対応するため）。新しい語は `newWordId()` で作る。`Date.now()+Math.random()` を直接使わない
- **される**: 単語帳・単語（学習の進み具合＝ef / interval / reps / nextDue / state なども含む）・設定（`vq_settings`）
- **されない**: 自動送り（`va_auto`）、クイズの途中経過（`vq_session`）、目的地の進み（`vq_dest_progress_v2`）、保存した景色（端末ごとの派生値）
- **安全弁**: 手元の単語が空（同期済みが3語以上）、または単語帳が空（同期済みが1冊以上）になっても「全部消えた」とは送らない（読み込み失敗・復元失敗からクラウドを守る）。全削除を同期させたいときは Firebase コンソールで消す
- **取り込み時の検証**: ID は数値のみ（`ID_RE`）、JSON は 20,000 文字まで、`cleanDeck` / `cleanWord` / `cleanSettings` で型・キーを絞る（不正な文書は無視）。画面の `onclick` に入る ID は数値化済み
- **画面更新**: 他端末の内容を取り込んだら、ホーム・単語管理・設定の画面だけ再描画。クイズ中・結果・取り込み画面は更新せず、データだけ保存する
- **初回ログイン**: 同じ ID の文書は、先にクラウドにある内容が採用される（2台目は空か、同じバックアップから始めるのが安全）
- **バックアップ復元**: 同期中に復元すると、他の端末のデータも復元した内容に置き換わる（確認文に表示）
- **テスト**: 同期エンジンは Firestore 相当の共有クラウドを模した2端末のテスト（競合・削除・安全弁・不正な文書など）で確認済み。実機の Firebase でのテストは未実施（§8）
- 無料枠の目安: 書き込みは1日2万件（初回の全送信＝語数ぶん、採点1回＝1件）、読み取りは1日5万件（新しい端末の初回＝語数ぶん）。2026年10月時点。導入前に公式の料金ページで確認

## 7. 主要な関数マップ（app.js）

| 関心事 | 主な関数 |
|---|---|
| データ層 | `loadDecks/saveDecks`, `loadWords/saveWords`, `LS.get/LS.set` |
| SRS | `ensureSrsFields`, 採点まわり（`checkAnswer`内） |
| 画面遷移 | `showScreen(id)`, `NAV`マップ |
| ホーム | `renderHome()` |
| チェックイン | `openBoarding(deckId)`, `renderBoardScreen(deckId)` |
| 出題エンジン | `startQuizDeck`, `loadCard`, `checkAnswer`, `nextCard` |
| 結果 | `showResult()` |
| 目的地 | `getCurrentDestination`, `getNextDestination`, `advanceDeckLap`, `applyDestinationBackground`, `showDestinationLayer` |
| インポート | `handleImportFile`系, XLSXパース |
| 設定/バックアップ | `exportBackup`, `importBackup` |

## 8. 未検証・要確認事項

- 景色（v1.9.1）: 新しい絞り込みは、Wikimedia の応答を模したテストでのみ確認（開発環境から Commons に到達できない）。実機で、風景以外が出ないこと、**風景が十分な頻度で出ること**（厳しすぎて灰色のグラデーションばかりにならないか）を確認する。厳しすぎる場合は `scenery.js` の `LAND_NG`（除外カテゴリ）を緩める
- 同期（v1.9.0 / v1.9.1）: 実機の Firebase（Auth + Firestore）での動作は未確認。SDK の関数の存在（11.0.2）と、同期エンジン・画面連携の模擬テストまで。初回は少ない語数で試し、Firestore コンソールの「データ」で `va_words` が増えるかを確認する
- **実機ブラウザでの見た目は未確認**（コード上の整合性とjsdomでのロジックテストのみ）
- **Wikimedia Commons の実APIへの接続は未検証**（開発環境からは到達できず、モック応答でのみ検証）。実機で初回に写真が出ること、旗・地図が出ないことを確認すること。もし特定の写真が合わなければ「この写真は表示しない」で除外される

## 9. 次にやるとよさそうなこと（未着手・提案）

- モーダル（新規単語帳作成・削除確認など）や設定/インポート画面カードは、リキッドグラスへの統一はしたが、まだ既存の`.glass`トーンより一段階濃いめの独自チューニング止まり。より一体感を詰めたい場合はここが伸びしろ
- `DESTINATIONS`のタイトル正確性を1件ずつ実機で確認し、外れているものを差し替える
- 目的地の重複防止は「直前と同じにならない」だけ（`randDestIndex(exclude)`）。短期間で同じ場所に戻りやすいと感じたら、直近N件を避けるアルゴリズムに拡張できる
