// js/core/learn.js / term.js のテスト（node）: 段階・答え方と向きの自動判断、回答時間による採点、紛らわしい誤答、用語の出題と判定、種類の切り替え
const path = require('path');
globalThis.FSRS = require(path.join(__dirname, '..', 'vendor', 'ts-fsrs.umd.js'));
const root = path.join(__dirname, '..', 'js', 'core');
const Colloc = require(path.join(root, 'colloc.js')), SRS = require(path.join(root, 'srs.js')), L = require(path.join(root, 'learn.js')), T = require(path.join(root, 'term.js')), B = require(path.join(root, 'budget.js'));
let pass = 0, fail = 0;
const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x !== undefined ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)) : '')); };
const DAY = 86400000, NOW = Date.parse('2026-12-01T12:00:00+09:00');
const seq = (() => { let s = 11; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; });
const st = (o) => Object.assign({ due: NOW, stability: 1, difficulty: 5, elapsed_days: 0, scheduled_days: 1, reps: 2, lapses: 0, learning_steps: 0, state: 2, last_review: NOW - DAY }, o || {});
const word = { id: 1, deckId: 1, kind: 'word', word: 'abandon', trans: '捨てる' };
const colloc = { id: 2, deckId: 1, kind: 'colloc', phrase: '{{make}} a decision', trans: '決断する' };
const term = { id: 3, deckId: 1, kind: 'term', term: 'DNA|デオキシリボ核酸', trans: '遺伝情報を担う二重らせん状の核酸' };

// 1. 段階
ok(L.stage(word, 'main', null) === 'new' && L.stage(word, 'main', st({ state: 0 })) === 'new', '記録が無い・state 0 は new');
ok(L.stage(word, 'main', st({ stability: 1.5 })) === 'learn', '安定性が低い単語は「見分ける」段階');
ok(L.stage(word, 'main', st({ stability: 4 })) === 'produce' && L.stage(word, 'main', st({ stability: 3.9 })) === 'learn', '単語は安定性 4 日が境目');
ok(L.stage(word, 'main', st({ stability: 30, retry: 1 })) === 'learn', '直前に間違えた（retry）なら、安定性が高くても「見分ける」に戻る');
ok(L.stage(word, 'main', st({ stability: 30, state: 3 })) === 'learn', 'やり直し中（state 3）も「見分ける」');
ok(L.stage(colloc, 'pick', st({ stability: 6 })) === 'learn' && L.stage(colloc, 'pick', st({ stability: 10 })) === 'produce', 'コロケーションの「選ぶ」（フレーズ全体を打つ）は 10 日まで 4択');

// 2. 答え方・向き
ok(L.formatFor(word, 'main', null, 'auto') === 'choice' && L.formatFor(word, 'main', st({ stability: 9 }), 'auto') === 'input', '自動: 新規は 4択、定着してきたら入力');
ok(L.formatFor(word, 'main', st({ stability: 9 }), 'choice') === 'choice' && L.formatFor(word, 'main', null, 'input') === 'input', '固定（4択のみ／入力のみ）も選べる');
ok(L.formatFor(term, 'define', st({ stability: 99 }), 'input') === 'choice', '用語の「説明を選ぶ」は、固定の設定でも長い説明を打たせない');
ok(L.formatFor(term, 'recall', st({ stability: 9 }), 'auto') === 'input' && L.formatFor(term, 'recall', st({ stability: 5 }), 'auto') === 'choice', '用語の「用語を思い出す」は 6 日から入力');
ok(L.directionFor(word, 'main', null, 'auto') === 'w2m' && L.directionFor(word, 'main', st({ stability: 9 }), 'auto') === 'm2w', '自動: 単語→意味（見分ける）から 意味→単語（思い出す）へ');
ok(L.directionFor(word, 'main', null, 'auto', 'input') === 'm2w', '入力式のときは、段階が低くても 意味→単語（日本語を打たせない）');
ok(L.directionFor(word, 'main', null, 'm2w') === 'm2w' && L.directionFor(word, 'main', st({ stability: 9 }), 'w2m') === 'w2m', '向きの固定');

