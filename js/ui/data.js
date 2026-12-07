/* CoroK — データの出し入れ（js/ui/data.js）
   バックアップ（JSON。設定の画面から）・表（CSV / Excel）の取り込み・取り込み前の控えから戻す操作。表で書き出す機能は v1.16.0 で廃止。
   形式の判定・変換・取り込みの計画は js/core/io.js、控えの保存は js/core/snapshot.js。ここは画面とつなぐだけ。 */

/* ============================================================
   データの出し入れ — バックアップ（JSON）・表（CSV / Excel）の取り込み
   形式の判定・変換・取り込みの計画は js/core/io.js、控えの保存は js/core/snapshot.js
   ============================================================ */
let _backupFileHandle = null; // 一度「保存」した先のファイルハンドル。次回から上書き保存に使う

/* 同期と画面で使う検証。同期では中身を補わない（端末のデータを不用意に書き換えて全件を再送しないため） */
function cleanDeck(d) { return CK.IO.cleanDeck(d, false); }
function cleanWord(w) { return CK.IO.cleanItem(w, false); }
function cleanSettings(s) { return CK.IO.cleanSettings(s); }

function currentData() {
  return { decks: loadDecks(), items: loadWords(), settings: loadSettings(), journey: { destProgress: getDeckProgress() } };
}
function currentBackup() { return CK.IO.buildBackup(Object.assign({ appVersion: APP_VERSION }, currentData())); }

/* ファイルを保存する。対応ブラウザでは「保存」ダイアログ（2回目からは上書き）、それ以外は通常のダウンロード */
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function exportBackup() {
  const json = JSON.stringify(currentBackup(), null, 2);
  const filename = 'CoroK_save_data.json';
  if (window.showSaveFilePicker) {
    try {
      const handle = _backupFileHandle || await window.showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(json);
      await writable.close();
      _backupFileHandle = handle;
      toast('バックアップを上書き保存しました');
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return; // ユーザーがキャンセル
      // 権限エラー等は下のフォールバックへ
    }
  }
  downloadBlob(new Blob([json], { type: 'application/json' }), filename);
  toast('バックアップを書き出しました');
}

/* ---- 取り込み: ファイルを読む → 内容を見せる（プレビュー） → 追加 / 置き換え ---- */
let _importPending = null;
const _FORMAT_LABEL = { corok: 'CoroK のバックアップ', vocaair: 'VocaAir のバックアップ（旧形式）' };

const MAX_BACKUP_BYTES = 30 * 1024 * 1024, MAX_TABLE_BYTES = 8 * 1024 * 1024;   // 大きすぎるファイルは読まない（端末が固まるのを防ぐ）
async function importBackup(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  if (file.size > MAX_BACKUP_BYTES) { toast('ファイルが大きすぎます（30MBまで）'); input.value = ''; return; }
  let text;
  try { text = await file.text(); } catch (e) { toast('ファイルを読み込めませんでした'); input.value = ''; return; }
  input.value = '';
  const parsed = CK.IO.parseBackup(text);
  const body = document.getElementById('import-summary');
  const addBtn = document.getElementById('import-add-btn'), repBtn = document.getElementById('import-replace-btn');
  if (!parsed.ok) {
    _importPending = null;
    body.innerHTML = `<p class="io-bad">${esc(parsed.reason)}</p><p class="io-note">取り込みはしていません。いまのデータはそのままです。</p>`;
    addBtn.style.display = repBtn.style.display = 'none';
    openModal('modal-import');
    return;
  }
  _importPending = parsed;
  const cur = currentData();
  const add = CK.IO.planImport(cur, parsed.data, 'add').summary;
  const row = (k, v) => `<div class="io-row"><dt>${k}</dt><dd>${v}</dd></div>`;
  const parts = [];
  parts.push(row('ファイル', `${esc(file.name)}<br><span class="io-sub">${_FORMAT_LABEL[parsed.format]}／単語帳 ${parsed.data.decks.length} 冊・項目 ${parsed.data.items.length} 件</span>`));
  parts.push(row('追加すると', `単語帳 新規 ${add.decks.new} 冊` + (add.decks.merged ? `（既存と同じ ${add.decks.merged} 冊には合流）` : '') +
    `<br>項目 新規 ${add.items.new} 件／重複 ${add.items.duplicate} 件（取り込みません）` + (add.items.reid ? `<br><span class="io-sub">番号が重なった ${add.items.reid} 件は振り直して追加</span>` : '')));
  parts.push(row('置き換えると', `いまの単語帳 ${cur.decks.length} 冊・項目 ${cur.items.length} 件は消え、ファイルの内容になります`));
  if (parsed.errors.length) {
    const why = [...new Set(parsed.errors.map(e => e.reason))].slice(0, 3).join('、');
    parts.push(row('読み取れない', `<span class="io-bad">${parsed.errors.length} 件</span>は取り込みません<br><span class="io-sub">${esc(why)}</span>`));
  }
  parsed.warnings.forEach(w => parts.push(row('お知らせ', esc(w))));
  body.innerHTML = `<dl class="io-list">${parts.join('')}</dl><p class="io-note">反映する前の状態は、この端末に自動で控えます（3回分）。</p>`;
  addBtn.style.display = repBtn.style.display = '';
  addBtn.disabled = add.items.new === 0 && add.decks.new === 0;
  addBtn.textContent = addBtn.disabled ? '追加するものがありません' : '追加する';
  openModal('modal-import');
}

