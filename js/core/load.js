/* CoroK — 学習量の自動調整（js/core/load.js）。docs/LOAD_DESIGN.md
   ユーザーは学習量を選ばない。「できる限り多く、しかしパンクしない」量を、その人の学習の記録から毎日決める。
   画面にも保存先にも依存しない純粋なロジック（node でもブラウザでも動く。CK.Load / module.exports）。

   入力（記録）           : 直近の日ごとの集計 hist、今日の集計 today、回答時間の実績 stats、いま期限が来ている復習の数 dueNow、24時間以内に来る数 dueSoon
   出力（Budget.plan へ）  : sessionSize / newCardsPerDay / reviewMax / retention / leechLimit に加え、1日の上限 dailyCap

   考え方（根拠は docs/LOAD_DESIGN.md）
   1. 正答率は 85% 前後が学習の速さの最適（Wilson et al. 2019, Nat Commun）。高ければ量を増やし、低ければ減らす
   2. 1日の量は、その人が実際に続けられている量（直近の中央値）を土台に、少しずつ伸ばす（1日に最大 +15%）。急に増やさない
   3. 復習が先。復習がたまっているときは新しい項目を止める。明日の復習が溢れそうなときも新規を絞る（睡眠中の固定化と、間隔をあけた復習: Diekelmann & Born 2010; Cepeda et al. 2006）
   4. 1回の旅程は、約15分で区切る（v2.0.0 で10分から延ばした。20〜50問）（その人の回答の速さで問題数を決める。ワーキングメモリの負荷を超えない: Sweller 1988）。1日に何回でも続けられる */