// 3. 採点
const g = (o) => L.autoGrade(Object.assign({ ms: 3000, format: 'choice', readLen: 20, answerLen: 6, stats: {}, prevStability: 10, isNew: false, hiddenMs: 0 }, o));
ok(g({ ms: 2000 }) === 4 && g({ ms: 5000 }) === 3 && g({ ms: 12000 }) === 2, '4択の標準: 2.5秒以内 Easy・10秒以内 Good・それ以上 Hard（従来と同じ）');
ok(g({ ms: 1200, isNew: true }) === 3 && g({ ms: 1200, prevStability: 1 }) === 3 && g({ ms: 1200, prevStability: 3 }) === 4, '4択の正解は、記憶が弱いうちは Good まで（当てずっぽうを高く評価しない）');
ok(g({ ms: 1500, format: 'input', answerLen: 6, isNew: true, prevStability: 0 }) === 4, '入力の正解は、新規でも速ければ Easy まで');
ok(g({ ms: 500, hiddenMs: 5000 }) === 3 && g({ ms: 90000, hiddenMs: 5000 }) === 3, '画面が裏に回っていた回答は、時間をあてにせず Good');
// 長い文章は読む時間が長い
const long = (ms) => g({ ms, readLen: 160 });
ok(g({ ms: 6000, readLen: 20 }) === 3 && long(6000) === 4 && long(30000) === 3 && long(60000) === 2, '長い説明（読む文字数が多い問題）は、基準の時間も長くなる');
// 個人の速さ
const slow = { 'speed:choice': { n: 40, ema: 2 } }, fast = { 'speed:choice': { n: 40, ema: 0.5 } };
ok(g({ ms: 4500, stats: slow }) === 4 && g({ ms: 4500, stats: {} }) === 3, 'ゆっくりな人は、同じ時間でも速い扱いになる');
ok(g({ ms: 2000, stats: fast }) === 3 && g({ ms: 2000, stats: {} }) === 4, '速い人は、基準が厳しくなる');
ok(L.speedFactor({ 'speed:choice': { n: 5, ema: 3 } }, 'choice') === 1 && L.speedFactor({ 'speed:choice': { n: 99, ema: 9 } }, 'choice') === 2.2 && L.speedFactor({ 'speed:choice': { n: 99, ema: 0.01 } }, 'choice') === 0.5, '回数が少ないうちは標準・係数は 0.5〜2.2 に収める');
let sp = null; for (let i = 0; i < 60; i++) { sp = L.nextSpeed({ 'speed:choice': sp }, 'choice', 10000, { readLen: 20 }); }
ok(sp.n === 60 && sp.ema > 1.8 && sp.ema < 2.1, '標準の2倍かかる人の係数は 2 に近づく', sp);

// 4. 紛らわしい誤答
const cands = ['おおきい', 'ちいさい', '長い', '短い', '山に登る', 'とても長い説明の文です。これは遠い', 'abc', 'x'];
const ps = L.pickSimilar('大きい', cands, 3, seq());
ok(ps.length === 3 && !ps.includes('大きい') && !ps.includes('abc') && !ps.includes('x') && new Set(ps).size === 3, '長さ・文字種が近いものを選ぶ（英字や極端に長い候補を避ける）', ps);
ok(L.pickSimilar('a', ['a', 'A', ' a '], 3).length === 0, '正解と同じものは出さない（大小・空白を無視）');
ok(L.pickSimilar('x', ['y'], 3).length === 1, '候補が足りないときは、あるだけ');

// 5. 用語
const mk = (id, t, tr) => ({ id, deckId: 1, kind: 'term', term: t, trans: tr });
const pool = [term, mk(4, 'RNA', 'リボースを含む一本鎖の核酸'), mk(5, 'ATP', 'エネルギーを受け渡す物質'), mk(6, 'ミトコンドリア', '呼吸でATPをつくる細胞小器官'), mk(7, 'ゴルジ体', 'タンパク質を加工して送り出す小器官')];
ok(T.parse('DNA|デオキシリボ核酸').alts.length === 2 && T.parse(' a | ').alts.length === 1 && !T.parse('').ok && T.parse('TCP/IP').alts[0] === 'TCP/IP', '用語の解析（| で別の言い方・/ は用語の一部）');
ok(T.isValid(term) && !T.isValid(mk(8, '', 'x')) && !T.isValid(mk(8, 'x', '  ')) && !T.isValid({ kind: 'word', word: 'a' }), '用語として成り立つ項目');
ok(T.judgeTerm(' ｄｎａ ', T.parse('DNA|デオキシリボ核酸')) && T.judgeTerm('デオキシ リボ核酸', T.parse('DNA|デオキシリボ核酸')) && !T.judgeTerm('RNA', T.parse('DNA')), '入力の判定: 全角半角・大小・空白を無視、別の言い方もどれでも正解');
let q = T.build(term, 'define', { pool, format: 'input', rng: seq() });
ok(q.format === 'choice' && q.mode === 'define' && q.text === 'DNA' && q.choices.length === 4 && q.choices.includes(term.trans) && T.judge(q, term.trans) && !T.judge(q, pool[1].trans), '説明を選ぶ: 用語を見て 4 つの説明から選ぶ（入力に設定されていても 4択）');
q = T.build(term, 'recall', { pool, format: 'choice', rng: seq() });
ok(q.format === 'choice' && q.mode === 'recall' && q.text === term.trans && q.choices.length === 4 && T.judge(q, 'DNA') && !T.judge(q, 'RNA'), '用語を思い出す（4択）: 説明を見て 4 つの用語から選ぶ');
q = T.build(term, 'recall', { pool, format: 'input', rng: seq() });
ok(q.format === 'input' && T.judge(q, 'dna') && T.judge(q, 'デオキシリボ核酸') && !T.judge(q, '') && !T.judge(q, 'RNA'), '用語を思い出す（入力）');
q = T.build(term, 'recall', { pool: pool.slice(0, 2), format: 'choice', rng: seq() });
ok(q.format === 'input', '誤答にできる用語が 3 つ未満なら、入力式にする');
q = T.build(term, 'define', { pool: [term], format: 'choice' });
ok(q && q.mode === 'recall' && q.format === 'input', '説明を選ぶは、誤答が作れないとき「用語を思い出す」に切り替わる');
const altPool = [mk(9, 'DNA', '別の説明1'), mk(10, 'デオキシリボ核酸', '別の説明2')].concat(pool.slice(1));
q = T.build(term, 'recall', { pool: altPool, format: 'choice', rng: seq() });
ok(q.choices.filter(c => T.judge(q, c)).length === 1, '正解の別の言い方と同じ文字列は、誤答に混ぜない（正解が2つに見えない）', q.choices);
ok(T.build(mk(11, '', 'x'), 'recall', {}) === null, '空の用語は問題にしない');

