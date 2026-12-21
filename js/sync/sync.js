/* ============================================================
   sync.js — 複数端末の同期の画面とアプリ連携（v1.9.0 新設）
   ------------------------------------------------------------
   ロジックは sync-core.js、Firebase との通信は sync-firebase.js。ここは
   「設定の保存・ログイン・状態表示・他端末の内容を取り込んだら画面を更新」を繋ぐだけ。
   Firebase の構成を入れていなければ何もしない。通信に失敗してもアプリは動く。
   app.js の loadDecks / saveDecks などと toast / confirm を使う（app.js より後に読み込む）。
   ============================================================ */
(function () {
  'use strict';

  const CONFIG_KEY = 'corok-firebase-config';
  const EMAIL_KEY = 'corok-sync-email';
  const META_PREFIX = 'corok-sync-meta-';
  // Temper が同じ端末・同じURL配下に保存している設定（あれば「同じ設定を使う」で引き継げる）
  const TEMPER_CONFIG_KEY = 'temper-firebase-config';
  const TEMPER_EMAIL_KEY = 'temper-sync-email';
  // v1.16.0: Temper と自動で連携する。Temper の公開フォルダにある sync-config.json（Firebase の Web 設定。公開してよい値で、守っているのは firestore.rules）を、
  // 同じサイトの中だけから読む。iPhone のホーム画面アプリは、アプリごとに保存領域が分かれていて、Temper が追加済みかどうかは外から調べられないため、この方法にした
  const LINKED_KEY = 'corok-sync-linked';
  // v2.0.0: Temper のフォルダに加えて、CoroK 自身のフォルダの sync-config.json も探す（Temper 側に置けないときの代わり）
const LINK_URLS = ['../Temper/sync-config.json', './sync-config.json'];
  const LAST_KEY = 'corok-daily-last';   // Temper へ最後に送れた記録（設定の画面で、共有できているかを確かめられるように）

  let engine = null;
  let dailyWriter = null;   // cr_daily を書く関数（ログイン中だけ）
  const DAILY_KEY = 'cr_daily_pending';
  const SHARE_KEY = 'corok-share-temper';   // Temper と 1日の記録（cr_daily）を共有するか。'0' のとき共有しない（既定は共有する）
  let fb = null;
  let status = 'off'; // off | signedout | connecting | synced | offline | error:*
  let user = null;

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };

  /* ---------- Firebase の構成（貼り付けたテキストの解析と検証） ---------- */

  /** コンソールに表示される `const firebaseConfig = { ... };` をそのまま貼れるようにする */
  function parseFirebaseConfig(text) {
    const t = String(text || '');
    // コンソールのコードには `import { initializeApp } from ...` なども含まれるので、
    // 最初の { ではなく、apiKey を含む { … } を探す
    const k = t.indexOf('apiKey');
    if (k < 0) return null;
    const a = t.lastIndexOf('{', k), b = t.indexOf('}', k);
    if (a < 0 || b <= a) return null;
    const body = t.slice(a, b + 1)
      .replace(/\/\/.*$/gm, '')
      .replace(/'/g, '"')
      .replace(/([{,]\s*)([A-Za-z_][\w]*)\s*:/g, '$1"$2":')
      .replace(/,\s*}/g, '}');
    try { return validateConfig(JSON.parse(body)); } catch (e) { return null; }
  }
  /** 使うキーだけを、形式を確かめて残す（想定外の値を持つ設定は受け付けない） */
  function validateConfig(c) {
    if (!c || typeof c !== 'object') return null;
    const RULES = {
      apiKey: /^[\w-]{20,100}$/,
      authDomain: /^[a-z0-9.-]{4,100}$/i,
      projectId: /^[a-z0-9-]{4,40}$/,
      storageBucket: /^[a-z0-9._-]{4,100}$/i,
      messagingSenderId: /^[0-9]{4,30}$/,
      appId: /^[\w:.-]{6,100}$/,
      measurementId: /^[\w-]{4,40}$/,
    };
    const out = {};
    for (const k of Object.keys(RULES)) {
      if (c[k] == null) continue;
      if (typeof c[k] !== 'string' || !RULES[k].test(c[k])) return null;
      out[k] = c[k];
    }
    return out.apiKey && out.projectId && out.appId ? out : null;
  }
  function readConfig(key) {
    try { return validateConfig(JSON.parse(lsGet(key) || 'null')); } catch (e) { return null; }
  }
  const loadConfig = () => readConfig(CONFIG_KEY);
  /** 自動で見つけた設定は、projectId と authDomain が食い違うものを受け付けない（他のプロジェクトへ宛先をすり替えられないように） */
  function consistent(c) {
    if (!c) return null;
    if (c.authDomain && c.authDomain !== c.projectId + '.firebaseapp.com' && c.authDomain !== c.projectId + '.web.app') return null;
    return c;
  }
  /** Temper の設定を自動で探す: ①同じ画面（Safari など）に Temper の保存があれば、それ ②同じサイトの Temper/sync-config.json。見つからなければ null */
  async function discoverLinkedConfig() {
    const local = consistent(readConfig(TEMPER_CONFIG_KEY));
    if (local) return local;
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return null;   // https のみ（手元の確認用に localhost も）
    for (const link of LINK_URLS) {
      try {
        const url = new URL(link, location.href);
        if (url.origin !== location.origin) continue;
        const res = await fetch(url.href, { cache: 'no-store', credentials: 'omit' });
        if (!res.ok || !/json/i.test(res.headers.get('content-type') || '')) continue;
        const text = await res.text();
        if (text.length > 4096) continue;
        const c = consistent(validateConfig(JSON.parse(text)));
        if (c) return c;
      } catch (e) { /* 次の候補へ */ }
    }
    return null;
  }

  /* ---------- 状態表示 ---------- */

  function statusLabel() {
    if (status === 'off') return '未設定';
    if (status === 'signedout') return 'ログインしていません';
    if (status === 'connecting') return '接続中…';
    if (status === 'synced') return '同期中' + (user && user.email ? '（' + user.email + '）' : '');
    if (status === 'offline') return 'オフライン（戻ったら自動で同期します）';
    if (status === 'error:load') return 'Firebaseを読み込めませんでした（通信を確認してください）';
    if (status === 'error:permission-denied') return 'エラー：権限がありません（Firestoreのルールを確認）';
    if (status === 'error:storage') return 'エラー：この端末に保存できませんでした（容量を確認）';
    return 'エラー：' + status.replace(/^error:/, '');
  }
  function setStatus(s) {
    status = s;
    const el = document.getElementById('sync-status');
    if (el) el.textContent = statusLabel();
  }

  /* ---------- 他の端末の内容を取り込んだ後の保存と画面更新 ---------- */

  function activeScreen() {
    const el = document.querySelector('.screen.active');
    return el ? el.id.replace(/^screen-/, '') : '';
  }
  function onRemoteApplied(state, touched) {
    try {
      // LS を直接書く（saveDecks 等を通さない＝取り込んだ内容を送り返す動きを起こさない）
      if (touched.has('decks')) LS.set('cr_decks', state.decks);
      if (touched.has('words')) LS.set('cr_words', state.words);
      if (touched.has('settings')) LS.set('cr_settings', state.settings);
    } catch (e) {
      setStatus('error:storage');
      return;
    }
    // クイズ中・結果画面・取り込み画面は、操作を邪魔しないよう更新しない（次に画面を開いたとき最新になる）
    const s = activeScreen();
    try {
      if (s === 'home') renderHome();
      else if (s === 'words') renderWords();
      else if (s === 'settings') initSettings();
    } catch (e) { /* 再描画に失敗してもデータは保存済み */ }
  }

  /* ---------- 起動・ログイン状態に合わせたエンジンの開始と停止 ---------- */

  function stopEngine() {
    if (engine) { try { engine.stop(); } catch (e) { /* 止められなくても続ける */ } engine = null; }
    dailyWriter = null;
  }

  async function init() {
    let cfg = loadConfig();
    if (!cfg && navigator.onLine !== false) {
      const found = await discoverLinkedConfig();
      if (found) {
        try { localStorage.setItem(CONFIG_KEY, JSON.stringify(found)); localStorage.setItem(LINKED_KEY, '1'); cfg = found; } catch (e) { /* 保存できなければ手動の設定に任せる */ }
      }
    }
    if (!cfg) { setStatus('off'); if (activeScreen() === 'settings') renderCard(); return; }
    setStatus('connecting');
    try {
      fb = await window.CK.SyncFirebase.loadFirebase(cfg);
      fb.onAuthChanged((u) => {
        stopEngine();
        user = u || null;
        if (activeScreen() === 'settings') renderCard();
        if (!u) { setStatus('signedout'); return; }
        setStatus('connecting');
        const backend = fb.makeBackend(u.uid);
        dailyWriter = typeof backend.writeDaily === 'function' ? backend.writeDaily : null;
        engine = window.CK.SyncCore.createSyncEngine({
          getState: () => ({ decks: loadDecks(), words: loadWords(), settings: loadSettings() }),
          backend,
          metaStore: {
            get: () => { try { return JSON.parse(localStorage.getItem(META_PREFIX + u.uid) || 'null'); } catch (e) { return null; } },
            set: (m) => localStorage.setItem(META_PREFIX + u.uid, JSON.stringify(m)),
          },
          normalizeDeck: cleanDeck,
          normalizeWord: cleanWord,
          normalizeSettings: cleanSettings,
          onStatus: (s) => setStatus(navigator.onLine === false ? 'offline' : s),
          onRemoteApplied,
        });
        engine.start();
        flushDaily();
      }, (e) => {
        console.error('[CoroK] auth state failed', e);
        setStatus('error:' + ((e && e.code) || 'auth'));
        if (activeScreen() === 'settings') renderCard();
      });
      window.addEventListener('offline', () => { if (engine) setStatus('offline'); });
      window.addEventListener('online', () => { if (engine) { setStatus('synced'); engine.flush(); flushDaily(); } });
    } catch (e) {
      console.error('[CoroK] sync init failed', e);
      setStatus('error:load');
    }
  }

  /* ---------- 操作（設定画面のボタンから） ---------- */

  function saveConfig() {
    const cfg = parseFirebaseConfig((document.getElementById('sync-config') || {}).value);
    if (!cfg) { toast('Firebaseの構成（apiKey・projectId・appIdを含む）を貼り付けてください'); return; }
    try { localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg)); } catch (e) { toast('保存できませんでした'); return; }
    location.reload(); // 読み込み直して初期化する
  }
  function useTemperConfig() {
    const cfg = readConfig(TEMPER_CONFIG_KEY);
    if (!cfg) { toast('Temperの設定が見つかりません'); return; }
    try { localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg)); } catch (e) { toast('保存できませんでした'); return; }
    location.reload();
  }
  async function auth(kind) {
    if (!fb) { toast('まだ接続できていません。少し待ってからやり直してください'); return; }
    const email = (document.getElementById('sync-email') || {}).value.trim();
    const pw = (document.getElementById('sync-pw') || {}).value || '';
    if (!email || pw.length < 6) { toast('メールアドレスと、6文字以上のパスワードを入力してください'); return; }
    try {
      try { localStorage.setItem(EMAIL_KEY, email); } catch (e) { /* 覚えられなくても続ける */ }
      if (kind === 'up') await fb.signUp(email, pw); else await fb.signIn(email, pw);
    } catch (e) {
      const code = e && e.code ? e.code : '';
      toast(code.includes('invalid') || code.includes('wrong') ? 'メールアドレスかパスワードが違います'
        : code.includes('email-already') ? 'このメールアドレスは登録済みです。ログインしてください'
        : code.includes('weak') ? 'パスワードが短すぎます'
        : code.includes('operation-not-allowed') ? 'Firebaseでメール/パスワードのログインが有効になっていません'
        : 'ログインできませんでした（' + (code || '通信エラー') + '）');
    }
  }
  async function signOut() {
    if (fb) { try { await fb.signOut(); } catch (e) { /* 失敗しても画面は戻す */ } }
    renderCard();
  }
  function clearConfig() {
    confirm('同期を止めますか', 'この端末の同期設定を消します。この端末のデータと、クラウド上のデータはそのまま残ります。', () => {
      stopEngine();
      try {
        localStorage.removeItem(CONFIG_KEY); localStorage.removeItem(LINKED_KEY);
        Object.keys(localStorage).filter((k) => k.startsWith(META_PREFIX)).forEach((k) => localStorage.removeItem(k));
      } catch (e) { /* 消せなくても再読込で判断される */ }
      location.reload();
    }, 'plug');
  }
  let busy = false;
  function setVerify(text) {
    const el = document.getElementById('sync-verify');
    if (el) el.textContent = text || '';
  }
  async function syncNow() {
    if (!engine || !engine.ready) { toast('同期の準備中です。少し待ってからやり直してください'); return; }
    if (busy) return;
    busy = true;
    try {
      const n = engine.flush().length;
      const r = await engine.idle();
      if (r.failed || engine.pendingFailed) toast('送れなかった記録があります（' + engine.pendingFailed + ' 件）。自動でやり直します');
      else toast(n ? n + ' 件を送信しました' : '送るものはありません（最新です）');
    } finally { busy = false; }
  }
  /** クラウドの全件を読み、端末と突き合わせて、不足を双方向に補う */
  async function verify() {
    if (!engine || !engine.ready) { toast('同期の準備中です。少し待ってからやり直してください'); return; }
    if (busy) return;
    busy = true;
    setVerify('照合中…（クラウドの全件を読み込みます）');
    try {
      const r = await engine.reconcile();
      const lines = ['端末 ' + r.local.words + ' 語・' + r.local.decks + ' 冊 ／ クラウド ' + (r.cloud.words + r.resent - r.failed) + ' 語・' + r.cloud.decks + ' 冊'];
      if (r.pulled) lines.push('クラウドから ' + r.pulled + ' 件を取り込みました');
      if (r.resent) lines.push('クラウドに無かった ' + r.resent + ' 件を送りました' + (r.failed ? '（うち ' + r.failed + ' 件は失敗。自動でやり直します）' : ''));
      if (!r.pulled && !r.resent) lines.push('一致しています');
      setVerify(lines.join('\n'));
      toast(r.failed ? '一部送れませんでした。しばらくしてもう一度照合してください' : '照合しました');
    } catch (e) {
      console.error('[CoroK] verify failed', e);
      setVerify('照合できませんでした（' + (e && e.code ? e.code : e && e.message === 'not-ready' ? '準備中' : '通信エラー') + '）');
    } finally { busy = false; }
  }

  /* ---------- 設定画面のカード ---------- */

  function renderCard() {
    const el = document.getElementById('sync-card');
    if (!el) return;
    const head = '<div class="row"><span class="row-l">状態</span><span class="row-v" id="sync-status">' + esc(statusLabel()) + '</span></div>';
    const cfg = loadConfig();
    if (!cfg) {
      el.innerHTML = head
        + '<p class="row-note">Temper の設定が見つかると、自動でつながります。見つからないときだけ、Firebase の構成を貼り付けてください。</p>'
        + '<details class="how sync-how"><summary>Firebaseの構成を貼り付ける</summary>'
        + '<div class="row col"><textarea id="sync-config" class="field" rows="4" placeholder="Firebaseの構成（const firebaseConfig = {…}）を貼り付け"></textarea></div>'
        + '<div class="row actions"><button class="link" onclick="CK.Sync.saveConfig()">同期を設定する</button></div></details>';
      return;
    }
    if (user) {
      const on = shareOn();
      let last = null; try { last = JSON.parse(localStorage.getItem(LAST_KEY) || 'null'); } catch (e) { last = null; }
      const pend = Object.keys(readPending()).length;
      const hm = (t) => { const d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
      const sendLine = !on ? '共有をオフにしています'
        : last && last.at ? '最後に送った記録: ' + hm(last.at) + '（今日の残り ' + Math.round(last.minutesLeft || 0) + ' 分）' + (pend ? '／送れていない記録 ' + pend + ' 件' : '')
        : pend ? '送れていない記録が ' + pend + ' 件あります（通信が戻ると送ります）' : 'まだ送っていません（今日の学習を終えると送ります）';
      el.innerHTML = head
        + `<div class="row"><span class="row-l" id="sync-share-l">Temperと共有する</span><button type="button" class="switch${on ? ' on' : ''}" role="switch" aria-checked="${on}" aria-labelledby="sync-share-l" onclick="CK.Sync.toggleShare()"><span class="switch-knob"></span></button></div>`
        + '<p class="row-note">' + esc(sendLine) + '<br>ホーム画面に追加したアプリは、Temper と CoroK で別々にログインします（同じメールアドレスとパスワード）。</p>'
        + '<div class="row actions"><button class="link quiet" onclick="CK.Sync.signOut()">ログアウト</button><button class="link danger" onclick="CK.Sync.clearConfig()">同期の停止</button></div>';
      return;
    }
    const email = lsGet(EMAIL_KEY) || lsGet(TEMPER_EMAIL_KEY) || '';
    el.innerHTML = head
      + '<div class="row col"><input id="sync-email" class="field" type="email" autocomplete="username" placeholder="メールアドレス" value="' + esc(email) + '">'
      + '<input id="sync-pw" class="field" type="password" autocomplete="current-password" placeholder="パスワード（6文字以上）"></div>'
      + '<div class="row actions"><button class="link" onclick="CK.Sync.auth(\'in\')">ログイン</button><button class="link" onclick="CK.Sync.auth(\'up\')">新規登録</button>'
      + '<button class="link danger" onclick="CK.Sync.clearConfig()">同期の停止</button></div>'
      + '<p class="row-note">' + (lsGet(LINKED_KEY) ? 'Temper と同じ Firebase に、自動でつながっています。' : '') + 'Temper と同じメールアドレスとパスワードでログインします。</p>';
  }

  /* 1日の記録（cr_daily）。書くだけで、読まない。送れなかった分は端末に溜めて、次に送る */
  const readPending = () => { try { const v = JSON.parse(localStorage.getItem(DAILY_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } };
  const writePending = (o) => { try { localStorage.setItem(DAILY_KEY, JSON.stringify(o)); } catch (e) { /* 溜められなくても続ける */ } };
  const okRec = (r) => r && typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date);
  async function flushDaily() {
    if (!dailyWriter) return;
    const p = readPending();
    for (const date of Object.keys(p)) {
      if (!okRec(p[date])) { delete p[date]; continue; }
      try { await dailyWriter(p[date]); try { localStorage.setItem(LAST_KEY, JSON.stringify({ at: Date.now(), date, minutesLeft: p[date].minutesLeft, studied: p[date].studied })); } catch (e2) { /* 記録できなくても続ける */ } delete p[date]; } catch (e) { break; }
    }
    writePending(p);
  }
  function shareOn() { try { return localStorage.getItem(SHARE_KEY) !== '0'; } catch (e) { return true; } }
  function toggleShare() {
    const next = !shareOn();
    try { localStorage.setItem(SHARE_KEY, next ? '1' : '0'); } catch (e) { toast('保存できませんでした'); return; }
    renderCard();
    toast(next ? 'Temperと共有します' : 'Temperと共有しません');
  }
  function pushDaily(rec) {
    if (!okRec(rec) || !shareOn()) return;   // 共有を切っているときは、記録を送らず、溜めもしない
    const p = readPending(); p[rec.date] = rec; writePending(p);   // まず端末に置いてから送る（送れなくても失われない）
    flushDaily();
  }

  window.CK = window.CK || {};
  window.CK.Sync = {
    notifyLocalChange() { if (engine) engine.notifyLocalChange(); },
    pushDaily, shareOn, toggleShare,
    active() { return !!engine; },
    renderCard, saveConfig, useTemperConfig, auth, signOut, clearConfig, syncNow, verify,
    parseFirebaseConfig, discoverLinkedConfig, consistent, // テスト用
  };

  init();
})();
