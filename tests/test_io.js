// js/core/io.js のテスト（node）: 往復の一致、VocaAir 旧形式、危険な入力、版の変換、取り込み計画、表（CSV）の読み取り
const path = require('path');
const IO = require(path.join(__dirname, '..', 'js', 'core', 'io.js'));
const { sample } = require('./fixture.js');
const TW = require('./helper_table.js');   // テスト専用の表の作り手（アプリに書き出し機能は無い）
let pass = 0, fail = 0;
const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x !== undefined ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)) : '')); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const fx = sample();
const colloc = [
  { id: 1800000000001.5, deckId: fx.decks[0].id, kind: 'colloc', phrase: 'make a {{decision}}', trans: '決断する', example: 'We must make a decision.', head: 'decision', memo: '', srs: { due: 123, stability: 2.5 }, futureField: { a: [1, 2, { b: 'x' }] } },
  { id: 1800000000002.5, deckId: fx.decks[0].id, kind: 'colloc', phrase: 'take {{place}}', trans: '起こる', memo: 'メモ,カンマ"引用"\n改行' },
];
const journey = { destProgress: { [fx.decks[0].id]: { current: 3, next: 4 } } };
const items0 = fx.words.concat(colloc);
// 1. JSON 往復
const b1 = IO.buildBackup({ decks: fx.decks, items: items0, settings: fx.settings, journey, appVersion: '0.2.0' });
const text = JSON.stringify(b1, null, 2);
const p1 = IO.parseBackup(text);
ok(p1.ok && p1.format === 'corok' && p1.schemaVersion === 2, 'CoroK 形式を判定できる（現在の版 2）');
ok(p1.ok && p1.data.decks.length === 3, '単語帳 3 冊');
// 126 件の重複 ID は取り込み時に振り直される（件数は減らない）
ok(p1.data.items.length === items0.length && new Set(p1.data.items.map(x => String(x.id))).size === items0.length, '項目が全件残り、ID はすべて一意', p1.data.items.length);
ok(p1.warnings.some(w => w.includes('126')), '重複 ID 126 件の振り直しを知らせる', p1.warnings);
// 2 回目以降は完全に一致（往復で変わらない）
const b2 = IO.buildBackup({ decks: p1.data.decks, items: p1.data.items, settings: p1.data.settings, journey: p1.data.journey, appVersion: '0.2.0', exportedAt: b1.exportedAt });
const p2 = IO.parseBackup(JSON.stringify(b2));
ok(eq(p2.data, p1.data) && p2.warnings.length === 0, '書き出し→読み込み→書き出し→読み込みで中身が一致');
ok(eq(b2.decks, p1.data.decks) && eq(b2.items, p1.data.items) && eq(b2.settings, p1.data.settings) && eq(b2.journey, p1.data.journey), '書き出した JSON の decks/items/settings/journey が読み込んだ結果と一致');
const c1 = p1.data.items.find(x => x.phrase === 'make a {{decision}}');
ok(c1 && c1.srs.stability === 2.5 && c1.futureField.a[2].b === 'x' && c1.kind === 'colloc' && c1.example === 'We must make a decision.', '知らないフィールドと入れ子を保持し、コロケーションも往復できる');
ok(p1.data.items.find(x => x.phrase === 'take {{place}}').memo === 'メモ,カンマ"引用"\n改行', '記号・改行を含む文字列が壊れない');
ok(p1.data.journey.destProgress[fx.decks[0].id].current === 3, '旅の進み具合が往復する');
ok(p1.data.items.find(x => x.word === 'word0').kind === 'word', 'kind が無い旧データは word として書き出される');

// 2. VocaAir 旧形式
const legacy = { app: 'VocaAir', version: 1, appVersion: '1.11.0', exportedAt: '2026-11-20T00:00:00Z', decks: fx.decks, words: fx.words, settings: fx.settings };
const pl = IO.parseBackup(JSON.stringify(legacy));
ok(pl.ok && pl.format === 'vocaair', 'VocaAir の旧形式を判定できる');
ok(pl.data.items.length === 1929 && new Set(pl.data.items.map(x => String(x.id))).size === 1929, 'VocaAir の 1,929 語が全件、ID 一意で入る');
ok(pl.data.items.every(x => x.kind === 'word' && typeof x.ef === 'number' && x.state === 'new'), '学習の状態（ef・state など）をそのまま保つ');
ok(IO.parseBackup(JSON.stringify({ decks: fx.decks, words: fx.words })).format === 'vocaair', 'app 欄の無い旧形式も読める');

