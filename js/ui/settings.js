/* CoroK — 設定の画面（js/ui/settings.js）
   v1.16.0: 設定で選べるものを大きく減らした。学習量・背景の暗さ・音・次へ進む方法・風景の保存枚数は、すべて自動（選択肢なし）。
   ここに残るのは、情報の表示（学習量・風景）、同期、バックアップ、保留中の項目の管理。 */

function initSettings() {
  // 部品ごとに守る。どれかが失敗しても、ほかは表示し、失敗は画面の下に短く出す（空白や固まりにしない）
  const failed = [];
  const step = (name, fn) => { try { fn(); } catch (e) { console.error('[CoroK] settings:' + name, e); failed.push(name); } };
  step('version', () => { const ver = document.getElementById('app-version'); if (ver) ver.textContent = CK.APP + ' v' + APP_VERSION; });
  step('sync', () => { if (window.CK.Sync) window.CK.Sync.renderCard(); });
  step('scenery', refreshSceneryInfo);
  step('learn', renderLearnAuto);
  step('held', renderHeldList);
  step('snapshot', () => { const p = refreshSnapshotInfo(); if (p && p.catch) p.catch(() => {}); });
  const note = document.getElementById('settings-note');
  if (note) { note.hidden = !failed.length; note.textContent = failed.length ? '一部を表示できませんでした（' + failed.join('・') + '）。アプリを開き直すと直ることがあります。' : ''; }
}

/* 学習量は自動で決まる（js/core/load.js）。ここは「いまこうなっている」を見せるだけで、変える部品は置かない */
function renderLearnAuto() {
  const el = document.getElementById('learn-settings'); if (!el) return;
  const L = learnLimits();
  const row = (l, v) => `<div class="row"><span class="row-l">${l}</span><span class="row-v">${v}</span></div>`;
  el.innerHTML = row('1日の目安', `${L.dailyCap.toLocaleString()}問`) + row('1回の旅程', `${L.sessionSize}問`) + row('今日の新しい項目', `${Math.max(0, L.newCardsPerDay - (loadToday().newLearned || 0))}件まで`);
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
