// js/core/budget.js / daily.js のテスト（node）: 1日の量のルールが仕様どおりか
const path = require('path');
globalThis.FSRS = require(path.join(__dirname, '..', 'vendor', 'ts-fsrs.umd.js'));
const root = path.join(__dirname, '..', 'js', 'core');
const C = require(path.join(root, 'colloc.js')), Learn = require(path.join(root, 'learn.js')), Term = require(path.join(root, 'term.js')), SRS = require(path.join(root, 'srs.js')), B = require(path.join(root, 'budget.js')), D = require(path.join(root, 'daily.js'));
let pass = 0, fail = 0;
const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x !== undefined ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)) : '')); };
const DAY = 86400000, NOW = Date.parse('2026-11-25T12:00:00+09:00');
let nid = 1000;
const newWord = () => ({ id: nid++, deckId: 1, kind: 'word', word: 'w' + nid, trans: 't' + nid, memo: '' });
const newColl = () => ({ id: nid++, deckId: 1, kind: 'colloc', phrase: '{{make}} a thing' + nid, trans: 't', memo: '' });
const dueWord = (daysAgo) => { const w = newWord(); w.srs = { main: { due: NOW - daysAgo * DAY, stability: 5, difficulty: 5, elapsed_days: 0, scheduled_days: 5, reps: 3, lapses: 0, learning_steps: 0, state: 2, last_review: NOW - (daysAgo + 5) * DAY } }; return w; };
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const plan = (items, settings, today, extra) => B.plan(Object.assign({ items, deckId: 1, now: NOW, settings, today, rng: () => 0.5 }, extra || {}));

