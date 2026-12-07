/* CoroK — 起動（js/ui/boot.js）。すべての画面の部品が読み込まれたあとに、最後に動く */

/* Service Worker 登録（オフライン動作用）。v1.8.0 で通知機能を廃止したため、以前の通知設定と購読を片付ける */
async function setupServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  try {
    const reg = await navigator.serviceWorker.register('sw.js');
    await navigator.serviceWorker.ready;
    if (reg.pushManager) { const sub = await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); }
  } catch (e) { console.warn('SW', e); }
}

/* すでに端末にある単語のID重複を、起動時に修復する（修復した分だけ保存） */
(function repairWordIdsAtBoot() {
  try {
    const ws = loadWords();
    const n = repairDuplicateWordIds(ws);
    if (!n) return;
    LS.set('cr_words', ws);
    try { localStorage.removeItem('cr_session'); } catch (e) { /* 途中経過が残っても支障はない */ }
    setTimeout(() => toast('IDが重複していた単語 ' + n + ' 語を修復しました'), 800);
  } catch (e) { /* 修復に失敗しても起動は続ける */ }
})();

/* v1.17.0: 「答え方」のシートから「今日の旅程／自由に練習」の切り替えを外した。以前に「自由に練習」を選んだままの単語帳は、1回だけ「今日の旅程」に戻す
   （戻す手段が無くなるため）。v2.0.0 で自由に練習そのものをやめた（旅程が終わったあとは「別の単語を学ぶ」） */
(function migrateMode1170() {
  try {
    if (localStorage.getItem('cr_mig_mode_1170')) return;
    const ds = loadDecks();
    if (ds.some(d => d.optMode === 'random')) { ds.forEach(d => { if (d.optMode === 'random') d.optMode = 'due'; }); saveDecks(ds); }
    localStorage.setItem('cr_mig_mode_1170', '1');
  } catch (e) { /* 戻せなくても起動は続ける */ }
})();

mountStaticIcons();
mountTableGuides();
if (CK.Speech) CK.Speech.init();
if (CK.Links) CK.Links.init();
renderAll();
ensureAmbientScenery('home');
setupServiceWorker();

// 景色のオフライン保存（v1.16.0: 80枚で固定。選べない）。通信を一度に使いすぎないよう、起動のたびに最大12枚ずつ、80枚になるまで足す。
// 端末の「データ通信を節約」がオンのときだけは、自動では行わない
function fillOfflineScenery() {
  const saveData = navigator.connection && navigator.connection.saveData;
  const have = CK.Scenery.offlineCount();
  if (!navigator.onLine || saveData || have >= CK.Scenery.OFFLINE_TARGET) return;
  CK.Scenery.prefetchPack(Math.min(CK.Scenery.OFFLINE_TARGET, have + 12)).then(() => { if (typeof refreshSceneryInfo === 'function') refreshSceneryInfo(); });
}
setTimeout(fillOfflineScenery, 6000);
window.addEventListener('online', () => setTimeout(fillOfflineScenery, 3000));

// 今日の目安・残りを cr_daily に出す（Temper が今日の負荷に足す）。ログイン前は端末に溜め、ログインしたら送る
setTimeout(() => { if (typeof pushDailyRecord === 'function') pushDailyRecord(); }, 5000);
