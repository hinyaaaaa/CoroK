/* CoroK — 取り込み・書き出しの画面（js/ui/data.js）
   バックアップ（JSON）・表（CSV / Excel）の出し入れと、取り込み前の控えから戻す操作。
   形式の判定・変換・取り込みの計画は js/core/io.js、控えの保存は js/core/snapshot.js。ここは画面とつなぐだけ。 */

/* ============================================================
   データの出し入れ — バックアップ（JSON）・表（CSV / Excel）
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
      toast('JSONファイルを保存しました（上書き保存）');
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return; // ユーザーがキャンセル
      // 権限エラー等は下のフォールバックへ
    }
  }
  downloadBlob(new Blob([json], { type: 'application/json' }), filename);
  toast('JSONファイルを書き出しました');
}

/* 表で書き出す（取り込みと同じ列構成。学習の進み具合は入らない。完全な保存は JSON） */
function populateExportDeckSelect() {
  const sel = document.getElementById('export-deck-select'); if (!sel) return;
  const decks = loadDecks();
  sel.innerHTML = '<option value="">すべての単語帳</option>' + decks.map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('');
}
function exportTable(fmt) {
  const sel = document.getElementById('export-deck-select');
  const deckId = sel && sel.value ? parseInt(sel.value, 10) : null;
  const decks = loadDecks(), items = loadWords();
  const tables = CK.IO.tablesForExport(decks, items, deckId);
  if (!tables.length) { toast('書き出せる項目がありません'); return; }
  if (fmt === 'xlsx') {
    const wb = XLSX.utils.book_new();
    tables.forEach(t => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(t.rows), t.sheet));
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const name = deckId ? CK.IO.fileSafe((decks.find(d => d.id === deckId) || {}).name) : 'CoroK_all';
    downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name + '.xlsx');
    toast(`Excelファイルを書き出しました（${tables.length} シート）`);
  } else {
    tables.forEach((t, i) => setTimeout(() => downloadBlob(new Blob([CK.IO.toCsv(t.rows)], { type: 'text/csv;charset=utf-8' }), t.file + '.csv'), i * 400));
    toast(`CSVを書き出しました（${tables.length} ファイル）`);
  }
}

/* ---- 取り込み: ファイルを読む → 内容を見せる（プレビュー） → 追加 / 置き換え ---- */
let _importPending = null;
const _FORMAT_LABEL = { corok: 'CoroK のバックアップ', vocaair: 'VocaAir のバックアップ（旧形式）' };

async function importBackup(input) {
  const file = input.files && input.files[0];
  if (!file) return;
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
      toast('控えを保存できませんでしたが、追加だけなので続けます');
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


/** 取り込み・書き出しの画面を開いたときの準備 */
function initDataScreen() {
  clearImport();
  populateImportDeckSelect();
  populateExportDeckSelect();
  refreshSnapshotInfo();
}

/* ============================================================
   IMPORT
   ============================================================ */
let importWorkbook = null;
let importSheetIndex = 0;
let importData = [], importKind = "word";
const dropZone = document.getElementById('drop-zone');
dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
dropZone.addEventListener('drop', e => {
  e.preventDefault(); dropZone.classList.remove('drag-over');
  if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
});

function handleFile(file) {
  if (!file) return;
  const isCsv = /\.csv$/i.test(file.name || '');
  const reader = new FileReader();
  reader.onload = e => {
    if (isCsv) {
      const ws = XLSX.utils.aoa_to_sheet(CK.IO.parseCsv(e.target.result));
      importWorkbook = { SheetNames: ['CSV'], Sheets: { CSV: ws } };
    } else importWorkbook = XLSX.read(e.target.result, { type: 'array' });
    importSheetIndex = 0;
    populateImportSheetSelect();
    renderImportSheet(importSheetIndex);
    document.getElementById('import-preview').style.display = 'block';
    dropZone.style.display = 'none';
  };
  if (isCsv) reader.readAsText(file); else reader.readAsArrayBuffer(file);
}

function populateImportSheetSelect() {
  // Excel の画面下にあるシートの見出し（タブ）と同じ並びで表示する
  const el = document.getElementById('import-sheet-tabs');
  if (!el) return;
  if (!importWorkbook || !Array.isArray(importWorkbook.SheetNames) || !importWorkbook.SheetNames.length) { el.innerHTML = ''; return; }
  el.innerHTML = importWorkbook.SheetNames.map((name, index) =>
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
  if (!importWorkbook || !Array.isArray(importWorkbook.SheetNames) || !importWorkbook.SheetNames.length) {
    importData = [];
    tbody.innerHTML = '';
    document.getElementById('preview-count').textContent = '';
    return;
  }
  const sheetName = importWorkbook.SheetNames[Math.max(0, Math.min(index, importWorkbook.SheetNames.length - 1))];
  const ws = importWorkbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
  // 表の種類（単語／コロケ）と各行の良し悪しは、書き出しと同じ解析（js/core/io.js）で決める
  const parsed = CK.IO.parseTable(rows);
  importData = parsed.rows;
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
  const valid = parsed.rows.filter(r => r.ok).length, invalid = parsed.rows.length - valid;
  const unit = parsed.kind === 'colloc' ? 'コロケ' : parsed.kind === 'term' ? '用語' : '語';
  const firstBad = parsed.rows.find(r => !r.ok);
  document.getElementById('preview-count').textContent = `${parsed.kind === 'colloc' ? 'コロケーション' : parsed.kind === 'term' ? '用語' : '単語'}の表：${valid} ${unit}を取り込めます` + (invalid ? `／${invalid} 行は取り込めません（${firstBad.reason}）` : '');
}

function populateImportDeckSelect() {
  const sel = document.getElementById('import-deck-select');
  const decks = loadDecks();
  sel.innerHTML = decks.map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('');
  if (!decks.length) sel.innerHTML = '<option value="">（先に単語帳を作成してください）</option>';
}

function importWords() {
  const deckId = parseInt(document.getElementById('import-deck-select').value);
  if (!deckId) { toast('単語帳を選択してください'); return; }
  const valid = importData.filter(r => r.ok);
  if (!valid.length) { toast('インポートできる項目がありません'); return; }
  const words = loadWords();
  valid.forEach(r => words.push(makeItem(deckId, r.item.kind, r.item)));
  saveWords(words);
  toast(`${valid.length} ${importKind === 'colloc' ? 'コロケ' : importKind === 'term' ? '用語' : '語'}をインポートしました`);
  clearImport();
  renderAll();
}

function clearImport() {
  importData = [];
  importWorkbook = null;
  importSheetIndex = 0;
  document.getElementById('import-preview').style.display = 'none';
  document.getElementById('drop-zone').style.display = 'block';
  document.getElementById('file-input').value = '';
  document.getElementById('preview-body').innerHTML = '';
  const tabs = document.getElementById('import-sheet-tabs');
  if (tabs) tabs.innerHTML = '';
}

