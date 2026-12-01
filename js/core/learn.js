/* CoroK — 学習の自動判断（js/core/learn.js）。docs/MEMORY_DESIGN.md
   ユーザーがするのは「問題を解く」ことだけ。自信度や「わかった／わからない」は入力させない。
   ここは、そのために システムが自分で決める部分を集めた純粋なロジック（画面にも保存先にも依存しない）。
     1. 段階（stage）  : 記録された学習状態（FSRS の安定性・直前の正誤）から、その問題をどの形で出すか
     2. 答え方・向き   : 段階が低い問題は 4択（見分ける）、段階が上がったら 入力（思い出す）。単語は 単語→意味 から 意味→単語 へ
     3. 採点（Hard/Good/Easy）: 回答にかかった時間を、その人自身の速さで補正して決める
     4. 紛らわしい誤答 : 長さと文字種が近い選択肢を選ぶ（正解を長さだけで当てられないように）
   node でもブラウザでも動く（CK.Learn / module.exports）。 */
(function (root) {
  'use strict';
  const CK = root.CK = root.CK || {};
  const SRS = () => root.CK.SRS;

  /* ---- 1. 段階 ----------------------------------------------------------------
     安定性（記憶が 90% まで落ちる日数）が、種類ごとの境目を超えたら「思い出す」段階。
     直前に間違えた（retry）・やり直し中（state 1/3）は、いつでも「見分ける」段階に戻す。 */
  const PRODUCE_AT = {            // 入力で答えさせはじめる安定性（日）
    'word:main': 4, 'colloc:recall': 4, 'colloc:cloze': 5, 'colloc:pick': 10,
    'term:recall': 6, 'term:define': Infinity,    // 用語 → 説明 は、長い文を打たせないので 4択のまま
  };
  const kindOf = item => (item && item.kind === 'colloc' ? 'colloc' : item && item.kind === 'term' ? 'term' : 'word');
  const slot = (item, key) => kindOf(item) + ':' + key;

  /** 'new'（まだ一度も出していない）| 'learn'（見分ける段階）| 'produce'（思い出す段階） */
  function stage(item, key, st) {
    if (!st || st.state === 0) return 'new';
    if (st.retry === 1 || st.state === 1 || st.state === 3) return 'learn';
    return (st.stability || 0) >= (PRODUCE_AT[slot(item, key)] || 4) ? 'produce' : 'learn';
  }

  /* ---- 2. 答え方・向き ------------------------------------------------------------ */
  /** pref: 'auto' | 'choice' | 'input'。戻り値: 'choice' | 'input' */
  function formatFor(item, key, st, pref) {
    if (kindOf(item) === 'term' && key === 'define') return 'choice';
    if (pref === 'choice' || pref === 'input') return pref;
    return stage(item, key, st) === 'produce' ? 'input' : 'choice';
  }
  /** 単語の向き。pref: 'auto' | 'm2w'（意味→単語）| 'w2m'（単語→意味）。
      auto: 見分ける段階は 単語→意味（読んで意味がわかるか）、思い出す段階は 意味→単語（自分で出せるか）。
      入力式のときは、日本語の意味を打たせない（変換の手間と、表記ゆれで正解が不安定になるため）ので、常に 意味→単語。 */
  function directionFor(item, key, st, pref, format) {
    if (pref === 'm2w' || pref === 'w2m') return pref;
    if (format === 'input') return 'm2w';
    return stage(item, key, st) === 'produce' ? 'm2w' : 'w2m';
  }

  /* ---- 3. 採点 ------------------------------------------------------------------ */
  const SPEED_MIN_N = 12;                   // これ以上たまるまでは、標準の速さで判定する
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  /** 標準の速さでの「ふつう」の回答時間（ミリ秒）と、Easy / Hard の境目。
      o: { format, readLen（読む文字数）, answerLen（入力式の正解の文字数） } */
  function baseline(o) {
    const L = Math.max(1, o.readLen || 20);
    if (o.format === 'choice') {
      const easy = 1400 + 55 * L, hard = 5000 + 250 * L;     // L=20 のとき 2.5 秒 / 10 秒
      return { easy, hard, typical: Math.sqrt(easy * hard) };
    }
    const base = 1200 + 260 * Math.max(1, o.answerLen || 1) + 30 * Math.max(0, L - 10);
    const easy = base * 0.55, hard = base * 2.4;
    return { easy, hard, typical: Math.sqrt(easy * hard) };
  }
  /** その人の速さの係数（1 = 標準）。stats['speed:' + format] = { n, ema }（ema は 回答時間 ÷ 標準のふつうの時間） */
  function speedFactor(stats, format) {
    const s = stats && stats['speed:' + format];
    if (!s || !(s.n >= SPEED_MIN_N) || !isFinite(s.ema)) return 1;
    return clamp(s.ema, 0.5, 2.2);
  }
  /** 正解した回答の時間を、速さの記録に足す（指数移動平均）。戻り値: 新しい記録（stats は書き換えない） */
  function nextSpeed(stats, format, ms, o) {
    const prev = (stats && stats['speed:' + format]) || { n: 0, ema: 1 };
    const ratio = clamp(ms / baseline(Object.assign({ format }, o)).typical, 0.2, 4);
    const n = Math.min(400, (prev.n || 0) + 1);
    const a = n <= SPEED_MIN_N ? 1 / n : 0.06;                 // 最初は平均、そのあとはゆっくり追従
    return { n, ema: Math.round(((prev.ema || 1) * (1 - a) + ratio * a) * 1000) / 1000 };
  }

  /** 正解のときの評価 2（Hard）/ 3（Good）/ 4（Easy）。不正解は呼び出し側で 1（Again）。
      o: { ms, format, readLen, answerLen, stats, prevStability, isNew, hiddenMs }
      - 画面が裏に回っていた回答は、時間があてにならないので Good
      - 4択の正解は当てずっぽうの可能性があるので、記憶がまだ弱い（安定性 3 日未満・新規）うちは Good まで
        （入力式の正解は、当てずっぽうでは出せないので、速ければ Easy まで） */
  function autoGrade(o) {
    if ((o.hiddenMs || 0) > 800) return 3;
    const b = baseline(o), f = speedFactor(o.stats, o.format);
    let g = o.ms <= b.easy * f ? 4 : o.ms <= b.hard * f ? 3 : 2;
    if (o.format === 'choice' && g === 4 && (o.isNew || (o.prevStability || 0) < 3)) g = 3;
    return g;
  }

  /* ---- 4. 紛らわしい誤答 ------------------------------------------------------- */
  const script = s => { s = String(s); const jp = (s.match(/[\u3040-\u30ff\u3400-\u9fff]/g) || []).length; return jp * 2 >= Array.from(s).length ? 'j' : 'l'; };
  const norm = s => String(s == null ? '' : s).normalize('NFKC').replace(/[\s\u3000]+/g, ' ').trim().toLowerCase();
  function shuffled(a, rng) { const r = rng || Math.random, x = a.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = x[i]; x[i] = x[j]; x[j] = t; } return x; }

  /** 正解に長さ・文字種が近い順に候補を並べ、近い上位から count 個を選ぶ（毎回同じにならないよう、上位 count×2 件の中でくじ引き）。
      candidates: 文字列の配列。正解と同じ文字列・重複は除く */
  function pickSimilar(correct, candidates, count, rng) {
    const c = String(correct), cl = Array.from(c).length, cs = script(c);
    const seen = new Set([norm(c)]); const pool = [];
    for (const v of candidates) {
      const k = norm(v); if (!k || seen.has(k)) continue;
      seen.add(k);
      const len = Array.from(String(v)).length;
      pool.push({ v: String(v), d: Math.abs(len - cl) / Math.max(cl, len, 1) + (script(v) === cs ? 0 : 1) });
    }
    pool.sort((a, b) => a.d - b.d);
    return shuffled(pool.slice(0, Math.max(count, count * 2)), rng).slice(0, count).map(x => x.v);
  }

  const api = { PRODUCE_AT, kindOf, stage, formatFor, directionFor, baseline, speedFactor, nextSpeed, autoGrade, pickSimilar, SPEED_MIN_N };
  CK.Learn = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
