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
  if (_newDeckCtx === 'import') {
    populateImportDeckSelect();
    document.getElementById('import-deck-select').value = id;
  } else if (document.getElementById('screen-home').classList.contains('active')) showPlace(getCurrentDestination(id));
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
/** 乗車券。左に「発 → 着」と内訳、右の切り取り線の先（半券）に問題数。紙に墨で組む */
function ticketHtml(o) {
  const stops = o.stops.map((s, i) => `<div class="tk-stop${i && o.stops.length > 1 ? ' to' : ''}">${o.stops.length > 1 ? `<small>${i ? '着' : '発'}</small>` : ''}<span class="tk-city${Array.from(s).length > 8 ? ' sm' : ''}">${cityHtml(s)}</span></div>`).join('');
  return `<div class="ticket" id="home-today" aria-live="polite"><div class="tk-main"><div class="tk-label">${esc(o.label)}</div>`
    + `<div class="tk-route${o.stops.length > 1 ? '' : ' single'}">${stops}</div>${o.note ? `<p class="tk-note">${o.note}</p>` : ''}</div>`
    + `<div class="tk-stub">${o.done ? '<div class="tk-done" aria-label="本日分は済">済</div>' : `<div class="tk-num">${o.num}</div><div class="tk-unit">問</div>`}${o.time ? `<div class="tk-time">${o.time}</div>` : ''}</div></div>`;
}
function renderHome() {
  const decks = loadDecks(), words = loadWords(), now = Date.now();
  const hero = document.getElementById('home-hero');
  renderDeckSheet(decks, words, now);
  if (!decks.length) {
    hero.innerHTML = `<div class="empty-card">${ICON.compass(44, 1.5)}<h2>最初の単語帳をつくりましょう</h2><p>単語帳ごとに、世界のどこかの風景が背景になります。1回の学習が、1つの旅になります。</p>`
      + `<button class="btn primary lg block" onclick="openNewDeckModal()">単語帳をつくる</button><button class="btn block" onclick="showScreen('data')">ファイルから取り込む</button></div>`;
    return;
  }
  const id = selectedDeckId(), deck = decks.find(d => d.id === id);
  const dest = getCurrentDestination(id), next = getNextDestination(id);
  const plan = planFor(id), mode = getMode(id), s = deckStats(id, words, now);
  const t = loadToday(), idn = Number(id);
  const key = CK.Budget.dayKey(now), st = loadStreak();
  const streak = st.count && (st.last === key || st.last === CK.Daily.prevDay(key)) ? `${st.count}日連続で学習中` : '';
  const resume = resumableSession(id);
  const c = plan.counts;
  const parts = [c.retry ? `間違えた ${c.retry}` : '', c.review ? `復習 ${c.review}` : '', c.new ? `新しく ${c.new}` : ''].filter(Boolean).join(' ・ ');
  const doneNote = t.studied ? `今日は ${t.studied} 問すすみました` : '';
  const arrow = ICON.chev(22, 2.6);
  let ticket = '', cta = '', msg = '';
  if (!s.cards) {
    ticket = `<div class="empty-card" id="home-today" style="padding:var(--s5)"><p style="margin:0 0 var(--s4)">この単語帳には、まだ項目がありません。</p><button class="btn primary lg block" onclick="addFirstItem(${idn})">項目を追加する</button></div>`;
  } else if (resume) {
    const rf = CK.Scenery.place(_validIdx(resume.from) ? resume.from : dest.idx), rt = CK.Scenery.place(_validIdx(resume.to) ? resume.to : dest.idx);
    const left = resume.cards.length - resume.idx;
    ticket = ticketHtml({ label: resume.mode === 'due' ? '途中の旅程' : '自由に練習（途中）', stops: resume.mode === 'due' ? [rf.city, rt.city] : [rf.city], num: left, time: `あと${left}問`, note: `${resume.idx} / ${resume.cards.length} 問まですすんでいます` });
    cta = `<button class="btn primary lg block" onclick="startQuizDeck(${idn})">続きから${arrow}</button>`;
  } else if (mode === 'random') {
    const n = getRandomCount(id) ? Math.min(getRandomCount(id), s.cards) : s.cards;
    ticket = ticketHtml({ label: '自由に練習', stops: [dest.city], num: n, time: '', note: '記録には残らず、場所も動きません。' });
    cta = `<button class="btn primary lg block" onclick="startQuizDeck(${idn},true)">練習をはじめる${arrow}</button>`;
  } else if (plan.cards.length) {
    ticket = ticketHtml({ label: '今日の旅程', stops: [dest.city, next.city], num: plan.cards.length.toLocaleString(), time: `約${plan.estMinutes}分`, note: [parts, doneNote, streak].filter(Boolean).map(esc).join('<br>') });
    cta = `<button class="btn primary lg block" onclick="startQuizDeck(${idn})">出発する${arrow}</button>`;
  } else {
    const nr = typeof nextReviewText === 'function' ? nextReviewText(id) : '';
    ticket = ticketHtml({ label: '今日の旅程', stops: [dest.city], done: true, time: `${t.studied}問 学習`, note: ['今日の旅程は、すべて終わっています。', nr, streak].filter(Boolean).map(esc).join('<br>') });
    cta = `<button class="btn primary lg block" onclick="startQuizDeck(${idn},true,'random')">自由に練習する${arrow}</button>`;
  }
  if (plan.deferred && s.cards && !resume) msg = `<p class="hero-msg">復習が ${plan.deferred} 問たまっています。1日の量を超える分は、明日以降に回します。</p>`;
  hero.innerHTML = `<div class="hero-head"><p class="hero-kicker">いまの場所</p><h1 class="hero-place"${placeFont(dest.city) ? ` style="font-size:${placeFont(dest.city)}"` : ''}>${cityHtml(dest.city)}</h1><p class="hero-coord">${ICON.pin(14)}<span>${esc(coordLabel(dest))}</span></p></div>`
    + ticket + (cta ? `<div class="hero-go">${cta}</div>` : '')
    + `<div class="hero-foot"><button class="btn" onclick="openDeckSheet()" aria-haspopup="dialog" aria-label="単語帳を切り替える（いま: ${esc(deck.name)}）"><span class="t">${esc(deck.name)}</span>${ICON.chevD(16)}</button>`
    + `<button class="btn icon" onclick="openBoarding(${idn})" aria-haspopup="dialog" aria-label="学習のしかた" title="学習のしかた">${ICON.sliders(20)}</button></div>${msg}`;
}
function addFirstItem(deckId) { openWords(deckId); setTimeout(() => openWordModal(), 80); }
function renderAll() { try { renderHome(); } catch (e) { console.error('[CoroK] renderHome failed', e); throw e; } }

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
        <div class="deck-place">${ICON.pin(12)}<span>${esc(dest.city)}</span></div>
        <div class="deck-name">${esc(d.name)}</div>
        <div class="deck-meta">
          <span>${s.items} 項目${s.colloc ? `（コロケ ${s.colloc}）` : ''}</span>
          ${s.due > 0 ? `<span class="due">復習 ${s.due}</span>` : ''}<span class="mastered">定着 ${s.mastered}%</span>
        </div>
      </div>
      <button class="icon-btn" onclick="event.stopPropagation();closeModal('sheet-decks');openWords(${id})" aria-label="「${esc(d.name)}」の項目を管理">${ICON.edit(18)}</button>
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
function setBoardMode(deckId, mode) { setDeckOpt(deckId, 'optMode', mode); renderBoardScreen(deckId); renderHome(); }
function setBoardCount(deckId, count) { setDeckOpt(deckId, getMode(deckId) === 'random' ? 'optRand' : 'optDue', count); renderBoardScreen(deckId); renderHome(); }
function setBoardDir(deckId, v) { setDeckOpt(deckId, 'optDir', v); renderBoardScreen(deckId); }
function setBoardFmt(deckId, v) { setDeckOpt(deckId, 'optFmt', v); renderBoardScreen(deckId); renderHome(); }

