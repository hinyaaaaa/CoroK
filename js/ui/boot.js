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

mountStaticIcons();
applyDim();
renderAll();
ensureAmbientScenery('home');
setupServiceWorker();

// 起動時: オフライン用の景色の自動保存（少なすぎる時だけ・通信量節約モードでは行わない）
setTimeout(() => {
  const saveData = navigator.connection && navigator.connection.saveData;
  if (navigator.onLine && !saveData && CK.Scenery.offlineCount() < 12) CK.Scenery.prefetchPack(12);
}, 6000);