/* いまのデータを控える（取り込み・復元の直前）。失敗したら例外 */
async function snapshotNow(reason) { return CK.Snapshots.save(currentBackup(), reason); }

async function applyImport(mode) {
  const parsed = _importPending; if (!parsed) return;
  const run = async () => {
    const plan = CK.IO.planImport(currentData(), parsed.data, mode);
    try { await snapshotNow(mode === 'replace' ? '置き換えの前' : '追加の前'); }
    catch (e) {
      if (mode === 'replace') { toast('控えを保存できないため、置き換えは中止しました'); return; }
      toast('控えは保存できませんでしたが、追加だけなので続けます');
    }
    saveDecks(plan.decks);
    saveWords(plan.items);
    if (plan.settings) saveSettings(plan.settings);
    const dp = plan.journey.destProgress;
    if (mode === 'replace') LS.set(DEST_PROGRESS_KEY, dp);
    else if (Object.keys(dp).length) LS.set(DEST_PROGRESS_KEY, Object.assign({}, getDeckProgress(), dp));
    localStorage.removeItem('cr_session');
    closeModal('modal-import'); _importPending = null;
    const s = plan.summary;
    toast(mode === 'replace' ? `置き換えました（単語帳 ${s.decks.new}・項目 ${s.items.new}）` : `追加しました（項目 ${s.items.new} 件${s.items.duplicate ? '、重複 ' + s.items.duplicate + ' 件は除く' : ''}）`);
    renderAll(); showScreen('home');
  };
  if (mode === 'replace') {
    confirm('いまのデータをファイルの内容に置き換えます',
      '単語帳・項目・設定がすべて入れ替わります。直前の状態は控えますが、元に戻すには「直前の状態に戻す」を使います' +
      (window.CK.Sync && window.CK.Sync.active() ? '（同期中のため、他の端末のデータもこの内容に置き換わります）' : ''), run, 'restore', '置き換える');
  } else { await run(); }
}

