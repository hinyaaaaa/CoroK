/* CoroK — 到着（区間完了）の画面（js/ui/arrival.js）
   学習を終えると、背景が目的地の景色にゆっくり切り替わり、朱印が押される。結果は、その下に静かに出す。 */

/** 次の復習の予定（「次の復習は明日（8問）」のような短い文）。復習待ちが無ければ空 */
function nextReviewText(deckId) {
  const now = Date.now();
  const dues = [];
  loadWords().forEach(it => {
    if (String(it.deckId) !== String(deckId) || it.held) return;
    if (it.kind === 'colloc' && !CK.Colloc.isValid(it)) return;
    CK.SRS.keysOf(it).forEach(k => { const s = CK.SRS.stored(it, k, now); if (s && s.state !== 0) dues.push(s.due); });
  });
  if (!dues.length) return '';
  const dueNow = dues.filter(d => d <= now).length;
  if (dueNow) return `復習できる問題が ${dueNow} 問あります。`;
  const next = Math.min(...dues), key = CK.Budget.dayKey(next);
  const n = dues.filter(d => CK.Budget.dayKey(d) === key).length;
  const sod = ts => { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  const days = Math.round((sod(next) - sod(now)) / 86400000);
  return `次の復習は${days <= 0 ? '今日このあと' : days === 1 ? '明日' : days + '日後'}（${n}問）です。`;
}

function showResult() {
  clearSession();
  const total = qCards.length;
  const pct = total ? Math.round(qOk / total * 100) : 0;
  const due = qMode === 'due';
  const now = Date.now();
  const deckKnown = qDeckId != null && loadDecks().some(d => d.id === qDeckId);
  const arrived = deckKnown ? CK.Scenery.place(due && qToIdx >= 0 ? qToIdx : getDeckDest(qDeckId).current) : null;
  const from = deckKnown ? CK.Scenery.place(qFromIdx >= 0 ? qFromIdx : getDeckDest(qDeckId).current) : null;
  const next = deckKnown ? getNextDestination(qDeckId) : null;
  const t = loadToday();

  if (due && deckKnown) {
    // 旅の手帳: 到着した場所と、その旅で学んだ量を残す（端末内のみ）
    const j = LS.get(LS_JOURNAL) || [];
    const deck = loadDecks().find(d => d.id === qDeckId);
    j.push({ t: now, deckId: qDeckId, deck: deck ? deck.name : '', idx: arrived.idx, city: arrived.city, coord: coordLabel(arrived), from: from ? from.city : '', n: total, ok: qOk, ng: qNg, fresh: qNewN });
    LS.set(LS_JOURNAL, j.slice(-300));
    pushDailyRecord();
  }

  showScreen('result');
  const root = document.getElementById('arrival');
  root.classList.remove('go'); root.classList.toggle('practice', !due);
  document.getElementById('res-kicker').textContent = due ? '到着' : '練習をおえました';
  document.getElementById('res-seal').innerHTML = due && arrived ? sealHtml(arrived.city, { size: 132, animate: true, date: fmtDate(now) }) : '';
  document.getElementById('res-place').innerHTML = cityHtml(arrived && due ? arrived.city : (deckKnown ? getCurrentDestination(qDeckId).city : ''));
  document.getElementById('res-coord').textContent = arrived && due ? coordLabel(arrived) : '';
  document.getElementById('res-pct').textContent = pct + '%';
  document.getElementById('res-ok').textContent = qOk;
  document.getElementById('res-ng').textContent = qNg;
  const avg = qIntervals.length ? Math.round(qIntervals.reduce((s, n) => s + n, 0) / qIntervals.length) : 0;
  document.getElementById('res-interval').textContent = due && avg ? avg + '日' : '—';
  document.getElementById('res-msg').textContent = (pct >= 80 ? 'よくできました。' : 'おつかれさまでした。') + (qNg ? `間違えた ${qNg} 問は、次に出発したとき最初に出ます。` : '')
    + (due ? `今日はここまでで ${t.studied} 問（新しく ${t.newLearned}）学びました。` : '（自由に練習は、記録に残しません）');
  document.getElementById('res-review').textContent = due && deckKnown ? nextReviewText(qDeckId) : '';
  document.getElementById('res-arrived-city').textContent = arrived ? arrived.city : '';
  document.getElementById('res-next-city').textContent = next ? next.city : '';
  document.getElementById('res-nextline').style.display = due && next ? '' : 'none';

  const id = qDeckId, left = due && deckKnown ? planFor(id).cards.length : 0;
  document.getElementById('res-actions').innerHTML = !deckKnown
    ? `<button class="btn primary lg" onclick="showScreen('home')">ホームへ戻る</button>`
    : due
      ? (left > 0
        ? `<button class="btn primary lg" onclick="restartQuiz()">次の旅へ（${left}問）</button><button class="btn ghost" onclick="showScreen('home')">ホームへ戻る</button>`
        : `<button class="btn primary lg" onclick="showScreen('home')">ホームへ戻る</button><button class="btn ghost" onclick="startQuizDeck(${Number(id)},true,'random')">自由に練習する</button>`)
      : `<button class="btn primary lg" onclick="restartQuiz()">もう一度</button><button class="btn ghost" onclick="showScreen('home')">ホームへ戻る</button>`;

  if (arrived && due) showPlace(arrived);        // 背景が、目的地の景色へゆっくり切り替わる
  void root.offsetWidth; root.classList.add('go');
}
