// js/core/load.js（学習量の自動調整）・budget.js の 1日の上限・js/ui/speech.js の純粋な部分のテスト（node）
const path = require('path');
globalThis.FSRS = require(path.join(__dirname, '..', 'vendor', 'ts-fsrs.umd.js'));
const root = path.join(__dirname, '..', 'js');
const Colloc = require(path.join(root, 'core', 'colloc.js')), Learn = require(path.join(root, 'core', 'learn.js')), Term = require(path.join(root, 'core', 'term.js')), SRS = require(path.join(root, 'core', 'srs.js')), B = require(path.join(root, 'core', 'budget.js')), Load = require(path.join(root, 'core', 'load.js')), Sp = require(path.join(root, 'ui', 'speech.js'));
let pass = 0, fail = 0;
const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x !== undefined ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)) : '')); };
const DAY = 86400000, NOW = Date.parse('2026-11-25T12:00:00+09:00');
const key = d => Load.dayKey(NOW - d * DAY);
const hist = (n, studied, acc, startDaysAgo = 1) => { const h = {}; for (let i = 0; i < n; i++) h[key(startDaysAgo + i)] = { studied, newLearned: 10, reviewed: studied - 10, correct: Math.round(studied * acc), seconds: studied * 12 }; return h; };
const today0 = { date: key(0), studied: 0, newLearned: 0, reviewed: 0, correct: 0, seconds: 0 };
const L = (o) => Load.limits(Object.assign({ hist: {}, today: today0, now: NOW, stats: {}, dueNow: 0, dueSoon: 0 }, o));

// 1. 始めたばかり
let l = L({});
ok(l.dailyCap === 80 && l.newCardsPerDay > 0 && l.sessionSize >= 20 && l.sessionSize <= 50, '記録が少ないうちは、上限（80問）から始める', l);
l = L({ hist: hist(2, 80, 0.95) });
ok(l.dailyCap === 80, '学習した日が 3 日に満たなければ、まだ土台にしない', l.dailyCap);

// 2. 続けられている量を土台にする。正答率で増減
l = L({ hist: hist(7, 60, 0.93) });
ok(l.dailyCap === 69, '正答率 93%: 続けている量（60）を +15% まで伸ばす', l.dailyCap);
l = L({ hist: hist(7, 60, 0.86) });
ok(l.dailyCap === 62, '正答率 86%（目標 85% のあたり）: ほぼ据え置き（+3%）', l.dailyCap);
l = L({ hist: hist(7, 60, 0.65) });
ok(l.dailyCap === 48, '正答率 65%: 量を減らす（-20%）', l.dailyCap);
l = L({ hist: hist(7, 60, 0.93) });
ok(l.dailyCap <= 60 * 1.15 + 1, '1日の伸びは +15% を超えない');
l = L({ hist: hist(7, 5, 0.9) });
ok(l.dailyCap === 40, '下限は 40 問', l.dailyCap);
l = L({ hist: hist(7, 900, 0.95) });
ok(l.dailyCap === 1000, '上限は 1000 問', l.dailyCap);
l = L({ hist: hist(3, 60, 0.93) });
ok(l.dailyCap < 69 && l.dailyCap >= 60, '直近 7 日のうち学習した日が少ないと、伸ばし方を抑える（続けにくさのサイン）', l.dailyCap);

// 3. 新規は復習のあとの余力。復習がたまったら止める。明日の復習が溢れそうなときも絞る
const h = hist(7, 60, 0.93);
const a = L({ hist: h, dueNow: 0 }), b = L({ hist: h, dueNow: 40 }), c = L({ hist: h, dueNow: 200 });
ok(a.newCardsPerDay > b.newCardsPerDay && b.newCardsPerDay > c.newCardsPerDay && c.newCardsPerDay === 0, '期限が来ている復習が多いほど新規は減り、あふれたら 0', [a.newCardsPerDay, b.newCardsPerDay, c.newCardsPerDay]);
const d1 = L({ hist: h, dueSoon: 0 }), d2 = L({ hist: h, dueSoon: 70 });
ok(d2.newCardsPerDay < d1.newCardsPerDay, '明日の復習が多いときは新規を絞る', [d1.newCardsPerDay, d2.newCardsPerDay]);
const lowAcc = L({ hist: hist(7, 60, 0.6) }), hiAcc = L({ hist: hist(7, 60, 0.95) });
ok(lowAcc.newCardsPerDay < hiAcc.newCardsPerDay, '正答率が低いときは新規を絞り、高いときは増やす', [lowAcc.newCardsPerDay, hiAcc.newCardsPerDay]);
const t5 = L({ hist: h, today: Object.assign({}, today0, { newLearned: 5, studied: 5 }) });
ok(t5.newCardsPerDay >= 5, '今日すでに学んだ新規を、上限から引ける形で返す', t5.newCardsPerDay);
ok(L({ hist: h, dueNow: 500 }).retention === 0.85 && L({ hist: h, dueNow: 70 }).retention === 0.88 && L({ hist: h }).retention === 0.9, '復習がたまっているときは、目標の記憶率を少し下げて間隔をのばす');

