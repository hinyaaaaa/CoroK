
/* ============================================================
   起動時の安全装置（v1.11.0）
   1) HTML と app.js のバージョンが食い違っていたら（更新の途中で古い保存分が混ざった状態）、
      古い保存分を消して1回だけ読み込み直す
   2) 画面の表示でエラーが起きたら、原因を画面の上に出す（何が起きたか分かるように）
   ============================================================ */
const BUILD_ID = CK.VERSION;
(function startupGuard() {
  const meta = document.querySelector('meta[name="corok-build"]');
  const htmlBuild = meta ? meta.content : '';
  if (htmlBuild !== BUILD_ID) {
    let tried = false;
    try { tried = sessionStorage.getItem('cr_heal') === '1'; sessionStorage.setItem('cr_heal', '1'); } catch (e) { tried = true; }
    if (!tried) {
      (async () => {
        try { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map(r => r.unregister())); } catch (e) { /* 続行 */ }
        try { for (const k of await caches.keys()) if (k.indexOf('corok-') === 0 && k.indexOf('corok-photos') !== 0) await caches.delete(k); } catch (e) { /* 続行 */ }
        location.reload();
      })();
    }
  } else { try { sessionStorage.removeItem('cr_heal'); } catch (e) { /* 続行 */ } }
  window.addEventListener('error', (ev) => {
    if (!ev || !ev.message || (ev.target && ev.target !== window)) return;          // 画像などの読み込み失敗は対象外
    if (document.getElementById('corok-fatal')) return;
    const box = document.createElement('div');
    box.id = 'corok-fatal'; box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;left:12px;right:12px;top:calc(8px + env(safe-area-inset-top));z-index:300;padding:12px 16px;border-radius:14px;background:#4a1620;color:#fff;font:13px/1.6 sans-serif;border:1px solid #ff9a9a';
    const where = (ev.filename || '').split('/').pop() + ':' + (ev.lineno || '?');
    box.textContent = '画面の表示でエラーが起きました。ページを更新してください。直らない場合は、この文を知らせてください：' + ev.message + '（' + where + '）';
    document.body.appendChild(box);
  });
})();

/* ============================================================
   DATA LAYER
   ============================================================ */
const LS = {
  get: k => { try{ return JSON.parse(localStorage.getItem(k)||'null'); }catch(e){ return null; } },
  set: (k,v) => localStorage.setItem(k, JSON.stringify(v)),
};
/* ------------------------------------------------------------
   単語ID（v1.9.0 で修正）
   以前は Date.now()+Math.random() で作っていたが、小数部が約4千通りしかなく、一括インポートで
   同じミリ秒に作った語のIDが衝突していた（実データで 1,929語中126個のIDが重複）。IDが衝突すると、
   採点が別の語の内容を上書きしたり、削除が巻き添えになったり、同期でクラウドに1語しか残らなかったりする。
   ------------------------------------------------------------ */
let _lastWordId = 0;
function newWordId() {
  let id = Date.now() + Math.random();
  if (id <= _lastWordId) id = _lastWordId + 0.0005; // 同じミリ秒でも必ず増やす（1語ごとに別のID）
  _lastWordId = id;
  return id;
}
/** 重複しているIDを振り直す（最初の1語は元のIDのまま）。並び順だけで決まるので、同じデータなら端末が違っても同じ結果になる */
function repairDuplicateWordIds(words) {
  const used = new Set(words.map(w => String(w.id)));
  const seen = new Set();
  let fixed = 0;
  for (const w of words) {
    const key = String(w.id);
    if (!seen.has(key)) { seen.add(key); continue; }
    let cand, j = 1;
    do { cand = Number(w.id) + 0.0005 * j; j++; } while (used.has(String(cand)));
    used.add(String(cand));
    w.id = cand;
    fixed++;
  }
  return fixed;
}
const loadDecks = () => LS.get('cr_decks') || [];
/* v1.9.0: 保存のたびに同期エンジンへ知らせる（同期を設定していなければ何もしない。他の端末へは少し遅らせてまとめて送られる） */
const syncPing = () => { try { if (window.CK.Sync) window.CK.Sync.notifyLocalChange(); } catch (e) { /* 同期の不具合で保存を止めない */ } };
const saveDecks = d => { LS.set('cr_decks', d); syncPing(); };
const loadWords = () => LS.get('cr_words') || [];
const saveWords = w => { LS.set('cr_words', w); syncPing(); };
const loadSettings = () => LS.get('cr_settings') || { dim: 0.45 };
const saveSettings = s => { LS.set('cr_settings', s); syncPing(); };
const APP_VERSION = CK.VERSION;
const normalizeKey = s => String(s || '').trim().normalize('NFKC').toLowerCase();


