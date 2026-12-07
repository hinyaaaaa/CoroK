/* CoroK — データの出し入れ（js/core/io.js）
   画面にも保存先にも依存しない純粋なロジック。node でもブラウザでも動く（CK.IO / module.exports）。
   - バックアップ JSON の組み立て・読み取り（形式の判定、schemaVersion の変換、VocaAir の旧形式の読み取り）
   - 取り込みの計画（プレビュー用の件数と、反映後の中身）。既定は「追加のみ」
   - 表（CSV / XLSX）の行の読み取り（書き出しは v1.16.0 で廃止）
   VocaAir の app.js の cleanDeck / cleanWord / cleanSettings / sanitizeBackup / repairDuplicateWordIds を移して拡張したもの。 */
(function (root) {
  'use strict';
  const CK = root.CK = root.CK || {};

  const FORMAT = 'corok-backup';
  const SCHEMA = 2;                       // いまの schemaVersion（2: 項目の種類に 用語 `term` を追加）
  const MAX_DECKS = 2000, MAX_ITEMS = 100000;
  const KINDS = ['word', 'colloc', 'term'];

  /* schemaVersion ごとの変換。MIGRATIONS[v - 1] は「版 v のデータ → 版 v+1 のデータ」。
     版を上げるときは、ここに 1 つ足す（古い版は順に新しい版まで変換される）。
       1 → 2: 項目の種類に 用語（term）が増えただけで、既存の項目は変わらない（古いアプリが用語を単語と取り違えないよう、版を分けた） */
  let _schema = SCHEMA;
  let _migrations = [d => d];

  const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isNum = v => typeof v === 'number' && isFinite(v);
  const isStr = v => typeof v === 'string';
  const clone = v => JSON.parse(JSON.stringify(v));

  /* ---- 無害化 -------------------------------------------------------------
     単語帳IDなどは画面の onclick に埋め込まれるため、id 系は数値だけを受け付ける。
     そのほかの知らないフィールドは捨てずに残す（文字列・数値・真偽値と、深さ4までの入れ子）。 */
  function safeVal(v, depth) {
    if (isStr(v)) return v.slice(0, 5000);
    if (isNum(v) || typeof v === 'boolean') return v;
    if (depth >= 4) return undefined;
    if (Array.isArray(v)) {
      if (v.length > 200) return undefined;
      const a = v.map(x => safeVal(x, depth + 1));
      return a.some(x => x === undefined) ? undefined : a;
    }
    if (isObj(v)) {
      const keys = Object.keys(v);
      if (keys.length > 100) return undefined;
      const r = {};
      for (const k of keys) {
        if (BAD_KEYS.has(k)) continue;
        const s = safeVal(v[k], depth + 1);
        if (s !== undefined) r[k] = s;
      }
      return r;
    }
    return undefined;     // null / undefined / 関数 などは捨てる
  }
  function keep(o) {
    const r = {};
    for (const k of Object.keys(o)) {
      if (BAD_KEYS.has(k)) continue;
      const s = safeVal(o[k], 0);
      if (s !== undefined) r[k] = s;
    }
    return r;
  }

  /* fill=true: 欠けている種類・名前などを補う（書き出し・取り込み用）。
     fill=false: 補わない（同期用。端末に保存済みのデータを不用意に書き換えて、全件を再送しないため） */
  function cleanDeck(d, fill) {
    if (!isObj(d) || !isNum(d.id)) return null;
    const x = keep(d);
    if (!isStr(x.name)) x.name = '';
    if (!isNum(x.createdAt)) x.createdAt = Date.now();
    if (fill && x.kind !== 'mixed') x.kind = 'mixed';
    return x;
  }
  function cleanItem(w, fill) {
    if (!isObj(w) || !isNum(w.id) || !isNum(w.deckId)) return null;
    const x = keep(w);
    const colloc = x.kind === 'colloc', term = x.kind === 'term';
    if (fill) x.kind = colloc ? 'colloc' : term ? 'term' : 'word';
    else if ('kind' in x && !KINDS.includes(x.kind)) delete x.kind;
    x.trans = isStr(x.trans) ? x.trans : '';
    x.memo = isStr(x.memo) ? x.memo : '';
    if (colloc) {
      x.phrase = isStr(x.phrase) ? x.phrase : '';
      for (const k of ['example', 'head']) if (k in x && !isStr(x[k])) delete x[k];
    } else if (term) {
      x.term = isStr(x.term) ? x.term : '';
    } else {
      x.word = isStr(x.word) ? x.word : '';
    }
    return x;
  }
  /* v1.16.0: 設定で選べるものを無くした（学習量・背景の暗さ・音・次へ進む方法は自動／固定）。
     古いバックアップや、古い版の端末から同期で届く値は、読み捨てる（端末ごとに自動で決まるため、持ち込まない） */
  const OBSOLETE_SETTINGS = ['dim', 'newCardsPerDay', 'sessionSize', 'reviewMax', 'retention', 'leechLimit', 'soundOn', 'wrongHold'];
  function cleanSettings(s) {
    if (!isObj(s)) return null;
    const x = keep(s);
    OBSOLETE_SETTINGS.forEach(k => { delete x[k]; });
    return x;
  }
  function cleanJourney(j) {
    const out = { destProgress: {} };
    if (isObj(j) && isObj(j.destProgress)) {
      for (const k of Object.keys(j.destProgress)) {
        if (BAD_KEYS.has(k) || !/^\d+$/.test(k)) continue;
        const v = j.destProgress[k];
        if (isObj(v) && isNum(v.current) && isNum(v.next)) out.destProgress[k] = { current: v.current, next: v.next };
      }
    }
    return out;
  }

  /** 重複しているIDを振り直す（最初の1件は元のIDのまま）。並び順だけで決まるので、同じデータなら結果も同じ */
  function repairDuplicateIds(items) {
    const used = new Set(items.map(w => String(w.id)));
    const seen = new Set();
    let fixed = 0;
    for (const w of items) {
      const key = String(w.id);
      if (!seen.has(key)) { seen.add(key); continue; }
      let cand, j = 1;
      do { cand = Number(w.id) + 0.0005 * j; j++; } while (used.has(String(cand)));
      used.add(String(cand));
      w.id = cand;
      fixed++;
    }
    return fixed;
  }

  /* ---- バックアップ JSON ----------------------------------------------------- */
  function buildBackup(o) {
    const decks = (o.decks || []).map(d => cleanDeck(d, true)).filter(Boolean);
    const items = (o.items || []).map(w => cleanItem(w, true)).filter(Boolean);
    return {
      format: FORMAT,
      schemaVersion: _schema,
      appVersion: o.appVersion || '',
      exportedAt: o.exportedAt || new Date().toISOString(),
      decks,
      items,
      settings: o.settings && isObj(o.settings) ? (cleanSettings(o.settings) || {}) : {},
      journey: cleanJourney(o.journey),
    };
  }

  /** ファイルの形式を判定する。'corok' | 'vocaair' | null */
  function detectFormat(data) {
    if (!isObj(data)) return null;
    if (data.format === FORMAT) return 'corok';
    if (data.app === 'VocaAir' || (Array.isArray(data.decks) && Array.isArray(data.words) && !('format' in data))) return 'vocaair';
    return null;
  }

  const fail = (reason) => ({ ok: false, reason });

  /** バックアップ（JSON 文字列またはオブジェクト）を読み取る。反映はしない。
      戻り値: { ok, format, schemaVersion, data:{decks,items,settings,journey}, errors:[{where,index,reason}], warnings:[] } */
  function parseBackup(input) {
    let data = input;
    if (typeof input === 'string') {
      try { data = JSON.parse(input.replace(/^\uFEFF/, '')); } catch (e) { return fail('JSON として読み取れませんでした'); }
    }
    const format = detectFormat(data);
    if (!format) return fail('CoroK / VocaAir のバックアップ形式ではありません');
    const warnings = [];
    let src, schemaVersion;
    if (format === 'corok') {
      schemaVersion = data.schemaVersion;
      if (!Number.isInteger(schemaVersion) || schemaVersion < 1) return fail('schemaVersion が正しくありません');
      if (schemaVersion > _schema) return fail('新しい版の CoroK（schemaVersion ' + schemaVersion + '）で書き出されたファイルです。アプリを更新してから取り込んでください');
      let d = data;
      try { for (let v = schemaVersion; v < _schema; v++) d = _migrations[v - 1](d); }
      catch (e) { return fail('古い形式の変換に失敗しました（' + (e && e.message || e) + '）'); }
      if (schemaVersion < _schema) warnings.push('schemaVersion ' + schemaVersion + ' のファイルを ' + _schema + ' に変換しました');
      src = d;
    } else {
      schemaVersion = Number.isInteger(data.version) ? data.version : 1;
      src = { decks: data.decks, items: data.words, settings: data.settings, journey: {} };
    }
    if (!Array.isArray(src.decks) || !Array.isArray(src.items)) return fail('単語帳または項目の一覧がありません');
    if (src.decks.length > MAX_DECKS || src.items.length > MAX_ITEMS) return fail('件数が多すぎます（単語帳 ' + MAX_DECKS + ' 件・項目 ' + MAX_ITEMS + ' 件まで）');

    const errors = [];
    const decks = [], items = [];
    const deckIds = new Set();
    src.decks.forEach((d, i) => {
      const x = cleanDeck(d, true);
      if (!x) { errors.push({ where: 'decks', index: i, reason: 'id が数値ではありません' }); return; }
      if (deckIds.has(String(x.id))) { errors.push({ where: 'decks', index: i, reason: '単語帳の id が重複しています' }); return; }
      deckIds.add(String(x.id)); decks.push(x);
    });
    src.items.forEach((w, i) => {
      const x = cleanItem(w, true);
      if (!x) { errors.push({ where: 'items', index: i, reason: 'id または deckId が数値ではありません' }); return; }
      if (!deckIds.has(String(x.deckId))) { errors.push({ where: 'items', index: i, reason: '属する単語帳がありません' }); return; }
      items.push(x);
    });
    const fixed = repairDuplicateIds(items);
    if (fixed) warnings.push('重複していた項目の id を ' + fixed + ' 件振り直しました');
    return {
      ok: true, format, schemaVersion,
      data: { decks, items, settings: isObj(src.settings) ? cleanSettings(src.settings) : null, journey: cleanJourney(src.journey) },
      errors, warnings,
    };
  }

  /* ---- 取り込みの計画 ---------------------------------------------------------
     mode 'add'（既定）: いまのデータには手を付けず、新しい単語帳・項目だけを足す。
        - 単語帳: id と名前が同じなら同じ単語帳に合流。id だけ同じで名前が違えば id を振り直す
        - 項目: 同じ単語帳・同じ種類・同じ中身（見出しと意味）なら重複として取り込まない。
                id だけ同じで中身が違えば id を振り直す
     mode 'replace': ファイルの内容に置き換える（呼び出し側が確認を取ること） */
  const norm = s => String(s == null ? '' : s).trim().normalize('NFKC').toLowerCase();
  const kindOf = it => (it && it.kind === 'colloc' ? 'colloc' : it && it.kind === 'term' ? 'term' : 'word');
  const mainText = it => (it.kind === 'colloc' ? it.phrase : it.kind === 'term' ? it.term : it.word);
  const contentKey = (deckId, it) => [String(deckId), kindOf(it)[0], norm(mainText(it)), norm(it.trans)].join('\u0001');

  function planImport(current, incoming, mode) {
    mode = mode === 'replace' ? 'replace' : 'add';
    const cur = { decks: current.decks || [], items: current.items || [] };
    const summary = { decks: { new: 0, merged: 0, reid: 0 }, items: { new: 0, duplicate: 0, reid: 0 }, removed: { decks: 0, items: 0 } };

    if (mode === 'replace') {
      summary.decks.new = incoming.decks.length; summary.items.new = incoming.items.length;
      summary.removed.decks = cur.decks.length; summary.removed.items = cur.items.length;
      return { mode, decks: clone(incoming.decks), items: clone(incoming.items), settings: incoming.settings ? clone(incoming.settings) : null,
        journey: clone(incoming.journey || { destProgress: {} }), summary };
    }

    const usedDecks = new Set(cur.decks.map(d => String(d.id)));
    const deckMap = new Map();         // ファイル側の単語帳 id → 反映後の id
    const newDeckIds = new Set();      // 新しく作る単語帳（旅の進み具合を持ち込む対象）
    const decks = cur.decks.slice();
    for (const d of incoming.decks) {
      const same = cur.decks.find(x => String(x.id) === String(d.id));
      if (same && String(same.name).trim() === String(d.name).trim()) { deckMap.set(String(d.id), same.id); summary.decks.merged++; continue; }
      const x = clone(d);
      if (usedDecks.has(String(x.id))) { let n = Number(x.id); do { n += 1; } while (usedDecks.has(String(n))); x.id = n; summary.decks.reid++; }
      usedDecks.add(String(x.id)); deckMap.set(String(d.id), x.id); newDeckIds.add(String(d.id));
      decks.push(x); summary.decks.new++;
    }
    const usedItems = new Set(cur.items.map(w => String(w.id)));
    const keys = new Set(cur.items.map(w => contentKey(w.deckId, w)));
    const items = cur.items.slice();
    for (const it of incoming.items) {
      const deckId = deckMap.get(String(it.deckId));
      const x = clone(it); x.deckId = deckId;
      const key = contentKey(deckId, x);
      if (keys.has(key)) { summary.items.duplicate++; continue; }
      if (usedItems.has(String(x.id))) {
        let c, j = 1; do { c = Number(it.id) + 0.0005 * j; j++; } while (usedItems.has(String(c)));
        x.id = c; summary.items.reid++;
      }
      usedItems.add(String(x.id)); keys.add(key); items.push(x); summary.items.new++;
    }
    const journey = { destProgress: {} };
    const dp = (incoming.journey && incoming.journey.destProgress) || {};
    for (const k of Object.keys(dp)) if (newDeckIds.has(k)) journey.destProgress[String(deckMap.get(k))] = dp[k];
    return { mode, decks, items, settings: null, journey, summary };
  }

  /* ---- 表（CSV / XLSX）の読み取り ------------------------------------------------
     v1.16.0 で「表で書き出す」を廃止した（読み取りだけ残す）。完全な保存は JSON のバックアップ（設定 → バックアップ）。
     取り込みの列構成:
       単語      : A=No, B=単語,    C=意味, D=メモ
       コロケーション    : A=No, B=フレーズ（隠す部分を {{ }} で囲む）, C=意味, D=例文, E=見出し語（任意）, F=メモ
       用語      : A=No, B=用語（別の言い方は | で区切る）, C=説明, D=メモ */
  const KIND_LABEL = { word: '単語', colloc: 'コロケーション', term: '用語' };
  const str = v => (v == null ? '' : String(v));

  /** 区切り文字の判別（v2.0.0）: カンマ・タブ・セミコロンのうち、引用符の外で、先頭の行ごとの数がいちばん揃っているもの。
      Excel からの貼り付けはタブ、欧州の Excel はセミコロン。揃いが同じなら、カンマ→タブ→セミコロンの順 */
  function detectDelimiter(text) {
    const lines = String(text).replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).filter(l => l.trim() !== '').slice(0, 30);
    let best = ',', bestScore = -1;
    [',', '\t', ';'].forEach(d => {
      const counts = lines.map(l => { let q = false, n = 0; for (const c of l) { if (c === '"') q = !q; else if (c === d && !q) n++; } return n; });
      const withAny = counts.filter(n => n > 0);
      if (!withAny.length) return;
      const mode = withAny.sort((a, b) => a - b)[Math.floor(withAny.length / 2)];
      const same = counts.filter(n => n === mode).length;
      const score = same * 1000 + Math.min(mode, 20) * (withAny.length > 1 ? 10 : 1);   // 行の揃い方を優先し、列の多さは補助
      if (score > bestScore) { bestScore = score; best = d; }
    });
    return best;
  }
  /** バイト列 → 文字列。BOM があればそれに従い、無ければ UTF-8（不正なバイトがあれば Shift_JIS → EUC-JP）で読む。
      日本の Excel の「CSV」は Shift_JIS が既定なので、UTF-8 前提では文字化けする。戻り値: { text, encoding } */
  function decodeText(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const dec = (label, fatal) => { try { return new TextDecoder(label, { fatal: !!fatal }).decode(u8); } catch (e) { return null; } };
    if (u8.length >= 3 && u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) return { text: dec('utf-8').replace(/^\uFEFF/, ''), encoding: 'UTF-8' };
    if (u8.length >= 2 && u8[0] === 0xFF && u8[1] === 0xFE) return { text: dec('utf-16le'), encoding: 'UTF-16' };
    if (u8.length >= 2 && u8[0] === 0xFE && u8[1] === 0xFF) return { text: dec('utf-16be'), encoding: 'UTF-16' };
    let t = dec('utf-8', true); if (t != null) return { text: t, encoding: 'UTF-8' };
    t = dec('shift_jis', true); if (t != null) return { text: t, encoding: 'Shift_JIS' };
    t = dec('euc-jp', true); if (t != null) return { text: t, encoding: 'EUC-JP' };
    return { text: dec('utf-8') || '', encoding: 'UTF-8（一部読めない文字あり）' };
  }
  function parseCsv(text, delim) {
    text = String(text).replace(/^\uFEFF/, '');
    delim = delim || ',';
    const rows = []; let row = [], cell = '', q = false, i = 0, any = false;
    while (i < text.length) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; }
        cell += c; i++; continue;
      }
      if (c === '"') { q = true; any = true; i++; continue; }
      if (c === delim) { row.push(cell); cell = ''; any = true; i++; continue; }
      if (c === '\r' || c === '\n') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = ''; any = false; i++; continue;
      }
      cell += c; any = true; i++;
    }
    if (any || cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  const hasBlank = t => /\{\{[^{}]+\}\}/.test(t) || /[\[［][^\[\]［］]+[\]］]/.test(t);
  const hasBracket = t => /[\[［][^\[\]［］]+[\]］]/.test(t);
  /** `[ ]` の隠す部分を、保存用の `{{ }}` に直す（`{{ }}` がすでにあれば、そのまま） */
  const toPhrase = s => { const t = String(s == null ? '' : s); return t.indexOf('{{') !== -1 ? t : t.replace(/[\[［]([^\[\]［］]+)[\]］]/g, '{{$1}}'); };
  /** 単語＋コロケーションを1行に書く表（B=単語 C=意味 D=フレーズ E=フレーズの意味）。A列のNoは、なくても読む。
      D列（Noなしなら C 列より1つ先）に `[ ]` を含む行が半分より多ければ、その列の並びで読む。見つからなければ -1 */
  function pairOffset(rows) {
    const body = rows.filter(r => r && r.some(c => str(c).trim() !== ''));
    if (!body.length) return -1;
    const first = body[0];
    const head = (o) => str(first[o]).trim() === '単語' && ['フレーズ', 'コロケーション', '例文'].includes(str(first[o + 2]).trim());
    for (const o of [1, 0]) if (head(o)) return o;
    for (const o of [1, 0]) {
      const n = body.filter(r => (o === 0 || /^(\d*|no)$/i.test(str(r[0]).trim())) && str(r[o]).trim() && str(r[o + 1]).trim() && hasBracket(str(r[o + 2]))).length;
      if (n * 2 > body.length) return o;
    }
    return -1;
  }
  /* ---- 表の自動判別（v1.18.0） ----------------------------------------------------
     1行目の見出しの言葉から、列の役割を決める（列の並び・No 列の有無・日本語/英語のどちらが先かは問わない）。
     見出しが無い表は、列の中身（{{ }}・[ ]・英字と日本語の割合）から決める。
       コロケーション … フレーズ（隠す部分が {{ }}）＋意味（＋例文・見出し語・メモ）
       単語（一義一答）… 単語＋意味。世界史・古文などは「用語」「古語」の見出しで同じように読める
       用語            … 用語＋説明
       単語＋コロケーション … コロケーション・意味・例文・元の単語・単語の意味 の6列（元の単語は単語としても入る） */
  const normLabel = s => str(s).normalize('NFKC').toLowerCase().replace(/[\s\u3000:：]/g, '');
  const ROLE_WORDS = {
    no: ['no', 'no.', '番号', '通し番号', '連番', '#', 'id'],
    phrase: ['コロケーション', 'フレーズ', '連語', '成句', '熟語', '慣用句', '句', 'collocation', 'phrase', 'idiom'],
    word: ['単語', '英単語', '英語', '古語', '古文単語', '語', '語彙', '漢字', 'word', 'english'],
    term: ['用語', '語句', '事項', '人物', '人名', '地名', '名称', '術語', '重要語句', 'キーワード', '項目', 'term'],
    trans: ['意味', '説明', '定義', '日本語', '訳', '和訳', '現代語訳', '現代語', '答え', '解答', '内容', 'meaning', 'japanese'],
    example: ['例文', '用例', '例', 'example'],
    head: ['元の単語', '見出し語', '基本語', '原形', '元の語', 'head'],
    headTrans: ['単語の意味', '見出し語の意味', '元の単語の意味', '元の語の意味', '語の意味'],
    ptrans: ['フレーズの意味', 'コロケーションの意味', '連語の意味'],
    memo: ['メモ', '備考', '補足', '注', '出典', 'ノート', 'memo', 'note'],
  };
  const ROLE_OF = new Map();
  Object.keys(ROLE_WORDS).forEach(r => ROLE_WORDS[r].forEach(w => ROLE_OF.set(normLabel(w), r)));
  const squeeze = v => str(v).replace(/[ \t\u3000]{2,}/g, ' ').trim().replace(/^'(?=[=@])/, '');       // 連続する空白（PDF 由来の「to   do」など）を1つにする。改行は残す
  const fixBool = v => (v === 'TRUE' ? 'true' : v === 'FALSE' ? 'false' : v);  // Excel が false / true を TRUE / FALSE に変えた分を戻す
  const JA = /[\u3040-\u30ff\u3400-\u9fff]/, LAT = /[A-Za-z]/;
  const isJa = t => JA.test(t), isLat = t => LAT.test(t) && !JA.test(t);
  const nonEmptyRow = r => !!r && r.some(c => str(c).trim() !== '');

  function headerLayout(first) {
    const cols = {};
    (first || []).forEach((c, i) => { const r = ROLE_OF.get(normLabel(c)); if (r && !(r in cols)) cols[r] = i; });
    if (!('phrase' in cols) && !('word' in cols) && !('term' in cols) && 'head' in cols) { cols.word = cols.head; delete cols.head; }
    const mains = ['phrase', 'term', 'word'].filter(r => r in cols);
    if (!mains.length || !('trans' in cols)) return null;
    if ('ptrans' in cols) return null;                                  // 旧形式（単語・意味・フレーズ・フレーズの意味）は pairOffset が読む
    const main = mains[0];
    if (main === 'phrase') return { kind: ('head' in cols && 'headTrans' in cols) ? 'pair' : 'colloc', cols, main: cols.phrase, header: true };
    return { kind: main, cols, main: cols[main], header: true };
  }
  function guessLayout(rows) {
    const body = rows.filter(nonEmptyRow);
    if (!body.length) return null;
    const c = (r, i) => squeeze(r[i]);
    const frac = (i, f) => body.filter(r => f(c(r, i))).length / body.length;
    const o = frac(0, t => /^\d*$/.test(t)) >= 0.9 ? 1 : 0;           // A列が数字・空欄ばかりなら No 列
    const cols = o ? { no: 0 } : {};
    if (frac(o, hasBlank) > 0.5) {
      Object.assign(cols, { phrase: o, trans: o + 1, example: o + 2, head: o + 3 });
      const pair = frac(o + 3, t => isLat(t) && !/\s/.test(t)) > 0.5 && frac(o + 4, t => t !== '') >= 0.9 && frac(o + 4, isJa) > 0.5;
      if (pair) { cols.headTrans = o + 4; return { kind: 'pair', cols, main: cols.phrase, header: false }; }
      cols.memo = o + 4;
      return { kind: 'colloc', cols, main: cols.phrase, header: false };
    }
    const swapped = frac(o + 1, isLat) > 0.5 && frac(o, isLat) < 0.5;   // 日本語, 英語 の並び
    Object.assign(cols, swapped ? { word: o + 1, trans: o, memo: o + 2 } : { word: o, trans: o + 1, memo: o + 2 });
    return { kind: 'word', cols, main: cols.word, header: false };
  }
  const LABEL = { word: '単語（一義一答）', colloc: 'コロケーション', term: '用語', pair: '単語＋コロケーション' };

  /** 表の行 → 項目の候補。種類（単語／コロケーション／用語／単語＋コロケーション）は、見出しの言葉→列の中身の順で自動判別する */
  /** 種類を手で決めたときの、見出しが無い表の列の並び（A列が数字・空欄ばかりなら No 列として飛ばす） */
  function positionalLayout(rows, kind) {
    const body = rows.filter(nonEmptyRow);
    const o = body.length && body.filter(r => /^\d*$/.test(squeeze(r[0]))).length / body.length >= 0.9 ? 1 : 0;
    const cols = o ? { no: 0 } : {};
    if (kind === 'colloc') Object.assign(cols, { phrase: o, trans: o + 1, example: o + 2, head: o + 3, memo: o + 4 });
    else if (kind === 'term') Object.assign(cols, { term: o, trans: o + 1, memo: o + 2 });
    else Object.assign(cols, { word: o, trans: o + 1, memo: o + 2 });
    return { kind, cols, main: cols[kind === 'colloc' ? 'phrase' : kind], header: false };
  }
  /** opts: { kind: 'auto'|'word'|'colloc'|'term'（既定 auto）, swap: true なら 見出しと意味の列を入れ替える } */
  function parseTable(rows, opts) {
    opts = opts || {};
    const forced = ['word', 'colloc', 'term'].includes(opts.kind) ? opts.kind : null;
    const first = rows.find(nonEmptyRow) || [];
    const po = forced ? -1 : pairOffset(rows);
    if (po >= 0) {
      const out = []; let skippedHeader = false;
      rows.forEach((r, i) => {
        if (!nonEmptyRow(r)) return;
        const cell = k => squeeze(r[k]);
        if (r === first && cell(po) === '単語' && ['フレーズ', 'コロケーション', '例文'].includes(cell(po + 2))) { skippedHeader = true; return; }
        const rowNo = i + 1, word = fixBool(cell(po)), trans = cell(po + 1), phrase = cell(po + 2), ptrans = cell(po + 3), memo = cell(po + 4);
        let reason = '';
        if (!word || !trans) reason = '単語と意味の両方が必要です';
        else if (phrase && !hasBracket(phrase) && phrase.indexOf('{{') === -1) reason = 'フレーズの隠す部分を [ ] で囲んでください';
        else if (phrase && !ptrans) reason = 'フレーズの意味が必要です';
        out.push({ rowNo, ok: !reason, reason, item: { kind: 'pair', word, trans, phrase: phrase ? toPhrase(phrase) : '', ptrans, memo } });
      });
      return { kind: 'pair', label: LABEL.pair, auto: 'content', skippedHeader, rows: out };
    }
    let L = headerLayout(first), skippedHeader = false;
    if (forced && L && L.kind !== forced) L = null;                     // 手で決めた種類と、見出しが指す種類が違うときは、見出しを読まない
    if (L) skippedHeader = true; else L = forced ? positionalLayout(rows, forced) : guessLayout(rows);
    if (forced && L.header === false && rows.length) {                  // 見出しの行があれば（読めなくても）、先頭行が見出しのようなときは飛ばす
      const f = first.map(c => normLabel(c)), looksHeader = f.some(x => ROLE_OF.has(x));
      if (looksHeader) skippedHeader = true;
    }
    if (opts.swap && L.cols.trans != null) {                            // 見出しと意味の列を入れ替える
      const mainRole = L.kind === 'colloc' || L.kind === 'pair' ? 'phrase' : L.kind;
      if (L.cols[mainRole] != null) { const t = L.cols[mainRole]; L.cols[mainRole] = L.cols.trans; L.cols.trans = t; L.main = L.cols[mainRole]; }
    }
    if (!L) return { kind: 'word', label: LABEL.word, auto: 'content', skippedHeader: false, rows: [] };
    const g = (r, role) => (role in L.cols ? squeeze(r[L.cols[role]]) : '');
    const out = [];
    rows.forEach((r, i) => {
      if (!nonEmptyRow(r)) return;
      if (skippedHeader && r === first) return;
      const rowNo = i + 1;
      let reason = '', item;
      if (L.kind === 'term') {
        const term = g(r, 'term'), trans = g(r, 'trans');
        if (!term || !trans) reason = '用語と説明の両方が必要です';
        item = { kind: 'term', term, trans, memo: g(r, 'memo') };
      } else if (L.kind === 'colloc') {
        const phrase = toPhrase(g(r, 'phrase')), trans = g(r, 'trans');
        if (!phrase || !trans) reason = 'フレーズと意味の両方が必要です';
        else if (!hasBlank(phrase)) reason = '隠す部分を [ ]（または {{ }}）で囲んでください';
        item = { kind: 'colloc', phrase, trans, example: g(r, 'example'), head: fixBool(g(r, 'head')), memo: g(r, 'memo') };
      } else if (L.kind === 'pair') {
        const phrase = toPhrase(g(r, 'phrase')), ptrans = g(r, 'trans');
        if (!phrase || !ptrans) reason = 'コロケーションと意味の両方が必要です';
        else if (!hasBlank(phrase)) reason = '隠す部分を [ ]（または {{ }}）で囲んでください';
        item = { kind: 'pair', word: fixBool(g(r, 'head')), trans: g(r, 'headTrans'), phrase, ptrans, example: g(r, 'example'), memo: g(r, 'memo') };
      } else {
        const word = fixBool(g(r, 'word')), trans = g(r, 'trans');
        if (!word || !trans) reason = '単語と意味の両方が必要です';
        item = { kind: 'word', word, trans, memo: g(r, 'memo') };
      }
      out.push({ rowNo, ok: !reason, reason, item });
    });
    return { kind: L.kind, label: LABEL[L.kind], auto: forced ? 'manual' : L.header ? 'header' : 'content', skippedHeader, rows: out };
  }

  /** 読み取れた行 → 追加する項目（deckId・id は呼び出し側が付ける）。
      すでに単語帳にある項目・この表の中の同じ項目（種類・見出し・意味が同じ）は入れない。
      pair の行は、コロケーションと、その見出し語の単語の2つになる（同じ見出し語・意味の単語は1つにまとめる）。 */
  const itemKey = it => [kindOf(it)[0], norm(mainText(it)), norm(it.trans)].join('\u0001');
  function buildImportItems(parsedRows, existing) {
    const seen = new Set((existing || []).map(itemKey));
    const items = [], n = { word: 0, colloc: 0, term: 0, duplicate: 0 };
    const add = (kind, f) => {
      const it = Object.assign({ kind }, f);
      const k = itemKey(it);
      if (seen.has(k)) { n.duplicate++; return; }
      seen.add(k); items.push(it); n[kind]++;
    };
    parsedRows.filter(r => r.ok).forEach(r => {
      const x = r.item;
      if (x.kind === 'pair') {
        const six = 'example' in x;     // 6列の形（元の単語・単語の意味）はメモがコロケーションの分。旧い1行の形はメモが単語の分
        if (x.word && x.trans) add('word', { word: x.word, trans: x.trans, memo: six ? '' : x.memo });
        if (x.phrase) { const f = { phrase: x.phrase, trans: x.ptrans, head: x.word }; if (x.example) f.example = x.example; if (six && x.memo) f.memo = x.memo; add('colloc', f); }
      } else {
        const f = {}; Object.keys(x).forEach(k => { if (k !== 'kind' && x[k] !== '' && x[k] != null) f[k] = x[k]; });
        add(x.kind, f);
      }
    });
    return { items, counts: n };
  }

  /* ---------- 書き出し（v2.0.0）: 項目 → 表。見出しは取り込みが読める言葉にして、書き出したものをそのまま取り込める ---------- */
  const EXPORT_KINDS = {
    word:   { label: '単語',          head: ['単語', '意味', 'メモ'] },
    colloc: { label: 'コロケーション', head: ['コロケーション', '意味', '例文', '見出し語', 'メモ'] },
    term:   { label: '用語',          head: ['用語', '説明', 'メモ'] },
  };
  /** 表計算ソフトで、先頭の = や @ が数式として実行されないようにする（取り込みで外す） */
  const safeCell = v => { const t = str(v); return /^[=@]/.test(t) ? "'" + t : t; };
  /** items: 項目の配列。kind: 'word'|'colloc'|'term'。opts: { progress: 学習の状況の列を付ける, now, status: item → 文字列 }。戻り値: 行の配列（先頭は見出し） */
  function exportTable(items, kind, opts) {
    opts = opts || {};
    const def = EXPORT_KINDS[kind] || EXPORT_KINDS.word;
    const head = def.head.slice(); if (opts.progress) head.push('状況');
    const rows = [head];
    (items || []).filter(it => kindOf(it) === kind).forEach(it => {
      let r;
      if (kind === 'colloc') r = [str(it.phrase).replace(/\{\{([^{}]+)\}\}/g, '[$1]'), it.trans, it.example, it.head, it.memo];
      else if (kind === 'term') r = [it.term, it.trans, it.memo];
      else r = [it.word, it.trans, it.memo];
      r = r.map(safeCell);
      if (opts.progress) r.push(opts.status ? opts.status(it) : '');
      rows.push(r);
    });
    return rows;
  }
  /** 行の配列 → CSV の文字列。delim は ',' か '\t'。bom: true なら、Excel が UTF-8 と分かる印を付ける。改行は CRLF */
  function toCsv(rows, o) {
    o = o || {}; const d = o.delim || ',';
    const cell = v => { const t = str(v); return (t.indexOf(d) !== -1 || /["\r\n]/.test(t)) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    return (o.bom ? '\uFEFF' : '') + rows.map(r => r.map(cell).join(d)).join('\r\n') + '\r\n';
  }

  const api = {
    FORMAT, KINDS, KIND_LABEL,
    get SCHEMA() { return _schema; },
    cleanDeck, cleanItem, cleanSettings, cleanJourney, repairDuplicateIds,
    buildBackup, detectFormat, parseBackup, planImport,
    parseCsv, detectDelimiter, decodeText, parseTable, buildImportItems, exportTable, toCsv, EXPORT_KINDS,
    /* テスト専用: 版と変換の一覧を差し替える。元に戻す関数を返す */
    _setSchemaForTest(schema, migrations) { const o = [_schema, _migrations]; _schema = schema; _migrations = migrations; return () => { _schema = o[0]; _migrations = o[1]; }; },
  };
  CK.IO = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