// 4. 1回の量: 回答の速さで、約10分
ok(L({ stats: { choice: { n: 100, sec: 500 } } }).sessionSize === 50, '速い人（5秒/問）は 1回 50問（上限）');
ok(L({ stats: { choice: { n: 100, sec: 4000 } } }).sessionSize === 23, '遅い人（40秒/問）は 1回 23問');
ok(L({ stats: { choice: { n: 3, sec: 3 } } }).sessionSize === 50, '実績が少ないうちは既定の速さ（15秒/問）');
ok(L({}).sessionSize === 50 && Load.secPerCard({}) === 15, '実績なしは 15秒/問 → 15分で 50問（上限）');

// 5. 日ごとの記録
let hh = Load.recordDay({}, { date: key(0), studied: 30, newLearned: 5, reviewed: 25, correct: 27, seconds: 400.4 }, NOW);
hh = Load.recordDay(hh, { date: key(0), studied: 31, newLearned: 5, reviewed: 26, correct: 28, seconds: 410 }, NOW);
ok(Object.keys(hh).length === 1 && hh[key(0)].studied === 31, '同じ日は上書き');
const old = Object.assign({}, hh, { [key(45)]: { studied: 9 }, 'bad-key': { studied: 1 } });
hh = Load.recordDay(old, null, NOW);
ok(!hh[key(45)] && !hh['bad-key'] && hh[key(0)], '30日より古い・形の違う記録は捨てる');

// 6. Budget.plan: 1日の上限
const mk = n => Array.from({ length: n }, (_, i) => ({ id: 5000 + i, deckId: 1, kind: 'word', word: 'w' + i, trans: 't', memo: '' }));
const plan = (settings, today) => B.plan({ items: mk(100), deckId: 1, now: NOW, settings, today: today || { date: key(0), studied: 0, newLearned: 0 }, rng: () => 0.5 });
let p = plan({ sessionSize: 30, newCardsPerDay: 100, dailyCap: 12 });
ok(p.cards.length === 12, '1日の上限（dailyCap）を超えて新規を出さない', p.cards.length);
p = plan({ sessionSize: 30, newCardsPerDay: 100, dailyCap: 40 }, { date: key(0), studied: 35, newLearned: 35 });
ok(p.cards.length === 5, '今日すでに学んだ分を、上限から引く', p.cards.length);
p = plan({ sessionSize: 30, newCardsPerDay: 100, dailyCap: 40 }, { date: key(0), studied: 40, newLearned: 40 });
ok(p.cards.length === 0, '上限に達したら、今日の旅程は終わり');
const dueW = (i) => ({ id: 9000 + i, deckId: 1, kind: 'word', word: 'd' + i, trans: 't', memo: '', srs: { main: { due: NOW - DAY, stability: 5, difficulty: 5, elapsed_days: 0, scheduled_days: 5, reps: 3, lapses: 0, learning_steps: 0, state: 2, last_review: NOW - 6 * DAY } } });
p = B.plan({ items: Array.from({ length: 30 }, (_, i) => dueW(i)).concat(mk(50)), deckId: 1, now: NOW, settings: { sessionSize: 30, newCardsPerDay: 50, reviewMax: 60, dailyCap: 20 }, today: { date: key(0), studied: 20, newLearned: 0 }, rng: () => 0.5 });
ok(p.counts.review === 30 && p.counts.new === 0, '上限に達していても、期限が来た復習は出す（reviewMax まで）。新規だけを止める', p.counts);
ok(B.limits({}).dailyCap >= 100000, 'dailyCap を渡さなければ、制限しない（古い呼び出しのまま動く）');
ok(B.inGroup('word', 'memo') && B.inGroup('term', 'memo') && !B.inGroup('colloc', 'memo') && B.inGroup('colloc', 'colloc') && !B.inGroup('word', 'colloc'), 'モード: 暗記＝単語＋用語、コロケーションは別');
const mixed = mk(5).concat([{ id: 7000, deckId: 1, kind: 'colloc', phrase: '{{make}} a decision', trans: '決める', memo: '' }, { id: 7001, deckId: 1, kind: 'term', term: 'DNA', trans: '遺伝情報', memo: '' }]);
const pm = k => B.plan({ items: mixed, deckId: 1, now: NOW, settings: { sessionSize: 30, newCardsPerDay: 50, dailyCap: 100 }, today: { date: key(0), studied: 0, newLearned: 0 }, kind: k, rng: () => 0.5 });
ok(pm('colloc').cards.length === 1 && pm('memo').cards.length === 6 && pm('all').cards.length >= 7, 'モードで出題を分ける（コロケーション 1・暗記 6）', [pm('colloc').cards.length, pm('memo').cards.length, pm('all').cards.length]);