// 1. 1回の問題数
let p = plan(many(100, newWord), { sessionSize: 20, newCardsPerDay: 50 });
ok(p.cards.length === 20 && p.counts.new === 20, '新規だけでも 1回は sessionSize（20）まで', p.counts);
p = plan(many(100, newWord), { sessionSize: 7, newCardsPerDay: 50 });
ok(p.cards.length === 7, 'sessionSize を変えられる');
// 2. 新規の上限（1日）
p = plan(many(100, newWord), { sessionSize: 20, newCardsPerDay: 10 });
ok(p.counts.new === 10 && p.cards.length === 10, '1日の新規上限を守る');
p = plan(many(100, newWord), { sessionSize: 20, newCardsPerDay: 10 }, { newLearned: 8 });
ok(p.counts.new === 2, '今日すでに学んだ新規を差し引く', p.counts);
p = plan(many(100, newWord), { sessionSize: 20, newCardsPerDay: 10 }, { newLearned: 10 });
ok(p.cards.length === 0 && p.estMinutes === 0, '上限に達したら新規は出ない');
// 3. 期限切れが多いときは新規を絞る（境界を確認）
const base = { sessionSize: 20, newCardsPerDay: 20, reviewMax: 500 };
const withDue = (n) => many(n, i => dueWord(1 + i % 3)).concat(many(100, newWord));
p = plan(withDue(19), base); ok(p.newLimit === 20, '期限切れ 19（< 20）: 新規は減らさない', p.newLimit);
p = plan(withDue(20), base); ok(p.newLimit === 10, '期限切れ 20（= sessionSize）: 新規は半分', p.newLimit);
p = plan(withDue(39), base); ok(p.newLimit === 10, '期限切れ 39: 半分のまま', p.newLimit);
p = plan(withDue(40), base); ok(p.newLimit === 0 && p.counts.new === 0, '期限切れ 40（= sessionSize×2）: 新規は 0', p.newLimit);
p = plan(withDue(20), Object.assign({}, base, { newCardsPerDay: 15 })); ok(p.newLimit === 7, '半分は切り捨て（15→7）');
// 4. 復習は古い順・上限を超えた分は翌日以降
const rev = many(30, i => dueWord(30 - i));             // i が大きいほど新しい期限
p = plan(rev, { sessionSize: 20, newCardsPerDay: 0, reviewMax: 500 });
const ids = p.cards.map(c => c.itemId);
const oldest = rev.slice(0, 20).map(x => x.id);
ok(p.cards.length === 20 && p.deferred === 10 && oldest.every(i => ids.includes(i)), '復習は古い順に 20 件。残り 10 件は翌日以降', { n: p.cards.length, deferred: p.deferred });
p = plan(rev, { sessionSize: 20, newCardsPerDay: 0, reviewMax: 12 }, { reviewed: 5 });
ok(p.cards.length === 7 && p.deferred === 23, '1日の復習上限（reviewMax 12 − 済み 5 = 7）', { n: p.cards.length, deferred: p.deferred });
p = plan(rev, { sessionSize: 20, newCardsPerDay: 0, reviewMax: 12 }, { reviewed: 12 });
ok(p.cards.length === 0, '復習の上限に達したら復習は出ない');
// 5. 間違えた問題が最初
const retryW = dueWord(0); retryW.srs.main.retry = 1; retryW.srs.main.due = NOW;
p = plan(many(30, i => dueWord(1 + i)).concat([retryW]), { sessionSize: 10, newCardsPerDay: 0, reviewMax: 500 });
ok(p.cards[0].itemId === retryW.id && p.cards[0].bucket === 'retry' && p.counts.retry === 1, '間違えた問題は先頭', p.cards[0]);
// 期限が来ていない復習は出ない
const future = dueWord(0); future.srs.main.due = NOW + DAY;
p = plan([future], base); ok(p.cards.length === 0, '期限前の復習は出ない');
// 6. 同じ項目の別のキーは同じ回・同じ日に出さない
const cs = many(5, newColl);
p = plan(cs, { sessionSize: 20, newCardsPerDay: 50 });
ok(p.cards.length === 5 && new Set(p.cards.map(c => c.itemId)).size === 5 && p.cards.every(c => c.key === 'recall'), 'コロケーションの新規は項目あたり 1種類（recall から）', p.cards.map(c => c.key));
// recall を今日学習済み → 今日は cloze も出さない（翌日なら出る）
const done = newColl(); SRS.grade(done, 'recall', 3, { now: NOW - 3600000, fuzz: false });
done.srs.cloze = undefined; delete done.srs.cloze;
p = plan([done], { sessionSize: 20, newCardsPerDay: 50 }); ok(p.cards.length === 0, '同じ日に同じ項目の別の種類は出さない', p.cards);
const nextDay = B.plan({ items: [done], deckId: 1, now: NOW + DAY, settings: { sessionSize: 20, newCardsPerDay: 50 }, today: {}, rng: () => 0.5 });
ok(nextDay.cards.length === 1 && nextDay.cards[0].key === 'cloze', '翌日は次の種類（cloze）が出る', nextDay.cards);
// 同じ項目の間違い（retry）は、同じ種類なら出る
const wrong = newColl(); SRS.grade(wrong, 'recall', 1, { now: NOW - 1000 });
p = plan([wrong], { sessionSize: 20, newCardsPerDay: 50 }); ok(p.cards.length === 1 && p.cards[0].key === 'recall' && p.cards[0].bucket === 'retry', '間違えた種類は同じ日でも次の回の最初に出る', p.cards);
// 7. 保留・不正な項目・別の単語帳
const held = newWord(); held.held = true;
const bad = newColl(); bad.phrase = 'no blank';
const other = newWord(); other.deckId = 2;
p = plan([held, bad, other], base); ok(p.cards.length === 0, '保留・空欄の無いコロケーション・別の単語帳は出さない');
// 8. 想定時間
p = plan(many(20, newWord), base, {}, { format: 'choice' });
ok(p.estSeconds === 300 && p.estMinutes === 5, '選択式の既定 15秒×20問＝約5分', [p.estSeconds, p.estMinutes]);
p = plan(many(20, newWord), base, {}, { format: 'input' });
ok(p.estSeconds === 600 && p.estMinutes === 10, '入力式の既定 30秒×20問＝約10分');
p = plan(many(20, newWord), base, {}, { format: 'choice', stats: { choice: { n: 50, sec: 500 } } });
ok(p.estSeconds === 200, '実績があれば実績（10秒×20問）', p.estSeconds);
p = plan(many(20, newWord), base, {}, { format: 'choice', stats: { choice: { n: 3, sec: 3 } } });
ok(p.estSeconds === 300, '実績が少なすぎれば既定を使う');
p = plan(many(2, newWord), base, {}, { format: 'choice' }); ok(p.estMinutes === 1, '少なくても最低 1分');
// 9. 取りこぼし防止: 回答していない問題が残らないよう、計画は項目を重複させない
p = plan(many(60, i => (i % 2 ? dueWord(1) : newWord())), { sessionSize: 50, newCardsPerDay: 50, reviewMax: 500 });
ok(new Set(p.cards.map(c => c.itemId + ':' + c.key)).size === p.cards.length, '計画に同じカードが二重に入らない');
// 10. 保留
const lw = newWord(); for (let i = 0; i < 7; i++) SRS.grade(lw, 'main', 1, { now: NOW + i });
ok(!B.applyLeech(lw, 8) && !lw.held, '7回までは保留にしない');
SRS.grade(lw, 'main', 1, { now: NOW + 9 });
ok(B.applyLeech(lw, 8) && lw.held === true, '8回で保留');
B.release(lw); ok(!lw.held && SRS.missTotal(lw) === 0, '戻すと保留が外れ、数え直す');
// 11. 設定の丸め
ok(B.limits({ sessionSize: 0 }).sessionSize === 1 && B.limits({ retention: 2 }).retention === 0.95 && B.limits({}).reviewMax === 200 && B.limits(null).retention === 0.9, '設定の丸めと既定値');
// 12. 日付・連続日数・cr_daily
ok(B.dayKey(NOW) === '2026-11-25', '日付キー（端末のローカル日付）', B.dayKey(NOW));
let st = null, today = null;
let r = D.addSession(today, st, { studied: 20, newLearned: 8, reviewed: 12, correct: 17, seconds: 330 }, NOW);
ok(r.today.studied === 20 && r.today.newLearned === 8 && r.today.sessions === 1 && r.streak.count === 1, '1回目のセッション');
r = D.addSession(r.today, r.streak, { studied: 5, newLearned: 0, reviewed: 5, correct: 5, seconds: 90 }, NOW + 3600000);
ok(r.today.studied === 25 && r.today.sessions === 2 && r.streak.count === 1, '同じ日は足し込み・連続日数は増えない');
const rec = D.record(r.today, r.streak, NOW);
const rec2 = D.record(r.today, r.streak, NOW, { planned: 100, secPerCard: 12, due: 7 });
ok(rec2.planned === 100 && rec2.remaining === 75 && rec2.minutesLeft === 15 && rec2.due === 7, 'cr_daily: 今日の目安・残り・かかる分・復習の数（Temper が読む）', rec2);
ok(D.record(r.today, r.streak, NOW, { planned: 10 }).remaining === 0, '残りは 0 を下回らない');
ok(JSON.stringify(Object.keys(rec).sort()) === JSON.stringify(['date', 'due', 'minutes', 'minutesLeft', 'newLearned', 'planned', 'remaining', 'streak', 'studied', 'updatedAt']) && rec.minutes === 7 && rec.date === '2026-11-25', 'cr_daily の形（date/studied/newLearned/minutes/streak/updatedAt + planned/remaining/minutesLeft/due）', rec);
r = D.addSession(r.today, r.streak, { studied: 1, seconds: 10 }, NOW + DAY);
ok(r.today.date === '2026-11-26' && r.today.studied === 1 && r.streak.count === 2, '翌日は集計をやり直し、連続日数 +1');
r = D.addSession(r.today, r.streak, { studied: 1, seconds: 10 }, NOW + 3 * DAY);
ok(r.streak.count === 1, '1日空くと連続日数は 1 に戻る');
ok(D.prevDay('2026-03-01') === '2026-02-28' && D.prevDay('2027-01-01') === '2026-12-31', '前日の計算（月・年またぎ）');

