/* CoroK — 出題のエンジン（js/app/quiz.js）
   状態・採点・保存・次へ進む仕組み。画面の描画は js/ui/session.js と js/ui/arrival.js。
   （v1.16.0 で js/legacy/app.js を役割ごとに分けた。グローバルの関数・定数は従来のまま） */
/* ============================================================
   QUIZ — 出題のエンジン（状態・採点・保存）
   画面の描画は js/ui/session.js（問題・路線・フィードバック）と js/ui/arrival.js（到着）。
   1回の学習は「出発地 → 目的地」の1区間。出発地は学習前のいまの場所、目的地は学習をはじめると決まる次の場所。
   自由に練習は、場所を動かさない（記録にも残さない）。
   ============================================================ */
let qCards = [], qIdx = 0, qOk = 0, qNg = 0, qInputs = [], qDeckId = null;
let qMode = 'due', qDirection = 'auto', qFormat = 'auto', qKind = 'memo', qQ = null, qAnswered = false, qCardFormat = 'choice';
let qHiddenMs = 0, qHiddenAt = 0;   // このカードの表示中に、画面が裏に回っていた時間（回答時間の採点から外すため）
let qCardShownAt = 0; // このカードが表示された時刻(ms) — 回答時間から難易度を自動判定するために使う
let qAdvanceTimer = null; // 正解後の自動送りタイマーのID。二重発火・カード飛ばし防止のため常に管理する
let qNewN = 0, qRevN = 0, qIntervals = [];
let qFromIdx = -1, qToIdx = -1;   // この区間の出発地・目的地（地点の番号）
let qRes = [];                    // 問題ごとの結果（true=正解 / false=不正解 / 未回答は undefined）
let qAnsweredAt = 0;
const SESSION_KEY = 'cr_session_v2';

// ---- 出題の取りこぼし（問題が飛ぶ）防止 ------------------------------------
// 1) カードに通し番号(qCardSeq)を振り、自動送り・手動送りは「そのカード由来」の時だけ有効にする
// 2) 回答していないカードでは絶対に次へ進めない
// 3) 新しいカードの表示直後(Q_LOCK_MS)は回答操作を受け付けない（前のカードの連打・ゴーストタップ対策）
// 4) 次へ進む操作の連打(Q_NAV_GAP_MS以内)は無視する
// 5) アプリが裏に回ったら自動送りを止め、戻った時に「次へ」を押して進める
// 6) 最後に「一度も回答されていない問題」が残っていれば、結果画面の前に必ず出し直す
const Q_LOCK_MS = 450, Q_NAV_GAP_MS = 400, Q_MIN_READ_MS = 250;
let qCardSeq = 0, qLockUntil = 0, qNavAt = 0;
let qOrig = [];             // このセッションで出題すべき問題（項目ID:種類、重複なし）
let qDone = new Set();      // 回答済みの問題
const cardId = c => String(c.itemId) + ':' + c.key;
/** 自動で次へ進む（v1.16.0: 選べない。正解は短く、不正解は答えと例文を読める長さ）。読み上げボタンを押したら、聞き終わるぶん待つ */
const wrongDelay = q => Math.min(5200, Math.max(1900, 1500 + Array.from(String(q.display || '') + String(q.example || '')).length * 45));
function delayAdvance(ms) {
  if (!qAdvanceTimer || !qAnswered) return;
  clearTimeout(qAdvanceTimer);
  const seq = qCardSeq;
  qAdvanceTimer = setTimeout(() => { qAdvanceTimer = null; if (document.hidden) { document.getElementById('q-next-btn').style.display = ''; return; } nextCard(seq); }, ms);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (!qHiddenAt) qHiddenAt = Date.now(); }
  else if (qHiddenAt) { if (!qAnswered) qHiddenMs += Date.now() - qHiddenAt; qHiddenAt = 0; }
  if (document.hidden && qAdvanceTimer) {
    clearTimeout(qAdvanceTimer); qAdvanceTimer = null;
    if (qAnswered) document.getElementById('q-next-btn').style.display = '';
  }
});

// キーボード: 出題中は 1〜4 キーで4択を選び、答えたあとは Enter で次へ
document.addEventListener('keydown', (e) => {
  const quizScreen = document.getElementById('screen-quiz');
  if (!quizScreen || !quizScreen.classList.contains('active')) return;
  if (document.querySelector('.overlay.open')) return;
  if (e.repeat) return;
  if (qAnswered && e.key === 'Enter' && Date.now() - qAnsweredAt > 350 && document.getElementById('q-next-btn').style.display !== 'none') { e.preventDefault(); nextCard(qCardSeq); return; }
  if (!qAnswered && qCardFormat === 'choice' && ['1', '2', '3', '4'].includes(e.key)) {
    const btn = document.querySelector(`#q-answer-area .choice-btn[data-key="${e.key}"]`);
    if (btn && !btn.disabled) { e.preventDefault(); btn.click(); }
  }
});