// 3. 危険・不正な入力
ok(!IO.parseBackup('これはJSONではない').ok, 'JSON でない文字列を断る');
ok(!IO.parseBackup('{"hello":1}').ok && !IO.parseBackup('[]').ok && !IO.parseBackup('null').ok, '別形式のファイルを断る');
const evil = IO.parseBackup('{"format":"corok-backup","schemaVersion":1,"decks":[{"id":1,"name":"a","__proto__":{"x":1},"constructor":"c"}],"items":[{"id":2,"deckId":1,"word":"w","trans":"t","__proto__":{"polluted":true},"nested":{"__proto__":{"p":1},"ok":1}},{"id":"3","deckId":1,"word":"x"},{"id":4,"deckId":"1"},{"id":5,"deckId":99,"word":"orphan"}]}');
ok(evil.ok && evil.data.items.length === 1 && evil.errors.length === 3, '数値でない id・存在しない単語帳の項目を除き、理由を残す', evil.errors.map(e => e.reason));
ok(({}).polluted === undefined && !('x' in evil.data.decks[0]) && !('constructor' in evil.data.decks[0] && typeof evil.data.decks[0].constructor === 'string') && evil.data.items[0].nested.ok === 1 && !('p' in evil.data.items[0].nested), '__proto__ / constructor を捨てる（汚染なし）');
ok(!IO.parseBackup(JSON.stringify({ format: 'corok-backup', schemaVersion: 99, decks: [], items: [] })).ok, '新しい schemaVersion のファイルを断る');
ok(!IO.parseBackup(JSON.stringify({ format: 'corok-backup', schemaVersion: 0, decks: [], items: [] })).ok && !IO.parseBackup(JSON.stringify({ format: 'corok-backup', schemaVersion: '1', decks: [], items: [] })).ok, '不正な schemaVersion を断る');
ok(!IO.parseBackup(JSON.stringify({ format: 'corok-backup', schemaVersion: 1, decks: {}, items: [] })).ok, '一覧でない decks を断る');
const long = IO.parseBackup(JSON.stringify({ format: 'corok-backup', schemaVersion: 1, decks: [{ id: 1, name: 'n' }], items: [{ id: 2, deckId: 1, word: 'x'.repeat(9000), trans: 't' }] }));
ok(long.data.items[0].word.length === 5000, '長すぎる文字列は 5000 文字で切る');

// 4. 版の変換
const restore = IO._setSchemaForTest(3, [
  d => Object.assign({}, d, { schemaVersion: 2, items: d.items.map(x => Object.assign({}, x, { step: 'v2' })) }),
  d => Object.assign({}, d, { schemaVersion: 3, items: d.items.map(x => Object.assign({}, x, { step2: 'v3' })) }),
]);
const old1 = IO.parseBackup(JSON.stringify({ format: 'corok-backup', schemaVersion: 1, decks: [{ id: 1, name: 'a' }], items: [{ id: 2, deckId: 1, word: 'w', trans: 't' }] }));
ok(old1.ok && old1.data.items[0].step === 'v2' && old1.data.items[0].step2 === 'v3' && old1.warnings.some(w => w.includes('変換')), '古い版は順に新しい版へ変換される（1→2→3）');
const old2 = IO.parseBackup(JSON.stringify({ format: 'corok-backup', schemaVersion: 2, decks: [{ id: 1, name: 'a' }], items: [{ id: 2, deckId: 1, word: 'w', trans: 't' }] }));
ok(old2.data.items[0].step === undefined && old2.data.items[0].step2 === 'v3', '途中の版からも変換できる（2→3）');
ok(IO.buildBackup({ decks: [], items: [] }).schemaVersion === 3, '書き出しは現在の版');
restore();
ok(IO.SCHEMA === 2, '差し替えを戻せる');

