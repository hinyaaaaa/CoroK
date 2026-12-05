// js/core/colloc.js のテスト（node）: {{ }} の解析、別解、3種類の問題、判定、誤答の作り方
const path = require('path');
const C = require(path.join(__dirname, '..', 'js', 'core', 'colloc.js'));
let pass = 0, fail = 0;
const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x !== undefined ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)) : '')); };
const seq = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; });
const mk = (id, phrase, extra) => Object.assign({ id, deckId: 1, kind: 'colloc', phrase, trans: '意味' + id, memo: '' }, extra || {});

// 1. 解析
let p = C.parse('{{make}} a decision');
ok(p.ok && p.full === 'make a decision' && p.blanks.length === 1 && p.blanks[0].alts[0] === 'make', '基本の解析', p.full);
p = C.parse('{{make/take}} a {{decision}}');
ok(p.blanks.length === 2 && p.blanks[0].alts.join('|') === 'make|take' && p.full === 'make a decision', '別解と複数の空欄');
ok(!C.parse('make a decision').ok && !C.parse('').ok && !C.parse(null).ok && !C.parse('{{}} x').ok, '空欄が無い・空・null は不正');
ok(C.parse('a {{b}} {{}} c').blanks.length === 1, '中身が空の {{ }} は無視');
ok(C.fulls(C.parse('{{make/take}} a {{decision/choice}}')).length === 4, '別解の組み合わせ 2×2=4');
ok(C.fulls(C.parse('{{a/b/c/d}} {{e/f/g/h}} {{i/j/k/l}}')).length === 16, '組み合わせは最大16件');
ok(C.isValid(mk(1, '{{make}} a decision')) && !C.isValid(mk(1, 'no blank')) && !C.isValid({ kind: 'word', word: 'x' }), 'isValid');

// 2. 判定
ok(C.judgeBlank('  MAKE ', ['make']) && C.judgeBlank('ｍａｋｅ', ['make']) && C.judgeBlank('Take', ['make', 'take']), '空白・全角・大小文字・別解を許す');
ok(!C.judgeBlank('', ['make']) && !C.judgeBlank('makes', ['make']), '空や別の語は誤り');
ok(C.judgeBlank('go  on', ['go on']), '内部の連続空白は1つに');
ok(C.judgeFull('Make A Decision', C.parse('{{make}} a decision')) && C.judgeFull('take a decision', C.parse('{{make/take}} a decision')), '完成形の判定（別解つき）');

// 3. recall
let it = mk(1, '{{make}} a decision', { head: 'decision', example: 'She had to make a decision quickly.' });
let q = C.build(it, 'recall', { pool: [it], format: 'input' });
ok(q.key === 'recall' && q.format === 'input' && q.head === 'decision' && q.answers[0][0] === 'make' && q.segs.some(s => s.blank), 'recall: 見出し語・意味・空欄つきの形');
ok(C.judge(q, ['make']) && C.judge(q, 'MAKE') && !C.judge(q, ['do']), 'recall: 判定');

// 4. cloze（例文から）
q = C.build(it, 'cloze', { pool: [it], format: 'input' });
ok(q.cloze === true && q.segs.map(s => s.blank ? '＿' : s.text).join('') === 'She had to ＿ a decision quickly.', 'cloze: 例文の該当部分だけが空欄', q.segs);
// 別解で書かれた例文
const it2 = mk(2, '{{make/take}} a decision', { example: 'We take a decision today.' });
q = C.build(it2, 'cloze', { pool: [], format: 'input' });
ok(q.cloze && q.segs.map(s => s.blank ? '＿' : s.text).join('') === 'We ＿ a decision today.', 'cloze: 別解の形で書かれた例文にも合う');
// 例文が無い・合わない → 完成形の空欄で代用
q = C.build(mk(3, '{{make}} a decision'), 'cloze', { pool: [], format: 'input' });
ok(q.cloze === false && q.segs.some(s => s.blank), 'cloze: 例文が無いときはフレーズで代用');
q = C.build(mk(3, '{{make}} a decision', { example: 'Decisions are hard.' }), 'cloze', { pool: [], format: 'input' });
ok(q.cloze === false, 'cloze: 例文に完成形が無ければ代用');
// 活用形（made）は見つからない → 代用（答えを例文で漏らさない）
q = C.build(mk(3, '{{make}} a decision', { example: 'He made a decision.' }), 'cloze', { pool: [], format: 'input' });
ok(q.cloze === false, 'cloze: 活用した例文は使わない');
// 隠す語句だけが単語として見つかる場合
q = C.build(mk(4, '{{take}} part in', { example: 'I will take it.' }), 'cloze', { pool: [], format: 'input' });
ok(q.cloze === true && q.segs.find(s => s.blank).text === 'take', 'cloze: 語句だけが例文にあれば、そこを空欄に');
// 単語の一部には反応しない
q = C.build(mk(4, '{{take}} part in', { example: 'Mistakes happen.' }), 'cloze', { pool: [], format: 'input' });
ok(q.cloze === false, 'cloze: 単語の一部（mistakes の take）には反応しない');
// 正規表現の特殊文字
q = C.build(mk(5, '{{look}} up (a word)', { example: 'Please look up (a word) now.' }), 'cloze', { pool: [], format: 'input' });
ok(q.cloze === true, 'cloze: 記号を含む完成形でも落ちない');