// 7. 読み上げ（純粋な部分）
ok(Sp.clean('make {{a}} decision ＿＿＿ now') === 'make a decision … now' && Sp.clean(null) === '', '読み上げ用に空欄の記号を外す');
ok(Sp.langOf('make a decision') === 'en-US' && Sp.langOf('決断する') === 'ja-JP', '英語・日本語を判定');
ok(Sp.speakable('decision') && !Sp.speakable('決断する') && !Sp.speakable('') && !Sp.speakable('a'), '英単語だけにボタンを出す');
const voices = [{ name: 'Fred', lang: 'en-US', localService: true }, { name: 'Samantha (Enhanced)', lang: 'en-US', localService: true }, { name: 'Daniel', lang: 'en-GB', localService: true }, { name: 'Kyoko', lang: 'ja-JP', localService: true }];
ok(Sp.pickVoice(voices, 'en-US').name === 'Samantha (Enhanced)' && Sp.pickVoice(voices, 'ja-JP').name === 'Kyoko' && Sp.pickVoice([], 'en-US') === null && Sp.pickVoice(voices, 'fr-FR') === null, '声は、同じ言語で品質の高いものを選ぶ');

// 8. 壊れた記録が混ざっていても止まらない（v1.16.2。設定画面・ホームが開かなくなる原因になっていた）
{
  const good = hist(5, 60, 0.9);
  const withNull = Object.assign({}, good, { [key(8)]: null });
  const withStr = Object.assign({}, good, { [key(9)]: 'x', [key(10)]: 7, [key(11)]: [1] });
  let threw = null, a, b;
  try { a = L({ hist: withNull }); b = L({ hist: withStr }); } catch (e) { threw = e; }
  ok(!threw, '日ごとの集計に null・文字列・数値・配列が混ざっても、例外を出さない', threw && String(threw));
  ok(a && a.dailyCap === L({ hist: good }).dailyCap && b && b.dailyCap === L({ hist: good }).dailyCap, '壊れた日は無いものとして数える（ほかの日の計算は変わらない）', [a && a.dailyCap, b && b.dailyCap]);
  threw = null;
  try { [null, undefined, [], 'x', 5, true].forEach(h => L({ hist: h })); [null, 'x', 5, []].forEach(t => L({ today: t })); L({ stats: null }); } catch (e) { threw = e; }
  ok(!threw, '集計・今日の記録・回答の実績そのものが壊れていても、例外を出さない', threw && String(threw));
  ok(Object.keys(Load.recordDay([1, 2], null, NOW)).length === 0 && Object.keys(Load.recordDay(withNull, today0, NOW)).includes(key(0)), 'recordDay は壊れた入力でも日ごとの集計を返す');
}


// v2.0.0 読み上げ: 省略記号・記号を、人が読むとおりに直す。日本語の説明は英語の声で読まない。効果音の声は選ばない
ok(Sp.readable('take care of sb') === 'take care of somebody' && Sp.readable("sb's turn") === "somebody's turn", 'sb / sth を、読める形に直す');
ok(Sp.readable('look forward to sth / doing') === 'look forward to something, or doing', 'スラッシュを「or」にする', Sp.readable('look forward to sth / doing'));
ok(Sp.readable('He is [fed up] with {{you}}.') === 'He is fed up with you.', '空欄の印（[ ] {{ }}）を読まない');
ok(Sp.readable('be (of) use') === 'be of use' && Sp.readable('feed (食べ物を与える)') === 'feed', '英語の補足は読み、日本語の補足は読まない');
ok(JSON.stringify(Sp.runs('I am fed up. 私はうんざりしている')) === JSON.stringify([{ text: 'I am fed up.', lang: 'en-US' }]), '英語と日本語が混ざるときは、英語の部分だけを英語の声で読む');
ok(Sp.runs('決断する')[0].lang === 'ja-JP' && Sp.runs('').length === 0, '英語が無ければ日本語の声。空なら何も読まない');
ok(Sp.pickVoice([{ name: 'Albert', lang: 'en-US', localService: true }, { name: 'Samantha', lang: 'en-US', localService: true }], 'en-US').name === 'Samantha', '効果音のような声（Albert など）は選ばない');
ok(Sp.pickVoice([{ name: 'Daniel', lang: 'en-GB', localService: true }, { name: 'Samantha', lang: 'en-US', localService: true }], 'en-US').name === 'Samantha', 'en-US の声を優先する');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
