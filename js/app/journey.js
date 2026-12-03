/* CoroK — 旅と背景（js/app/journey.js）
   単語帳ごとの「いまの場所」と、背景の風景の切り替え。
   （v1.16.0 で js/legacy/app.js を役割ごとに分けた。グローバルの関数・定数は従来のまま） */
/* ============================================================
   DESTINATIONS — 世界各地の風景をめぐる旅
   地点の定義・写真の取得・オフライン保存は scenery.js が担当する。
   ここでは「単語帳ごとに今いる場所(current)と次の場所(next)」だけを管理する。
   学習を *はじめる* たびに next へ移動し、新しい next をランダムに決める。
   写真は国旗・地図を含まない風景写真のみ（scenery.js 参照）。
   ============================================================ */
const DEST_PROGRESS_KEY = 'cr_dest_progress_v2';

function getDeckProgress() { return LS.get(DEST_PROGRESS_KEY) || {}; }
const _validIdx = n => typeof n === 'number' && isFinite(n) && n >= 0 && n < CK.Scenery.PLACE_COUNT;
/* 単語帳ごとの「いまの場所」と「次の場所」。単語帳に保存するので、同期で別の端末にも引き継がれる。
   （v1.10.1 以前に端末だけに保存していた分は、最初に見つけた時に単語帳へ移す） */
function getDeckDest(deckId) {
  const decks = loadDecks();
  const d = decks.find(x => x.id === deckId);
  if (d && _validIdx(d.destCur) && _validIdx(d.destNext)) return { current: d.destCur, next: d.destNext };
  const legacy = getDeckProgress()[deckId];
  let entry = (legacy && _validIdx(legacy.current) && _validIdx(legacy.next)) ? { current: legacy.current, next: legacy.next } : null;
  if (!entry) { const current = CK.Scenery.randomPlaceIdx(); entry = { current, next: CK.Scenery.randomPlaceIdx(current) }; }
  if (d) { d.destCur = entry.current; d.destNext = entry.next; saveDecks(decks); }
  return entry;
}
function getCurrentDestination(deckId) { return CK.Scenery.place(getDeckDest(deckId).current); }
function getNextDestination(deckId) { return CK.Scenery.place(getDeckDest(deckId).next); }
function advanceDeckLap(deckId) {
  const entry = getDeckDest(deckId);
  const newCurrent = entry.next;
  const newNext = CK.Scenery.randomPlaceIdx(newCurrent);
  const decks = loadDecks();
  const d = decks.find(x => x.id === deckId);
  if (d) { d.destCur = newCurrent; d.destNext = newNext; saveDecks(decks); }
  CK.Scenery.markVisited(newCurrent);
}
/* 背景の風景と、左上の場所表示。どの画面でも、いまの単語帳の場所の風景を出す。
   場所が変わらない間は、写真を読み込み直さない。 */
const LAST_DECK_KEY = 'cr_last_deck';
const AMBIENT_KEY = 'cr_ambient_idx';
let shownPlaceIdx = -1;

function setPlaceCaption(p) {
  const el = document.getElementById('place-caption');
  if (!el) return;
  if (!p) { el.classList.remove('show'); el.innerHTML = ''; return; }
  el.innerHTML = `${ICON.pin(14)}<span class="pc-city">${esc(p.city)}</span><span class="pc-coord">${esc(coordLabel(p))}</span>`;
  el.classList.add('show');
}
function showPlace(p) {
  if (!p || p.idx === shownPlaceIdx) return;
  shownPlaceIdx = p.idx;
  setPlaceCaption(p);
  return CK.Scenery.show(p.idx);
}
function applyDestinationBackground(deckId) {
  try { localStorage.setItem(LAST_DECK_KEY, String(deckId)); } catch (e) { /* 覚えられなくても続ける */ }
  return showPlace(getCurrentDestination(deckId));
}
/** いま選んでいる単語帳（最後に開いた単語帳。無ければ先頭）。単語帳が無ければ null */
function selectedDeckId() {
  const decks = loadDecks();
  if (!decks.length) return null;
  let id = NaN;
  try { id = Number(localStorage.getItem(LAST_DECK_KEY)); } catch (e) { /* 既定に従う */ }
  return (decks.find(x => x.id === id) || decks[0]).id;
}
/** 単語帳を選んでいない画面で背景にする場所。選んでいる単語帳の場所、単語帳が無い間は保存した場所 */
function ambientPlace() {
  const id = selectedDeckId();
  if (id != null) return getCurrentDestination(id);
  let i = NaN;
  try { i = parseInt(localStorage.getItem(AMBIENT_KEY), 10); } catch (e) { /* 既定に従う */ }
  if (!(i >= 0 && i < CK.Scenery.PLACE_COUNT)) {
    i = CK.Scenery.randomPlaceIdx();
    try { localStorage.setItem(AMBIENT_KEY, String(i)); } catch (e) { /* 次回また選ぶ */ }
  }
  return CK.Scenery.place(i);
}
function ensureAmbientScenery(screenId) {
  showDestinationLayer(true);
  // 出題・到着の背景は、出発地・目的地を学習の側で指定している（session / arrival）
  if (screenId === 'quiz' || screenId === 'result') return;
  showPlace(ambientPlace());
}
function showDestinationLayer(show) {
  document.getElementById('dest-bg').classList.toggle('show', show);
  document.getElementById('dest-scrim').classList.toggle('show', show);
  document.getElementById('dest-credit').classList.toggle('show', show);
}
