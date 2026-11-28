/* CoroK — 設定の画面（js/ui/settings.js）
   学習量・表示と音・同期・データ。設定の値は同期される（cr_settings）。 */

function initSettings() {
  const ver = document.getElementById('app-version'); if (ver) ver.textContent = CK.APP + ' v' + APP_VERSION;
  if (window.CK.Sync) window.CK.Sync.renderCard();
  refreshSceneryInfo();
  renderLearnSettings();
  renderViewSettings();
  renderHeldList();
  applyDim();
}

/* 学習量の設定。設定は同期の対象なので、別の端末にも同じ値が反映される */
const LEARN_OPTS = [
  { key: 'sessionSize', label: '1回の問題数', vals: [10, 15, 20, 30, 50], fmt: v => v + '問' },
  { key: 'newCardsPerDay', label: '1日の新規', vals: [5, 10, 20, 30, 50], fmt: v => v + '件' },
];
/* ふだん触らないもの。「くわしい設定」にたたむ */
const LEARN_OPTS_MORE = [
  { key: 'reviewMax', label: '1日の復習の上限', vals: [50, 100, 200, 400, 1000], fmt: v => v + '件' },
  { key: 'retention', label: '目標の記憶率', vals: [0.8, 0.85, 0.9, 0.95], fmt: v => Math.round(v * 100) + '%' },
  { key: 'leechLimit', label: '保留にする不正解の回数', vals: [4, 6, 8, 12], fmt: v => v + '回' },
];
function learnRow(o, L) {
  const cur = L[o.key];
  const vals = o.vals.includes(cur) ? o.vals : o.vals.concat([cur]).sort((a, b) => a - b);
  return `<div class="row"><label class="row-l" for="ls-${o.key}">${o.label}</label><select id="ls-${o.key}" class="sel" onchange="setLearnSetting('${o.key}', this.value)">${vals.map(v => `<option value="${v}" ${v === cur ? 'selected' : ''}>${o.fmt(v)}</option>`).join('')}</select></div>`;
}
function renderLearnSettings() {
  const el = document.getElementById('learn-settings'); if (!el) return;
  const L = learnLimits(), hold = holdOnWrong();
  el.innerHTML = LEARN_OPTS.map(o => learnRow(o, L)).join('')
    + `<div class="row"><label class="row-l" for="ls-wrong">不正解のあと</label><select id="ls-wrong" class="sel" onchange="setWrongHold(this.value)"><option value="1" ${hold ? 'selected' : ''}>タップで次へ</option><option value="0" ${hold ? '' : 'selected'}>自動で次へ</option></select></div>`;
  const more = document.getElementById('learn-advanced');
  if (more) more.innerHTML = LEARN_OPTS_MORE.map(o => learnRow(o, L)).join('');
}
function setLearnSetting(key, val) {
  const s = Object.assign({}, loadSettings()); s[key] = Number(val);
  saveSettings(s); toast('設定を変えました');
}
function setWrongHold(val) { const s = Object.assign({}, loadSettings()); s.wrongHold = val === '1'; saveSettings(s); toast('設定を変えました'); }

/* 表示と音 */
const DIM_MIN = 0.25, DIM_MAX = 0.75;
const currentDim = () => { const d = loadSettings().dim; return typeof d === 'number' && isFinite(d) ? Math.min(DIM_MAX, Math.max(DIM_MIN, d)) : 0.45; };
function applyDim(v) { document.documentElement.style.setProperty('--dim', String(typeof v === 'number' ? v : currentDim())); }
function renderViewSettings() {
  const el = document.getElementById('view-settings'); if (!el) return;
  const on = !!loadSettings().soundOn;
  el.innerHTML = `<div class="row col"><label class="row-l" for="ls-dim">背景の暗さ<small class="row-sub">文字が読みにくいときは、暗くします</small></label>`
    + `<input id="ls-dim" class="range" type="range" min="${DIM_MIN}" max="${DIM_MAX}" step="0.05" value="${currentDim()}" oninput="applyDim(Number(this.value))" onchange="setDimSetting(this.value)"></div>`
    + `<div class="row"><label class="row-l" for="ls-sound">正解・不正解の音</label><select id="ls-sound" class="sel" onchange="setSoundSetting(this.value)"><option value="0" ${on ? '' : 'selected'}>鳴らさない</option><option value="1" ${on ? 'selected' : ''}>鳴らす</option></select></div>`;
}
function setDimSetting(val) { const s = Object.assign({}, loadSettings()); s.dim = Number(val); saveSettings(s); }
function setSoundSetting(val) { const s = Object.assign({}, loadSettings()); s.soundOn = val === '1'; saveSettings(s); if (s.soundOn) playTone(true); }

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
  if (b) b.textContent = extra || (CK.Scenery.offlineCount() + ' 枚');
}
async function downloadScenery() {
  const btn = document.getElementById('scn-pack-btn');
  const n = parseInt(document.getElementById('scn-n').value, 10) || 40;
  if (!navigator.onLine) { toast('オフラインのため保存できません'); return; }
  btn.disabled = true;
  const r = await CK.Scenery.prefetchPack(n, p => refreshSceneryInfo(`保存中 ${p.saved} / ${p.want}`));
  btn.disabled = false;
  refreshSceneryInfo();
  toast(r.saved ? `${r.saved}枚の景色を保存しました` : '新しく保存できた景色はありませんでした');
}
async function clearScenery() { await CK.Scenery.clearOffline(); refreshSceneryInfo(); toast('保存した風景を消しました'); }
