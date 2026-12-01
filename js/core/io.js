/* CoroK — データの出し入れ（js/core/io.js）
   画面にも保存先にも依存しない純粋なロジック。node でもブラウザでも動く（CK.IO / module.exports）。
   - バックアップ JSON の組み立て・読み取り（形式の判定、schemaVersion の変換、VocaAir の旧形式の読み取り）
   - 取り込みの計画（プレビュー用の件数と、反映後の中身）。既定は「追加のみ」
   - 表（CSV / XLSX）の行の組み立てと読み取り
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
  function cleanSettings(s) {
    if (!isObj(s)) return null;
    const x = keep(s);
    const clamp = (v, lo, hi, dflt, round) => (isNum(v) ? Math.min(hi, Math.max(lo, round ? Math.round(v) : v)) : dflt);
    if ('dim' in x) x.dim = clamp(x.dim, 0, 1, 0.45);
    if ('newCardsPerDay' in x) x.newCardsPerDay = clamp(x.newCardsPerDay, 0, 10000, 20, true);
    if ('sessionSize' in x) x.sessionSize = clamp(x.sessionSize, 1, 500, 20, true);
    if ('reviewMax' in x) x.reviewMax = clamp(x.reviewMax, 0, 10000, 200, true);
    if ('retention' in x) x.retention = clamp(x.retention, 0.7, 0.99, 0.9);
    if ('leechLimit' in x) x.leechLimit = clamp(x.leechLimit, 2, 100, 8, true);
    if ('soundOn' in x) x.soundOn = x.soundOn === true;
    if ('wrongHold' in x) x.wrongHold = x.wrongHold !== false;   // 不正解のあとにタップで進むか（既定は true）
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

  /* ---- 表（CSV / XLSX） ---------------------------------------------------------
     取り込みと同じ列構成。
       単語      : A=No, B=単語,    C=意味, D=メモ
       コロケ    : A=No, B=フレーズ（隠す部分を {{ }} で囲む）, C=意味, D=例文, E=見出し語（任意）, F=メモ
       用語      : A=No, B=用語（別の言い方は | で区切る）, C=説明, D=メモ
     学習の進み具合は表には入れない（完全な保存は JSON）。 */
  const WORD_HEADER = ['No', '単語', '意味', 'メモ'];
  const COLLOC_HEADER = ['No', 'フレーズ', '意味', '例文', '見出し語', 'メモ'];
  const TERM_HEADER = ['No', '用語', '説明', 'メモ'];
  const KIND_LABEL = { word: '単語', colloc: 'コロケ', term: '用語' };
  const str = v => (v == null ? '' : String(v));

  function toTable(items, kind) {
    const colloc = kind === 'colloc', term = kind === 'term';
    const rows = [colloc ? COLLOC_HEADER.slice() : term ? TERM_HEADER.slice() : WORD_HEADER.slice()];
    items.filter(it => kindOf(it) === (kind === 'colloc' || kind === 'term' ? kind : 'word')).forEach((it, i) => {
      rows.push(colloc ? [String(i + 1), str(it.phrase), str(it.trans), str(it.example), str(it.head), str(it.memo)]
              : term ? [String(i + 1), str(it.term), str(it.trans), str(it.memo)]
                       : [String(i + 1), str(it.word), str(it.trans), str(it.memo)]);
    });
    return rows;
  }
  function csvCell(v) {
    const s = str(v);
    return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  /** UTF-8 の BOM つき・改行 CRLF（Excel でそのまま開ける） */
  function toCsv(rows) { return '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'; }
  function parseCsv(text) {
    text = String(text).replace(/^\uFEFF/, '');
    const rows = []; let row = [], cell = '', q = false, i = 0, any = false;
    while (i < text.length) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; }
        cell += c; i++; continue;
      }
      if (c === '"') { q = true; any = true; i++; continue; }
      if (c === ',') { row.push(cell); cell = ''; any = true; i++; continue; }
      if (c === '\r' || c === '\n') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = ''; any = false; i++; continue;
      }
      cell += c; any = true; i++;
    }
    if (any || cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  const hasBlank = t => /\{\{[^{}]+\}\}/.test(t);
  /** 表の行 → 項目の候補。kind は見出し行（B列が「フレーズ」「用語」）か、B列に {{ }} が多いかで判定する */
  function parseTable(rows) {
    const cell = (r, i) => str(r[i]).trim();
    const first = rows.find(r => r && r.some(c => str(c).trim() !== '')) || [];
    const headerColloc = cell(first, 1) === 'フレーズ';
    const headerTerm = cell(first, 1) === '用語' && ['説明', '意味', '定義'].includes(cell(first, 2));
    const headerWord = cell(first, 1) === '単語' && cell(first, 2) === '意味';
    const body = rows.filter(r => r && cell(r, 1) !== '');
    const kind = headerColloc ? 'colloc' : headerTerm ? 'term' : headerWord ? 'word' : (body.length && body.filter(r => hasBlank(cell(r, 1))).length * 2 > body.length ? 'colloc' : 'word');
    const out = []; let skippedHeader = false;
    rows.forEach((r, i) => {
      if (!r || !r.some(c => str(c).trim() !== '')) return;
      if (i === rows.indexOf(first) && (headerColloc || headerTerm || headerWord)) { skippedHeader = true; return; }
      const rowNo = i + 1;
      if (kind === 'term') {
        const term = cell(r, 1), trans = cell(r, 2);
        const reason = (!term || !trans) ? '用語と説明の両方が必要です' : '';
        out.push({ rowNo, ok: !reason, reason, item: { kind: 'term', term, trans, memo: cell(r, 3) } });
      } else if (kind === 'colloc') {
        const phrase = cell(r, 1), trans = cell(r, 2);
        let reason = '';
        if (!phrase || !trans) reason = 'フレーズと意味の両方が必要です';
        else if (!hasBlank(phrase)) reason = '隠す部分を {{ }} で囲んでください';
        out.push({ rowNo, ok: !reason, reason, item: { kind: 'colloc', phrase, trans, example: cell(r, 3), head: cell(r, 4), memo: cell(r, 5) } });
      } else {
        const word = cell(r, 1), trans = cell(r, 2);
        const reason = (!word || !trans) ? '単語と意味の両方が必要です' : '';
        out.push({ rowNo, ok: !reason, reason, item: { kind: 'word', word, trans, memo: cell(r, 3) } });
      }
    });
    return { kind, skippedHeader, rows: out };
  }

  /** Excel のシート名（31文字まで・使えない文字あり・大文字小文字を区別せず重複不可） */
  function sheetName(name, used) {
    let base = String(name || '').replace(/[\\\/?*\[\]:]/g, '_').trim().replace(/^'+|'+$/g, '') || 'Sheet';
    base = base.slice(0, 31);
    const has = n => used.some(u => u.toLowerCase() === n.toLowerCase());
    let n = base, k = 2;
    while (has(n)) { const suf = ' (' + k++ + ')'; n = base.slice(0, 31 - suf.length) + suf; }
    used.push(n);
    return n;
  }
  const fileSafe = s => String(s || 'CoroK').replace(/[\\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 60) || 'CoroK';

  /** 書き出す表の一覧。deckId を渡せばその単語帳だけ。空の種類は出さない */
  function tablesForExport(decks, items, deckId) {
    const out = []; const used = [];
    for (const d of decks) {
      if (deckId != null && String(d.id) !== String(deckId)) continue;
      const mine = items.filter(it => String(it.deckId) === String(d.id));
      for (const kind of KINDS) {
        const rows = toTable(mine, kind);
        if (rows.length <= 1) continue;
        const label = KIND_LABEL[kind];
        out.push({ deckId: d.id, kind, sheet: sheetName(d.name + '_' + label, used), file: fileSafe(d.name) + '_' + label, rows });
      }
    }
    return out;
  }

  const api = {
    FORMAT, KINDS, KIND_LABEL, WORD_HEADER, COLLOC_HEADER, TERM_HEADER,
    get SCHEMA() { return _schema; },
    cleanDeck, cleanItem, cleanSettings, cleanJourney, repairDuplicateIds,
    buildBackup, detectFormat, parseBackup, planImport,
    toTable, toCsv, parseCsv, parseTable, sheetName, fileSafe, tablesForExport,
    /* テスト専用: 版と変換の一覧を差し替える。元に戻す関数を返す */
    _setSchemaForTest(schema, migrations) { const o = [_schema, _migrations]; _schema = schema; _migrations = migrations; return () => { _schema = o[0]; _migrations = o[1]; }; },
  };
  CK.IO = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