/* ---- 控え（スナップショット）から戻す ---- */
async function refreshSnapshotInfo() {
  const el = document.getElementById('snapshot-btn'); if (!el) return;
  try {
    const list = await CK.Snapshots.list();
    el.disabled = !list.length;
    el.textContent = list.length ? `直前の状態に戻す（${list.length}件の控え）` : '直前の状態に戻す（控えなし）';
    el.dataset.n = String(list.length);
  } catch (e) { el.disabled = true; el.textContent = '直前の状態に戻す（この環境では使えません）'; }
}
async function restoreSnapshot() {
  let list; try { list = await CK.Snapshots.list(); } catch (e) { toast('控えを読み込めませんでした'); return; }
  if (!list.length) { toast('控えがありません'); return; }
  const s = list[0];
  const when = new Date(s.at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  confirm(`${when} の状態に戻します（${s.reason}）`, `単語帳 ${s.counts.decks} 冊・項目 ${s.counts.items} 件。いまのデータは先に控えます`, async () => {
    const payload = await CK.Snapshots.get(s.id);
    const parsed = payload && CK.IO.parseBackup(payload);
    if (!parsed || !parsed.ok) { toast('控えを読み取れませんでした'); return; }
    try { await snapshotNow('戻す前'); } catch (e) { toast('いまの状態を控えられないため、戻すのを中止しました'); return; }
    const plan = CK.IO.planImport(currentData(), parsed.data, 'replace');
    saveDecks(plan.decks); saveWords(plan.items); if (plan.settings) saveSettings(plan.settings);
    LS.set(DEST_PROGRESS_KEY, plan.journey.destProgress);
    localStorage.removeItem('cr_session');
    toast('戻しました'); renderAll(); showScreen('home'); refreshSnapshotInfo();
  }, 'restore', '戻す');
}


/* ============================================================
   IMPORT
   ============================================================ */
let importSheets = [];   // [{ name, rows }]（CSV は 1 枚、Excel は シートごと）
let importSheetIndex = 0;
let importData = [], importKind = "word";
let importOpts = { kind: 'auto', swap: false };     // 種類を手で決める／見出しと意味の列を入れ替える
let importMeta = { encoding: '', delim: '' };       // 読み取ったときの文字コード・区切り（プレビューに出す）

/* Excel を読む部品（約 0.9MB）は、Excel のファイルを選んだときだけ読み込む（起動を軽く、攻撃面を小さく） */
let _xlsxLoading = null;
function loadXlsx() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (_xlsxLoading) return _xlsxLoading;
  _xlsxLoading = new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = 'vendor/xlsx.full.min.js?v=' + APP_VERSION;
    sc.onload = () => resolve(window.XLSX);
    sc.onerror = () => { _xlsxLoading = null; reject(new Error('xlsx')); };
    document.head.appendChild(sc);
  });
  return _xlsxLoading;
}
/** Excel を読む。読んだ前後で Object.prototype が変わっていたら（細工されたファイルの疑い）、結果を捨てて中止する */
function readExcel(XLSX, buf) {
  const before = Object.getOwnPropertyNames(Object.prototype).sort().join('|');
  const wb = XLSX.read(buf, { type: 'array', cellFormula: false, cellHTML: false, cellStyles: false, cellNF: false, bookVBA: false, sheetRows: 20001 });
  if (Object.getOwnPropertyNames(Object.prototype).sort().join('|') !== before) throw new Error('unsafe');
  return wb.SheetNames.map(name => ({ name, rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '' }) }));
}
/** 単語帳の画面の「CSVから追加」。ファイルを選ぶと、プレビューのシートが開く */
function pickTableFile() { if (wordsDeckId == null) return; document.getElementById('file-input').click(); }
function handleFile(file) {
  if (!file) return;
  if (file.size > MAX_TABLE_BYTES) { toast('ファイルが大きすぎます（8MBまで）'); document.getElementById('file-input').value = ''; return; }
  const isText = /\.(csv|tsv|txt)$/i.test(file.name || '');
  const done = sheets => {
    importSheets = sheets; importSheetIndex = 0; importOpts = { kind: 'auto', swap: false };
    populateImportSheetSelect();
    renderImportSheet(importSheetIndex);
    openModal('sheet-table');
  };
  const fail = () => { toast('表を読み込めませんでした'); document.getElementById('file-input').value = ''; };
  const reader = new FileReader();
  reader.onerror = fail;
  reader.onload = async e => {
    try {
      if (isText) {
        // 文字コード（UTF-8／Shift_JIS／EUC-JP）と区切り（カンマ／タブ／セミコロン）は、中身から自動で判別する
        const d = CK.IO.decodeText(e.target.result);
        const delim = /\.tsv$/i.test(file.name) ? '\t' : CK.IO.detectDelimiter(d.text);
        importMeta = { encoding: d.encoding, delim };
        done([{ name: 'CSV', rows: CK.IO.parseCsv(d.text, delim) }]);
      } else { importMeta = { encoding: '', delim: '' }; done(readExcel(await loadXlsx(), e.target.result)); }
    } catch (err) { fail(); }
  };
  reader.readAsArrayBuffer(file);
}

