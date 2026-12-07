/* CoroK — ホーム（js/ui/home.js）
   画面の主役は「いまの場所」ひとつ。今日の旅程（残り問題数・想定時間）と、主な操作「出発する」だけを大きく置く。
   単語帳の切り替えと、学習のしかたは、下から出るシートに入れる。 */

/* ---------- 単語帳をつくる・消す ---------- */
let _newDeckCtx = null;
function openNewDeckModal(ctx) {
  _newDeckCtx = ctx || null;
  document.getElementById('new-deck-name').value = '';
  openModal('modal-new-deck');
}
document.getElementById('new-deck-name').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); createDeck(); }
});
function createDeck() {
  const name = document.getElementById('new-deck-name').value.trim();
  if (!name) { document.getElementById('new-deck-name').focus(); return; }
  const decks = loadDecks();
  const id = Date.now();
  decks.push({ id, name, createdAt: Date.now() });
  saveDecks(decks);
  closeModal('modal-new-deck');
  closeModal('sheet-decks');
  toast(`「${name}」を作成しました`);
  try { localStorage.setItem(LAST_DECK_KEY, String(id)); } catch (e) { /* 覚えられなくても続ける */ }
  renderAll();
  if (document.getElementById('screen-home').classList.contains('active')) showPlace(getCurrentDestination(id));
}
function confirmDeleteDeck(id) {
  const name = (loadDecks().find(d => d.id === id) || {}).name || '';
  confirm(`「${name}」を削除しますか？`, 'この単語帳の全ての項目も削除されます', () => deleteDeck(id));
}
function deleteDeck(id) {
  saveDecks(loadDecks().filter(d => d.id !== id));
  saveWords(loadWords().filter(w => w.deckId !== id));
  const session = LS.get(SESSION_KEY);
  if (session && session.deckId === id) clearSession();
  closeModal('sheet-board');
  toast('削除しました');
  renderAll();
  if (document.body.dataset.screen === 'words') showScreen('decks');
}

/* ---------- 選んでいる単語帳 ---------- */
function selectDeck(deckId) {
  try { localStorage.setItem(LAST_DECK_KEY, String(deckId)); } catch (e) { /* 覚えられなくても続ける */ }
  showPlace(getCurrentDestination(deckId));
  closeModal('sheet-decks');
  renderHome();
}
function openDeckSheet() { renderDeckSheet(); openModal('sheet-decks'); }