// 5. 取り込みの計画
const cur = { decks: fx.decks.map(d => ({ ...d, kind: 'mixed' })), items: p1.data.items };
const same = IO.planImport(cur, p1.data, 'add');
ok(same.summary.items.new === 0 && same.summary.items.duplicate === items0.length && same.summary.decks.merged === 3 && same.items.length === cur.items.length, '同じファイルをもう一度取り込んでも増えない（追加モード）', same.summary);
const empty = IO.planImport({ decks: [], items: [] }, p1.data, 'add');
ok(empty.summary.decks.new === 3 && empty.summary.items.new === items0.length && empty.items.length === items0.length && empty.journey.destProgress[fx.decks[0].id].next === 4, '空の端末には全件が新規で入り、旅の進み具合も入る');
// 中身が違う項目で ID が衝突 → 振り直し
const clash = { decks: [{ id: fx.decks[0].id, name: fx.decks[0].name, createdAt: 1, kind: 'mixed' }], items: [{ id: cur.items[0].id, deckId: fx.decks[0].id, kind: 'word', word: 'brand-new', trans: '新しい', memo: '' }], settings: null, journey: { destProgress: {} } };
const pc = IO.planImport(cur, clash, 'add');
ok(pc.summary.items.reid === 1 && pc.summary.items.new === 1 && pc.items.length === cur.items.length + 1 && new Set(pc.items.map(x => String(x.id))).size === pc.items.length, 'ID が衝突し中身が違う項目は ID を振り直して足す', pc.summary);
ok(eq(pc.items.slice(0, cur.items.length), cur.items), '追加モードは既存の項目に一切触れない');
// 単語帳の id が同じで名前が違う → 単語帳の id を振り直し、項目は新しい単語帳へ
const dclash = { decks: [{ id: fx.decks[0].id, name: '別の名前', createdAt: 1, kind: 'mixed' }], items: [{ id: 5551.5, deckId: fx.decks[0].id, kind: 'word', word: 'zzz', trans: 'ず', memo: '' }], settings: null, journey: { destProgress: { [fx.decks[0].id]: { current: 9, next: 10 } } } };
const pd = IO.planImport(cur, dclash, 'add');
const nd = pd.decks.find(d => d.name === '別の名前');
ok(pd.summary.decks.reid === 1 && nd && nd.id !== fx.decks[0].id && pd.items[pd.items.length - 1].deckId === nd.id && pd.journey.destProgress[nd.id].current === 9, '単語帳の id 衝突は振り直し、項目と旅の進み具合も新しい id に付け替える');
// ファイル内の重複
const dupIn = IO.planImport({ decks: [], items: [] }, { decks: [{ id: 1, name: 'a' }], items: [{ id: 1, deckId: 1, kind: 'word', word: 'Apple ', trans: 'りんご' }, { id: 2, deckId: 1, kind: 'word', word: 'apple', trans: 'リンゴ'.replace('リンゴ', 'りんご') }], settings: null, journey: {} }, 'add');
ok(dupIn.summary.items.new === 1 && dupIn.summary.items.duplicate === 1, '表記ゆれ（大文字小文字・空白）だけの違いは重複とみなす');
const rep = IO.planImport(cur, p1.data, 'replace');
ok(rep.items.length === items0.length && rep.summary.removed.items === cur.items.length && rep.settings && typeof rep.settings === 'object', '置き換えモードはファイルの中身そのもの');
ok(eq(IO.planImport(cur, p1.data, 'add').items, IO.planImport(cur, p1.data, 'add').items), '計画は決まった結果になる（乱数なし）');