/** 貼り付けから追加: Excel やスプレッドシートでコピーした範囲（タブ区切り）や、CSV の文字をそのまま貼る */
function openPaste() { if (wordsDeckId == null) return; document.getElementById('paste-in').value = ''; openModal('modal-paste'); }
function importPasted() {
  const text = document.getElementById('paste-in').value;
  if (!text.trim()) { toast('貼り付けた内容がありません'); return; }
  if (text.length > MAX_TABLE_BYTES) { toast('内容が大きすぎます（8MBまで）'); return; }
  const delim = CK.IO.detectDelimiter(text);
  importMeta = { encoding: '貼り付け', delim };
  closeModal('modal-paste');
  importSheets = [{ name: '貼り付け', rows: CK.IO.parseCsv(text, delim) }]; importSheetIndex = 0; importOpts = { kind: 'auto', swap: false };
  populateImportSheetSelect(); renderImportSheet(0); openModal('sheet-table');
}
function setImportKind(k) { importOpts.kind = k; renderImportSheet(importSheetIndex); }
function toggleImportSwap() { importOpts.swap = !importOpts.swap; renderImportSheet(importSheetIndex); }
const DELIM_LABEL = { ',': 'カンマ区切り', '\t': 'タブ区切り', ';': 'セミコロン区切り' };

function populateImportSheetSelect() {
  // Excel の画面下にあるシートの見出し（タブ）と同じ並びで表示する
  const el = document.getElementById('import-sheet-tabs');
  if (!el) return;
  if (!importSheets.length) { el.innerHTML = ''; return; }
  el.innerHTML = importSheets.map(({ name }, index) =>
    `<button type="button" role="tab" class="xl-tab ${index === (importSheetIndex || 0) ? 'on' : ''}" aria-selected="${index === (importSheetIndex || 0)}" onclick="changeImportSheet(${index})">${esc((name || '').trim() || `Sheet${index + 1}`)}</button>`
  ).join('');
}

function changeImportSheet(value) {
  importSheetIndex = parseInt(value, 10) || 0;
  populateImportSheetSelect();
  renderImportSheet(importSheetIndex);
}

