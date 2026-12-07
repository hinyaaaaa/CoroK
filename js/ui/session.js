/* CoroK — 出題の画面（js/ui/session.js）
   路線（出発地 → 目的地。1問が1区間で、答えた結果がそのまま路線の色になる）・問題・答える部品・正誤のフィードバック。
   状態と採点は js/app/quiz.js。読み上げは js/ui/speech.js。ここは描くだけ。 */

/* ---------- 路線（1問が1区間。答えた結果がそのまま色になる。場所の名前は出さず、到着で見せる） ---------- */
function updateProgress() {
  const el = document.getElementById('q-route'); if (!el) return;
  const n = qCards.length;
  const sig = [n, qFromIdx, qToIdx, qMode].join(':');
  if (el.dataset.sig !== sig || (qIdx === 0 && !qAnswered && !el.dataset.fresh)) {
    el.dataset.sig = sig; el.dataset.fresh = '1';
    el.innerHTML = `<div class="route-track">${'<i class="seg"></i>'.repeat(n)}<span class="route-runner" aria-hidden="true"></span></div>`;
  }
  if (qIdx > 0) el.dataset.fresh = '';
  const segs = el.querySelectorAll('.route-track .seg');
  segs.forEach((s, i) => { s.className = 'seg' + (qRes[i] === true ? ' ok' : qRes[i] === false ? ' ng' : (i === qIdx ? ' now' : '')); });
  const done = Math.min(n, qIdx + (qAnswered ? 1 : 0));
  const pct = n ? done / n * 100 : 0;
  const runner = el.querySelector('.route-runner');
  if (runner) runner.style.left = pct + '%';
  document.documentElement.style.setProperty('--travel', (pct / 100).toFixed(3));   // 背景が、進んだぶんだけ横へ流れる
  el.setAttribute('aria-valuenow', String(Math.round(pct)));
  el.setAttribute('aria-valuetext', `${n}問中 ${Math.min(n, qIdx + 1)}問目（正解 ${qOk}・不正解 ${qNg}）`);
}

/* ---------- 読み上げボタン（うっすら。押したときだけ読む） ---------- */
const spkBtn = (text, label, inChoice) => (CK.Speech && CK.Speech.supported() && CK.Speech.speakable(text))
  ? `<${inChoice ? 'span' : 'button type="button"'} class="spk${inChoice ? ' in' : ''}" data-say="${esc(CK.Speech.clean(text))}" ${inChoice ? 'role="button"' : ''} aria-label="${esc(label)}">${ICON.speaker(20, 1.8)}</${inChoice ? 'span' : 'button'}>` : '';
/** 問題を読み上げる文: 単語・用語は問題文、コロケーションは見出しと例文（空欄は間にする） */
function promptSpeech(q) {
  if (q.kind !== 'colloc') return q.text;
  return [q.head, q.segs ? q.segs.map(s => (s.blank ? ' … ' : s.text)).join('') : ''].filter(Boolean).join('. ');
}
/** 答えを読み上げる文: コロケーションは完成した例文（無ければ答えの語句）、単語・用語は答え */
function answerSpeech(q) {
  if (q.kind === 'colloc') return q.example || (q.segs ? q.segs.map((s, i) => s.text != null && !s.blank ? s.text : '').join('') : '') || q.display;
  return q.display;
}

