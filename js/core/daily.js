/* CoroK — 1日の記録（js/core/daily.js）。docs/IMPLEMENTATION.md 5.4（Temper 連携の下準備）
   ・端末内の「今日の集計」（新規・復習の数、所要時間）と、学習の連続日数を持つ
   ・cr_daily/{yyyy-mm-dd} = { date, studied, newLearned, minutes, streak, updatedAt, planned, remaining, minutesLeft, due } を作る（v1.16.0 で下の4つを追加）
       planned     … 今日の学習量の目安（問題数。js/core/load.js が自動で決めた dailyCap）
       remaining   … 今日あとどれだけ（問題数。planned − studied、0 以上）
       minutesLeft … remaining を、その人の回答の速さで分に直したもの（Temper が「今日の負荷」に足す）
       due         … いま期限が来ている復習の数
   ・CoroK が書き、Temper が読む（docs/SYNC_SETUP.md「Temper との連携」）*/
(function (root) {
  'use strict';
  const CK = root.CK = root.CK || {};
  const B = () => root.CK.Budget;

  const emptyToday = date => ({ date, studied: 0, newLearned: 0, reviewed: 0, seconds: 0, correct: 0, sessions: 0 });
  const prevDay = date => { const [y, m, d] = date.split('-').map(Number); return B().dayKey(new Date(y, m - 1, d - 1).getTime()); };

  /** 日付が変わっていたら今日の集計を空にする */
  function rollover(today, now) {
    const k = B().dayKey(now);
    return today && today.date === k ? today : emptyToday(k);
  }
  /** 連続日数を更新する。streak: { last, count } */
  function bumpStreak(streak, date) {
    const s = streak && typeof streak === 'object' ? streak : { last: '', count: 0 };
    if (s.last === date) return s;
    return { last: date, count: s.last === prevDay(date) ? s.count + 1 : 1 };
  }
  /** セッションの結果を今日の集計へ足す。res: { studied, newLearned, reviewed, correct, seconds } */
  function addSession(today, streak, res, now) {
    const t = Object.assign({}, rollover(today, now));
    t.studied += res.studied || 0; t.newLearned += res.newLearned || 0; t.reviewed += res.reviewed || 0;
    t.correct += res.correct || 0; t.seconds += res.seconds || 0; t.sessions += 1;
    return { today: t, streak: bumpStreak(streak, t.date) };
  }
  /** cr_daily の文書 */
  const nn = (v, hi) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(0, Math.round(v))) : 0; };
  /** extra: { planned, secPerCard, due }（省略可）。minutesLeft はここで計算する */
  function record(today, streak, now, extra) {
    const x = extra || {};
    const planned = nn(x.planned, 100000), remaining = Math.max(0, planned - (today.studied || 0));
    return {
      date: today.date, studied: today.studied, newLearned: today.newLearned,
      minutes: Math.round(today.seconds / 60), streak: streak ? streak.count : 0, updatedAt: now,
      planned, remaining, minutesLeft: nn(remaining * (Number(x.secPerCard) > 0 ? Number(x.secPerCard) : 15) / 60, 1440), due: nn(x.due, 100000),
    };
  }
  const api = { emptyToday, rollover, bumpStreak, addSession, record, prevDay };
  CK.Daily = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