// 5. pick と選択肢
const pool = [
  mk(10, '{{make}} a decision', { head: 'decision' }), mk(11, '{{reach}} a decision', { head: 'decision' }), mk(12, '{{take}} a decision', { head: 'decision' }),
  mk(13, '{{pay}} attention', { head: 'attention' }), mk(14, '{{draw}} a conclusion', { head: 'conclusion' }), mk(15, '{{make}} a decision', { head: 'decision' }),
];
q = C.build(pool[0], 'pick', { pool, format: 'choice', rng: seq() });
ok(q.format === 'choice' && q.choices.length === 4 && q.choices.includes('make a decision') && new Set(q.choices.map(C.norm)).size === 4, 'pick: 4択・正解を含む・重複なし', q.choices);
ok(q.choices.filter(c => /decision/.test(c)).length >= 3, 'pick: 同じ見出し語の別項目を優先');
ok(C.judge(q, 'make a decision') && !C.judge(q, 'reach a decision'), 'pick: 判定');
// 同じ内容の別項目（15）は誤答に入らない
ok(q.choices.filter(c => C.norm(c) === 'make a decision').length === 1, 'pick: 同じ中身の項目を誤答にしない');
// 選択肢が足りなければ入力式
q = C.build(pool[0], 'pick', { pool: pool.slice(0, 2), format: 'choice' });
ok(q.format === 'input', 'pick: 誤答が3つ未満なら入力式');
// recall の選択肢
q = C.build(pool[0], 'recall', { pool, format: 'choice', rng: seq() });
ok(q.format === 'choice' && q.choices.length === 4 && q.choices.includes('make') && q.choices.filter(c => c === 'make').length === 1, 'recall: 選択肢（隠す語句）');
// 複数の空欄は選択式にしない
q = C.build(mk(20, '{{make}} a {{decision}}'), 'recall', { pool, format: 'choice' });
ok(q.format === 'input' && q.answers.length === 2, '複数の空欄は入力式');
ok(C.judge(q, ['make', 'decision']) && !C.judge(q, ['make', 'x']) && !C.judge(q, ['make']), '複数の空欄: すべて合って正解');
// 保留の項目は誤答に使わない
const held = pool.map(x => Object.assign({}, x, { held: x.id !== 10 }));
q = C.build(held[0], 'pick', { pool: held, format: 'choice' });
ok(q.format === 'input', '保留の項目は誤答に使わない');
// 不正な項目
ok(C.build(mk(30, 'no blank'), 'recall', {}) === null, '空欄の無い項目は問題にならない');
// [ ] でも隠す部分を書ける（v1.17.0）
{ const p = C.parse('I [am fed up] with you');
  ok(p.ok && p.full === 'I am fed up with you' && p.blanks[0].alts[0] === 'am fed up', '[ ] で囲んだ部分を隠す語句として読む');
  ok(C.normalizePhrase('I [am fed up] with you') === 'I {{am fed up}} with you' && C.normalizePhrase('{{make}} a [x]') === '{{make}} a [x]', '[ ] は {{ }} に直す（{{ }} があるフレーズには触れない）');
  ok(!C.parse('no [ ] here').ok, '中身の無い [ ] は空欄にならない'); }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
