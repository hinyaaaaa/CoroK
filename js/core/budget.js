/* CoroK — 1日の量の制御（js/core/budget.js）。docs/IMPLEMENTATION.md 8章
   画面にも保存先にも依存しない純粋なロジック。node でもブラウザでも動く（CK.Budget / module.exports）。
   ・今日の旅程: 1回の問題数は sessionSize。想定時間も返す。1日の上限 dailyCap に達したら新規は止める（復習は reviewMax まで）。これらの値は js/core/load.js が自動で決める
   ・新規: 1日の新規上限を守る。期限切れが sessionSize 以上なら半分、sessionSize×2 以上なら 0
   ・復習: reviewMax（1日）を超えた分は翌日以降へ。古い順
   ・間違えた問題（retry）は最初に出す
   ・同じ項目の別の種類は、同じ日・同じ回に出さない
   ・保留（held）の項目は出さない
   ・kind（'memo'＝単語＋用語 | 'colloc' | 'all' | 'word' | 'term'）を渡すと、その種類の項目だけから組む（学習のモードの切り替え）
   ・答え方（4択／入力）は、問題ごとに記録された学習の段階から自動で決まる（js/core/learn.js）。想定時間もそれで数える */
(function (root) {
  'use strict';
  const CK = root.CK = root.CK || {};
  const SRS = () => root.CK.SRS;
  const COLLOC = () => root.CK.Colloc;
  const TERM = () => root.CK.Term;
  const LEARN = () => root.CK.Learn;

  // v1.16.0: 量は js/core/load.js が毎日自動で決める（ユーザーは選ばない）。ここは、渡されなかったときの既定
  const DEFAULTS = { sessionSize: 20, newCardsPerDay: 20, reviewMax: 200, retention: 0.9, leechLimit: 8, dailyCap: 100000 };
  const SEC_DEFAULT = { choice: 15, input: 30 };

  const num = (v, d, lo, hi) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);
  function limits(s) {
    s = s || {};
    return {
      sessionSize: num(s.sessionSize, DEFAULTS.sessionSize, 1, 500),
      newCardsPerDay: num(s.newCardsPerDay, DEFAULTS.newCardsPerDay, 0, 10000),
      reviewMax: num(s.reviewMax, DEFAULTS.reviewMax, 0, 10000),
      retention: typeof s.retention === 'number' && isFinite(s.retention) ? Math.min(0.95, Math.max(0.8, s.retention)) : DEFAULTS.retention,
      leechLimit: num(s.leechLimit, DEFAULTS.leechLimit, 2, 100),
      dailyCap: num(s.dailyCap, DEFAULTS.dailyCap, 0, 100000),
    };
  }

  /** 端末のローカル日付 yyyy-mm-dd */
  function dayKey(ts) {
    const d = new Date(ts);
    const p = n => (n < 10 ? '0' : '') + n;
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  /** 1問あたりの平均秒数。実績（n 件以上）があれば実績、なければ 選択式15秒・入力式30秒。stats: {choice:{n,sec}, input:{n,sec}} */
  function avgSeconds(stats) {
    const out = {};
    for (const f of ['choice', 'input']) {
      const s = stats && stats[f];
      out[f] = s && s.n >= 10 && s.sec > 0 ? s.sec / s.n : SEC_DEFAULT[f];
    }
    return out;
  }

  /** 候補（出題できるカード）を集める。held・不正な項目は除く */
  const KINDS = ['word', 'colloc', 'term'];
  // 学習のモード（v1.16.0）: 暗記＝単語＋用語、コロケーション。古い値（all / word / term）も読める
  const GROUPS = { memo: ['word', 'term'], colloc: ['colloc'], word: ['word'], term: ['term'] };
  const inGroup = (kindName, group) => !GROUPS[group] || GROUPS[group].includes(kindName);
  function candidates(items, deckId, now, kind) {
    const S = SRS(), C = COLLOC(), T = TERM();
    const today = dayKey(now);
    const only = GROUPS[kind] ? kind : null;
    const out = [];
    for (const it of items) {
      if (!it || String(it.deckId) !== String(deckId) || it.held) continue;
      if (only && !inGroup(S.kindOf(it), only)) continue;
      if (it.kind === 'colloc' && !C.isValid(it)) continue;
      if (it.kind === 'term' && !T.isValid(it)) continue;
      const keys = S.keysOf(it);
      // その日にすでに学習した種類があるか（同じ項目の別の種類は、同じ日に出さない）
      const doneToday = keys.filter(k => { const lr = S.lastReviewOf(it, k, now); return lr != null && dayKey(lr) === today; });
      for (const k of keys) {
        const st = S.stored(it, k, now);
        const isNew = !st || st.state === 0;
        const retry = !!(st && st.retry === 1);
        if (!retry && doneToday.length && !doneToday.includes(k)) continue;
        out.push({ item: it, itemId: it.id, key: k, isNew, retry, due: st ? st.due : 0, order: keys.indexOf(k) });
      }
    }
    return out;
  }

  /**
   * 今日の旅程を組む。
   * @param {object} o { items, deckId, now, settings, today:{newLearned,reviewed}, format:'choice'|'input', stats, rng }
   * @returns {{cards:Array<{itemId,key,bucket}>, counts:{retry,review,new}, overdue:number, newLimit:number, deferred:number, estSeconds:number, estMinutes:number, sessionSize:number}}
   */
  function plan(o) {
    const now = o.now || Date.now();
    const L = limits(o.settings);
    const today = o.today || {};
    const rng = o.rng || Math.random;
    const cand = candidates(o.items || [], o.deckId, now, o.kind);
    const pref = o.formatPref || o.format || 'auto';

    // 先取り（v2.0.0）: 今日の分が終わったあと、復習の期限を待つあいだに、まだ学んでいない項目を学ぶ。1日の新規の上限・量の上限は使わない。復習は混ぜない
    const extra = !!o.extra;
    // 期限が来ている復習（新規ではない）。間違えた問題（retry）を先頭に、あとは古い順（回に入りきらないときに、古いものから選ぶため。並べ替えは最後にランダムにする）
    const dueAll = extra ? [] : cand.filter(c => !c.isNew && c.due <= now)
      .sort((a, b) => (b.retry - a.retry) || (a.due - b.due) || (a.order - b.order));
    const overdue = dueAll.length;

    // 新規の上限
    let newLimit = extra ? L.sessionSize : Math.max(0, L.newCardsPerDay - (today.newLearned || 0));
    if (!extra && overdue >= L.sessionSize * 2) newLimit = 0;
    else if (!extra && overdue >= L.sessionSize) newLimit = Math.floor(newLimit / 2);

    // 復習の上限（1日）
    const reviewLeft = Math.max(0, L.reviewMax - (today.reviewed || 0));
    const picked = [], usedItems = new Set();
    const take = (c, bucket) => { picked.push({ itemId: c.itemId, key: c.key, bucket, fmt: LEARN().formatFor(c.item, c.key, SRS().stored(c.item, c.key, now), pref) }); usedItems.add(String(c.itemId)); };

    // 1日の上限（dailyCap）に達したあとも、期限が来た復習は reviewMax まで出す（復習が先。新規だけを止める）
    const capLeft = extra ? L.sessionSize : Math.max(0, L.dailyCap - (today.studied || 0));
    let reviewCount = 0, retryCount = 0;
    for (const c of dueAll) {
      if (picked.length >= L.sessionSize || reviewCount + retryCount >= reviewLeft) break;
      if (usedItems.has(String(c.itemId))) continue;                // 同じ項目の別の種類は同じ回に出さない
      take(c, c.retry ? 'retry' : 'review');
      if (c.retry) retryCount++; else reviewCount++;
    }
    const deferred = Math.max(0, overdue - (reviewCount + retryCount));

    // 新規: 作成順ではなく、毎回ランダムに選ぶ（v2.0.0）。コロケーションは項目あたり1種類だけ（同じ項目の別の種類は同じ回に出さない）
    let newCount = 0;
    const newRoom = Math.max(0, capLeft - picked.length);
    newLimit = Math.min(newLimit, newRoom);
    if (newLimit > 0 && picked.length < L.sessionSize) {
      const news = cand.filter(c => c.isNew).sort((a, b) => a.order - b.order);   // 種類の順（recall → cloze → pick）をそろえてから、項目ごとにランダムな順にする
      const rank = new Map();
      news.forEach(c => { const k = String(c.itemId); if (!rank.has(k)) rank.set(k, rng()); });
      news.sort((a, b) => (rank.get(String(a.itemId)) - rank.get(String(b.itemId))) || (a.order - b.order));
      for (const c of news) {
        if (picked.length >= L.sessionSize || newCount >= newLimit) break;
        if (usedItems.has(String(c.itemId))) continue;
        take(c, 'new'); newCount++;
      }
    }

    // 並べ方: 常にランダム（v2.0.0。間違えた問題も先頭に固めない。新規・復習・やり直しが混ざる）
    const cards = picked.slice();
    for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = cards[i]; cards[i] = cards[j]; cards[j] = t; }

    const sec = avgSeconds(o.stats);
    const estSeconds = Math.round(cards.reduce((a, c) => a + (c.fmt === 'input' ? sec.input : sec.choice), 0));
    return {
      cards, counts: { retry: retryCount, review: reviewCount, new: newCount },
      overdue, newLimit, deferred, estSeconds, estMinutes: cards.length ? Math.max(1, Math.round(estSeconds / 60)) : 0,
      sessionSize: L.sessionSize,
    };
  }

  /** 不正解の合計が上限に達したら保留にする。保留にしたら true */
  function applyLeech(item, limit) {
    const n = SRS().missTotal(item);
    if (!item.held && n >= limit) { item.held = true; item.heldAt = Date.now(); return true; }
    return false;
  }
  const release = item => { delete item.held; delete item.heldAt; if (item.srs) for (const k of Object.keys(item.srs)) if (item.srs[k]) item.srs[k].miss = 0; return item; };

  const api = { DEFAULTS, GROUPS, inGroup, limits, dayKey, avgSeconds, candidates, plan, applyLeech, release };
  CK.Budget = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
