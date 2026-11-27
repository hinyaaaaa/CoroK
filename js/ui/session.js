/* CoroK — 出題の画面（js/ui/session.js）
   路線（出発地 → 目的地。1問が1区間で、答えた結果がそのまま路線の色になる）・問題・答える部品・正誤のフィードバック。
   状態と採点は js/legacy/app.js（QUIZ）。ここは描くだけ。 */

/* ---------- 路線 ---------- */
function updateProgress() {
  const el = document.getElementById('q-route'); if (!el) return;
  const n = qCards.length;
  const from = CK.Scenery.place(qFromIdx >= 0 ? qFromIdx : 0), to = CK.Scenery.place(qToIdx >= 0 ? qToIdx : 0);
  const practice = qMode !== 'due';
  const sig = [n, qFromIdx, qToIdx, qMode].join(':');
  if (el.dataset.sig !== sig || (qIdx === 0 && !qAnswered && !el.dataset.fresh)) {
    el.dataset.sig = sig; el.dataset.fresh = '1';
    const end = practice
      ? `<span class="route-end">${ICON.pin(14)}<span>${esc(from.city)}</span></span><span class="route-end"><span>自由に練習</span></span>`
      : `<span class="route-end">${ICON.pin(14)}<span>${esc(from.city)}</span></span><span class="route-end"><span>${esc(to.city)}</span><i class="route-goal" aria-hidden="true"></i></span>`;
    el.innerHTML = `<div class="route-ends">${end}</div><div class="route-track">${'<i class="seg"></i>'.repeat(n)}<span class="route-runner" aria-hidden="true"></span></div><div class="route-meta"><span id="q-prog-label"></span></div>`;
  }
  if (qIdx > 0) el.dataset.fresh = '';
  const segs = el.querySelectorAll('.route-track .seg');
  segs.forEach((s, i) => { s.className = 'seg' + (qRes[i] === true ? ' ok' : qRes[i] === false ? ' ng' : (i === qIdx ? ' now' : '')); });
  const done = Math.min(n, qIdx + (qAnswered ? 1 : 0));
  const pct = n ? done / n * 100 : 0;
  const runner = el.querySelector('.route-runner');
  if (runner) runner.style.left = pct + '%';
  document.getElementById('q-prog-label').textContent = qIdx + ' / ' + n + '問';
  el.setAttribute('aria-valuenow', String(Math.round(pct)));
}

/* ---------- 問題 ---------- */
function renderPrompt(q) {
  const L = document.getElementById('q-prompt-label'), P = document.getElementById('q-prompt');
  L.textContent = q.label;
  const memo = document.getElementById('q-memo');
  if (q.memo) { memo.textContent = q.memo; memo.style.display = ''; } else { memo.textContent = ''; memo.style.display = 'none'; }
  if (q.kind === 'word') { P.className = 'sentence-text ' + langClass(q.text); P.textContent = q.text; return; }
  P.className = 'sentence-text colloc';
  const slot = '<span class="blank-slot" aria-label="空欄">＿＿＿</span>';
  const head = q.head ? `<div class="q-head">${esc(q.head)}</div>` : '';
  const trans = `<div class="q-trans">${esc(q.trans)}</div>`;
  const sent = (first) => q.segs ? `<div class="q-sentence${first ? ' first' : ''}">${q.segs.map(s => s.blank ? slot : esc(s.text)).join('')}</div>` : '';
  P.innerHTML = q.key === 'pick' ? head + trans : q.key === 'recall' ? head + trans + sent(false) : sent(true) + `<div class="q-trans sub">${esc(q.trans)}</div>`;
}

/** 答える部品（4択のボタン、または入力欄）を area に作る。入力欄の配列を返す（4択のときは空） */
function buildAnswerUI(area, q) {
  if (q.format === 'choice') {
    const grid = document.createElement('div');
    // 2列に並べると1つの幅は約120px。単語の途中で折り返さないよう、長い選択肢が1つでもあれば1列にする
    const long = q.choices.some(c => Array.from(String(c)).length > (isLatin(c) ? 8 : 6));
    grid.className = 'choice-grid' + (long ? ' long' : '');
    q.choices.forEach((opt, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'choice-btn choice-in';
      btn.style.animationDelay = (i * 0.05) + 's';
      btn.dataset.key = String(i + 1);
      btn.dataset.value = opt;
      btn.innerHTML = `<span class="choice-key" aria-hidden="true">${i + 1}</span><span class="choice-label ${langClass(opt)}">${esc(opt)}</span>`
        + `<span class="choice-mark ok" aria-hidden="true">${ICON.check(22, 2.6)}</span><span class="choice-mark ng" aria-hidden="true">${ICON.close(20, 2.6)}</span>`;
      btn.onclick = () => selectChoice(btn, opt);
      grid.appendChild(btn);
    });
    area.appendChild(grid);
    return [];
  }
  const wrap = document.createElement('div');
  wrap.className = 'input-answer-wrap';
  const n = q.kind === 'word' || q.key === 'pick' ? 1 : q.answers.length;
  const inputs = [];
  const lat = isLatin(q.display) ? ' lat' : '';
  for (let i = 0; i < n; i++) {
    const inp = document.createElement('input');
    inp.type = 'text'; inp.className = 'blank-input' + lat; inp.autocomplete = 'off'; inp.spellcheck = false;
    inp.setAttribute('autocapitalize', 'none'); inp.setAttribute('autocorrect', 'off');
    inp.setAttribute('enterkeyhint', i < n - 1 ? 'next' : 'done');
    inp.setAttribute('aria-label', n > 1 ? `空欄 ${i + 1}` : '答え');
    inp.placeholder = q.kind === 'word' ? q.placeholder : q.key === 'pick' ? 'フレーズ全体を入力' : (n > 1 ? `空欄 ${i + 1}` : '空欄に入る語句');
    inp.addEventListener('keydown', e => { if (e.key !== 'Enter') return; if (e.isComposing) return; if (i < n - 1) { e.preventDefault(); inputs[i + 1].focus(); } else checkAnswer(); });
    inputs.push(inp); wrap.appendChild(inp);
  }
  area.appendChild(wrap);
  return inputs;
}

