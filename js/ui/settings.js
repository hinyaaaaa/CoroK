/* CoroK — 設定の画面（js/ui/settings.js）
   v1.16.0: 設定で選べるものを大きく減らした。学習量・背景の暗さ・音・次へ進む方法・風景の保存枚数は、すべて自動（選択肢なし）。
   v1.17.0: 学習量の表示と、項目を増やす入口を外した（取り込みは「単語帳」タブの各単語帳から）。ここに残るのは、保留中の項目・風景・同期・バックアップ。 */

function initSettings() {
  // 部品ごとに守る。どれかが失敗しても、ほかは表示し、失敗は画面の下に短く出す（空白や固まりにしない）
  const failed = [];
  const step = (name, fn) => { try { fn(); } catch (e) { console.error('[CoroK] settings:' + name, e); failed.push(name); } };
  step('version', () => { const ver = document.getElementById('app-version'); if (ver) ver.textContent = CK.APP + ' v' + APP_VERSION; });
  step('sync', () => { if (window.CK.Sync) window.CK.Sync.renderCard(); });
  step('scenery', refreshSceneryInfo);
  step('held', renderHeldList);
  const note = document.getElementById('settings-note');
  if (note) { note.hidden = !failed.length; note.textContent = failed.length ? '一部を表示できませんでした（' + failed.join('・') + '）。アプリを開き直すと直ることがあります。' : ''; }
}

function renderHeldList() {
  const el = document.getElementById('held-list'); if (!el) return;
  const held = loadWords().filter(w => w.held);
  const block = document.getElementById('held-block'); if (block) block.hidden = !held.length;   // 無いときは、見出しごと出さない
  el.innerHTML = held.map(w => `<div class="row"><span class="row-l">${esc(itemTitle(w))}<small class="row-sub">${esc(w.trans)}</small></span><button class="link" data-id="${esc(w.id)}" onclick="releaseHeld(this.dataset.id)">戻す</button></div>`).join('');
}

/* 世界の風景（オフライン保存） */
function refreshSceneryInfo(extra) {
  const a = document.getElementById('scn-places'), b = document.getElementById('scn-saved');
  if (a) a.textContent = CK.Scenery.PLACE_COUNT.toLocaleString() + ' か所';
  if (b) b.textContent = extra || (CK.Scenery.offlineCount() + ' / ' + CK.Scenery.OFFLINE_TARGET + ' 枚');
}