const saveSession = () => {
  if (qDeckId == null) return;
  LS.set(SESSION_KEY, { deckId: qDeckId, mode: qMode, direction: qDirection, format: qFormat, kind: qKind, cards: qCards, idx: qIdx, ok: qOk, ng: qNg, orig: qOrig, done: [...qDone], newN: qNewN, revN: qRevN, ints: qIntervals, from: qFromIdx, to: qToIdx, res: qRes, at: Date.now() });
};
const clearSession = () => { localStorage.removeItem(SESSION_KEY); localStorage.removeItem('cr_session'); };
const loadSession = () => LS.get(SESSION_KEY);
/** 途中でやめた学習のうち、いまの設定のまま続けられるもの。無ければ null */
function resumableSession(deckId, modeOverride) {
  const s = loadSession();
  if (!s || s.deckId !== deckId || !Array.isArray(s.cards) || !(s.idx < s.cards.length)) return null;
  if (s.mode !== (modeOverride || getMode(deckId)) || s.direction !== getDirection(deckId) || s.format !== getFormat(deckId) || (s.kind || '') !== getKind(deckId)) return null;
  return s;
}

// 同じ単語帳内の他の単語から、正解と重複しない・長さと文字種が近いダミー選択肢を最大count件集める
function getDistractors(deckId, excludeId, field, correctVal, count) {
  // 一義一答の表では、同じ単語が別の意味で何行も並ぶ。その単語の別の意味は、誤答の選択肢にしない（それも正解になるため）
  const self = loadWords().find(w => String(w.id) === String(excludeId));
  const selfWord = self && self.word ? normalizeKey(self.word) : '';
  const pool = loadWords().filter(w => w.deckId === deckId && CK.SRS.kindOf(w) === 'word' && String(w.id) !== String(excludeId) && !(selfWord && normalizeKey(w.word || '') === selfWord));
  return CK.Learn.pickSimilar(correctVal, pool.map(w => String(w[field] || '').trim()).filter(Boolean), count);
}

/** 1枚のカード（項目＋種類）から、画面に出す問題を作る。項目が消えていたら null。
    答え方（4択／入力）と単語の向きは、その問題の学習の段階から自動で決まる（設定で固定もできる） */
function buildQuestion(card) {
  const all = loadWords();
  const it = all.find(x => String(x.id) === String(card.itemId));
  if (!it) return null;
  const st = CK.SRS.stored(it, card.key, Date.now());
  const format = CK.Learn.formatFor(it, card.key, st, qFormat);
  const pool = all.filter(w => w.deckId === it.deckId);
  let q;
  if (it.kind === 'colloc') q = CK.Colloc.build(it, card.key, { pool, format });
  else if (it.kind === 'term') q = CK.Term.build(it, card.key, { pool, format });
  else q = buildWordQuestion(it, st, format);
  if (q) { q.item = it; q.stage = CK.Learn.stage(it, card.key, st); }
  return q;
}
function buildWordQuestion(it, st, wantFormat) {
  const dir = CK.Learn.directionFor(it, 'main', st, qDirection, wantFormat);
  const promptField = dir === 'w2m' ? 'word' : 'trans';
  const answerField = dir === 'w2m' ? 'trans' : 'word';
  const correct = String(it[answerField] || '').trim();
  let format = wantFormat, choices = null;
  if (format === 'choice') {
    const ds = getDistractors(it.deckId, it.id, answerField, correct, 3);
    if (ds.length >= 3) choices = shuffle([correct, ...ds]); else format = 'input';   // 選択肢が足りない語だけ入力式
  }
  return { kind: 'word', key: 'main', itemId: it.id, dir, label: dir === 'w2m' ? '単語' : '意味', text: it[promptField] || '', correct, display: correct, format, choices, memo: it.memo || '', placeholder: dir === 'w2m' ? '意味を入力' : '単語を入力' };
}
/** 正誤の判定。vals: 入力欄の値の配列、または選んだ選択肢（文字列） */
function judgeQ(q, vals) {
  if (q.kind === 'term') return CK.Term.judge(q, vals);
  if (q.kind === 'word') return isAnswerCorrect(Array.isArray(vals) ? vals[0] : vals, q.correct);
  if (q.key === 'pick') return CK.Colloc.judge(q, Array.isArray(vals) ? vals[0] : vals);
  return CK.Colloc.judge(q, Array.isArray(vals) && vals.length === 1 ? vals[0] : vals);
}

