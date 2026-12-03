# CoroK 実装指示書

VocaAir（v1.11.0）の後継アプリ「CoroK（コロケーションー）」の実装指示。リポジトリの `docs/IMPLEMENTATION.md` に置く。

---

## 1. 目的と範囲

- 英語・古典などを**コロケーション（相性のよい語のつながり）**で覚えられるようにする。普通の暗記（単語と意味）も同じアプリでできる。
- iPhone のホーム画面に追加して使う PWA（SPA）。オフラインで動く。
- PC とスマホで Firebase 経由で同期する。
- 世界各地の景色を旅するゲームのような UI。1日の量は多すぎないようにする。
- データは別の形式・端末・アプリへ移動できる。
- 将来は Temper と連携する（今回は下準備のみ）。

## 2. 確定事項

| 項目 | 内容 |
|---|---|
| アプリ名 | CoroK（表示）。読みは「コロケーションー」 |
| 識別子 | `corok`（小文字）。キャッシュ名 `corok-`、Firestore 接頭辞 `cr_`、保存キー接頭辞 `cr_`、リポジトリ名 `CoroK` |
| 土台 | VocaAir v1.11.0 のコピー。素の JS、ビルド工程なし、`<script>` 直読み |
| 同期 | Firebase（Temper と同じプロジェクト）。`firestore.rules`（`users/{uid}/**`）は変更しない |
| 旧データ | 旧 `va_` コレクションには触れない。移行はバックアップ JSON の取り込みで行う |
| 復習の計算 | FSRS（`ts-fsrs` の browser 用ビルドを `vendor/` に同梱） |
| 版 | VocaAir の続きで数える（VocaAir は v1.11.0 まで → CoroK は v1.12.0 から）。v0.1.0〜v0.5.0 は、版の付け方を変える前の記録 |

## 3. 守る制約

1. ビルド工程（bundler、npm run build）を入れない。
2. 外部通信は Firebase と、既存の景色の取得先だけにする。広告・解析は入れない。
3. `localStorage` は容量が小さいので、大きいデータ（スナップショットなど）は IndexedDB に置く。
4. 参照ファイルがリポジトリに存在しない状態で出さない（VocaAir v1.10.2 の不具合の再発防止）。
5. 版の表記は一か所にまとめ、`index.html`、`sw.js`、`manifest.webmanifest`、`CHANGES.md` と一致させる。

## 4. リポジトリ構成（目標）

```
CoroK/
├─ index.html
├─ manifest.webmanifest        name / short_name を CoroK に
├─ sw.js                       VERSION 'corok-shell-vX.Y.Z'
├─ css/styles.css
├─ firestore.rules             変更なし
├─ icons/
├─ vendor/
│   ├─ xlsx.full.min.js        既存
│   └─ ts-fsrs（browser 用ビルド）
├─ js/
│   ├─ core/                   store, items, srs, budget, quiz, io（出し入れ）
│   ├─ ui/                     home, session, journey, editor, settings
│   └─ sync/                   sync-core, sync-firebase, sync（既存を移動）
├─ js/scenery/scenery.js, scenery-data.js 既存を引き継ぐ
├─ tests/
├─ tools/audit.py              参照ファイルと版の検査
├─ docs/
│   ├─ IMPLEMENTATION.md       この文書
│   ├─ HANDOFF_CoroK.md        VocaAir の HANDOFF を引き継いで更新
│   └─ SYNC_SETUP.md           保存先の名前を更新
└─ CHANGES.md
```

- 各スクリプトは名前空間 `window.CK` にぶら下げる（グローバル衝突を避ける）。
- 読み込み順は `index.html` の `<script>` と `sw.js` の `SHELL` を一致させる。キャッシュ更新用の `?v=` は版に連動させる。

## 5. データモデル

Firestore のパスは `users/{uid}/…`。同期の更新時刻・削除の扱いは、既存の `sync-core.js` の方式にそのまま合わせる。

### 5.1 `cr_decks/{deckId}`

VocaAir の既存のデッキ項目（旅の進み具合、背景の状態など）をそのまま引き継ぎ、次を足す。

- `kind`: `'mixed'`（単語とコロケーションを同じデッキに入れられる）

### 5.2 `cr_items/{itemId}`

共通: `id`, `deckId`, `kind`（`'word'` または `'colloc'`）, `trans`（意味）, `memo`, `createdAt`, `updatedAt`