/** 答えたあと、空欄に正解の語句を入れる（正解なら緑、不正解なら砂色でそっと見せる） */
function revealBlanks(q, correct) {
  if (q.kind !== 'colloc' || q.key === 'pick') return;
  document.querySelectorAll('#q-prompt .blank-slot').forEach((el, i) => {
    const a = q.answers[i]; if (!a) return;
    el.textContent = a[0];
    el.classList.add('filled'); if (correct) el.classList.add('ok');
  });
}

/* ---------- 正誤のフィードバック ---------- */
function renderFeedbackEmpty() { const f = document.getElementById('q-feedback'); f.className = 'feedback'; f.innerHTML = ''; }
const _GRADE_LABEL = { 2: '難しい', 3: '普通', 4: '簡単' };
function showFeedback(o) {
  const f = document.getElementById('q-feedback'), q = o.q;
  const full = q.kind === 'colloc' ? `<span class="fb-full">${esc(q.full)}</span>` : '';
  if (o.ok) {
    f.className = 'feedback ok';
    f.innerHTML = `<span class="fb-icon">${ICON.check(16, 2.8)}</span><div class="fb-body"><div class="fb-title">正解<span class="auto-grade-tag">${_GRADE_LABEL[o.grade] || ''}</span>${o.interval ? `<span class="fb-next">次回 ${o.interval}日後</span>` : ''}</div>${full}</div>`;
    return;
  }
  const extra = q.kind === 'colloc' && q.example ? `<span class="fb-example">${esc(q.example)}</span>` : '';
  f.className = 'feedback ng';
  f.innerHTML = `<span class="fb-icon">${ICON.close(15, 2.8)}</span><div class="fb-body"><div class="fb-title">不正解</div><div class="fb-ans">正解：<strong class="${langClass(q.display)}">${esc(q.display)}</strong></div>${q.kind === 'colloc' ? full : ''}${extra}${o.hold ? '<div class="fb-hint">読んだら「次へ」で進みます</div>' : ''}</div>`;
}

/* ---------- 正誤の印・音の動き ---------- */
function resetStamp() {
  const stamp = document.getElementById('stampEl');
  stamp.className = 'stamp';
  stamp.style.animation = 'none';
  document.getElementById('stampSvgInner').innerHTML = '';
  const card = document.getElementById('q-card');
  card.classList.remove('card-enter', 'screen-shake');
  void card.offsetWidth; // 強制的に再描画して、カードごとに動きをやり直す
  card.classList.add('card-enter');
}
function triggerStamp(correct) {
  const stamp = document.getElementById('stampEl');
  const inner = document.getElementById('stampSvgInner');
  const color = 'currentColor';
  stamp.className = 'stamp ' + (correct ? 'correct' : 'wrong');
  inner.innerHTML = correct
    ? `<circle class="stamp-ring" cx="75" cy="75" r="54" stroke="${color}"/><path d="M50,78 L68,96 L104,54" fill="none" stroke="${color}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>`
    : `<circle class="stamp-ring" cx="75" cy="75" r="54" stroke="${color}"/><line x1="52" y1="52" x2="98" y2="98" stroke="${color}" stroke-width="8" stroke-linecap="round"/><line x1="98" y1="52" x2="52" y2="98" stroke="${color}" stroke-width="8" stroke-linecap="round"/>`;
  void stamp.offsetWidth;
  stamp.style.animation = reducedMotion() ? 'none' : 'stamp-slam .5s var(--land) both';
  if (reducedMotion()) stamp.style.opacity = '1';
  if (!correct && !reducedMotion()) {
    setTimeout(() => {
      const card = document.getElementById('q-card');
      card.classList.remove('screen-shake');
      void card.offsetWidth;
      card.classList.add('screen-shake');
    }, 200);
  }
}