function startQuizDeck(deckId, forceNew, modeOverride) {
  if (qAdvanceTimer) { clearTimeout(qAdvanceTimer); qAdvanceTimer = null; }
  qDeckId = deckId;
  const mode = modeOverride || getMode(deckId);
  const direction = getDirection(deckId);
  const format = getFormat(deckId);
  const kind = getKind(deckId);
  try { localStorage.setItem(LAST_DECK_KEY, String(deckId)); } catch (e) { /* 覚えられなくても続ける */ }

  if (!forceNew) {
    const s = resumableSession(deckId, mode);
    if (s) {
      qMode = mode; qDirection = direction; qFormat = format; qKind = kind;
      qCards = s.cards; qIdx = Math.min(s.idx, qCards.length); qOk = s.ok || 0; qNg = s.ng || 0;
      qOrig = Array.isArray(s.orig) && s.orig.length ? s.orig : [...new Set(qCards.map(cardId))];
      qDone = new Set((s.done || []).map(String));
      qNewN = s.newN || 0; qRevN = s.revN || 0; qIntervals = Array.isArray(s.ints) ? s.ints : [];
      qRes = Array.isArray(s.res) ? s.res : [];
      const cur = getDeckDest(deckId).current;
      qFromIdx = _validIdx(s.from) ? s.from : cur; qToIdx = _validIdx(s.to) ? s.to : cur;
      document.getElementById('q-ok').textContent = qOk;
      document.getElementById('q-ng').textContent = qNg;
      showPlace(CK.Scenery.place(qFromIdx));
      showScreen('quiz');
      toast('前回の続きから再開します');
      loadCard();
      return;
    }
  }

  let cards;
  if (mode === 'due') {
    const plan = planFor(deckId);
    cards = plan.cards.map(c => ({ itemId: c.itemId, key: c.key, bucket: c.bucket }));
    if (!cards.length) { toast('今日の旅程は終わっています。「自由に練習」もお試しください'); return; }
  } else {
    const items = loadWords().filter(w => String(w.deckId) === String(deckId) && !w.held && CK.Budget.inGroup(CK.SRS.kindOf(w), kind) && (w.kind !== 'colloc' || CK.Colloc.isValid(w)) && (w.kind !== 'term' || CK.Term.isValid(w)));
    cards = shuffle(items.map(w => { const ks = CK.SRS.keysOf(w); return { itemId: w.id, key: ks[Math.floor(Math.random() * ks.length)], bucket: 'practice' }; }));
    const count = getRandomCount(deckId);
    if (count > 0) cards = cards.slice(0, count);
    if (!cards.length) { toast('この単語帳に項目がありません'); return; }
  }
  qMode = mode; qDirection = direction; qFormat = format; qKind = kind;
  qCards = cards; qIdx = 0; qOk = 0; qNg = 0; qNewN = 0; qRevN = 0; qIntervals = []; qRes = [];
  qOrig = [...new Set(qCards.map(cardId))];
  qDone = new Set();
  document.getElementById('q-ok').textContent = 0;
  document.getElementById('q-ng').textContent = 0;
  // 今日の旅程は、学習をはじめるたびに次の目的地へ一つ進む。自由に練習は、その場にとどまる
  qFromIdx = getDeckDest(deckId).current;
  if (mode === 'due') { advanceDeckLap(deckId); qToIdx = getDeckDest(deckId).current; try { CK.Scenery.preload(qToIdx); } catch (e) { /* 先読みできなくても続ける */ } }
  else qToIdx = qFromIdx;
  showPlace(CK.Scenery.place(qFromIdx));
  showScreen('quiz');
  saveSession();
  loadCard();
}