/* ---------- ホームの描画 ---------- */
/** 印の列。1問が1つの丸（kinds: review / new / retry / done / left）。文字で内訳を書かず、並びで見せる */
function dotsHtml(kinds, label) {
  return `<div class="dots" role="img" aria-label="${esc(label)}">${kinds.slice(0, 40).map((k, i) => `<i class="${k}" style="--i:${i}"></i>`).join('')}</div>`;
}
/** 直近7日の帯。連続して学習した日が、今日に向かって墨で塗られる */
function weekHtml(count, studiedToday) {
  const end = studiedToday ? 6 : 5, on = i => i <= end && i > end - count;
  return `<div class="week" role="img" aria-label="${count}日連続">${[0, 1, 2, 3, 4, 5, 6].map(i => `<i class="${on(i) ? 'on' : ''}"></i>`).join('')}</div>`;
}
/** 乗車券。左に「発 → 着」と印の列、右の切り取り線の先（半券）に問題数。紙に墨で組む */
function ticketHtml(o) {
  // 停車地は場所（city・country・idx を持つもの）か、地名の文字列。着（向かう先）には、国名を小さく添える。地名は長押しで地図へ
  const stops = o.stops.map((s, i) => {
    const p = typeof s === 'string' ? { city: s } : s, to = i > 0 && o.stops.length > 1;
    return `<div class="tk-stop${to ? ' to' : ''}">${o.stops.length > 1 ? `<small>${i ? '着' : '発'}</small>` : ''}<div class="tk-where"${p.idx != null ? ` data-hold="place" data-idx="${Number(p.idx)}"` : ''}><span class="tk-city${Array.from(p.city).length > 8 ? ' sm' : ''}">${cityHtml(p.city)}</span>${to && p.country ? `<span class="tk-country">${esc(p.country)}</span>` : ''}</div></div>`;
  }).join('');
  return `<div class="ticket" id="home-today" aria-live="polite"><div class="tk-main"><div class="tk-label">${esc(o.label || '')}</div>`
    + `<div class="tk-route${o.stops.length > 1 ? '' : ' single'}">${stops}</div>${o.visual || ''}${o.note ? `<p class="tk-note">${o.note}</p>` : ''}</div>`
    + `<div class="tk-stub">${o.done ? '<div class="tk-done" aria-label="本日分は済">済</div>' : `<div class="tk-num">${o.num}</div><div class="tk-unit">問</div>`}${o.time ? `<div class="tk-time">${o.time}</div>` : ''}</div></div>`;
}
/** 出発: 半券が切り取られて抜けてから、学習がはじまる */
let _departing = false;
function departQuiz(id, mode) {
  if (_departing) return;
  const go = () => (mode === 'extra' ? startQuizDeck(id, true, 'extra') : startQuizDeck(id));
  const tk = document.getElementById('home-today');
  if (!tk || !tk.classList.contains('ticket') || reducedMotion()) { go(); return; }
  _departing = true; tk.classList.add('tear');
  setTimeout(() => { _departing = false; go(); }, 380);
}
function renderHome() {
  const decks = loadDecks(), words = loadWords(), now = Date.now();
  const hero = document.getElementById('home-hero');
  renderDeckSheet(decks, words, now);
  if (!decks.length) {
    hero.innerHTML = `<div class="empty-card">${ICON.compass(44, 1.5)}<h2>最初の単語帳をつくりましょう</h2>`
      + `<button class="btn primary lg block" onclick="showScreen('decks')">単語帳をつくる</button></div>`;
    return;
  }
  const id = selectedDeckId(), deck = decks.find(d => d.id === id);
  const dest = getCurrentDestination(id), next = getNextDestination(id);
  const kind = getKind(id), plan = planFor(id), sAll = deckStats(id, words, now), s = deckStats(id, words, now, kind);
  const t = loadToday(), idn = Number(id);
  const key = CK.Budget.dayKey(now), st = loadStreak();
  const streak = st.count && (st.last === key || st.last === CK.Daily.prevDay(key)) ? `${st.count}日連続で学習中` : '';
  const resume = resumableSession(id);
  const c = plan.counts;
  const parts = [c.retry ? `間違えた ${c.retry}` : '', c.review ? `復習 ${c.review}` : '', c.new ? `新しく ${c.new}` : ''].filter(Boolean).join(' ・ ');
  const doneNote = t.studied ? `今日は ${t.studied} 問すすみました` : '';
  const arrow = ICON.chev(22, 2.6);
  let ticket = '', cta = '', msg = '';
  if (!sAll.cards) {
    ticket = `<div class="empty-card" id="home-today" style="padding:var(--s5)"><p style="margin:0 0 var(--s4)">この単語帳には、まだ項目がありません。</p><button class="btn primary lg block" onclick="addFirstItem(${idn})">項目を追加する</button></div>`;
  } else if (!s.cards) {
    ticket = `<div class="empty-card" id="home-today" style="padding:var(--s5)"><p style="margin:0">${kind === 'colloc' ? 'コロケーション' : '暗記（単語・用語）'}の項目は、まだありません。</p><button class="btn lg block" style="margin-top:var(--s4)" onclick="addFirstItem(${idn})">項目を追加する</button></div>`;
  } else if (resume) {
    const rf = CK.Scenery.place(_validIdx(resume.from) ? resume.from : dest.idx), rt = CK.Scenery.place(_validIdx(resume.to) ? resume.to : dest.idx);
    const left = resume.cards.length - resume.idx;
    ticket = ticketHtml({ label: resume.extra ? '別の単語' : '', stops: [rf, rt], num: left, visual: dotsHtml(resume.cards.map((_, i) => i < resume.idx ? 'done' : 'left'), `${resume.cards.length}問中 ${resume.idx}問まですすんでいます`), note: `` });
    cta = `<button class="btn primary lg block" onclick="departQuiz(${idn})">続きから${arrow}</button>`;
  } else if (plan.cards.length) {
    const kinds = plan.cards.map(c => c.bucket === 'retry' ? 'retry' : c.bucket === 'new' ? 'new' : 'review');
    const label = [c.retry ? `間違えた${c.retry}` : '', c.review ? `復習${c.review}` : '', c.new ? `新しく${c.new}` : ''].filter(Boolean).join('・');
    const studiedToday = st.last === key;
    ticket = ticketHtml({ stops: [dest, next], num: plan.cards.length.toLocaleString(), visual: dotsHtml(kinds, label) + (st.count && (studiedToday || st.last === CK.Daily.prevDay(key)) ? weekHtml(st.count, studiedToday) : '') });
    cta = `<button class="btn primary lg block" onclick="departQuiz(${idn})">出発する${arrow}</button>`;
  } else {
    const nr = typeof nextReviewText === 'function' ? nextReviewText(id) : '';
    const ex = planFor(id, true).cards.length;   // 先取り: 復習の期限を待つあいだに、まだ学んでいない単語を進める
    ticket = ticketHtml({ stops: [dest], done: true, note: [nr].filter(Boolean).map(esc).join('<br>'), visual: st.count ? weekHtml(st.count, st.last === key) : '' });
    cta = ex ? `<button class="btn primary lg block" onclick="departQuiz(${idn},'extra')">別の単語を学ぶ（${ex}問）${arrow}</button>` : '';
  }
  if (plan.deferred && s.cards && !resume) msg = `<p class="hero-msg">復習が ${plan.deferred} 問たまっています。1日の量を超える分は、明日以降に回します。</p>`;
  hero.innerHTML = `<div class="hero-head"><h1 class="hero-place" data-hold="place" data-idx="${Number(dest.idx)}"${placeFont(dest.city) ? ` style="font-size:${placeFont(dest.city)}"` : ''}>${cityHtml(dest.city)}</h1><p class="hero-coord">${ICON.pin(14)}<span>${esc(coordLabel(dest))}</span></p></div>`
    + ticket + kindSwitchHtml(id, sAll.kinds, kind) + (cta ? `<div class="hero-go">${cta}</div>` : '')
    + `<div class="hero-foot"><button class="btn" onclick="openDeckSheet()" aria-haspopup="dialog" aria-label="単語帳を切り替える（いま: ${esc(deck.name)}）"><span class="t">${esc(deck.name)}</span>${ICON.chevD(16)}</button>`
    + `<button class="btn icon" onclick="openBoarding(${idn})" aria-haspopup="dialog" aria-label="答え方" title="答え方">${ICON.sliders(20)}</button></div>${msg}`;
}
function addFirstItem(deckId) { openWords(deckId); setTimeout(() => openWordModal(), 80); }
function renderAll() { try { renderHome(); if (typeof renderDeckIndex === 'function') renderDeckIndex(); } catch (e) { console.error('[CoroK] renderHome failed', e); throw e; } }

