/* テスト専用: 表（CSV）を作る。アプリには「表で書き出す」機能は無い（v1.16.0 で廃止）が、
   取り込み（io.parseCsv / io.parseTable）の往復を確かめるために、表を作る側をテストの中に持つ。 */
const str = v => (v == null ? '' : String(v));
const kindOf = it => (it.kind === 'colloc' || it.kind === 'term' ? it.kind : 'word');
const HEAD = { word: ['No', '単語', '意味', 'メモ'], colloc: ['No', 'フレーズ', '意味', '例文', '見出し語', 'メモ'], term: ['No', '用語', '説明', 'メモ'] };
function toTable(items, kind) {
  const rows = [HEAD[kind].slice()];
  items.filter(it => kindOf(it) === kind).forEach((it, i) => {
    rows.push(kind === 'colloc' ? [String(i + 1), str(it.phrase), str(it.trans), str(it.example), str(it.head), str(it.memo)]
      : kind === 'term' ? [String(i + 1), str(it.term), str(it.trans), str(it.memo)]
      : [String(i + 1), str(it.word), str(it.trans), str(it.memo)]);
  });
  return rows;
}
const csvCell = v => { const s = str(v); return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const toCsv = rows => '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
module.exports = { toTable, toCsv };