function loadCard() {
  if (qAdvanceTimer) { clearTimeout(qAdvanceTimer); qAdvanceTimer = null; }
  // 項目が消えていて問題にできないカードは飛ばす
  while (qIdx < qCards.length && !(qQ = buildQuestion(qCards[qIdx]))) { qDone.add(cardId(qCards[qIdx])); qIdx++; }
  if (qIdx >= qCards.length) {
    // 最後の安全確認: 一度も回答されていない問題が残っていたら、結果画面の前に出し直す
    const exist = new Set(loadWords().map(x => String(x.id)));
    const missing = qOrig.filter(id => !qDone.has(id) && exist.has(id.split(':')[0]));
    if (missing.length) {
      missing.forEach(id => { const [itemId, key] = id.split(':'); qCards.push({ itemId, key, bucket: 'review' }); });
      toast(`未回答の問題が${missing.length}問ありました。続けて出題します`);
      return loadCard();
    }
    showResult(); return;
  }
  qCardSeq++;
  qLockUntil = Date.now() + Q_LOCK_MS;
  const q = qQ;
  qAnswered = false;
  renderPrompt(q);
  resetStamp();
  renderFeedbackEmpty();
  document.getElementById('q-next-btn').style.display = 'none';

  const area = document.getElementById('q-answer-area');
  area.innerHTML = '';
  area.classList.remove('card-out');
  area.classList.add('locked'); // 表示直後は誤タップを受け付けない
  { const seq = qCardSeq; setTimeout(() => { if (seq === qCardSeq) area.classList.remove('locked'); }, Q_LOCK_MS); }
  qCardFormat = q.format;
  document.getElementById('q-kbd-choice').style.display = q.format === 'choice' ? '' : 'none';
  document.getElementById('q-check-btn').style.display = q.format === 'choice' ? 'none' : '';
  qInputs = buildAnswerUI(area, q);
  updateProgress();
  qCardShownAt = Date.now();
  qHiddenMs = 0; qHiddenAt = document.hidden ? qCardShownAt : 0;
  setTimeout(() => qInputs[0] && qInputs[0].focus({ preventScroll: true }), 60);
}

function selectChoice(btn, value) {
  if (qAnswered || Date.now() < qLockUntil) return;
  qAnswered = true;
  const q = qQ;
  const correct = judgeQ(q, value);
  document.querySelectorAll('#q-answer-area .choice-btn').forEach(b => {
    b.disabled = true;
    if (judgeQ(q, b.dataset.value)) b.classList.add('correct');
    else if (b === btn) b.classList.add('wrong');
  });
  if (!correct) { const ok = document.querySelector('#q-answer-area .choice-btn.correct'); if (ok) ok.classList.add('late'); }   // 間違えたときは、正解が少し遅れて浮かぶ
  handleAnswered(correct);
}

// 入力式の判定（単語）：全角半角・大文字小文字・前後空白を無視し、
// 「、，,;；/／」で区切られた複数の意味はどれか1つ一致すれば正解。丸括弧内の補足は無視。
function isAnswerCorrect(ans, correct) {
  const norm = s => normalizeKey(s).replace(/[（(][^）)]*[）)]/g, '').replace(/[\s　]+/g, '');
  const a = norm(ans);
  if (!a) return false;
  if (normalizeKey(ans) === normalizeKey(correct)) return true;
  return String(correct).split(/[、,，;；\/／]/).map(norm).filter(Boolean).includes(a) || norm(correct) === a;
}
function checkAnswer() {
  if (!qInputs.length || qInputs[0].disabled || qAnswered || Date.now() < qLockUntil) return;
  qAnswered = true;
  const vals = qInputs.map(i => i.value.trim());
  const correct = judgeQ(qQ, vals);
  qInputs.forEach(i => { i.className = 'blank-input ' + (i.classList.contains('lat') ? 'lat ' : '') + (correct ? 'correct' : 'wrong'); i.disabled = true; });
  document.getElementById('q-check-btn').style.display = 'none';
  handleAnswered(correct);
}

