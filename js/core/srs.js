/* CoroK — 復習の計算（js/core/srs.js）。FSRS（vendor/ts-fsrs.umd.js、グローバル名 FSRS）を包む
   - 学習状態は項目の `srs.<キー>` に数値だけで保存する（Date は getTime() のミリ秒）
       word  → srs.main
       colloc → srs.recall / srs.cloze / srs.pick
       term  → srs.define / srs.recall
   - 旧データ（ef / interval / nextDue / state など）は、初めて採点するときに `legacy` へ移す。
     それまでは書き換えない（同期で全件を再送しないため）
   - 学習ステップは使わず、採点の結果はすぐ「日単位の間隔」になる（1日の量を抑えるため）。
     間違えた問題は retry=1・期限=いま にして、次に学習を始めたときの最初に出す */
(function (root) {
  'use strict';
  const CK = root.CK = root.CK || {};
  const F = () => { const f = root.FSRS; if (!f) throw new Error('FSRS（vendor/ts-fsrs.umd.js）が読み込まれていません'); return f; };
  const DAY = 86400000;

  const KEYS = { word: ['main'], colloc: ['recall', 'cloze', 'pick'], term: ['define', 'recall'] };
  /** 項目の種類: 'word'（単語）| 'colloc'（コロケーション）| 'term'（用語）。kind が無い旧データは単語 */
  const kindOf = item => (item && item.kind === 'colloc' ? 'colloc' : item && item.kind === 'term' ? 'term' : 'word');
  const keysOf = item => KEYS[kindOf(item)];
  const RATING = { again: 1, hard: 2, good: 3, easy: 4 };
  const LEGACY_FIELDS = ['ef', 'interval', 'reps', 'lapses', 'nextDue', 'state', 'learningStep', 'pendingInterval', 'leech'];

  const schedulers = new Map();
  function scheduler(retention, fuzz) {
    const r = Math.min(0.95, Math.max(0.8, Number(retention) || 0.9));
    const k = r + '|' + (fuzz === false ? 0 : 1);
    if (!schedulers.has(k)) {
      const f = F();
      schedulers.set(k, f.fsrs(f.generatorParameters({
        request_retention: r, maximum_interval: 36500, enable_fuzz: fuzz !== false,
        enable_short_term: false, learning_steps: [], relearning_steps: [],
      })));
    }
    return schedulers.get(k);
  }

  /* ---- 保存形式 ⇔ カード ---- */
  function toStored(card, extra) {
    const o = {
      due: card.due.getTime(), stability: card.stability, difficulty: card.difficulty,
      elapsed_days: card.elapsed_days, scheduled_days: card.scheduled_days,
      reps: card.reps, lapses: card.lapses, learning_steps: card.learning_steps || 0, state: card.state,
    };
    if (card.last_review) o.last_review = card.last_review.getTime();
    return Object.assign(o, extra || {});
  }
  function fromStored(o) {
    const c = {
      due: new Date(o.due), stability: o.stability || 0, difficulty: o.difficulty || 0,
      elapsed_days: o.elapsed_days || 0, scheduled_days: o.scheduled_days || 0,
      reps: o.reps || 0, lapses: o.lapses || 0, learning_steps: o.learning_steps || 0, state: o.state || 0,
    };
    if (typeof o.last_review === 'number') c.last_review = new Date(o.last_review);
    return c;
  }

  /* ---- 旧データ → FSRS の初期値（docs/IMPLEMENTATION.md 7章） ---- */
  const STATE_MAP = { new: 0, learning: 1, review: 2, relearning: 3 };
  /** ef を 1.3→10、2.5→3 の直線で難しさ（1〜10）に換算する */
  function efToDifficulty(ef) {
    const e = Number(ef); if (!isFinite(e)) return 5;
    const d = 10 - (e - 1.3) * (7 / 1.2);
    return Math.min(10, Math.max(1, Math.round(d * 100) / 100));
  }
  function legacyOf(item) {
    if (item.legacy && typeof item.legacy === 'object') return item.legacy;
    if (['ef', 'interval', 'reps', 'lapses', 'nextDue', 'state'].some(k => k in item)) {
      const l = {}; ['ef', 'interval', 'reps', 'lapses', 'nextDue', 'state'].forEach(k => { if (k in item) l[k] = item[k]; });
      return l;
    }
    return null;
  }
  function legacyToStored(l, now) {
    const state = STATE_MAP[l.state] != null ? STATE_MAP[l.state] : ((l.reps || 0) > 0 ? 2 : 0);
    if (state === 0) return null;                               // 新規は「何も無い」のと同じ
    const interval = Math.max(Number(l.interval) || 1, 1);
    const due = typeof l.nextDue === 'number' && isFinite(l.nextDue) ? l.nextDue : now;
    return {
      due, stability: interval, difficulty: efToDifficulty(l.ef), elapsed_days: 0, scheduled_days: Math.round(interval),
      reps: Math.max(0, Math.round(l.reps || 0)), lapses: Math.max(0, Math.round(l.lapses || 0)), learning_steps: 0, state,
      last_review: due - interval * DAY,
    };
  }

  /** この項目・この種類の保存値（無ければ null）。旧データの単語は換算した値を返す（書き込まない） */
  function stored(item, key, now) {
    if (item.srs && item.srs[key] && typeof item.srs[key].due === 'number') return item.srs[key];
    if (kindOf(item) === 'word' && key === 'main') { const l = legacyOf(item); if (l) return legacyToStored(l, now || Date.now()); }
    return null;
  }
  function getCard(item, key, now) {
    const s = stored(item, key, now);
    return s ? fromStored(s) : F().createEmptyCard(new Date(now || Date.now()));
  }
  const isNew = (item, key, now) => { const s = stored(item, key, now); return !s || s.state === 0; };
  const dueOf = (item, key, now) => { const s = stored(item, key, now); return s ? s.due : null; };
  const lastReviewOf = (item, key, now) => { const s = stored(item, key, now); return s && typeof s.last_review === 'number' ? s.last_review : null; };

  /** 旧データのフィールドを `legacy` へ移す（最初の採点のときだけ） */
  function moveLegacy(item) {
    if (item.legacy) return;
    const l = legacyOf(item); if (!l) return;
    const full = {};
    LEGACY_FIELDS.forEach(k => { if (k in item) full[k] = item[k]; });
    item.legacy = Object.keys(l).length ? Object.assign({}, full, l) : full;
    LEGACY_FIELDS.forEach(k => { delete item[k]; });
  }

  /** 1回分の採点を item に書き込む。rating: 1 Again / 2 Hard / 3 Good / 4 Easy
      opts: { now, retention, fuzz }   戻り値: { stored, interval(日), state, miss } */
  function grade(item, key, rating, opts) {
    opts = opts || {};
    const now = opts.now || Date.now();
    const f = F();
    const sch = scheduler(opts.retention, opts.fuzz);
    const card = getCard(item, key, now);
    const prev = stored(item, key, now);
    const out = sch.next(card, new Date(now), rating).card;
    const miss = (prev && prev.miss || 0) + (rating === 1 ? 1 : 0);
    const extra = { miss };
    if (rating === 1) { extra.retry = 1; }
    const s = toStored(out, extra);
    if (rating === 1) s.due = now;                           // 次に学習を始めたとき、最初に出す
    moveLegacy(item);
    if (!item.srs || typeof item.srs !== 'object') item.srs = {};
    item.srs[key] = s;
    void f;
    return { stored: s, interval: rating === 1 ? 0 : out.scheduled_days, state: s.state, miss };
  }

  /** 項目全体での不正解の合計（保留の判定に使う） */
  function missTotal(item) {
    let n = 0;
    if (item.srs) for (const k of Object.keys(item.srs)) n += (item.srs[k] && item.srs[k].miss) || 0;
    return n;
  }

  /** いま思い出せる確率（0〜1）。新規は null */
  function retrievability(item, key, now) {
    const s = stored(item, key, now); if (!s || s.state === 0) return null;
    const t = now || Date.now();
    const last = typeof s.last_review === 'number' ? s.last_review : s.due - (s.scheduled_days || 1) * DAY;
    const days = Math.max(0, (t - last) / DAY);
    try { return F().forgetting_curve(F().FSRS6_DEFAULT_DECAY || -0.5, days, s.stability || 1); } catch (e) { return null; }
  }

  const api = { RATING, KEYS, kindOf, keysOf, scheduler, toStored, fromStored, efToDifficulty, legacyOf, legacyToStored, stored, getCard, isNew, dueOf, lastReviewOf, grade, missTotal, retrievability, moveLegacy, LEGACY_FIELDS };
  CK.SRS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
