# vendor

- `xlsx.full.min.js` — SheetJS (xlsx) 0.18.5。Excel（.xlsx）の単語インポート用（`app.js` の `XLSX.read`）。
  - 入手元: npm の `xlsx@0.18.5` の `dist/xlsx.full.min.js`（Apache-2.0。ライセンスは同梱の LICENSE を参照）
  - 0.20.3 以降は npm では配布されていません。使いたい場合は https://cdn.sheetjs.com/ から `xlsx-latest` を取得し、同名で置き換えてください。
- `ts-fsrs.umd.js` — ts-fsrs 5.4.1（FSRS の TypeScript 実装、MIT。ライセンスは `TS_FSRS_LICENSE`）。復習の計算用（`js/core/srs.js` が `FSRS` というグローバル名で使う）。
  - 入手元: npm の `ts-fsrs@5.4.1` の `dist/index.umd.js`（内容は変更していない）


## 既知の注意（v1.16.0）
xlsx.full.min.js（SheetJS 0.18.5）には既知の脆弱性（CVE-2023-30533: 細工したファイルで Object.prototype が書き換わる、CVE-2024-22363: 正規表現の負荷）が報告されている。修正版（0.20.2 以降）は npm では配布されておらず、SheetJS の配布元（cdn.sheetjs.com）から取る必要がある。当面の対策: Excel を選んだときだけ読み込む・ファイルの大きさに上限・読み込み前後で Object.prototype の変化を検知して中止（`js/ui/data.js`）。差し替えるときは、この版を置き換えて `bash tools/check.sh` を通す。