function handleAnswered(correct) {
  const q = qQ, card = qCards[qIdx];
  qAnsweredAt = Date.now();
  qDone.add(cardId(card));
  qRes[qIdx] = !!correct;
  const elapsed = Date.now() - (qCardShownAt || Date.now());
  triggerStamp(correct);
  revealBlanks(q, correct);
  const nextBtn = document.getElementById('q-next-btn');
  nextBtn.textContent = qIdx >= qCards.length - 1 ? (qMode === 'due' ? '到着する' : '結果を見る') : '次へ';

  const scheduleAdvance = (delay) => {
    if (qAdvanceTimer) clearTimeout(qAdvanceTimer);
    const seq = qCardSeq;
    if (!reducedMotion() && delay > 300) setTimeout(() => { if (seq === qCardSeq && qAnswered) leaveCardAnim(); }, delay - 230);   // 次へ行く直前に、札が左へ抜ける
    qAdvanceTimer = setTimeout(() => {
      qAdvanceTimer = null;
      if (document.hidden) { nextBtn.style.display = ''; return; }
      nextCard(seq);
    }, delay);
  };

  if (!correct) {
    qNg++;
    document.getElementById('q-ng').textContent = qNg;
    applyGrade(card, 1, elapsed, false);
    showFeedback({ ok: false, q });
    nextBtn.style.display = '';
    saveSession();
    updateProgress();
    scheduleAdvance(wrongDelay(q));
    return;
  }

  // 評価（Hard/Good/Easy）は、回答にかかった時間から自動で決める。ユーザーには自己評価を入力させない
  const hiddenMs = qHiddenMs + (qHiddenAt ? Date.now() - qHiddenAt : 0);
  const before = CK.SRS.stored(q.item, card.key, Date.now());
  const meta = { readLen: questionLoad(q), answerLen: String(q.display).length, hiddenMs };
  const grade = CK.Learn.autoGrade(Object.assign({ ms: elapsed, format: qCardFormat, stats: loadQStats(), prevStability: before ? before.stability || 0 : 0, isNew: !before || before.state === 0 }, meta));
  const res = applyGrade(card, grade, elapsed, true, meta);
  showFeedback({ ok: true, q, grade, interval: res && res.interval > 0 ? res.interval : 0 });
  qOk++;
  document.getElementById('q-ok').textContent = qOk;
  saveSession();
  updateProgress();
  nextBtn.style.display = '';
  scheduleAdvance(q.kind === 'colloc' ? 1400 : 650);
}

/** 1回分の採点を保存し、今日の集計に足す。自由に練習のときは何も記録しない。戻り値: { interval } */
function applyGrade(card, grade, elapsed, correct, meta) {
  if (qMode !== 'due') return null;
  const words = loadWords();
  const it = words.find(x => String(x.id) === String(card.itemId));
  if (!it) return null;
  const L = learnLimits(it.deckId);
  const res = CK.SRS.grade(it, card.key, grade, { retention: L.retention });
  it.updatedAt = Date.now();
  const held = CK.Budget.applyLeech(it, L.leechLimit);
  saveWords(words);
  if (held) toast(`「${itemTitle(it)}」は ${L.leechLimit} 回以上間違えたので、いったん保留にしました。見直してから設定で戻せます`);
  // 今日の集計（途中でやめても、新規の数が数え直されないように、1問ごとに保存する）
  const t = loadToday();
  t.studied += 1; if (card.bucket === 'new') t.newLearned += 1; else t.reviewed += 1;
  if (correct) t.correct += 1;
  t.seconds += Math.min(120, Math.max(1, elapsed / 1000));
  LS.set(LS_TODAY, t);
  LS.set(LS_HIST, CK.Load.recordDay(loadHist(), t, Date.now()));
  LS.set(LS_STREAK, CK.Daily.bumpStreak(loadStreak(), t.date));
  bumpQStats(qCardFormat, elapsed, correct && meta && !(meta.hiddenMs > 800) ? meta : null);
  if (card.bucket === 'new') qNewN++; else qRevN++;
  if (correct) qIntervals.push(res.interval);
  return res;
}

function nextCard(seq) {
  if (typeof seq === 'number' && seq !== qCardSeq) return;
  if (!qAnswered) return;
  const now = Date.now();
  if (now - qNavAt < Q_NAV_GAP_MS || now - qAnsweredAt < Q_MIN_READ_MS) return;
  qNavAt = now;
  if (qAdvanceTimer) { clearTimeout(qAdvanceTimer); qAdvanceTimer = null; }
  qIdx++; saveSession(); loadCard();
}

function leaveQuiz() {
  if (qMode === 'due' && qDone.size) pushDailyRecord();
  showScreen('home');
}

function restartQuiz() {
  if (qDeckId !== null) { clearSession(); startQuizDeck(qDeckId, true, qMode); }
  else showScreen('home');
}

/** cr_daily（Temper が読む。今日の目安・残り・かかる分）。ログインしていなければ端末に溜めて、あとで送る */
function pushDailyRecord() {
  try {
    const L = learnLimits(), d = dueCounts(null, Date.now());
    const rec = CK.Daily.record(loadToday(), loadStreak(), Date.now(), { planned: L.dailyCap, secPerCard: CK.Load.secPerCard(loadQStats()), due: d.dueNow });
    if (window.CK.Sync && window.CK.Sync.pushDaily) window.CK.Sync.pushDaily(rec);
  } catch (e) { console.warn('[CoroK] cr_daily', e); }
}