// 6. 表（CSV）
const tw = TW.toTable(items0, 'word'), tc = TW.toTable(items0, 'colloc');
ok(eq(tw[0], ['No', '単語', '意味', 'メモ']) && tw.length === 1930, '単語の表（見出し + 1,929 行）');
ok(eq(tc[0], ['No', 'フレーズ', '意味', '例文', '見出し語', 'メモ']) && tc.length === 3, 'コロケーションの表（見出し + 2 行）');
const csv = TW.toCsv(tc);
ok(csv.startsWith('\uFEFF') && csv.includes('\r\n'), 'CSV は BOM つき・CRLF');
const back = IO.parseTable(IO.parseCsv(csv));
ok(back.kind === 'colloc' && back.skippedHeader && back.rows.length === 2 && back.rows.every(r => r.ok), 'コロケーションの CSV を書き出して読み戻せる');
ok(back.rows[1].item.memo === 'メモ,カンマ"引用"\n改行' && back.rows[0].item.example === 'We must make a decision.' && back.rows[0].item.head === 'decision', 'カンマ・引用符・改行・例文・見出し語が往復で一致');
const w2 = IO.parseTable(IO.parseCsv(TW.toCsv([['No', '単語', '意味', 'メモ'], ['1', '007', '＝ゼロゼロセブン', ''], ['2', '1/2', '二分の一', ' 前後の空白 '], ['3', 'ｱｲｳ', '全角', '']])));
ok(w2.kind === 'word' && w2.rows[0].item.word === '007' && w2.rows[1].item.word === '1/2' && w2.rows[2].item.word === 'ｱｲｳ', '先頭ゼロ・分数・半角カナを変えない（文字列のまま）');
// 単語＋コロケーションを1行で書く表（v1.17.0）
const pr = IO.parseTable([['No', '単語', '意味', 'フレーズ', 'フレーズの意味'], ['1', 'feed', '食べ物を与える', 'I [am fed up] with you', '私はあなたに[うんざりしている]。'], ['2', 'eat', '食べる', '', ''], ['3', 'x', 'y', 'no bracket', 'z']]);
ok(pr.kind === 'pair' && pr.skippedHeader && pr.rows.length === 3, '単語＋フレーズの表を読む（見出しあり）');
ok(pr.rows[0].ok && pr.rows[0].item.phrase === 'I {{am fed up}} with you' && pr.rows[0].item.ptrans === '私はあなたに[うんざりしている]。' && pr.rows[0].item.word === 'feed', '[ ] は {{ }} に直して持ち、訳の [ ] はそのまま');
ok(pr.rows[1].ok && !pr.rows[1].item.phrase, 'フレーズが空の行は、単語だけとして読む');
ok(!pr.rows[2].ok && pr.rows[2].reason.includes('[ ]'), 'フレーズに [ ] が無い行は理由つきで断る');
const pn = IO.parseTable([['feed', '食べ物を与える', 'I [am fed up] with you', '私は[うんざり]している']]);
ok(pn.kind === 'pair' && pn.rows[0].ok && pn.rows[0].item.word === 'feed', 'A列のNoが無い表も読む');
ok(IO.parseTable([['1', 'believe', 'を信じる', 'メモ']]).kind === 'word', '[ ] の無い従来の単語の表は、これまでどおり単語として読む');
const bad = IO.parseTable([['No', 'フレーズ', '意味'], ['1', '{{}} の無いフレーズ', 'x'], ['2', 'a {{b}} c', '']]);
ok(bad.rows.length === 2 && !bad.rows[0].ok && !bad.rows[1].ok && bad.rows[0].reason.includes('{{ }}'), 'コロケーションの不備を行ごとに理由つきで知らせる');
ok(IO.parseTable([['1', 'make a {{decision}}', '決断する'], ['2', 'take {{place}}', '起こる']]).kind === 'colloc', '見出し行が無くても {{ }} が多ければコロケーションと判定');
ok(IO.parseCsv('a,b\r\n"x\r\ny",z\r\n').length === 2 && IO.parseCsv('a,b').length === 1 && IO.parseCsv('').length === 0, 'CSV 解析: 引用内の改行・末尾の改行・空');

