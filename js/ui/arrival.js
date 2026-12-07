/* CoroK — 到着（区間完了）の画面（js/ui/arrival.js）
   学習を終えると、背景が目的地の景色にゆっくり切り替わり、朱印が押される。結果は、その下に静かに出す。 */

/** 次の復習の予定（「次の復習は明日（8問）」のような短い文）。復習待ちが無ければ空 */
function nextReviewText(deckId) {
  const now = Date.now();
  const dues = [];
  loadWords().forEach(it => {
    if (String(it.deckId) !== String(deckId) || it.held) return;
    if (it.kind === 'colloc' && !CK.Colloc.isValid(it)) return;
    if (it.kind === 'term' && !CK.Term.isValid(it)) return;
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

  if (due && deckKnown) {
    // 旅の手帳: 到着した場所と、その旅で学んだ量を残す（端末内のみ）
    const j = LS.get(LS_JOURNAL) || [];
    const deck = loadDecks().find(d => d.id === qDeckId);
    j.push({ t: now, deckId: qDeckId, deck: deck ? deck.name : '', idx: arrived.idx, city: arrived.city, coord: coordLabel(arrived), from: from ? from.city : '', n: total, ok: qOk, ng: qNg, fresh: qNewN });
    LS.set(LS_JOURNAL, j.slice(-300));
    try { CK.Scenery.addVisited(arrived.idx, now); } catch (e) { /* 地球儀の記録に失敗しても、到着は進める */ }
    pushDailyRecord();
  }

  showScreen('result');
  const root = document.getElementById('arrival');
  root.classList.remove('go'); root.classList.toggle('practice', !due);
  const root0 = document.getElementById('arrival');
  document.getElementById('res-seal').innerHTML = due && arrived ? sealHtml(arrived.city, { size: 132, animate: true, date: fmtDate(now) }) : '';
  { const rp = document.getElementById('res-place'), rpl = arrived && due ? arrived : (deckKnown ? getCurrentDestination(qDeckId) : null);
    rp.innerHTML = cityHtml(rpl ? rpl.city : ''); if (rpl) { rp.dataset.hold = 'place'; rp.dataset.idx = String(rpl.idx); } else { delete rp.dataset.hold; delete rp.dataset.idx; } }
  document.getElementById('res-coord').textContent = arrived && due ? coordLabel(arrived) : '';
  // 正解率は、印が押されたあとに数え上がる。1問ごとの結果は、1つずつ丸が灯る
  const pctEl = document.getElementById('res-pct');
  pctEl.textContent = pct + '%';
  countUp(pctEl, pct, 1000, due ? 1100 : 250);
  const dots = document.getElementById('res-dots');
  dots.innerHTML = qRes.slice(0, 40).map((r, i) => `<i class="${r === true ? 'ok' : 'ng'}" style="--i:${i}"></i>`).join('');
  dots.setAttribute('aria-label', `${total}問中 ${qOk}問正解`);
  document.querySelector('#arrival .leaf').classList.toggle('perfect', total > 0 && qNg === 0);
  document.getElementById('res-arrived-city').textContent = arrived ? arrived.city : '';
  document.getElementById('res-next-city').textContent = next ? next.city : '';
  document.getElementById('res-nextline').style.display = due && next ? '' : 'none';

  const id = qDeckId, left = due && deckKnown ? planFor(id).cards.length : 0;
  const extraLeft = due && deckKnown && !left ? planFor(id, true).cards.length : 0;   // 今日の分が済んだら、復習を待つあいだに別の単語を進められる
  document.getElementById('res-actions').innerHTML = !deckKnown
    ? `<button class="btn primary lg" onclick="showScreen('home')">ホームへ戻る</button>`
    : due
      ? (left > 0
        ? `<button class="btn primary lg" onclick="restartQuiz()">次の旅へ（${left}問）</button><button class="btn ghost" onclick="showScreen('home')">ホームへ戻る</button>`
        : (extraLeft > 0
          ? `<button class="btn primary lg" onclick="startQuizDeck(${Number(id)},true,'extra')">続けて別の単語を学ぶ（${extraLeft}問）</button><button class="btn ghost" onclick="showScreen('home')">ホームへ戻る</button>`
          : `<button class="btn primary lg" onclick="showScreen('home')">ホームへ戻る</button>`))
      : `<button class="btn primary lg" onclick="restartQuiz()">もう一度</button><button class="btn ghost" onclick="showScreen('home')">ホームへ戻る</button>`;

  if (arrived && due) showPlace(arrived);        // 背景が、目的地の景色へゆっくり切り替わる
  void root.offsetWidth; root.classList.add('go');
}

/** 数字を 0 から数え上げる（動きを減らす設定のときは、そのまま出す） */
function countUp(el, to, ms, delay) {
  if (reducedMotion() || !to) { el.textContent = to + '%'; return; }
  el.textContent = '0%'; el.setAttribute('aria-label', to + '%');
  const t0 = performance.now() + delay;
  const step = now => {
    const k = Math.max(0, Math.min(1, (now - t0) / ms)), e = 1 - Math.pow(1 - k, 3);
    el.textContent = Math.round(to * e) + '%';
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