function renderBoardScreen(deckId) {
  const deck = loadDecks().find(d => d.id === deckId);
  const pass = document.getElementById('board-pass');
  if (!deck) { pass.innerHTML = ''; return; }
  const words = loadWords(), now = Date.now();
  const s = deckStats(deckId, words, now);
  const mode = getMode(deckId), direction = getDirection(deckId), format = getFormat(deckId);
  const plan = planFor(deckId);
  const hasWord = words.some(w => String(w.deckId) === String(deckId) && w.kind !== 'colloc');
  document.getElementById('board-title').textContent = deck.name;
  const dest = getCurrentDestination(deckId);
  const pool = s.cards, count = getRandomCount(deckId);
  const counts = [10, 20, 30, 50].filter(c => c < pool);
  const all = count === 0 || count >= pool;
  const countPills = counts.map(c => `<button class="count-pill ${count === c ? 'active' : ''}" aria-pressed="${count === c}" onclick="setBoardCount(${deckId},${c})">${c}問</button>`).join('')
    + `<button class="count-pill ${all ? 'active' : ''}" aria-pressed="${all}" onclick="setBoardCount(${deckId},0)">すべて（${pool}問）</button>`;
  const pr = v => `aria-pressed="${v ? 'true' : 'false'}"`;
  const c = plan.counts;
  const journey = plan.cards.length
    ? `<div class="journey"><div class="journey-main"><span class="journey-num">${plan.cards.length}</span><span class="journey-unit">問</span><span class="journey-time">約${plan.estMinutes}分</span></div>
       <p class="journey-detail">${[c.retry ? `間違えた問題 ${c.retry}` : '', c.review ? `復習 ${c.review}` : '', c.new ? `新しく覚える ${c.new}` : ''].filter(Boolean).join(' ・ ')}</p>
       ${plan.deferred ? `<p class="journey-note">復習が ${plan.deferred} 問あります。1日の量を超える分は、明日以降に回します。</p>` : ''}
       ${(plan.newLimit === 0 && plan.overdue >= plan.sessionSize * 2) ? '<p class="journey-note">復習がたまっているので、今日は新しい項目を出しません。</p>' : ''}</div>`
    : `<p class="panel-note" style="margin-top:var(--s3)">${s.cards ? '今日の旅程は終わっています。「自由に練習」なら、続けて学習できます。' : 'まだ項目がありません。「項目を管理する」から追加するか、取り込みで増やしましょう。'}</p>`;

  pass.innerHTML = `
    <p class="sheet-sub" style="margin:0 0 var(--s4)">${ICON.pin(13)}<span>いまの場所　${esc(dest.city)}</span></p>
    <div class="stats">
      <div class="stat"><span class="stat-num">${s.items}</span><span class="stat-lbl">項目</span></div>
      <div class="stat"><span class="stat-num">${s.due}</span><span class="stat-lbl">復習待ち</span></div>
      <div class="stat"><span class="stat-num">${s.mastered}%</span><span class="stat-lbl">定着</span></div>
    </div>
    <div class="opt">
      <div class="opt-label">出題</div>
      <div class="seg" role="group" aria-label="出題">
        <button class="seg-item ${mode === 'due' ? 'active' : ''}" ${pr(mode === 'due')} onclick="setBoardMode(${deckId},'due')">今日の旅程<span class="seg-sub">${plan.cards.length}問</span></button>
        <button class="seg-item ${mode === 'random' ? 'active' : ''}" ${pr(mode === 'random')} onclick="setBoardMode(${deckId},'random')">自由に練習<span class="seg-sub">記録に残さない</span></button>
      </div>
      ${mode === 'random' ? `<div class="count-row">${countPills}</div>` : journey}
    </div>
    ${hasWord ? `<div class="opt">
      <div class="opt-label">単語の向き</div>
      <div class="seg" id="dir-${deckId}" role="group" aria-label="単語の向き">
        <button class="seg-item ${direction === 'm2w' ? 'active' : ''}" ${pr(direction === 'm2w')} onclick="setBoardDir(${deckId},'m2w')">意味 → 単語</button>
        <button class="seg-item ${direction === 'w2m' ? 'active' : ''}" ${pr(direction === 'w2m')} onclick="setBoardDir(${deckId},'w2m')">単語 → 意味</button>
      </div>
    </div>` : ''}
    <div class="opt">
      <div class="opt-label">答え方</div>
      <div class="seg" id="fmt-${deckId}" role="group" aria-label="答え方">
        <button class="seg-item ${format === 'choice' ? 'active' : ''}" ${pr(format === 'choice')} onclick="setBoardFmt(${deckId},'choice')">4択</button>
        <button class="seg-item ${format === 'input' ? 'active' : ''}" ${pr(format === 'input')} onclick="setBoardFmt(${deckId},'input')">入力</button>
      </div>
    </div>
    <div class="panel-actions">
      <button class="btn block" onclick="closeModal('sheet-board');openWords(${deckId})">項目を管理する</button>
      <button class="btn danger block" onclick="confirmDeleteDeck(${deckId})">この単語帳を削除する</button>
    </div>
    ${s.held ? `<p class="panel-note">何度も間違えて保留にした項目が ${s.held} 件あります（「項目を管理する」で戻せます）。</p>` : ''}
  `;
}