/* ---------- 問題 ---------- */
function renderPrompt(q) {
  const old = document.getElementById('q-spk'); if (old) old.remove();
  { const c = document.getElementById('q-card'); c.dataset.hold = 'lookup'; c.dataset.item = String(q.itemId); }   // 札を長押し → 辞書・検索のリンク
  const sp = spkBtn(promptSpeech(q), '問題の発音を聞く');
  if (sp) { const card = document.getElementById('q-card'); card.insertAdjacentHTML('beforeend', sp); card.lastElementChild.id = 'q-spk'; }
  const L = document.getElementById('q-prompt-label'), P = document.getElementById('q-prompt');
  L.textContent = q.label;
  const memo = document.getElementById('q-memo');
  if (q.memo) { memo.textContent = q.memo; memo.style.display = ''; } else { memo.textContent = ''; memo.style.display = 'none'; }
  if (q.kind === 'word' || q.kind === 'term') {
    P.className = 'sentence-text ' + langClass(q.text) + (Array.from(q.text).length > 16 ? ' long' : '');   // 長い説明は小さめの文字で
    P.textContent = q.text; return;
  }
  P.className = 'sentence-text colloc';
  const slot = '<span class="blank-slot" aria-label="空欄">＿＿＿</span>';
  const head = q.head ? `<div class="q-head">${esc(q.head)}</div>` : '';
  const trans = `<div class="q-trans">${markBrackets(q.trans)}</div>`;
  const sent = (first) => q.segs ? `<div class="q-sentence${first ? ' first' : ''}">${q.segs.map(s => s.blank ? slot : esc(s.text)).join('')}</div>` : '';
  P.innerHTML = q.key === 'pick' ? head + trans : q.key === 'recall' ? head + trans + sent(false) : sent(true) + `<div class="q-trans sub">${markBrackets(q.trans)}</div>`;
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
      btn.style.animationDelay = (0.12 + i * 0.07) + 's';
      btn.addEventListener('pointerdown', e => { const r = btn.getBoundingClientRect(); btn.style.setProperty('--px', Math.round(e.clientX - r.left) + 'px'); btn.style.setProperty('--py', Math.round(e.clientY - r.top) + 'px'); });
      btn.dataset.key = String(i + 1);
      btn.dataset.value = opt;
      btn.innerHTML = `<span class="choice-key" aria-hidden="true">${i + 1}</span><span class="choice-label ${langClass(opt)}">${esc(opt)}</span>`
        + `<span class="choice-mark ok" aria-hidden="true">${ICON.check(22, 2.6)}</span><span class="choice-mark ng" aria-hidden="true">${ICON.close(20, 2.6)}</span>` + spkBtn(opt, '発音を聞く', true);
      btn.onclick = () => selectChoice(btn, opt);
      grid.appendChild(btn);
    });
    area.appendChild(grid);
    return [];
  }
  const wrap = document.createElement('div');
  wrap.className = 'input-answer-wrap';
  const n = q.kind === 'word' || q.kind === 'term' || q.key === 'pick' ? 1 : q.answers.length;
  const inputs = [];
  const lat = isLatin(q.display) ? ' lat' : '';
  for (let i = 0; i < n; i++) {
    const inp = document.createElement('input');
    inp.type = 'text'; inp.className = 'blank-input' + lat; inp.autocomplete = 'off'; inp.spellcheck = false;
    inp.setAttribute('autocapitalize', 'none'); inp.setAttribute('autocorrect', 'off');
    inp.setAttribute('enterkeyhint', i < n - 1 ? 'next' : 'done');
    inp.setAttribute('aria-label', n > 1 ? `空欄 ${i + 1}` : '答え');
    inp.placeholder = q.kind === 'term' ? '用語を入力' : q.kind === 'word' ? q.placeholder : q.key === 'pick' ? 'フレーズ全体を入力' : (n > 1 ? `空欄 ${i + 1}` : '空欄に入る語句');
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
/* 正誤は、選択肢の色・印・空欄に入る答えで伝わっている。文字で足すのは「入力式の正解」と「コロケーションの例文」だけ。 */
function showFeedback(o) {
  const f = document.getElementById('q-feedback'), q = o.q;
  const parts = [];
  if (!o.ok && q.format !== 'choice' && q.kind !== 'colloc') parts.push(`<div class="fb-ans"><strong class="${langClass(q.display)}">${esc(q.display)}</strong></div>`);
  if (!o.ok && q.kind === 'colloc' && q.example) parts.push(`<span class="fb-example">${esc(q.example)}</span>`);
  const sp = spkBtn(answerSpeech(q), '答えの発音を聞く');
  // 答えを見たその場で、問題・答えを直せる（ミスの修正・言い換え）。開いているあいだは自動で次へ進まない
  const ed = `<button type="button" class="fb-edit" onclick="editCurrentItem()" aria-label="この項目を編集">${ICON.edit(15)}編集</button>`;
  f.className = 'feedback ' + (o.ok ? 'ok' : 'ng') + (parts.length ? '' : ' quiet');
  f.innerHTML = parts.join('') + `<div class="fb-tools">${ed}${sp}</div>`;
}
/** 次の札へ行く直前、いまの札と答えの領域が左へ抜ける */
function leaveCardAnim() {
  document.getElementById('q-card').classList.add('card-out');
  document.getElementById('q-answer-area').classList.add('card-out');
}

/* ---------- 正誤の印・音の動き ---------- */
function resetStamp() {
  const stamp = document.getElementById('stampEl');
  stamp.className = 'stamp';
  stamp.style.animation = 'none';
  document.getElementById('stampSvgInner').innerHTML = '';
  const card = document.getElementById('q-card');
  card.classList.remove('card-enter', 'screen-shake', 'card-out');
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