(function (root) {
  'use strict';
  const CK = root.CK = root.CK || {};

  const C = {
    START_CAP: 80,          // 記録が少ない最初の数日の、1日の上限（問題数）。v2.0.0 で 40 → 80
    MIN_CAP: 40, MAX_CAP: 1000,
    TARGET_ACC: 0.85,       // 目標の正答率
    SESSION_SEC: 900,       // 1回の旅程の目安（秒）。v2.0.0 で 10 分 → 15 分
    SESSION_MIN: 20, SESSION_MAX: 50,
    HIST_DAYS: 30,          // 日ごとの集計を残す日数
    WINDOW: 14,             // 土台にする直近の日数
    MIN_DAYS: 3,            // これ未満の日数しか記録が無いうちは START_CAP
    SEC_DEFAULT: 15,        // 1問あたりの秒数（実績が無いとき）
    LEECH: 8,
  };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const pad = n => (n < 10 ? '0' : '') + n;
  const dayKey = ts => { const d = new Date(ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const keyToTs = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12).getTime(); };
  /** 日ごとの集計として読める形（オブジェクト）だけを通す。壊れた値（null・配列・数値）が来ても、計算を止めない */
  const asHist = h => (h && typeof h === 'object' && !Array.isArray(h) ? h : {});
  const rec = (h, k) => (h[k] && typeof h[k] === 'object' ? h[k] : {});
  const median = a => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

  /** 日ごとの集計を更新する。hist: { 'yyyy-mm-dd': {studied,newLearned,reviewed,correct,seconds} }。古い日は捨てる */
  function recordDay(hist, today, now) {
    const h = Object.assign({}, asHist(hist));
    if (today && typeof today === 'object' && today.date) {
      h[today.date] = { studied: today.studied || 0, newLearned: today.newLearned || 0, reviewed: today.reviewed || 0, correct: today.correct || 0, seconds: Math.round(today.seconds || 0) };
    }
    const cutoff = (now || Date.now()) - C.HIST_DAYS * 86400000;
    for (const k of Object.keys(h)) if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || keyToTs(k) < cutoff) delete h[k];
    return h;
  }

  /** 直近の学習日（今日を除く。学習した日だけ。新しい順に WINDOW 日以内） */
  function activeDays(hist, now) {
    hist = asHist(hist);
    const t = dayKey(now), from = now - C.WINDOW * 86400000;
    return Object.keys(hist).filter(k => k !== t && keyToTs(k) >= from && (rec(hist, k).studied || 0) > 0).sort().reverse();
  }

  /** 直近の正答率（新しい日ほど重く。最近 3 学習日。回答が 20 問に満たなければ null）。今日の分も含める */
  function recentAccuracy(hist, today, now) {
    hist = asHist(hist);
    const days = activeDays(hist, now).slice(0, 3).map(k => rec(hist, k));
    if (today && (today.studied || 0) > 0) days.unshift(today);
    let w = 0, ok = 0, n = 0;
    days.slice(0, 3).forEach((d, i) => { const wt = [1, 0.7, 0.5][i]; w += wt * (d.studied || 0); ok += wt * (d.correct || 0); n += d.studied || 0; });
    return n >= 20 && w > 0 ? ok / w : null;
  }

  /** 1問あたりの平均秒数（選択式の実績。10 問未満なら既定値） */
  function secPerCard(stats) {
    const s = stats && stats.choice;
    return s && s.n >= 10 && s.sec > 0 ? clamp(s.sec / s.n, 3, 60) : C.SEC_DEFAULT;
  }

  /** 1日の上限（問題数）。その人が続けられている量を土台に、正答率に応じて少しずつ増減する */
  function dailyCap(hist, today, now) {
    hist = asHist(hist);
    today = today && typeof today === 'object' ? today : {};
    const days = activeDays(hist, now);
    const acc = recentAccuracy(hist, today, now);
    if (days.length < C.MIN_DAYS) return { cap: C.START_CAP, acc, base: C.START_CAP, days: days.length, adherence: null };
    const base = median(days.slice(0, 7).map(k => rec(hist, k).studied || 0));
    // 正答率による伸び（目標 85%）: 余裕があれば増やし、外れたら減らす。1日の変化は +15% まで
    let g = 1;
    if (acc != null) g = acc >= 0.92 ? 1.15 : acc >= 0.88 ? 1.10 : acc >= C.TARGET_ACC - 0.05 ? 1.03 : acc >= 0.72 ? 0.92 : 0.80;
    // 続けられているか（直近 7 日のうち学習した日）。3 日以上あいたら、負担が重いサインとして控えめにする
    const last7 = Object.keys(hist).filter(k => keyToTs(k) >= now - 7 * 86400000 && (rec(hist, k).studied || 0) > 0).length + ((today && today.studied) && !hist[today.date] ? 1 : 0);
    const adherence = clamp(last7 / 7, 0, 1);
    if (adherence < 4 / 7) g *= 0.9;
    return { cap: Math.round(clamp(base * g, C.MIN_CAP, C.MAX_CAP)), acc, base, days: days.length, adherence };
  }

  /**
   * 今日の上限をまとめて決める。Budget.plan の settings にそのまま渡せる。
   * o: { hist, today, now, stats, dueNow, dueSoon }
   */
  function limits(o) {
    o = o || {};
    const now = o.now || Date.now(), today = o.today || {};
    const dueNow = Math.max(0, o.dueNow || 0), dueSoon = Math.max(0, o.dueSoon || 0);
    const d = dailyCap(o.hist, today, now), cap = d.cap, acc = d.acc;
    const sec = secPerCard(o.stats);
    const sessionSize = Math.round(clamp(C.SESSION_SEC / sec, C.SESSION_MIN, C.SESSION_MAX));
    const reviewMax = Math.round(cap * 1.5);
    // 新規: 復習のあとの余力 × 正答率による係数。明日の復習が溢れないように絞る
    const room = Math.max(0, cap - (today.studied || 0) - dueNow);
    const accMult = acc == null ? 0.8 : acc >= 0.92 ? 1 : acc >= 0.88 ? 0.9 : acc >= C.TARGET_ACC - 0.05 ? 0.7 : acc >= 0.72 ? 0.4 : 0.15;
    const tomorrowRoom = Math.max(0, (cap * 1.1 - dueSoon) / 0.9);
    const remainingNew = Math.floor(Math.min(room * accMult, tomorrowRoom));
    const newCardsPerDay = Math.min(cap, (today.newLearned || 0) + remainingNew);
    const retention = dueNow > cap * 1.5 ? 0.85 : dueNow > cap ? 0.88 : 0.9;
    return { sessionSize, newCardsPerDay, reviewMax, retention, leechLimit: C.LEECH, dailyCap: cap, accuracy: acc, baseline: d.base, activeDays: d.days };
  }

  const api = { C, dayKey, recordDay, activeDays, recentAccuracy, secPerCard, dailyCap, limits };
  CK.Load = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