// 9. v2.0.0: 出題は常にランダム。新規は作成順ではなく、毎回ランダムに選ぶ
{
  const items = many(100, newWord);
  const seeded = (seed) => { let x = seed; return () => { x = (x * 1664525 + 1013904223) % 4294967296; return x / 4294967296; }; };
  const a = B.plan({ items, deckId: 1, now: NOW, settings: { sessionSize: 20, newCardsPerDay: 50 }, today: {}, rng: seeded(1) }).cards.map(c => c.itemId);
  const b = B.plan({ items, deckId: 1, now: NOW, settings: { sessionSize: 20, newCardsPerDay: 50 }, today: {}, rng: seeded(2) }).cards.map(c => c.itemId);
  ok(JSON.stringify(a) !== JSON.stringify(b), '乱数が違えば、選ばれる新規も並びも変わる');
  ok(JSON.stringify(a) !== JSON.stringify(items.slice(0, 20).map(x => x.id)), '新規は、作成順の先頭から取らない');
  ok(new Set(a).size === 20, '同じ項目を重ねて出さない');
  // 間違えた問題（retry）も先頭に固めない
  const rs = many(20, i => { const w = dueWord(1); w.srs.main.retry = 1; return w; }).concat(many(20, i => dueWord(2)));
  let retryFirst = 0;
  for (let k = 1; k <= 20; k++) { const c = B.plan({ items: rs, deckId: 1, now: NOW, settings: { sessionSize: 40, newCardsPerDay: 0, reviewMax: 500 }, today: {}, rng: seeded(k) }).cards; if (c.slice(0, 20).every(x => x.bucket === 'retry')) retryFirst++; }
  ok(retryFirst < 20, 'やり直しの問題を先頭に固めない', retryFirst);
}
// 10. 先取り（extra）: 今日の分が終わったあと、まだ学んでいない項目を学ぶ。1日の新規の上限・量の上限は使わない。復習は混ぜない
{
  const items = many(100, newWord).concat(many(5, () => dueWord(1)));
  const day = { newLearned: 30, studied: 100 };
  let q = plan(items, { sessionSize: 20, newCardsPerDay: 30, dailyCap: 100, reviewMax: 500 }, day);
  ok(q.counts.new === 0, '通常は、新規の上限（30）に達していれば新規は出ない', q.counts);
  q = plan(items, { sessionSize: 20, newCardsPerDay: 30, dailyCap: 100, reviewMax: 500 }, day, { extra: true });
  ok(q.cards.length === 20 && q.counts.new === 20 && q.counts.review === 0 && q.cards.every(c => c.bucket === 'new'), '先取りは、上限を超えて、新規だけを 1回分（sessionSize）出す', q.counts);
  q = plan(many(3, newWord), { sessionSize: 20 }, {}, { extra: true });
  ok(q.cards.length === 3, '学んでいない項目が少なければ、あるだけ出す');
  q = plan(many(5, () => dueWord(1)), { sessionSize: 20 }, {}, { extra: true });
  ok(q.cards.length === 0, '学んでいない項目が無ければ、先取りの出題は空');
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
