/* CoroK — 画面の共通部品（js/ui/kit.js）
   アイコン・通知・シート／ダイアログ・画面の切り替え・印（朱印）とリングの描画。学習や保存のロジックには触れない。
   app.js より先に読み込む（ほかの画面の部品がここの関数を使う）。 */

/* ---------- 文字・日付 ---------- */
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
const pad2 = n => (n < 10 ? '0' : '') + n;
const fmtDate = ts => { const d = new Date(ts); return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate()); };
const fmtMD = ts => { const d = new Date(ts); return (d.getMonth() + 1) + '/' + d.getDate(); };
const fmtHM = ts => { const d = new Date(ts); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
/** 英字の語句か（英語は Newsreader、日本語は明朝で組むための判定） */
const isLatin = s => { s = String(s == null ? '' : s).trim(); return !!s && /[A-Za-z]/.test(s) && /^[\x20-\x7E\u00C0-\u024F\u2018\u2019\u201C\u201D\u2013\u2014\u2026]+$/.test(s); };
/** 訳の [ ] で囲んだ部分を、印（mark）にして見せる。コロケーションの訳で、フレーズの隠す部分と対応する */
const markBrackets = s => esc(s).replace(/\[([^\[\]]+)\]/g, '<mark class="wr-blank">$1</mark>');
const langClass = s => (isLatin(s) ? 'lat' : 'ja');

/* ---------- 線画アイコン（絵文字は使わない） ---------- */
const _ICON_PATHS = {
  pin: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0119 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  chev: '<polyline points="9 18 15 12 9 6"/>',
  chevL: '<polyline points="15 18 9 12 15 6"/>',
  chevD: '<polyline points="6 9 12 15 18 9"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/>',
  close: '<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/>',
  check: '<polyline points="5 12.5 10 17.5 19 7"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  note: '<path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5"/><line x1="9" y1="13" x2="15" y2="13"/><line x1="9" y1="17" x2="13" y2="17"/>',
  plug: '<path d="M9 3v5M15 3v5"/><path d="M6 8h12v3a6 6 0 01-12 0z"/><path d="M12 17v4"/>',
  restore: '<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3"/>',
  route: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h6.5a3.5 3.5 0 000-7h-5a3.5 3.5 0 010-7H16"/>',
  journal: '<path d="M6 4h11a1 1 0 011 1v15H7a1 1 0 01-1-1z"/><path d="M6 16.5h12"/><path d="M10 4v6l2-1.4 2 1.4V4"/>',
  swap: '<path d="M8 4v14"/><polyline points="4 14 8 18 12 14"/><path d="M16 20V6"/><polyline points="12 10 16 6 20 10"/>',
  gear: '<circle cx="12" cy="12" r="3.3"/><path d="M12 3v2.4M12 18.6V21M21 12h-2.4M5.4 12H3M18.1 5.9l-1.7 1.7M7.6 16.4l-1.7 1.7M18.1 18.1l-1.7-1.7M7.6 7.6L5.9 5.9"/>',
  stack: '<path d="M4 7l8-3.5L20 7l-8 3.5z"/><path d="M4 12l8 3.5 8-3.5"/><path d="M4 17l8 3.5 8-3.5"/>',
  sliders: '<line x1="4" y1="8" x2="20" y2="8"/><circle cx="9" cy="8" r="2.4"/><line x1="4" y1="16" x2="20" y2="16"/><circle cx="15" cy="16" r="2.4"/>',
  play: '<path d="M7 5l12 7-12 7z"/>',
  speaker: '<path d="M11 5L6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 010 7"/><path d="M18.5 5.5a9 9 0 010 13"/>',
  flag: '<path d="M6 21V4"/><path d="M6 5h11l-2.5 3.5L17 12H6"/>',
};
const ICON = {};
Object.keys(_ICON_PATHS).forEach(k => {
  ICON[k] = (n = 18, sw = 2) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${_ICON_PATHS[k]}</svg>`;
});
/** index.html に空の入れ物（id）で置いたアイコンを、起動時にまとめて入れる */
function mountStaticIcons() {
  const map = {
    'q-back-ic': ['close', 22, 2], 'w-back-ic': ['chevL', 16], 'w-add-ic': ['plus', 16, 2.4], 'sheet-table-x': ['close', 20],
    'ni-home': ['route', 24], 'ni-journal': ['journal', 24], 'ni-decks': ['stack', 24], 'ni-settings': ['gear', 24],
    'sheet-decks-x': ['close', 20], 'sheet-links-x': ['close', 20], 'sheet-export-x': ['close', 20], 'sheet-board-x': ['close', 20], 'modal-word-x': ['close', 20],
  };
  Object.keys(map).forEach(id => { const el = document.getElementById(id); const [k, n, sw] = map[id]; if (el) el.innerHTML = ICON[k](n, sw); });
}

/** 地名を、「・」で区切った単位で折り返せる形にして出す（長い地名が語の途中で切れないように） */
const cityHtml = c => String(c || '').split(/(?<=・)/).map(s => `<span class="cw">${esc(s)}</span>`).join('');
/** 地名の長さに応じた、大きな見出しの文字の大きさ（短い地名は大きく、長い地名は2行に収まる大きさに） */
function placeFont(city) {
  const n = Array.from(String(city || '')).length;
  return n <= 4 ? '' : n <= 6 ? 'clamp(40px,11.5vw,56px)' : n <= 9 ? 'clamp(34px,9.5vw,46px)' : 'clamp(30px,8vw,38px)';
}
/** 北緯35.7°・東経139.8° のような短い座標表記（地点データの緯度経度から作る） */
function coordLabel(p) {
  if (!p || typeof p.lat !== 'number' || typeof p.lon !== 'number') return '';
  return `${Math.abs(p.lat).toFixed(1)}°${p.lat >= 0 ? 'N' : 'S'} ${Math.abs(p.lon).toFixed(1)}°${p.lon >= 0 ? 'E' : 'W'}`;
}
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const reducedMotion = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };

/* ---------- 通知 ---------- */
let _toastTimer = null;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

/* ---------- シート・ダイアログ（.overlay） ---------- */
const _opener = {};
function openModal(id) {
  const m = document.getElementById(id); if (!m) return;
  _opener[id] = document.activeElement;
  if (m._sheetReset) m._sheetReset();   // 指で閉じた直後の位置・暗幕を戻す
  m.classList.add('open');
  document.body.classList.add('sheet-open');
  setTimeout(() => {
    if (!m.classList.contains('open')) return;
    const field = m.querySelector('[data-autofocus]') || m.querySelector('input:not([type=file]),textarea,select');
    const box = m.querySelector('.panel-sheet,.modal');
    if (field) field.focus({ preventScroll: true });
    else if (box) { box.tabIndex = -1; box.focus({ preventScroll: true }); }   // ボタンに枠が出るのを避ける（読み上げは、シートの題名から始まる）
  }, 60);
}
function closeModal(id) {
  const m = document.getElementById(id); if (!m) return;
  const wasOpen = m.classList.contains('open');
  m.classList.remove('open');
  if (wasOpen && id === 'modal-word' && typeof onWordModalClosed === 'function') setTimeout(onWordModalClosed, 0);   // 出題中の編集を、問題の表示に反映する
  if (!document.querySelector('.overlay.open')) document.body.classList.remove('sheet-open');
  const o = _opener[id]; _opener[id] = null;
  if (o && o.focus && document.contains(o) && o !== document.body) { try { o.focus({ preventScroll: true }); } catch (e) { /* 戻せなくても続ける */ } }
}
document.querySelectorAll('.overlay').forEach(m => {
  m.addEventListener('click', e => { if ((e.target === m || (e.target.classList && e.target.classList.contains('scrim'))) && m.id !== 'modal-confirm') closeModal(m.id); });
});
document.addEventListener('keydown', e => {
  const open = [...document.querySelectorAll('.overlay.open')];
  if (!open.length) return;
  const top = open[open.length - 1];
  if (e.key === 'Escape') { closeModal(top.id); return; }
  if (e.key === 'Tab') {           // 開いている間は、フォーカスをシートの中に閉じ込める
    const f = [...top.querySelectorAll('button,input:not([type=file]),select,textarea,a[href],[tabindex="0"]')].filter(x => !x.disabled && x.offsetParent !== null);
    if (!f.length) return;
    const a = f[0], z = f[f.length - 1];
    if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
    else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    else if (!top.contains(document.activeElement)) { e.preventDefault(); a.focus(); }
  }
});

/* ---------- 確認ダイアログ ---------- */
const _CONFIRM_LABEL = { trash: '削除する', restore: '実行する', plug: 'やめる' };
function confirm(msg, sub, onOk, icon = 'trash', okLabel) {
  document.getElementById('confirm-icon').innerHTML = (ICON[icon] || ICON.trash)(32, 1.8);
  document.getElementById('confirm-msg').textContent = msg;
  document.getElementById('confirm-sub').textContent = sub || '';
  const ok = document.getElementById('confirm-ok-btn');
  ok.textContent = okLabel || _CONFIRM_LABEL[icon] || '実行する';
  ok.className = 'btn ' + (icon === 'trash' ? 'danger' : 'primary');
  ok.onclick = () => { closeModal('modal-confirm'); onOk(); };
  openModal('modal-confirm');
}

/* ---------- 画面の切り替え ---------- */
const NAV = { home: 'nav-home', quiz: 'nav-home', result: 'nav-home', words: 'nav-decks', decks: 'nav-decks', journal: 'nav-journal', settings: 'nav-settings' };
const DEPTH = { home: 0, journal: 0, decks: 0, settings: 0, words: 1, quiz: 1, result: 2 };
/** タブの点を、いまの画面の位置へ滑らせる */
function moveTabDot() {
  const dot = document.getElementById('tab-dot'), bar = dot && dot.parentElement, cur = document.querySelector('.nav-item.active');
  if (!dot || !cur || !bar.offsetWidth) return;
  const b = bar.getBoundingClientRect(), r = cur.getBoundingClientRect();
  dot.style.setProperty('--tx', Math.round(r.left - b.left) + 'px'); dot.style.setProperty('--tw', Math.round(r.width) + 'px');   // 光のつぶは、いまの項目の幅で重なる
}
window.addEventListener('resize', moveTabDot);
function showScreen(id) {
  const prev = document.body.dataset.screen;
  document.body.dataset.dir = prev === id ? 'tab' : (DEPTH[id] === DEPTH[prev] ? 'tab' : DEPTH[id] > DEPTH[prev] ? 'fwd' : 'back');
  // 出題以外の画面に移る場合、正解後の自動送りタイマーが残っていたら破棄する（後で戻ったとき無関係なカードが1枚飛ばされるため）
  if (id !== 'quiz' && typeof qAdvanceTimer !== 'undefined' && qAdvanceTimer) { clearTimeout(qAdvanceTimer); qAdvanceTimer = null; }
  document.querySelectorAll('.overlay.sheet.open').forEach(o => closeModal(o.id));   // 画面を移るときは、開いているシートを閉じる
  if (id !== 'words') { if (typeof wordsSel !== 'undefined') wordsSel = null; const sb = document.getElementById('sel-bar'); if (sb) sb.hidden = true; document.body.classList.remove('selecting'); }   // 項目の選択は、一覧を離れたら解く
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => { n.classList.remove('active'); n.removeAttribute('aria-current'); });
  document.getElementById('screen-' + id).classList.add('active');
  const nid = NAV[id]; if (nid) { const n = document.getElementById(nid); n.classList.add('active'); n.setAttribute('aria-current', 'page'); }
  document.body.dataset.screen = id;
  if (id !== 'quiz') document.documentElement.style.setProperty('--travel', id === 'result' ? 1 : 0);   // 出題中だけ、背景が横へ流れる
  moveTabDot();
  document.body.classList.toggle('focus', id === 'quiz' || id === 'result');
  if (id === 'home') { renderHome(); const h = document.getElementById('home-hero'); h.classList.remove('enter'); void h.offsetWidth; h.classList.add('enter'); clearTimeout(h._t); h._t = setTimeout(() => h.classList.remove('enter'), 2000); }
  if (id === 'decks') renderDeckIndex();
  if (id === 'settings') initSettings();
  if (id === 'words') renderWords();
  if (id === 'journal') renderJournal();
  ensureAmbientScenery(id);
  window.scrollTo({ top: 0, behavior: 'instant' });
}

/* ---------- 部品: リング・印 ---------- */
/** 円形の進み具合。pct は 0〜100 */
function ringSvg(pct, size, label, stroke, noText) {
  const r = (size - 14) / 2, c = size / 2, C = 2 * Math.PI * r, off = C * (1 - Math.max(0, Math.min(100, pct)) / 100);
  const fs = Math.round(size * 0.22);
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(label || '')}"><circle cx="${c}" cy="${c}" r="${r}" class="ring-bg"${stroke ? ` style="stroke-width:${stroke}"` : ''}/><circle cx="${c}" cy="${c}" r="${r}" class="ring-fg" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 ${c} ${c})"${stroke ? ` style="stroke-width:${stroke}"` : ''}/>${noText ? '' : `<text x="${c}" y="${c + fs * 0.36}" text-anchor="middle" class="ring-t" style="font-size:${fs}px">${Math.round(pct)}%</text>`}</svg>`;
}
/** 印の文字は、縦書きの機能に頼らず、1文字ずつ縦に積んで並べる（フォントによる字送りの差が出ないように）。
 *  長い名前は2列に割る。右の列から読む。戻り値: { html, fs } */
function sealColumns(chars) {
  return `<span class="seal-col">${chars.map(c => `<i${/[ー〜～—－-]/.test(c) ? ' class="rot"' : ''}>${esc(c)}</i>`).join('')}</span>`;
}
function sealCityLayout(city) {
  const chars = Array.from(String(city || ''));
  const n = chars.length || 1;
  const rows = n <= 4 ? n : Math.ceil(n / 2);       // 1列に入れる字数
  const cols = [];
  for (let i = 0; i < chars.length; i += rows) cols.push(chars.slice(i, i + rows));
  const fs = Math.min(0.3, 0.74 / rows / 1.08);
  return { html: cols.map(sealColumns).join(''), fs: fs.toFixed(3) };
}
/** 到着の印（朱印）。size は px。date を渡すと、印の下に日付を添える */
function sealHtml(city, opts) {
  opts = opts || {};
  const lay = sealCityLayout(city);
  const size = opts.size || 132;
  return `<div class="seal${opts.animate ? ' stamp-in' : ''}" style="--sz:${size}px" role="img" aria-label="到着の印 ${esc(city)}">`
    + `<div class="seal-body"><span class="seal-city" style="--fs:${lay.fs}">${lay.html}</span><span class="seal-tag">${sealColumns(Array.from(opts.tag || '到着'))}</span></div>`
    + (opts.date ? `<span class="seal-date">${esc(opts.date)}</span>` : '') + `</div>`;
}