/* ============================================================
   復習の計算・1日の量・今日の記録（v0.4.0）
   計算は js/core/srs.js（FSRS）、量の制御は js/core/budget.js、1日の記録は js/core/daily.js。
   ここは保存先（localStorage）と画面をつなぐだけ。
   ============================================================ */
const KEY_TEXT = { recall: '思い出す', cloze: '空欄を埋める', pick: '選ぶ', main: '' };
const LS_TODAY = 'cr_today', LS_STREAK = 'cr_streak', LS_QSTATS = 'cr_qstats', LS_JOURNAL = 'cr_journal', LS_DAILY_PENDING = 'cr_daily_pending';
const loadToday = () => CK.Daily.rollover(LS.get(LS_TODAY), Date.now());
const loadStreak = () => LS.get(LS_STREAK) || { last: '', count: 0 };
const loadQStats = () => LS.get(LS_QSTATS) || {};
/** 回答時間の実績。format ごとの平均（想定時間用）と、正解したときのその人の速さ（採点の基準用。js/core/learn.js） */
function bumpQStats(format, ms, speed) {
  const st = loadQStats();
  const s = st[format] || { n: 0, sec: 0 };
  s.n += 1; s.sec += Math.min(120, Math.max(1, ms / 1000));
  if (s.n > 400) { s.n = Math.round(s.n / 2); s.sec = s.sec / 2; }   // 古い実績の比重を下げる
  st[format] = s;
  if (speed) st['speed:' + format] = CK.Learn.nextSpeed(st, format, Math.min(120000, ms), speed);
  LS.set(LS_QSTATS, st);
}
/** 問題を読むのにかかる文字数のめやす（長い説明の問題は、基準の時間を長くする） */
function questionLoad(q) {
  const len = s => Array.from(String(s || '')).length;
  let prompt;
  if (q.kind === 'colloc') prompt = len(q.head) + len(q.trans) + (q.segs ? q.segs.reduce((a, s) => a + len(s.text), 0) : 0);
  else prompt = len(q.text);
  const ch = q.format === 'choice' && q.choices ? q.choices.reduce((a, c) => a + len(c), 0) * 0.5 : 0;
  return Math.max(1, Math.round(prompt + ch));
}
const learnLimits = () => CK.Budget.limits(loadSettings());
function planFor(deckId) {
  return CK.Budget.plan({ items: loadWords(), deckId, settings: loadSettings(), today: loadToday(), formatPref: getFormat(deckId), kind: getKind(deckId), stats: loadQStats() });
}
/** 単語帳の数え方: 項目数・復習待ちのカード数・定着の割合（安定性 21 日以上のカード） */
function deckStats(deckId, items, now, only) {
  const mine = items.filter(w => String(w.deckId) === String(deckId));
  let cards = 0, due = 0, strong = 0, held = 0, colloc = 0, term = 0;
  const kinds = { word: 0, colloc: 0, term: 0 };
  for (const it of mine) {
    const kd = CK.SRS.kindOf(it);
    if (it.held) { held++; continue; }
    if (it.kind === 'colloc') { colloc++; if (!CK.Colloc.isValid(it)) continue; }
    if (it.kind === 'term') { term++; if (!CK.Term.isValid(it)) continue; }
    kinds[kd]++;
    if (only && kd !== only) continue;       // 種類を選んでいるときは、その種類のカードだけ数える
    for (const k of CK.SRS.keysOf(it)) {
      cards++;
      const s = CK.SRS.stored(it, k, now);
      if (s && s.state !== 0) { if (s.due <= now) due++; if ((s.stability || 0) >= 21) strong++; }
    }
  }
  return { items: mine.length, cards, due, strong, held, colloc, term, kinds, mastered: cards ? Math.round(strong / cards * 100) : 0 };
}
const itemTitle = w => (w.kind === 'colloc' ? CK.Colloc.parse(w.phrase).full || w.phrase : w.kind === 'term' ? CK.Term.parse(w.term).main : w.word) || '';
function makeItem(deckId, kind, f) {
  const t = Date.now();
  const base = { id: newWordId(), deckId, kind, trans: f.trans, memo: f.memo || '', createdAt: t, updatedAt: t };
  if (kind === 'colloc') { base.phrase = f.phrase; if (f.example) base.example = f.example; if (f.head) base.head = f.head; } else if (kind === 'term') base.term = f.term; else base.word = f.word;
  return base;
}
let _audio = null;
function playTone(ok) {
  if (!loadSettings().soundOn) return;
  try {
    _audio = _audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = _audio.createOscillator(), g = _audio.createGain(), t = _audio.currentTime;
    o.type = 'sine'; o.frequency.setValueAtTime(ok ? 660 : 220, t); if (ok) o.frequency.setValueAtTime(880, t + 0.09);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + (ok ? 0.28 : 0.35));
    o.connect(g); g.connect(_audio.destination); o.start(t); o.stop(t + 0.4);
  } catch (e) { /* 音が鳴らなくても続ける */ }
}

