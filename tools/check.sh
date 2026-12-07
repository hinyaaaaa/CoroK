#!/usr/bin/env bash
# CoroK の全検査（push 時の自動検査と同じ内容）。リポジトリ直下で: bash tools/check.sh
set -u
cd "$(dirname "$0")/.."
fail=0
step() { echo; echo "=== $1"; shift; "$@" || { echo "!!! 失敗: $*"; fail=1; }; }
step "監査 (tools/audit.py)" python3 tools/audit.py
for f in $(find js sw.js tests tools -name '*.js' -not -path '*/node_modules/*'); do
  node --check "$f" || { echo "!!! 構文エラー: $f"; fail=1; }
done
echo; echo "=== JS 構文検査 完了"
step "取り込みの単体テスト (tests/test_io.js)" node tests/test_io.js
step "コロケの出題 (tests/test_colloc.js)" env TZ=Asia/Tokyo node tests/test_colloc.js
step "学習の自動判断・用語 (tests/test_learn.js)" env TZ=Asia/Tokyo node tests/test_learn.js
step "復習の計算 FSRS (tests/test_srs.js)" env TZ=Asia/Tokyo node tests/test_srs.js
step "1日の量 (tests/test_budget.js)" env TZ=Asia/Tokyo node tests/test_budget.js
step "学習量の自動調整・読み上げ (tests/test_load.js)" env TZ=Asia/Tokyo node tests/test_load.js
step "同期の模擬テスト (tests/test_sync.js)" node tests/test_sync.js
step "長押しのリンク (tests/test_links.js)" node tests/test_links.js
step "オフライン起動テスト (tests/smoke.py)" python3 tests/smoke.py
step "データの取り込み・バックアップの通し検査 (tests/test_data.py)" python3 tests/test_data.py
step "通し検査 コロケ・FSRS・1日の量 (tests/test_e2e.py)" python3 tests/test_e2e.py
step "通し検査 種類の切り替え・用語・自動判断 (tests/test_kinds.py)" python3 tests/test_kinds.py
step "通し検査 読み上げ・Temper の自動連携 (tests/test_speech_link.py)" python3 tests/test_speech_link.py
step "通し検査 表の種類の自動判別・表の書き方 (tests/test_autodetect.py)" python3 tests/test_autodetect.py
step "通し検査 v2.0.0 の新機能 (tests/test_v2.py)" python3 tests/test_v2.py
step "通し検査 設定画面・起動が壊れた保存データで止まらない (tests/test_settings.py)" python3 tests/test_settings.py
step "読み込めないファイルがあっても自動で直る (tests/test_heal.py)" python3 tests/test_heal.py
step "画面が.appの中にあり実際に見える (tests/test_layout.py)" python3 tests/test_layout.py
step "画面基準検査 (tests/ui_audit.py)" python3 tests/ui_audit.py
echo; [ "$fail" = 0 ] && echo "すべて通りました" || echo "失敗があります"
exit "$fail"