const IMPORT_SHOW_MAX = 500; // 画面に出す行数の上限（取り込みは全行が対象）
function renderImportSheet(index) {
  const tbody = document.getElementById('preview-body');
  if (!importSheets.length) {
    importData = [];
    tbody.innerHTML = '';
    document.getElementById('preview-count').textContent = '';
    return;
  }
  const rows = importSheets[Math.max(0, Math.min(index, importSheets.length - 1))].rows;
  // 表の種類（単語／コロケーション／用語）と各行の良し悪しは、js/core/io.js の解析で決める
  const parsed = CK.IO.parseTable(rows, importOpts);
  importData = parsed.rows;
  document.querySelectorAll('#import-kind .seg-item').forEach(b => { const on = b.dataset.k === importOpts.kind; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  { const sw = document.getElementById('import-swap'); if (sw) sw.setAttribute('aria-pressed', importOpts.swap ? 'true' : 'false'); }
  importKind = parsed.kind;
  const html = [];
  let shown = 0, hidden = 0;
  const cell = (v) => { const t = String(v == null ? '' : v); return `<td${t !== '' && !isNaN(Number(t)) ? ' class="n"' : ''}>${esc(t)}</td>`; };
  parsed.rows.forEach(r => {
    if (shown >= IMPORT_SHOW_MAX) { hidden++; return; }
    shown++;
    const row = rows[r.rowNo - 1] || [];
    const badge = r.ok ? '<span class="st ok">取込</span>' : `<span class="st bad" title="${esc(r.reason)}">不足</span>`;
    html.push(`<tr class="${r.ok ? '' : 'ng'}"><th scope="row">${r.rowNo}</th>${[0,1,2,3,4,5].map(i => cell(row[i])).join('')}<td class="stc">${badge}</td></tr>`);
  });
  if (hidden) html.push(`<tr class="more"><th scope="row">…</th><td colspan="7">ほか ${hidden} 行（画面には先頭 ${IMPORT_SHOW_MAX} 行まで表示。取り込みは全行が対象です）</td></tr>`);
  tbody.innerHTML = html.join('');
  const invalid = parsed.rows.filter(r => !r.ok).length;
  const firstBad = parsed.rows.find(r => !r.ok);
  // 取り込まれる数は、すでに単語帳にあるもの・表の中の同じものを除いて数える（押したときの結果と同じ）
  const plan = CK.IO.buildImportItems(parsed.rows, wordsDeckId != null ? loadWords().filter(w => w.deckId === wordsDeckId) : []);
  const n = plan.counts;
  const parts = [];
  if (n.word) parts.push(`単語 ${n.word}`);
  if (n.colloc) parts.push(`コロケーション ${n.colloc}`);
  if (n.term) parts.push(`用語 ${n.term}`);
  const summary = parts.length ? parts.join('・') : (parsed.kind === 'colloc' ? 'コロケーション 0' : parsed.kind === 'term' ? '用語 0' : '単語 0');
  document.getElementById('preview-count').textContent = `${summary} を追加できます`
    + (n.duplicate ? `／重複 ${n.duplicate} 件は除きます` : '')
    + (invalid ? `／${invalid} 行は追加できません（${firstBad.reason}）` : '')
    + `（${parsed.label}。${parsed.auto === 'manual' ? '種類は手で指定' : parsed.auto === 'header' ? '見出しから判別' : '中身から判別'}`
    + (importMeta.encoding ? `／${importMeta.encoding}${importMeta.delim ? '・' + (DELIM_LABEL[importMeta.delim] || '') : ''}` : '') + '）';
}

function importWords() {
  const deckId = wordsDeckId;
  if (deckId == null) { toast('単語帳を開いてから追加してください'); return; }
  const valid = importData.filter(r => r.ok);
  if (!valid.length) { toast('追加できる項目がありません'); return; }
  const words = loadWords();
  const plan = CK.IO.buildImportItems(valid, words.filter(w => w.deckId === deckId));   // 同じ項目は入れない（もう一度取り込んでも増えない）
  if (!plan.items.length) { toast(`追加する項目がありません（重複 ${plan.counts.duplicate} 件）`); return; }
  plan.items.forEach(it => { words.push(makeItem(deckId, it.kind, it)); });
  saveWords(words);
  const n = plan.counts, parts = [];
  if (n.word) parts.push(`単語 ${n.word}`);
  if (n.colloc) parts.push(`コロケーション ${n.colloc}`);
  if (n.term) parts.push(`用語 ${n.term}`);
  toast(`${parts.join('・')} を追加しました` + (n.duplicate ? `（重複 ${n.duplicate} 件は除く）` : ''));
  clearImport();
  renderAll();
  if (document.getElementById('screen-words').classList.contains('active')) renderWords();
}

/** 「表の書き方」（押すと開く）を、単語帳の一覧と、単語帳の中の画面に差し込む。1度だけ呼ぶ */
function mountTableGuides() {
  const tpl = document.getElementById('tpl-table-guide');
  if (!tpl) return;
  ['guide-decks', 'guide-words'].forEach(id => {
    const slot = document.getElementById(id);
    if (slot && !slot.firstChild) slot.appendChild(tpl.content.cloneNode(true));
  });
}

function clearImport() {
  importData = [];
  importSheets = [];
  importSheetIndex = 0;
  closeModal('sheet-table');
  document.getElementById('file-input').value = '';
  document.getElementById('preview-body').innerHTML = '';
  const tabs = document.getElementById('import-sheet-tabs');
  if (tabs) tabs.innerHTML = '';
}


/* ============================================================
   EXPORT — 単語帳から表（CSV / Excel）を書き出す（v2.0.0）
   見出しは取り込みが読める言葉なので、書き出したファイルをそのまま取り込める
   ============================================================ */
let exportState = { kind: 'word', scope: 'all', format: 'csv-bom', progress: false };
const EXPORT_FORMATS = [['csv-bom', 'CSV（Excel向け）'], ['tsv', 'タブ区切り'], ['xlsx', 'Excel']];

function exportItems() {
  const deckItems = loadWords().filter(w => w.deckId === wordsDeckId);
  const pickScope = exportState.scope;
  let list = deckItems;
  if (pickScope === 'sel' && wordsSel && wordsSel.size) list = deckItems.filter(w => wordsSel.has(String(w.id)));
  else if (pickScope === 'filter') list = wordsListNow.slice();
  return list;
}
function openExport() {
  if (wordsDeckId == null) return;
  const all = loadWords().filter(w => w.deckId === wordsDeckId);
  if (!all.length) { toast('書き出す項目がありません'); return; }
  const counts = { word: 0, colloc: 0, term: 0 }; all.forEach(w => { counts[CK.SRS.kindOf(w)]++; });
  // 項目の多い種類を最初に選んでおく。選んだ項目・絞り込みがあれば、その範囲を最初に選んでおく
  exportState.kind = ['word', 'colloc', 'term'].sort((a, b) => counts[b] - counts[a])[0];
  exportState.scope = wordsSel && wordsSel.size ? 'sel' : (wordsFilter !== 'all' || document.getElementById('word-search').value.trim()) ? 'filter' : 'all';
  renderExport();
  openModal('sheet-export');
}
function renderExport() {
  const all = loadWords().filter(w => w.deckId === wordsDeckId);
  const counts = { word: 0, colloc: 0, term: 0 }; all.forEach(w => { counts[CK.SRS.kindOf(w)]++; });
  const seg = (id, items, cur, fn) => { document.getElementById(id).innerHTML = items.map(([k, label]) => `<button type="button" class="seg-item${k === cur ? ' active' : ''}" aria-pressed="${k === cur}" onclick="${fn}('${k}')">${esc(label)}</button>`).join(''); };
  seg('export-kind', ['word', 'colloc', 'term'].filter(k => counts[k]).map(k => [k, `${CK.IO.EXPORT_KINDS[k].label} ${counts[k]}`]), exportState.kind, 'setExport.bind(null,\'kind\')');
  const scopes = [['all', `すべて（${all.length}）`]];
  if (wordsFilter !== 'all' || document.getElementById('word-search').value.trim()) scopes.push(['filter', `絞り込み中（${wordsListNow.length}）`]);
  if (wordsSel && wordsSel.size) scopes.push(['sel', `選んだ項目（${wordsSel.size}）`]);
  if (!scopes.some(([k]) => k === exportState.scope)) exportState.scope = 'all';
  seg('export-scope', scopes, exportState.scope, 'setExport.bind(null,\'scope\')');
  document.getElementById('export-scope-group').hidden = scopes.length < 2;   // 選べる範囲が1つだけなら、出さない
  seg('export-format', EXPORT_FORMATS, exportState.format, 'setExport.bind(null,\'format\')');
  document.getElementById('export-progress').checked = exportState.progress;
  const rows = exportRows();
  const n = Math.max(0, rows.length - 1);
  document.getElementById('export-count').textContent = `${CK.IO.EXPORT_KINDS[exportState.kind].label} ${n} 項目を書き出します`;
  document.getElementById('export-go').disabled = !n;
  document.getElementById('export-preview').innerHTML = rows.slice(0, 6).map((r, i) => `<tr>${r.map(c => i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`).join('')}</tr>`).join('')
    + (rows.length > 6 ? `<tr class="more"><td colspan="${rows[0].length}">ほか ${rows.length - 6} 行</td></tr>` : '');
}
// onclick から呼ぶ入れ物（setExport.bind(null,'kind')('word') の形）
function setExport(field, value) { exportState[field] = value; renderExport(); }
function toggleExportProgress(on) { exportState.progress = !!on; renderExport(); }
function exportRows() {
  const now = Date.now();
  return CK.IO.exportTable(exportItems(), exportState.kind, { progress: exportState.progress, status: it => itemStatus(it, now).text });
}
async function doExport() {
  const rows = exportRows();
  if (rows.length < 2) { toast('書き出す項目がありません'); return; }
  const deck = loadDecks().find(d => d.id === wordsDeckId);
  const base = String((deck && deck.name) || '単語帳').replace(/[\\/:*?"<>|]/g, '_') + '_' + CK.IO.EXPORT_KINDS[exportState.kind].label;
  try {
    if (exportState.format === 'xlsx') {
      const X = await loadXlsx();
      const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(rows), CK.IO.EXPORT_KINDS[exportState.kind].label);
      const out = X.write(wb, { bookType: 'xlsx', type: 'array' });
      downloadBlob(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), base + '.xlsx');
    } else if (exportState.format === 'tsv') {
      downloadBlob(new Blob([CK.IO.toCsv(rows, { delim: '\t', bom: true })], { type: 'text/tab-separated-values;charset=utf-8' }), base + '.tsv');
    } else {
      downloadBlob(new Blob([CK.IO.toCsv(rows, { delim: ',', bom: true })], { type: 'text/csv;charset=utf-8' }), base + '.csv');
    }
    closeModal('sheet-export');
    toast(`${rows.length - 1} 項目を書き出しました`);
  } catch (e) { toast('書き出せませんでした'); }
}