// 6. 種類の切り替えと予定
const items = [word, colloc, term, pool[1]].map((x, i) => Object.assign({}, x, { id: 100 + i }));
const plan = (extra) => B.plan(Object.assign({ items, deckId: 1, now: NOW, settings: { sessionSize: 20, newCardsPerDay: 20 }, today: {}, rng: () => 0.5 }, extra || {}));
const kinds = p => [...new Set(p.cards.map(c => SRS.kindOf(items.find(i => i.id === c.itemId))))].sort().join();
ok(kinds(plan()) === 'colloc,term,word', 'すべて: 3 種類が混ざる', kinds(plan()));
ok(kinds(plan({ kind: 'word' })) === 'word' && kinds(plan({ kind: 'colloc' })) === 'colloc' && kinds(plan({ kind: 'term' })) === 'term', '種類を選ぶと、その種類だけ出る');
ok(plan({ kind: 'term' }).cards.length === 2 && plan({ kind: 'word' }).cards.length === 1, '用語 2 項目（各 1 種類ずつ）・単語 1 項目', [plan({ kind: 'term' }).cards.length, plan({ kind: 'word' }).cards.length]);
ok(plan({ kind: 'term' }).cards.every(c => c.key === 'define'), '新しい用語は「説明を選ぶ」（見分ける）から');
ok(plan({ kind: 'nonsense' }).cards.length === plan({ kind: 'all' }).cards.length, '知らない種類の指定は「すべて」と同じ');
const strongTerm = Object.assign({}, term, { id: 200, srs: { define: st({ due: NOW - DAY, stability: 20, last_review: NOW - 20 * DAY }) } });
const strongWord = Object.assign({}, word, { id: 201, srs: { main: st({ due: NOW - DAY, stability: 20, last_review: NOW - 20 * DAY }) } });
const pp = B.plan({ items: [strongTerm, strongWord], deckId: 1, now: NOW, settings: {}, today: {}, formatPref: 'auto', stats: {}, rng: () => 0.5 });
ok(pp.cards.length === 2 && pp.cards.find(c => c.itemId === 200).fmt === 'choice' && pp.cards.find(c => c.itemId === 201).fmt === 'input', '予定の答え方: 定着した単語は入力・用語の「説明を選ぶ」は 4択', pp.cards.map(c => c.fmt));
ok(pp.estSeconds === 15 + 30, '想定時間は、問題ごとの答え方（4択 15 秒・入力 30 秒）で数える', pp.estSeconds);
// 誤答からの復帰: 間違えた問題は先頭に出て、答え方は 4択に戻る
const failed = SRS.grade(JSON.parse(JSON.stringify(strongWord)), 'main', 1, { now: NOW, retention: 0.9, fuzz: false });
ok(failed.stored.retry === 1 && L.formatFor(strongWord, 'main', failed.stored, 'auto') === 'choice', '間違えたあとは、定着していた単語でも 4択（見分ける）から出し直す');
// 用語の学習記録は 2 つの鍵に別々に保存
const tw = JSON.parse(JSON.stringify(term)); SRS.grade(tw, 'define', 3, { now: NOW, fuzz: false });
ok(tw.srs.define && !tw.srs.recall && SRS.keysOf(tw).join() === 'define,recall' && !SRS.isNew(tw, 'define', NOW) && SRS.isNew(tw, 'recall', NOW), '用語は define / recall を別々に記録する');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
