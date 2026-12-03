// js/core/srs.js のテスト（node）: FSRS の採点、保存形式、旧データの初期値、間違えた問題の再出題
const path = require('path');
globalThis.FSRS = require(path.join(__dirname, '..', 'vendor', 'ts-fsrs.umd.js'));
const SRS = require(path.join(__dirname, '..', 'js', 'core', 'srs.js'));
let pass = 0, fail = 0;
const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x !== undefined ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)) : '')); };
const DAY = 86400000, T0 = Date.parse('2026-11-25T09:00:00+09:00');
const word = (o) => Object.assign({ id: 1, deckId: 1, word: 'believe', trans: '信じる', memo: '' }, o || {});

// 1. 新規 → 採点
let w = word();
ok(SRS.isNew(w, 'main', T0) && SRS.keysOf(w).join() === 'main' && SRS.keysOf({ kind: 'colloc' }).join() === 'recall,cloze,pick', '新規の判定と種類');
let r = SRS.grade(w, 'main', 3, { now: T0, fuzz: false });
ok(w.srs.main.state === 2 && w.srs.main.due > T0 + 2 * DAY && r.interval >= 2, 'Good: 学習ステップを挟まず日単位の間隔になる', r.interval);
ok(typeof w.srs.main.due === 'number' && typeof w.srs.main.last_review === 'number' && !('retry' in w.srs.main), '保存は数値だけ（Date を持たない）');
ok(JSON.parse(JSON.stringify(w)).srs.main.due === w.srs.main.due, 'JSON を通しても同じ');
// 2. 間違い → 次の学習の最初に出す
r = SRS.grade(w, 'main', 1, { now: T0 + 3 * DAY, fuzz: false });
ok(w.srs.main.retry === 1 && w.srs.main.due === T0 + 3 * DAY && w.srs.main.lapses === 1 && w.srs.main.miss === 1, 'Again: retry=1・期限=いま・lapses と miss が増える', w.srs.main);
r = SRS.grade(w, 'main', 3, { now: T0 + 3 * DAY + 60000, fuzz: false });
ok(!('retry' in w.srs.main) && w.srs.main.due > T0 + 3 * DAY + DAY && w.srs.main.miss === 1, '次に正解すると retry は消え、miss は残る');
// 3. 間隔の順序（Hard < Good < Easy）
const mkRev = () => { const x = word(); SRS.grade(x, 'main', 3, { now: T0, fuzz: false }); return x; };
const iv = rating => { const x = mkRev(); return SRS.grade(x, 'main', rating, { now: T0 + 5 * DAY, fuzz: false }).interval; };
ok(iv(2) < iv(3) && iv(3) < iv(4), 'Hard < Good < Easy', [iv(2), iv(3), iv(4)]);
// 4. 目標の記憶率: 高いほど間隔は短い
const ivr = rr => { const x = mkRev(); return SRS.grade(x, 'main', 3, { now: T0 + 5 * DAY, fuzz: false, retention: rr }).interval; };
ok(ivr(0.95) < ivr(0.9) && ivr(0.9) < ivr(0.8), '記憶率 0.95 < 0.90 < 0.80 の順に間隔が長い', [ivr(0.95), ivr(0.9), ivr(0.8)]);
// 範囲外の記憶率は 0.80〜0.95 に収める
ok(ivr(0.5) === ivr(0.8) && ivr(0.99) === ivr(0.95), '記憶率の範囲外は 0.80〜0.95 に丸める');
// 5. コロケーションの3種類は独立
const c = { id: 2, deckId: 1, kind: 'colloc', phrase: '{{make}} a decision', trans: '' };
SRS.grade(c, 'recall', 3, { now: T0, fuzz: false });
ok(c.srs.recall && !c.srs.cloze && !c.srs.pick && SRS.isNew(c, 'cloze', T0) && !SRS.isNew(c, 'recall', T0), 'コロケーション: 種類ごとに別の状態');
// 6. 旧データの初期値
ok(SRS.efToDifficulty(1.3) === 10 && SRS.efToDifficulty(2.5) === 3, 'ef 1.3→難しさ10、2.5→3');
ok(SRS.efToDifficulty(1.9) > 3 && SRS.efToDifficulty(1.9) < 10 && SRS.efToDifficulty(0) === 10 && SRS.efToDifficulty(9) === 1 && SRS.efToDifficulty('x') === 5, '直線で換算・1〜10 に丸める・不正は 5');
const old = word({ state: 'review', ef: 2.5, interval: 30, reps: 6, lapses: 1, nextDue: T0 + 2 * DAY });
const st = SRS.stored(old, 'main', T0);
ok(st.due === T0 + 2 * DAY && st.stability === 30 && st.difficulty === 3 && st.state === 2 && st.reps === 6 && st.lapses === 1, '旧データを換算（読むだけ。書き込まない）', st);
ok(!old.srs && old.ef === 2.5 && old.nextDue === T0 + 2 * DAY, '読むだけでは旧データを書き換えない');
ok(SRS.stored(word({ state: 'new' }), 'main', T0) === null && SRS.stored(word({ interval: 0, state: 'review' }), 'main', T0).stability === 1, '新規は何もない／間隔 0 は 1 日として扱う');
const rs = SRS.stored(word({ state: 'relearning', ef: 2, interval: 3, reps: 4, lapses: 2, nextDue: T0 }), 'main', T0);
const ls = SRS.stored(word({ state: 'learning', ef: 2.5, interval: 1, reps: 1, lapses: 0, nextDue: T0 }), 'main', T0);
ok(rs.state === 3 && ls.state === 1, '学習中・再学習中の状態も対応');
// 旧データを最初に採点するとき: legacy へ移し、トップの旧項目は消す
const before = JSON.parse(JSON.stringify(old));
SRS.grade(old, 'main', 3, { now: T0 + 2 * DAY, fuzz: false });
ok(old.legacy && old.legacy.ef === 2.5 && old.legacy.interval === 30 && old.legacy.nextDue === before.nextDue && old.legacy.state === 'review' && old.legacy.reps === 6, '最初の採点で旧データを legacy へ移す', old.legacy);
ok(!('ef' in old) && !('interval' in old) && !('nextDue' in old) && !('state' in old) && old.srs.main.state === 2, 'トップの旧フィールドは消え、srs.main ができる');
const old2 = JSON.parse(JSON.stringify(old));
SRS.grade(old, 'main', 3, { now: T0 + 40 * DAY, fuzz: false });
ok(JSON.stringify(old.legacy) === JSON.stringify(old2.legacy), '2回目以降は legacy を変えない');
// 旧データから換算した状態でも、4つの状態すべてで next が動く
for (const state of ['new', 'learning', 'review', 'relearning']) {
  const x = word({ state, ef: 2.1, interval: 4, reps: 2, lapses: 0, nextDue: T0 });
  let good = true; try { SRS.grade(x, 'main', 3, { now: T0, fuzz: false }); } catch (e) { good = false; }
  ok(good && x.srs.main.due > T0, '旧データ（' + state + '）からでも採点できる');
}
// 換算した難しさ: 旧データで ef が低い（難しい）語は、同じ採点でも間隔が短い
const hard = word({ state: 'review', ef: 1.3, interval: 20, reps: 5, lapses: 2, nextDue: T0 });
const easy = word({ state: 'review', ef: 2.5, interval: 20, reps: 5, lapses: 0, nextDue: T0 });
const ih = SRS.grade(hard, 'main', 3, { now: T0, fuzz: false }).interval, ie = SRS.grade(easy, 'main', 3, { now: T0, fuzz: false }).interval;
ok(ih < ie, '換算の妥当性: ef が低い語は次の間隔が短い', [ih, ie]);
// 7. ゆらぎ（fuzz）
const spread = new Set(); for (let i = 0; i < 40; i++) { const x = mkRev(); spread.add(SRS.grade(x, 'main', 3, { now: T0 + (20 + i) * DAY }).interval); }
ok(spread.size > 1, 'fuzz 有効なら間隔に（同じ状態では同じ、状態が違えば）ばらつきが出る', [...spread].sort((a, b) => a - b));
// 8. 記憶率・不正解の合計
const m = word(); SRS.grade(m, 'main', 3, { now: T0, fuzz: false });
const r0 = SRS.retrievability(m, 'main', T0), r1 = SRS.retrievability(m, 'main', T0 + 30 * DAY);
ok(r0 > 0.95 && r1 < r0 && SRS.retrievability(word(), 'main', T0) === null, '思い出せる確率は時間とともに下がる', [r0, r1]);
const mm = word(); SRS.grade(mm, 'main', 1, { now: T0 }); SRS.grade(mm, 'main', 1, { now: T0 + 1000 });
ok(SRS.missTotal(mm) === 2 && SRS.missTotal(word()) === 0, '不正解の合計');
// 9. 同期の検証（io.js）を通っても srs が残る
const IO = require(path.join(__dirname, '..', 'js', 'core', 'io.js'));
const kept = IO.cleanItem(JSON.parse(JSON.stringify(old)), false);
ok(kept.srs.main.due === old.srs.main.due && kept.legacy.ef === 2.5, '同期・取り込みの検証で srs と legacy が落ちない');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