/* ---------- 単語帳の一覧（タブ） ---------- */
function renderDeckIndex() {
  const el = document.getElementById('deck-index'); if (!el) return;
  const decks = loadDecks(), words = loadWords(), now = Date.now();
  if (!decks.length) { el.innerHTML = `<div class="empty">${ICON.stack(40, 1.5)}<p>まだ単語帳がありません</p><small>右上の「新規作成」からつくれます。</small></div>`; return; }
  el.innerHTML = decks.map(d => {
    const s = deckStats(d.id, words, now), id = Number(d.id);
    return `<div class="deck-tile" role="button" tabindex="0" onkeydown="if(event.target===this&&(event.key==='Enter'||event.key===' ')){event.preventDefault();openWords(${id})}" onclick="openWords(${id})">`
      + `<div class="deck-main"><div class="deck-name">${esc(d.name)}</div><div class="deck-meta"><span>${s.items} 項目</span>${s.due > 0 ? `<span class="due">復習 ${s.due}</span>` : ''}</div></div>`
      + `<span class="row-go" aria-hidden="true">${ICON.chev(18)}</span></div>`;
  }).join('');
}

/* ---------- 単語帳の切り替え（シート） ---------- */
function renderDeckSheet(decks, words, now) {
  decks = decks || loadDecks(); words = words || loadWords(); now = now || Date.now();
  const el = document.getElementById('home-deck-list'); if (!el) return;
  const cur = selectedDeckId();
  const addRow = `<button class="deck-add" onclick="closeModal('sheet-decks');openNewDeckModal()">${ICON.plus(18)}新しい単語帳</button>`;
  if (!decks.length) { el.innerHTML = addRow; return; }
  el.innerHTML = decks.map(d => {
    const s = deckStats(d.id, words, now);
    const dest = getCurrentDestination(d.id);
    const id = Number(d.id);
    return `<div class="deck-row${d.id === cur ? ' current' : ''}" role="button" tabindex="0" ${d.id === cur ? 'aria-current="true"' : ''} onkeydown="if(event.target===this&&(event.key==='Enter'||event.key===' ')){event.preventDefault();selectDeck(${id})}" onclick="selectDeck(${id})">
      <div class="deck-main">
        <div class="deck-name">${esc(d.name)}</div>
        <div class="deck-meta"><span>${s.items} 項目${s.colloc || s.term ? `（${[s.colloc ? `コロケーション ${s.colloc}` : '', s.term ? `用語 ${s.term}` : ''].filter(Boolean).join('・')}）` : ''}</span>${s.due > 0 ? `<span class="due">復習 ${s.due}</span>` : ''}</div>
      </div>
    </div>`;
  }).join('') + addRow;
}

