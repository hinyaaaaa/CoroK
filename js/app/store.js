/* CoroK — 保存と設定（js/app/store.js）
   起動時の安全装置・保存先（localStorage）・単語帳の設定・1日の量の取り出し。
   （v1.16.0 で js/legacy/app.js を役割ごとに分けた。グローバルの関数・定数は従来のまま） */

/* ============================================================
   起動時の安全装置（v1.11.0）
   1) HTML と app.js のバージョンが食い違っていたら（更新の途中で古い保存分が混ざった状態）、
      古い保存分を消して1回だけ読み込み直す
   2) 画面の表示でエラーが起きたら、原因を画面の上に出す（何が起きたか分かるように）
   ============================================================ */
const BUILD_ID = CK.VERSION;
/* 古い保存分（Service Worker とキャッシュ）を消して読み込み直す。同じ理由では60秒に1回まで（無限に繰り返さない）。始めたら true */
function healOnce(flag) {
  let last = 0;
  try { last = +sessionStorage.getItem(flag) || 0; } catch (e) { return false; }
  if (Date.now() - last < 60000) return false;
  try { sessionStorage.setItem(flag, String(Date.now())); } catch (e) { return false; }
  (async () => {
    try { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map(r => r.unregister())); } catch (e) { /* 続行 */ }
    try { for (const k of await caches.keys()) if (k.indexOf('corok-') === 0 && k.indexOf('corok-photos') !== 0) await caches.delete(k); } catch (e) { /* 続行 */ }
    location.reload();
  })();
  return true;
}
(function startupGuard() {
  const meta = document.querySelector('meta[name="corok-build"]');
  const htmlBuild = meta ? meta.content : '';
  if (htmlBuild !== BUILD_ID) {
    healOnce('cr_heal');
  } else { try { sessionStorage.removeItem('cr_heal'); } catch (e) { /* 続行 */ } }
  window.addEventListener('error', (ev) => {
    if (!ev || !ev.message || (ev.target && ev.target !== window)) return;          // 画像などの読み込み失敗は対象外
    if (ev.message === 'Script error.' && !ev.filename) { console.warn('[CoroK] 外部スクリプトのエラー（詳細なし）'); return; }   // 別のサイトのスクリプト由来で、CoroK では直せない・何も分からない
    if (document.getElementById('corok-fatal')) return;
    const box = document.createElement('div');
    box.id = 'corok-fatal'; box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;left:12px;right:12px;top:calc(8px + env(safe-area-inset-top));z-index:300;padding:12px 16px;border-radius:14px;background:#4a1620;color:#fff;font:13px/1.6 sans-serif;border:1px solid #ff9a9a';
    const where = (ev.filename || '').split('/').pop() + ':' + (ev.lineno || '?');
    box.textContent = '画面の表示でエラーが起きました。ページを更新してください。直らない場合は、この文を知らせてください：' + ev.message + '（' + where + '）';
    // v1.16.3: 「○○ is not defined」は、読み込めなかった（欠けた）ファイルがあるときの症状。古い保存分を消して、1回だけ自動で読み込み直す
    if (/is not defined/.test(ev.message) && healOnce('cr_heal_ref')) { box.textContent = '一部のファイルが読み込めていませんでした。自動で読み込み直します…（' + ev.message + '）'; }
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
/* 保存された値が壊れた形（配列でない・null や数値の要素が混ざる）でも、画面ごと止まらないように、読むときに整える（v1.16.2）。
   整えるのは「オブジェクトでない要素を捨てる」だけで、中身は変えない。次に保存するとき、捨てたものは残らない */
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const plainList = v => Array.isArray(v) ? v.filter(isPlain) : [];
const loadDecks = () => plainList(LS.get('cr_decks'));
/* v1.9.0: 保存のたびに同期エンジンへ知らせる（同期を設定していなければ何もしない。他の端末へは少し遅らせてまとめて送られる） */
const syncPing = () => { try { if (window.CK.Sync) window.CK.Sync.notifyLocalChange(); } catch (e) { /* 同期の不具合で保存を止めない */ } };
const saveDecks = d => { LS.set('cr_decks', d); syncPing(); };
const loadWords = () => plainList(LS.get('cr_words'));
const saveWords = w => { LS.set('cr_words', w); syncPing(); };
const loadSettings = () => { const o = LS.get('cr_settings'); return isPlain(o) ? o : {}; };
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
/* 学習量（v1.16.0）: ユーザーは選ばない。記録（日ごとの集計・正答率・回答の速さ・たまった復習）から js/core/load.js が毎日決める */
const LS_HIST = 'cr_hist';
/** 日ごとの集計。日付の形のキーで、値がオブジェクトのものだけを返す（壊れた日が1つ混ざっても、学習量の計算を止めない） */
const loadHist = () => {
  const h = LS.get(LS_HIST), o = {};
  if (isPlain(h)) for (const k of Object.keys(h)) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && isPlain(h[k])) o[k] = h[k];
  return o;
};
/** 期限が来ている復習の数（dueNow）と、24時間以内に来る数（dueSoon）。保留・不正な項目は数えない */
function dueCounts(deckId, now) {
  let dueNow = 0, dueSoon = 0;
  for (const it of loadWords()) {
    if (it.held || (deckId != null && String(it.deckId) !== String(deckId))) continue;
    if (it.kind === 'colloc' && !CK.Colloc.isValid(it)) continue;
    if (it.kind === 'term' && !CK.Term.isValid(it)) continue;
    for (const k of CK.SRS.keysOf(it)) {
      const s = CK.SRS.stored(it, k, now);
      if (!s || s.state === 0) continue;
      if (s.due <= now) dueNow++; else if (s.due <= now + 86400000) dueSoon++;
    }
  }
  return { dueNow, dueSoon };
}
/** いまの学習量の上限。deckId を渡せばその単語帳の復習の数で、渡さなければ全体で数える。window.__CK_LOAD_OVERRIDE はテスト専用 */
function learnLimits(deckId) {
  const now = Date.now(), d = dueCounts(deckId == null ? null : deckId, now);
  const L = CK.Load.limits({ hist: loadHist(), today: loadToday(), now, stats: loadQStats(), dueNow: d.dueNow, dueSoon: d.dueSoon });
  return window.__CK_LOAD_OVERRIDE ? Object.assign(L, window.__CK_LOAD_OVERRIDE) : L;
}
function planFor(deckId) {
  return CK.Budget.plan({ items: loadWords(), deckId, settings: learnLimits(deckId), today: loadToday(), formatPref: getFormat(deckId), kind: getKind(deckId), stats: loadQStats() });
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
    if (only && !CK.Budget.inGroup(kd, only)) continue;       // モードを選んでいるときは、そのモードのカードだけ数える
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

const daysUntil = ts => Math.max(0, Math.ceil((ts - Date.now()) / 86400000));


/* 答え方（optFmt）と単語の向き（optDir）の既定は 'auto'＝システムが記録から決める（js/core/learn.js）。
   学習のモード（optKind）は 'memo'（暗記＝単語＋用語）| 'colloc'（コロケーション）。未設定のときは、項目の多いほう */
const DECK_OPT_DEFAULT = { optMode: 'due', optRand: 20, optDue: 0, optDir: 'auto', optFmt: 'auto', optKind: '' };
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

/** 学習のモード: 'memo'（暗記＝単語＋用語）か 'colloc'（コロケーション）。選んでいなければ（古い値も含め）項目の多いほう */
function getKind(deckId) {
  if (window.__CK_LOAD_OVERRIDE && window.__CK_LOAD_OVERRIDE.kind) return window.__CK_LOAD_OVERRIDE.kind;   // テスト専用（種類を混ぜた出題を確かめる）
  const v = getDeckOpt(deckId, 'optKind');
  if (v === 'memo' || v === 'colloc') return v;
  let memo = 0, colloc = 0;
  for (const w of loadWords()) { if (String(w.deckId) !== String(deckId)) continue; if (CK.SRS.kindOf(w) === 'colloc') colloc++; else memo++; }
  return colloc > memo ? 'colloc' : 'memo';
}
