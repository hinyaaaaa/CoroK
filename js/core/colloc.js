/* CoroK — コロケーション項目の解析と出題（js/core/colloc.js）
   画面にも保存先にも依存しない純粋なロジック。node でもブラウザでも動く（CK.Colloc / module.exports）。
   - phrase の `{{ }}` で囲んだ部分が「隠す語句」。`/` で区切ると別解（`{{make/take}} a decision`）
   - 3種類の問題: recall（見出し語と意味 → 隠した語句）、cloze（例文の空欄）、pick（意味 → 完成形を選ぶ）
   - 入力の判定: 前後の空白除去・全角半角の統一（NFKC）・英字の大文字小文字の無視・`/` の別解 */
(function (root) {
  'use strict';
  const CK = root.CK = root.CK || {};

  const KEYS = ['recall', 'cloze', 'pick'];
  const KEY_LABEL = { recall: '思い出す', cloze: '空欄を埋める', pick: '選ぶ' };
  const MAX_FULLS = 16;

  const norm = s => String(s == null ? '' : s).normalize('NFKC').replace(/[\s\u3000]+/g, ' ').trim().toLowerCase();
  const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const splitAlts = s => String(s).split(/[\/／]/).map(x => x.trim()).filter(Boolean);

  /** `[ ]`（全角も可）で書かれた隠す部分を `{{ }}` に直す。`{{ }}` がすでにあるフレーズには触れない */
  function normalizePhrase(s) {
    const src = String(s == null ? '' : s);
    if (src.indexOf('{{') !== -1) return src;
    return src.replace(/[\[［]([^\[\]［］]+)[\]］]/g, '{{$1}}');
  }

  /** phrase を解析する。戻り値: { ok, parts:[{text, blank, alts?, idx?}], blanks:[{alts}], full } */
  function parse(phrase) {
    const src = normalizePhrase(phrase);
    const parts = [], blanks = [];
    const re = /\{\{([^{}]*)\}\}/g;
    let last = 0, m;
    while ((m = re.exec(src)) !== null) {
      const alts = splitAlts(m[1]);
      if (m.index > last) parts.push({ text: src.slice(last, m.index), blank: false });
      if (alts.length) {
        parts.push({ text: alts[0], blank: true, alts, idx: blanks.length });
        blanks.push({ alts });
      } else {
        parts.push({ text: '', blank: false });           // 中身が空の {{ }} は無視する
      }
      last = m.index + m[0].length;
    }
    if (last < src.length) parts.push({ text: src.slice(last), blank: false });
    const full = parts.map(p => p.text).join('').replace(/[ \t]+/g, ' ').trim();
    return { ok: blanks.length > 0 && full.length > 0, parts, blanks, full };
  }

  /** 別解の組み合わせをすべて並べた完成形（最大 MAX_FULLS 件。先頭は正規の完成形） */
  function fulls(parsed) {
    let acc = [''];
    for (const p of parsed.parts) {
      const opts = p.blank ? p.alts : [p.text];
      const next = [];
      for (const a of acc) for (const o of opts) { next.push(a + o); if (next.length >= MAX_FULLS) break; }
      acc = next.slice(0, MAX_FULLS);
    }
    return acc.map(s => s.replace(/[ \t]+/g, ' ').trim());
  }

  const isValid = item => !!(item && item.kind === 'colloc' && parse(item.phrase).ok);
  const judgeBlank = (input, alts) => { const a = norm(input); return !!a && alts.some(x => norm(x) === a); };
  const judgeBlanks = (inputs, parsed) => parsed.blanks.length === inputs.length && parsed.blanks.every((b, i) => judgeBlank(inputs[i], b.alts));
  const judgeFull = (input, parsed) => { const a = norm(input); return !!a && fulls(parsed).some(f => norm(f) === a); };

  /* ---- 例文の空欄 ------------------------------------------------------------
     例文のなかから完成形を探し、その中の「隠す部分」だけを空欄にする。見つからなければ null。 */
  function clozeFromExample(example, parsed) {
    const ex = String(example || '');
    if (!ex) return null;
    for (const f of fulls(parsed)) {
      const at = ex.search(new RegExp(esc(f), 'i'));
      if (at < 0) continue;
      // 完成形のなかで、隠す部分がどこにあたるか（別解を選んだ形に合わせて位置を数える）
      const pieces = []; let off = 0, ok = true;
      for (const p of parsed.parts) {
        const hit = p.blank ? p.alts.find(a => norm(f.slice(off, off + a.length)) === norm(a)) : (norm(f.slice(off, off + p.text.length)) === norm(p.text) ? p.text : undefined);
        if (hit === undefined) { ok = false; break; }
        pieces.push({ text: ex.slice(at + off, at + off + hit.length), blank: p.blank, alts: p.alts, idx: p.idx });
        off += hit.length;
      }
      if (!ok) continue;
      const segs = [];
      if (at > 0) segs.push({ text: ex.slice(0, at), blank: false });
      pieces.forEach(p => segs.push(p));
      const tail = ex.slice(at + f.length);
      if (tail) segs.push({ text: tail, blank: false });
      return mergeText(segs);
    }
    if (parsed.blanks.length === 1) {   // 完成形ごとは無いが、隠す語句だけなら単語として見つかる場合
      for (const a of parsed.blanks[0].alts) {
        const m = new RegExp('(^|[^A-Za-z0-9_])(' + esc(a) + ')(?![A-Za-z0-9_])', 'i').exec(ex);
        if (!m) continue;
        const at = m.index + m[1].length;
        const segs = [];
        if (at > 0) segs.push({ text: ex.slice(0, at), blank: false });
        segs.push({ text: ex.slice(at, at + a.length), blank: true, alts: parsed.blanks[0].alts, idx: 0 });
        const tail = ex.slice(at + a.length);
        if (tail) segs.push({ text: tail, blank: false });
        return mergeText(segs);
      }
    }
    return null;
  }
  function mergeText(segs) {
    const out = [];
    for (const s of segs) {
      const l = out[out.length - 1];
      if (!s.blank && l && !l.blank) l.text += s.text; else out.push(Object.assign({}, s));
    }
    return out;
  }

  /* ---- 誤答の選択肢 ----------------------------------------------------------- */
  function shuffled(a, rng) {
    const r = rng || Math.random, x = a.slice();
    for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = x[i]; x[i] = x[j]; x[j] = t; }
    return x;
  }
  /** 同じデッキの別項目から誤答を集める。同じ見出し語を優先する。valueOf(parsed, item) が空文字なら使わない */
  function distractors(item, pool, valueOf, avoid, count, rng) {
    const same = [], other = [];
    const head = norm(item.head);
    for (const it of pool) {
      if (!it || String(it.id) === String(item.id) || it.kind !== 'colloc' || it.held) continue;
      const p = parse(it.phrase); if (!p.ok) continue;
      (head && norm(it.head) === head ? same : other).push(valueOf(p, it));
    }
    const seen = new Set(avoid.map(norm)); const out = [];
    for (const v of shuffled(same, rng).concat(shuffled(other, rng))) {
      const k = norm(v); if (!k || seen.has(k)) continue;
      seen.add(k); out.push(v); if (out.length >= count) break;
    }
    return out;
  }

  /** 1つの項目の1種類の問題を作る。ctx: { pool, format:'choice'|'input', rng } */
  function build(item, key, ctx) {
    ctx = ctx || {};
    const parsed = parse(item.phrase);
    if (!parsed.ok) return null;
    const q = { kind: 'colloc', key, itemId: item.id, deckId: item.deckId, head: item.head || '', trans: item.trans || '', memo: item.memo || '', full: parsed.full, segs: null, answers: null, choices: null, format: 'input', label: KEY_LABEL[key] || '' };
    const wantChoice = ctx.format !== 'input';
    if (key === 'pick') {
      const answers = fulls(parsed);
      q.answers = answers; q.display = answers[0];
      if (wantChoice) {
        const ds = distractors(item, ctx.pool || [], (p) => p.full, answers, 3, ctx.rng);
        if (ds.length >= 3) { q.format = 'choice'; q.choices = shuffled([answers[0]].concat(ds), ctx.rng); }
      }
      return q;
    }
    let segs = null;
    if (key === 'cloze') segs = clozeFromExample(item.example, parsed);
    q.cloze = !!segs;                                  // 例文から作れたか（false のときは完成形の空欄で代用）
    q.segs = segs || parsed.parts.map(p => Object.assign({}, p));
    if (key === 'cloze' && segs && item.example) q.example = item.example;
    q.answers = parsed.blanks.map(b => b.alts);
    q.display = parsed.blanks.map(b => b.alts[0]).join(' / ');
    if (wantChoice && parsed.blanks.length === 1) {
      const correct = parsed.blanks[0].alts;
      const ds = distractors(item, ctx.pool || [], (p) => (p.blanks.length === 1 ? p.blanks[0].alts[0] : ''), correct, 3, ctx.rng);
      if (ds.length >= 3) { q.format = 'choice'; q.choices = shuffled([correct[0]].concat(ds), ctx.rng); }
    }
    return q;
  }

  /** 答えの判定。q.format が choice のとき input は選んだ文字列、input のとき文字列の配列（空欄ごと）または pick の完成形 */
  function judge(q, input) {
    if (q.key === 'pick') return q.answers.some(a => norm(a) === norm(Array.isArray(input) ? input.join(' ') : input));
    const arr = Array.isArray(input) ? input : [input];
    if (arr.length !== q.answers.length) return false;
    return q.answers.every((alts, i) => judgeBlank(arr[i], alts));
  }

  const api = { KEYS, KEY_LABEL, norm, normalizePhrase, parse, fulls, isValid, judgeBlank, judgeBlanks, judgeFull, judge, clozeFromExample, distractors, build };
  CK.Colloc = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