| kind | 固有の項目 | 学習状態 `srs` のキー |
|---|---|---|
| `word` | `word`（表） | `main` |
| `colloc` | `phrase`（完成形。隠す部分を `{{ }}` で囲む）、`example`（例文、任意）、`head`（見出し語、任意） | `recall`、`cloze`、`pick` |

- 例: `phrase = "{{make}} a decision"`、`head = "decision"`
- 学習状態は**同じ文書の中**に持つ。採点1回で書き込み1件にする。
- `srs.<キー>` は ts-fsrs のカード状態を数値で保存する（`Date` は `getTime()` でミリ秒に直す）。
- 旧データから移した項目は `legacy`（`ef`, `interval`, `reps`, `lapses`, `nextDue`, `state`）を残す。

### 5.3 `cr_meta/{docId}`

設定（1日の上限、目標の記憶率など）と、バックアップの記録。VocaAir の既存設定を引き継ぎ、次を足す。

- `sessionSize`（既定 20）、`reviewMax`、`retention`（既定 0.90）

### 5.4 `cr_daily/{yyyy-mm-dd}`（Temper 連携の下準備）

`{ date, studied, newLearned, minutes, streak, updatedAt }`。セッション終了時に1日1回だけ書く。今回は書き出しのみで、読む側は作らない。

## 6. 出題の仕様

### 6.1 普通の暗記（`word`）

VocaAir の現行の出題（方向、選択式と入力式、選択肢は同じデッキから作る）を維持する。

### 6.2 コロケーション（`colloc`）

1つの項目から3種類の問題を出す。

| キー | 問題の見せ方 | 答え方 |
|---|---|---|
| `recall` | 見出し語と意味を見せる | 隠した語句を入力（または選択） |
| `cloze` | 例文の該当部分を空欄にする（例文がなければフレーズ） | 空欄を入力（または選択） |
| `pick` | 意味を見せる | 完成形のフレーズを選択肢から選ぶ |

- 選択肢の誤答は、同じデッキの別項目（同じ `head` を優先）から作る。
- 入力の判定は、前後の空白除去、全角半角の統一（NFKC）、英字の大文字小文字の無視を行う。`/` で区切った別解を許可する。
- 同じ項目の別のキーの問題は、同じ日に出さない。

## 7. FSRS の実装

参考: `ts-fsrs` の README（`https://cdn.jsdelivr.net/npm/ts-fsrs@5.4.1/README.md`）。

```js
// 概念（import 形式は browser 用ビルドの実物に合わせる）
const scheduler = fsrs({
  request_retention: 0.90,   // 設定で 0.80〜0.95
  maximum_interval: 36500,
  enable_fuzz: true,
});
let card = createEmptyCard();
const result = scheduler.next(card, new Date(), Rating.Good, ({ card, log }) => ({
  card: { ...card, due: card.due.getTime(), last_review: card.last_review?.getTime() ?? null },
  log:  { ...log,  due: log.due.getTime(),  review: log.review.getTime() },
}));
```

- 採点は4段階（`Again` / `Hard` / `Good` / `Easy`）にそろえる。VocaAir の現行ボタンとの対応を決めて、画面に出す。
- 保存した数値は、読み込み時に `Date` へ戻してから `next` に渡す。
- browser 用ビルドは `vendor/` に置き、グローバル名は実物で確認してから `core/srs.js` にラップを書く。

### 旧データの初期値

| FSRS | 旧データからの値 |
|---|---|
| `due` | `nextDue` |
| `stability` | `max(interval, 1)`（日） |
| `difficulty` | `ef` を 1.3→10、2.5→3 の直線で換算し、1〜10 に丸める |
| `state` | 旧 `state` に対応させる（新規・学習中・復習・再学習） |
| `reps` / `lapses` | そのまま |

換算の妥当性はテストで確認し、必要なら係数を調整する。

## 8. 1日の量の制御

実装は `js/core/budget.js` にまとめる。

1. **今日の旅程**: 1回の学習の問題数は `sessionSize`（既定 20）。開始前に想定時間（「約N分」）を表示する。1問の平均秒数は、履歴があれば実績、なければ選択式 15 秒・入力式 30 秒で見積もる。
2. **新規の出し方**: 1日の新規上限を守る。復習の期限切れ件数が `sessionSize` 以上なら新規を半分に、`sessionSize × 2` 以上なら 0 にする。
3. **復習の上限**: `reviewMax` を超えた分は翌日以降に回す。古い順に返す。
4. **学習中に増やさない**: 間違えた問題は、次に学習を始めたときの最初に出す（現行の方針を引き継ぐ）。
5. **保留**: 不正解が一定回数に達した項目は保留にして、出題から外す。設定で戻せる。
6. **出題の取りこぼし防止**: 現行のロジックとテストを引き継ぐ。