const daysUntil = ts => Math.max(0, Math.ceil((ts - Date.now()) / 86400000));


/* 答え方（optFmt）と単語の向き（optDir）の既定は 'auto'＝システムが記録から決める（js/core/learn.js）。
   出題する種類（optKind）は 'all' | 'word' | 'colloc' | 'term' */
const DECK_OPT_DEFAULT = { optMode: 'due', optRand: 20, optDue: 0, optDir: 'auto', optFmt: 'auto', optKind: 'all' };
function getDeckOpt(deckId, key) {
  const d = loadDecks().find(x => x.id === deckId);
  const v = d ? d[key] : undefined;
  return (v === undefined || v === null) ? DECK_OPT_DEFAULT[key] : v;
}
function setDeckOpt(deckId, key, val) {
  const decks = loadDecks();
  const d = decks.find(x => x.id === deckId);
  if (!d || d[key] === val) return;
  d[key] = val;
  saveDecks(decks);
}
function getMode(deckId) { return getDeckOpt(deckId, 'optMode') === 'random' ? 'random' : 'due'; }
// 「数を決めて出す」の出題数。0 = 単語帳の全部
function getRandomCount(deckId) { const n = getDeckOpt(deckId, 'optRand'); return (typeof n === 'number' && n >= 0) ? n : 20; }
// 「復習する語」の出題数。0 = 復習待ちの全部
function getDueCount(deckId) { const n = getDeckOpt(deckId, 'optDue'); return (typeof n === 'number' && n >= 0) ? n : 0; }

function getDirection(deckId) { const v = getDeckOpt(deckId, 'optDir'); return v === 'm2w' || v === 'w2m' ? v : 'auto'; }

function getFormat(deckId) { const v = getDeckOpt(deckId, 'optFmt'); return v === 'choice' || v === 'input' ? v : 'auto'; }

/** 出題する種類。選んだ種類の項目がもう無いときは「すべて」に戻す（切り替えの表示が出ない単語帳で、出題が空になるのを防ぐ） */
function getKind(deckId) {
  const v = getDeckOpt(deckId, 'optKind');
  if (v !== 'word' && v !== 'colloc' && v !== 'term') return 'all';
  return loadWords().some(w => w.deckId === deckId && CK.SRS.kindOf(w) === v) ? v : 'all';
}


/* ============================================================
   QUIZ — 出題のエンジン（状態・採点・保存）
   画面の描画は js/ui/session.js（問題・路線・フィードバック）と js/ui/arrival.js（到着）。
   1回の学習は「出発地 → 目的地」の1区間。出発地は学習前のいまの場所、目的地は学習をはじめると決まる次の場所。
   自由に練習は、場所を動かさない（記録にも残さない）。
   ============================================================ */
let qCards = [], qIdx = 0, qOk = 0, qNg = 0, qInputs = [], qDeckId = null;
let qMode = 'due', qDirection = 'auto', qFormat = 'auto', qKind = 'all', qQ = null, qAnswered = false, qCardFormat = 'choice';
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
/** 不正解のあと、自動で進まずタップで進むか（既定: タップ。答えと例文を読む時間をとるため） */
const holdOnWrong = () => loadSettings().wrongHold !== false;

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
  if (s.mode !== (modeOverride || getMode(deckId)) || s.direction !== getDirection(deckId) || s.format !== getFormat(deckId) || (s.kind || 'all') !== getKind(deckId)) return null;
  return s;
}

// 同じ単語帳内の他の単語から、正解と重複しない・長さと文字種が近いダミー選択肢を最大count件集める
function getDistractors(deckId, excludeId, field, correctVal, count) {
  const pool = loadWords().filter(w => w.deckId === deckId && CK.SRS.kindOf(w) === 'word' && String(w.id) !== String(excludeId));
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
    const items = loadWords().filter(w => String(w.deckId) === String(deckId) && !w.held && (kind === 'all' || CK.SRS.kindOf(w) === kind) && (w.kind !== 'colloc' || CK.Colloc.isValid(w)) && (w.kind !== 'term' || CK.Term.isValid(w)));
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
  playTone(correct);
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
    const hold = holdOnWrong();
    showFeedback({ ok: false, q, hold });
    nextBtn.style.display = '';
    saveSession();
    updateProgress();
    if (!hold) scheduleAdvance(q.kind === 'colloc' ? 2600 : 1700);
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
  const L = learnLimits();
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

/** cr_daily（Temper 連携の下準備）。ログインしていなければ端末に溜めて、あとで送る */
function pushDailyRecord() {
  try {
    const rec = CK.Daily.record(loadToday(), loadStreak(), Date.now());
    if (window.CK.Sync && window.CK.Sync.pushDaily) window.CK.Sync.pushDaily(rec);
  } catch (e) { console.warn('[CoroK] cr_daily', e); }
}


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

