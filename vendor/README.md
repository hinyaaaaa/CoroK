# vendor

- `xlsx.full.min.js` — SheetJS (xlsx) 0.18.5。Excel（.xlsx）の単語インポート用（`app.js` の `XLSX.read`）。
  - 入手元: npm の `xlsx@0.18.5` の `dist/xlsx.full.min.js`（Apache-2.0。ライセンスは同梱の LICENSE を参照）
  - 0.20.3 以降は npm では配布されていません。使いたい場合は https://cdn.sheetjs.com/ から `xlsx-latest` を取得し、同名で置き換えてください。
- `ts-fsrs.umd.js` — ts-fsrs 5.4.1（FSRS の TypeScript 実装、MIT。ライセンスは `TS_FSRS_LICENSE`）。復習の計算用（`js/core/srs.js` が `FSRS` というグローバル名で使う）。
  - 入手元: npm の `ts-fsrs@5.4.1` の `dist/index.umd.js`（内容は変更していない）