## 9. データの移動

### 9.1 形式

| 用途 | 形式 |
|---|---|
| 完全な保存 | JSON。`{ "format": "corok-backup", "schemaVersion": 1, "appVersion", "exportedAt", "decks", "items", "settings", "journey" }` |
| 表で扱う | CSV（UTF-8、BOM つき）と XLSX。取り込みと同じ列構成 |
| VocaAir から | 既存のバックアップ JSON（旧形式）を読む専用の取り込み |

### 9.2 実装すること

- `js/core/io.js` に、`exportBackup` / `importBackup` と、形式を判定する関数を置く。VocaAir の `app.js` の同名・類似の関数（`exportBackup`、`importBackup`、`sanitizeBackup` を検索）を移して拡張する。
- `schemaVersion` ごとの変換関数を配列で持ち、古い版を新しい版へ順に変換する。
- 取り込みの前に**プレビュー**（件数、新規、重複、エラー）を出し、確認してから反映する。
- 既定は追加のみ。置き換えは確認つきの別操作にする。
- ID が衝突したら振り直す。知らないフィールドは捨てずに保持する。
- 取り込みと形式更新の直前に、IndexedDB（`corok-snapshots`）へスナップショットを保存し、3世代まで残す。
- Firestore への一括反映は、1バッチ500件の上限を守って分割する。

### 9.3 取り込み用の表

- 単語: VocaAir の現行の取り込み仕様を変えない。
- コロケーション（新規）: A=No、B=フレーズ（隠す部分を `{{ }}` で囲む）、C=意味、D=例文、E=見出し語（任意）、F=メモ。

## 10. UI の実装

### 10.1 方針

- 初期方針は「一点集中のホーム」を土台にして、「路線図の旅」と「旅の手帳」を重ねる。画面案はフェーズ5（v1.12.0）で決めた。決めた内容と理由は `docs/HANDOFF_CoroK.md` の「画面案（v1.12.0）」にある（1回の学習＝出発地→目的地の1区間。到着で朱印を押し、旅の手帳に並べる）。
- VocaAir の `HANDOFF_VocaAir.md` と `styles.css` の `:root` の変数を引き継ぐ（写真背景、明朝体、コントラスト基準）。
- 1画面に主役は1つ。主なボタンも1つ。一覧と設定は下から出るシートに入れる。

### 10.2 画面

| 画面 | 内容 |
|---|---|
| ホーム | 全面の景色、地名、今日の旅程（円形の進捗、残り問題数、想定時間）、開始ボタン |
| 出題 | 上に区間の進み具合、中央に問題、下に選択肢または入力。採点直後に色・アイコン・短い動きで返す |
| 区間完了 | 到着の演出（景色の切り替え、スタンプ）、結果（正答率、学習数、次回の予定） |
| 旅の手帳 | 訪れた場所の一覧（写真、日付、出会った語数） |
| 編集 | 単語とコロケーションの切り替え、`{{ }}` の指定、3種類の問題のプレビュー |
| 取り込み・書き出し | 9章の機能 |
| 設定 | 「学習量」「表示」「同期」「データ」の4グループ |

### 10.3 守る基準

- 操作できる領域は 44px × 44px 以上。
- 文字のコントラストは VocaAir の基準（7:1 以上）を守る。
- 動きは 200〜400ms を目安にし、`prefers-reduced-motion` のときは止める。
- iPhone の Safari には振動機能がないので、触感には頼らない。動きと音で手応えを出す。
- 音は初期状態でオフにして、設定で選べるようにする。

### 10.4 UI の参考資料

| 資料 | 見る点 |
|---|---|
| `HANDOFF_VocaAir.md`（リポジトリ内） | 現行のデザイン方針、コントラストと操作領域の基準 |
| `css/styles.css`（リポジトリ内） | 色・余白の変数、現行の部品 |
| `js/scenery/scenery.js` / `scenery-data.js`（リポジトリ内） | 景色の取得と表示の仕組み |
| Apple「UI Design Dos and Don'ts」`https://developer.apple.com/design/tips` | タップ領域 44pt × 44pt |
| Apple Human Interface Guidelines `https://developer.apple.com/design/human-interface-guidelines` | iPhone の操作の作法 |
| ThinkCards `src/components/card-form` | 穴埋めの入力画面の作り |

## 11. 技術の参考資料

