# CoroK

コロケーション（語の組み合わせ）と単語・用語を覚える、iPhone 向けの PWA。FSRS による復習、旅の背景、Temper との同期。

- 画面を開く: `index.html`（GitHub Pages）。ホーム画面に追加して使う
- 検査: `bash tools/check.sh`（監査・単体テスト・ブラウザ検査）
- 構成: `css/` 見た目 ／ `js/core/` 計算（画面なし）／ `js/app/` 状態と出題 ／ `js/ui/` 画面 ／ `js/scenery/` 背景 ／ `js/sync/` 同期 ／ `vendor/` 同梱ライブラリ ／ `docs/` 設計と引き継ぎ ／ `tests/` `tools/` 検査
- 設計: `docs/IMPLEMENTATION.md`、記憶 `docs/MEMORY_DESIGN.md`、学習量 `docs/LOAD_DESIGN.md`、同期 `docs/SYNC_SETUP.md`、引き継ぎ `docs/HANDOFF_CoroK.md`
- 変更の履歴: `CHANGES.md`