// 6. 用語（版 2 で追加）
const terms = [
  { id: 1800000000101.5, deckId: fx.decks[0].id, kind: 'term', term: 'DNA|デオキシリボ核酸', trans: '遺伝情報を担う二重らせん状の核酸', memo: '' },
  { id: 1800000000102.5, deckId: fx.decks[0].id, kind: 'term', term: 'TCP/IP', trans: 'インターネットの基本的な通信規約', memo: 'メモ,カンマ' },
];
const bt = IO.buildBackup({ decks: fx.decks, items: terms, settings: {}, journey: {} });
const pt = IO.parseBackup(JSON.stringify(bt));
ok(pt.ok && pt.data.items.length === 2 && pt.data.items.every(x => x.kind === 'term' && typeof x.term === 'string' && !('word' in x)), '用語が JSON で往復できる（term を保持・word を足さない）');
const ps = IO.cleanItem({ id: 5, deckId: 6, kind: 'term', term: 'x', trans: 'y' }, false);
ok(ps.kind === 'term' && ps.term === 'x' && !('word' in ps), '同期用の整形（fill なし）でも用語のまま');
const v1 = IO.parseBackup(JSON.stringify({ format: 'corok-backup', schemaVersion: 1, decks: [{ id: 1, name: 'a' }], items: [{ id: 2, deckId: 1, word: 'w', trans: 't' }, { id: 3, deckId: 1, kind: 'colloc', phrase: 'make a {{decision}}', trans: 't' }] }));
ok(v1.ok && v1.data.items.length === 2 && v1.warnings.some(w => w.includes('変換')), '版 1 のファイルも読める（版 2 へ変換）');
ok(!IO.parseBackup(JSON.stringify({ format: 'corok-backup', schemaVersion: 3, decks: [], items: [] })).ok, '版 3 のファイルは（この版では）断る');
const tt = TW.toTable(terms, 'term');
ok(tt[0].join() === 'No,用語,説明,メモ' && tt.length === 3 && tt[1][1] === 'DNA|デオキシリボ核酸', '用語の表（見出し + 2 行）');
const tb = IO.parseTable(IO.parseCsv(TW.toCsv(tt)));
ok(tb.kind === 'term' && tb.skippedHeader && tb.rows.length === 2 && tb.rows.every(r => r.ok) && tb.rows[1].item.term === 'TCP/IP' && tb.rows[1].item.memo === 'メモ,カンマ', '用語の CSV を書き出して読み戻せる（/ を含む用語もそのまま）');
const tbad = IO.parseTable([['No', '用語', '説明'], ['1', '説明の無い用語', ''], ['2', '', '用語の無い説明']]);
ok(tbad.kind === 'term' && tbad.rows.length === 2 && tbad.rows.every(r => !r.ok && r.reason.includes('用語')), '用語の不備を行ごとに理由つきで知らせる');
ok(IO.parseTable([['No', '用語', '定義'], ['1', 'a', 'b']]).kind === 'term', '見出しが「用語／定義」でも用語の表と判定');
const plan = IO.planImport({ decks: fx.decks.map(d => ({ ...d })), items: [] }, { decks: [fx.decks[0]], items: terms.concat([{ ...terms[0], id: 9 }]), settings: null, journey: {} }, 'add');
ok(plan.summary.items.new === 2 && plan.summary.items.duplicate === 1, '同じ中身の用語は重複として取り込まない', plan.summary.items);
// 7. 設定（v1.16.0: 選べるものを無くした。古い値は読み捨てる）
const cs = IO.cleanSettings({ dim: 0.9, soundOn: true, wrongHold: false, sessionSize: 99, newCardsPerDay: 99, reviewMax: 9, retention: 0.8, leechLimit: 3, other: 1 });
ok(cs && !['dim', 'soundOn', 'wrongHold', 'sessionSize', 'newCardsPerDay', 'reviewMax', 'retention', 'leechLimit'].some(k => k in cs), '古い設定値（学習量・暗さ・音・次へ進む方法）は読み捨てる', cs);
ok('exportTable' in IO && 'toCsv' in IO, '表で書き出す部品がある（v2.0.0）');