### 11.1 リポジトリ内（VocaAir から引き継ぐ）

| 対象 | 用途 |
|---|---|
| `app.js` | 復習の計算、採点、バックアップ、取り込みの現行ロジック。`gradeCard`、`ensureSrsFields`、`cleanWord` などを関数名で検索 |
| `sync-core.js` / `sync-firebase.js` / `sync.js` | 同期の仕組み。保存先の名前を `cr_` に変えて引き継ぐ |
| `SYNC_SETUP.md` / `firestore.rules` | Firebase の設定とルール |
| `sw.js` | キャッシュの一覧 `SHELL` と版の管理 |
| `tests/test_sync.js`、`tests/harness.js` | 同期の模擬テスト。項目の形式に合わせて拡張 |
| `tests/audit.py` | 参照ファイルの検査。`tools/audit.py` に移して版の検査を足す |

### 11.2 外部（参考のみ。ライセンスを守る）

| 資料 | ライセンス | 見る点 |
|---|---|---|
| `open-spaced-repetition/ts-fsrs`（`https://github.com/open-spaced-repetition/ts-fsrs`） | 同リポジトリの LICENSE を確認 | FSRS の API。`example/example.html` に browser での使用例 |
| ts-fsrs の API 文書（`https://open-spaced-repetition.github.io/ts-fsrs/`） | — | 型とメソッド |
| `ishiko732/ts-fsrs-demo`、`zsh-eng/spaced` | 各リポジトリで確認 | 実装例 |
| ThinkCards（`https://github.com/vs-front-end/think-cards`） | MIT | `src/lib/sync.ts` と `sync.test.ts`（同期とテスト）、`src/hooks/useStudySession.ts`（出題）、`src/lib/db.ts`（端末内データ）、`src/components/card-form`（穴埋め入力） |
| kar-dots（`https://github.com/PaperPit/kar-dots`） | MIT | `js/ui/study-budget.ts`（1日の量の考え方）、`js/data/types.ts`（データの型） |
| `thomasrribeiro/flashcards`（`https://github.com/thomasrribeiro/flashcards`） | Apache-2.0 | ブラウザだけで動く穴埋めの最小実装 |

- コードは参考にとどめ、丸ごとのコピーは避ける。コピーするときは元のライセンス表記を残す。
- AGPL のリポジトリ（`brainylearn/brainy-app` など）のコードは取り込まない。

## 12. フェーズと完了条件

| フェーズ | 作業 | 完了条件 |
|---|---|---|
| 1 | 土台: コピー、改名、識別子と保存先の分離、`tools/audit.py`、push 時に監査とテストを実行するワークフロー、`docs/` の整備 | 監査とテストが通る。オフラインで起動する |
| 2 | データ層と移動機能（5章、9章） | 書き出し→読み込みの往復が一致する。VocaAir の実データを取り込める |
| 3 | 項目の編集、取り込み、コロケーションの出題（6章、9.3） | 3種類の問題が動く。2種類の取り込み表が使える |
| 4 | FSRS と1日の量（7章、8章） | 量のルールがテストで仕様どおりに動く。旧データの初期値が妥当 |
| 5 | UI の再設計と旅の演出（10章） | 画面案を決めたうえで、7画面がそろう（**v1.12.0 で完了**） |
| 6 | 実機検証と `cr_daily` の書き出し | 下の実機チェックリストが全項目済む |

### 実機チェックリスト（iPhone）

1. ホーム画面に追加して起動できる。
2. 機内モードで学習できる。復帰後に同期される。
3. 2台で同じアカウントにログインして、学習状態が一致する。
4. 景色が表示され、一部はオフラインでも出る。
5. バックアップを書き出して、別の端末に取り込める。

## 13. 成果物のルール

- 成果物は、実際のフォルダ構成のまま zip にして出す。パッチは出さない。
- 反映は GitHub Desktop で行う前提にする。ユーザーにコマンド操作を求めない。
- 出す前に `tools/audit.py` とテストを実行し、結果を報告する。
- 版を上げるたびに `CHANGES.md` を更新する。
- 実機でしか確認できないことは、確認済みと書かず、未確認として明記する。


## v1.16.0 の追記
- `js/core/load.js`（学習量の自動調整。`docs/LOAD_DESIGN.md`）、`js/ui/speech.js`（読み上げ）、`js/app/`（旧 `js/legacy/app.js` を3つに分けた）
- `cr_hist`（日ごとの集計。直近30日。端末ごと）を追加。`cr_daily` に planned / remaining / minutesLeft / due を追加