/* ---------- 学習のしかた（シート） ---------- */
function openBoarding(deckId) {
  try { localStorage.setItem(LAST_DECK_KEY, String(deckId)); } catch (e) { /* 覚えられなくても続ける */ }
  if (document.getElementById('screen-home').classList.contains('active')) { showPlace(getCurrentDestination(deckId)); renderHome(); }
  renderBoardScreen(deckId);
  openModal('sheet-board');
}
function setBoardDir(deckId, v) { setDeckOpt(deckId, 'optDir', v); renderBoardScreen(deckId); }
function setBoardFmt(deckId, v) { setDeckOpt(deckId, 'optFmt', v); renderBoardScreen(deckId); renderHome(); }

/* ---------- 学習のモードの切り替え（暗記＝単語＋用語 ／ コロケーション） ---------- */
const KIND_LABEL = { memo: '暗記', colloc: 'コロケーション' };
/** 項目のある単語帳に、いつも出す。選ぶと、そのモードだけで今日の旅程を組む（単語帳ごとに覚えている） */
function kindSwitchHtml(deckId, kinds, cur) {
  const n = { memo: (kinds.word || 0) + (kinds.term || 0), colloc: kinds.colloc || 0 };
  if (!n.memo && !n.colloc) return '';
  return `<div class="kind-seg" role="group" aria-label="学習のモード">${['memo', 'colloc'].map(k => `<button type="button" class="kind-item${cur === k ? ' active' : ''}" aria-pressed="${cur === k}" data-kind="${k}" onclick="setKind(${Number(deckId)},'${k}')">${KIND_LABEL[k]}</button>`).join('')}</div>`;
}
function setKind(deckId, k) { setDeckOpt(deckId, 'optKind', k); renderHome(); }

function renderBoardScreen(deckId) {
  const deck = loadDecks().find(d => d.id === deckId);
  const pass = document.getElementById('board-pass');
  if (!deck) { pass.innerHTML = ''; return; }
  const words = loadWords();
  const direction = getDirection(deckId), format = getFormat(deckId);
  const hasWord = words.some(w => String(w.deckId) === String(deckId) && CK.SRS.kindOf(w) === 'word');
  document.getElementById('board-title').textContent = '答え方';
  const pr = v => `aria-pressed="${v ? 'true' : 'false'}"`;
  const seg = (id, label, cur, opts, fn) => `<div class="opt"><div class="seg" id="${id}-${deckId}" role="group" aria-label="${label}">`
    + opts.map(([v, t]) => `<button class="seg-item ${cur === v ? 'active' : ''}" ${pr(cur === v)} onclick="${fn}(${deckId},'${v}')">${t}</button>`).join('') + '</div></div>';
  pass.innerHTML = seg('fmt', '答え方', format, [['auto', '自動'], ['choice', '4択'], ['input', '入力']], 'setBoardFmt')
    + (hasWord ? seg('dir', '単語の向き', direction, [['auto', '自動'], ['m2w', '意味 → 単語'], ['w2m', '単語 → 意味']], 'setBoardDir') : '');
}