// 9. 区切り・文字コードの自動判別と、書き出し→取り込みの往復（v2.0.0）
ok(IO.detectDelimiter('a\tb\tc\n1\t2\t3') === '\t', 'タブ区切りを判別する');
ok(IO.detectDelimiter('a;b;c\n1;2;3') === ';', 'セミコロン区切りを判別する');
ok(IO.detectDelimiter('a,b\n"x,y",z') === ',', '引用符の中のカンマは数えない');
ok(IO.detectDelimiter('hello') === ',', '区切りが無ければカンマ');
ok(IO.decodeText(Buffer.from([0x92, 0x50, 0x8c, 0xea, 0x2c, 0x82, 0xa2])).encoding === 'Shift_JIS', 'Shift_JIS の CSV を判別して読む');
ok(IO.decodeText(Buffer.from('単語,意味', 'utf8')).text === '単語,意味', 'UTF-8 はそのまま読む');
ok(IO.decodeText(Buffer.from('\uFEFF単語', 'utf8')).text === '単語', 'BOM は取り除く');
{
  const items = [{ kind: 'colloc', phrase: 'take {{care}} of', trans: '世話をする', example: 'Take care of him.', head: 'care' }, { kind: 'word', word: '=evil', trans: '悪', memo: 'm' }, { kind: 'term', term: '源頼朝', trans: '鎌倉幕府を開いた' }];
  const back = k => IO.parseTable(IO.parseCsv(IO.toCsv(IO.exportTable(items, k), { bom: true })));
  const c = back('colloc'); ok(c.kind === 'colloc' && c.rows[0].ok && c.rows[0].item.phrase === 'take {{care}} of' && c.rows[0].item.head === 'care', 'コロケーションを書き出して、そのまま取り込める');
  const w = back('word'); ok(w.kind === 'word' && w.rows[0].item.word === '=evil', '数式に見える語（=evil）は、書き出しで守られ、取り込みで元に戻る');
  ok(IO.toCsv(IO.exportTable(items, 'word')).indexOf("'=evil") >= 0, '先頭が = の文字には、表計算ソフトで数式にならない印が付く');
  const t = back('term'); ok(t.kind === 'term' && t.rows[0].ok, '用語を書き出して、そのまま取り込める');
  ok(IO.parseCsv(IO.toCsv([['a\tb', 'c']], { delim: '\t' }), '\t')[0][0] === 'a\tb', 'タブ区切りでも、値の中のタブは守られる');
  ok(IO.parseTable([['源頼朝', '鎌倉幕府']], { kind: 'term' }).kind === 'term', '種類を手で決められる');
  const sw = IO.parseTable([['りんご', 'apple']], { kind: 'word', swap: true }); ok(sw.rows[0].item.word === 'apple', '見出しと意味の列を入れ替えられる');
}
// 8. 表の種類の自動判別（v1.18.0）: 見出しの言葉と列の中身から決める。列の順序・No 列の有無は問わない
const T = rows => IO.parseTable(rows);
const items = rows => IO.buildImportItems(T(rows).rows, []);
{
  // 修正版コロケーション（No, コロケーション, 意味, 例文, 元の単語）→ コロケーション
  const c = T([['No', 'コロケーション', '意味', '例文', '元の単語'], ['1', '{{create}} new ways of living', '新しい生き方を生み出す', 'Technological change will create new ways of living.', 'create'], ['2', 'be {{concerned}} about', '…を心配している', 'We are concerned.', 'concerned']]);
  ok(c.kind === 'colloc' && c.auto === 'header' && c.skippedHeader && c.rows.every(r => r.ok) && c.rows[0].item.head === 'create' && c.rows[0].item.example.startsWith('Technological'), '見出し「コロケーション」の表はコロケーションと判別（例文・元の単語も読む）', c.kind);
  // 分割済み単語リスト（日本語, 英語。No 列なし・日本語が先）→ 単語の一義一答
  const w = T([['日本語', '英語'], ['を創り出す', 'create'], ['を引き起こす', 'create'], ['増加する（⇔   decrease ⇒ 223）', 'increase']]);
  ok(w.kind === 'word' && w.auto === 'header' && w.rows.length === 3 && w.rows[0].item.word === 'create' && w.rows[0].item.trans === 'を創り出す', '「日本語, 英語」の表は、英語を単語・日本語を意味として読む', w.rows[0].item);
  ok(w.rows[2].item.trans === '増加する（⇔ decrease ⇒ 223）', '連続する空白は1つにする（PDF 由来の「⇔   decrease」）', w.rows[2].item.trans);
  const wi = IO.buildImportItems(w.rows, []);
  ok(wi.counts.word === 3 && wi.counts.duplicate === 0, '同じ単語の別の意味は、重複ではなく別の項目（一義一答）', wi.counts);
  const again = IO.buildImportItems(w.rows, wi.items);
  ok(again.counts.word === 0 && again.counts.duplicate === 3, 'もう一度取り込んでも増えない', again.counts);
  // 見出しなしでも、中身（英字の列がどちらか）から読む
  ok(eq(T([['を創り出す', 'create'], ['を所有している', 'own']]).rows[0].item, { kind: 'word', word: 'create', trans: 'を創り出す', memo: '' }), '見出しなし・日本語が先でも、英字の列を単語にする');
  ok(eq(T([['create', 'を創り出す'], ['own', 'を所有している']]).rows[0].item, { kind: 'word', word: 'create', trans: 'を創り出す', memo: '' }), '見出しなし・英語が先は、そのまま');
  // 6列（No, コロケーション, 意味, 例文, 元の単語, 単語の意味）→ コロケーションと単語の両方
  const six = [['No', 'コロケーション', '意味', '例文', '元の単語', '単語の意味'],
    ['1', '{{create}} new ways', '新しい生き方を生み出す', 'It will create new ways.', 'create', 'を創り出す'],
    ['2', '{{create}} a problem', '問題を起こす', 'It may create a problem.', 'create', 'を創り出す'],
    ['3', '{{false}} information', '誤った情報', 'False information.', 'FALSE', '間違った']];
  const p6 = T(six), i6 = IO.buildImportItems(p6.rows, []);
  ok(p6.kind === 'pair' && p6.auto === 'header' && p6.rows.every(r => r.ok), '6列の表はコロケーション＋単語と判別', p6.kind);
  ok(i6.counts.colloc === 3 && i6.counts.word === 2 && i6.counts.duplicate === 1, '同じ見出し語・意味の単語は1つにまとめる', i6.counts);
  ok(i6.items.some(x => x.kind === 'word' && x.word === 'false' && x.trans === '間違った'), 'Excel が変えた FALSE は false に戻す', i6.items.filter(x => x.kind === 'word'));
  const c1 = i6.items.find(x => x.kind === 'colloc');
  ok(c1.head === 'create' && c1.trans === '新しい生き方を生み出す' && c1.example === 'It will create new ways.', 'コロケーションの見出し語・例文を持つ', c1);
  const p6n = T(six.slice(1));
  ok(p6n.kind === 'pair' && p6n.auto === 'content' && IO.buildImportItems(p6n.rows, []).counts.word === 2, '見出しなしの6列も、中身から判別する', p6n.kind);
  // 世界史・古文など
  const h = T([['No', '用語', '説明'], ['1', 'ポツダム宣言', '1945年、日本に無条件降伏を求めた共同宣言']]);
  ok(h.kind === 'term' && h.rows[0].ok, '世界史の用語（用語・説明）は用語として読む');
  const k = T([['古語', '現代語訳'], ['いと', 'とても'], ['あはれなり', 'しみじみとした趣がある']]);
  ok(k.kind === 'word' && k.rows[0].item.word === 'いと' && k.rows[0].item.trans === 'とても', '古文の「古語・現代語訳」は単語の一義一答として読む');
  ok(T([['人名', '内容'], ['織田信長', '桶狭間の戦いで今川義元を破った']]).kind === 'term', '「人名・内容」も用語として読む');
  // 列の順序・No 列
  ok(eq(T([['意味', '単語', 'No'], ['を信じる', 'believe', '1']]).rows[0].item, { kind: 'word', word: 'believe', trans: 'を信じる', memo: '' }), '見出しの言葉で列を決める（順序が違っても読める）');
  // 旧い形は、これまでどおり
  ok(T([['No', '単語', '意味', 'メモ'], ['1', 'believe', 'を信じる', '']]).kind === 'word', '旧い単語の表（No・単語・意味・メモ）はそのまま単語');
  const lp = IO.buildImportItems(T([['feed', '食べ物を与える', 'I [am fed up] with you', '私は[うんざり]している']]).rows, []);
  ok(lp.counts.word === 1 && lp.counts.colloc === 1, '旧い1行形式（単語・意味・フレーズ・訳）は単語とコロケーションの両方');
  ok(T([]).rows.length === 0 && T([[], ['', '']]).rows.length === 0, '空の表でも落ちない');
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
