/* CoroK — 用語（js/core/term.js）
   用語 ＝ 「用語」と「説明（定義）」の組。科目の重要語・専門用語・英語の定義など、意味のまとまりを覚える項目。
   画面にも保存先にも依存しない純粋なロジック（CK.Term / module.exports）。
   - 項目: { kind:'term', term:'DNA|デオキシリボ核酸', trans:'説明', memo }   `term` の `|` は別の言い方（略称・正式名称など）
   - 2種類の問題（項目ごとに別々に記録・復習する）
       define : 用語 → 説明（4択。長い文章を打たせない。先に出る＝見分ける）
       recall : 説明 → 用語（4択 → 入力。思い出す）
   - 入力の判定: 全角半角・大文字小文字・空白の違いを無視。別の言い方（`|`）はどれでも正解 */
(function (root) {
  'use strict';
  const CK = root.CK = root.CK || {};
  const L = () => root.CK.Learn;

  const KEYS = ['define', 'recall'];
  const KEY_LABEL = { define: '説明を選ぶ', recall: '用語を思い出す' };

  const norm = s => String(s == null ? '' : s).normalize('NFKC').replace(/[\s\u3000・･]+/g, '').toLowerCase();
  const alts = s => String(s == null ? '' : s).split(/[|｜]/).map(x => x.trim()).filter(Boolean);
  /** 用語の解析: { ok, main（表示する形）, alts } */
  function parse(term) { const a = alts(term); return { ok: a.length > 0, main: a[0] || '', alts: a }; }
  const isValid = item => !!(item && item.kind === 'term' && parse(item.term).ok && String(item.trans || '').trim());
  const judgeTerm = (input, p) => { const a = norm(input); return !!a && p.alts.some(x => norm(x) === a); };

  function shuffled(a, rng) { const r = rng || Math.random, x = a.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = x[i]; x[i] = x[j]; x[j] = t; } return x; }

  /** 同じ単語帳の別の用語から、紛らわしい誤答を集める。valueOf(item) が空なら使わない */
  function distractors(item, pool, valueOf, correct, count, rng, avoid) {
    const vals = [], skip = new Set((avoid || []).map(norm));
    for (const it of pool || []) {
      if (!it || String(it.id) === String(item.id) || it.kind !== 'term' || it.held || !isValid(it)) continue;
      const v = valueOf(it); if (v && !skip.has(norm(v))) vals.push(v);
    }
    return L().pickSimilar(correct, vals, count, rng);
  }

  /** 1つの項目の1種類の問題を作る。ctx: { pool, format:'choice'|'input', rng }。作れなければ null */
  function build(item, key, ctx) {
    ctx = ctx || {};
    const p = parse(item.term); if (!p.ok || !String(item.trans || '').trim()) return null;
    const q = { kind: 'term', key, itemId: item.id, deckId: item.deckId, memo: item.memo || '', trans: String(item.trans).trim(), term: p.main, alts: p.alts, display: p.main, choices: null, format: 'input', label: KEY_LABEL[key] || '' };
    const wantChoice = ctx.format !== 'input';
    if (key === 'define') {
      // 用語 → 説明（4択）。誤答にできる説明が無い（この単語帳に用語が1つだけ）ときは、説明 → 用語に切り替える
      const ds = distractors(item, ctx.pool, it => String(it.trans).trim(), q.trans, 3, ctx.rng);
      if (!ds.length) return build(item, 'recall', { pool: ctx.pool, format: 'input', rng: ctx.rng });
      q.format = 'choice'; q.mode = 'define'; q.text = p.main; q.display = q.trans; q.correct = q.trans;
      q.choices = shuffled([q.trans].concat(ds), ctx.rng);
      return q;
    }
    q.mode = 'recall'; q.text = q.trans; q.correct = p.main;
    if (wantChoice) {
      const ds = distractors(item, ctx.pool, it => parse(it.term).main, p.main, 3, ctx.rng, p.alts);
      if (ds.length >= 3) { q.format = 'choice'; q.choices = shuffled([p.main].concat(ds), ctx.rng); }
    }
    return q;
  }

  /** 答えの判定。choice のとき input は選んだ文字列、input のとき入力した文字列 */
  function judge(q, input) {
    const v = Array.isArray(input) ? input[0] : input;
    if (q.mode === 'define') return norm(v) === norm(q.correct);
    return judgeTerm(v, { alts: q.alts });
  }

  const api = { KEYS, KEY_LABEL, norm, parse, isValid, judgeTerm, distractors, build, judge };
  CK.Term = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
