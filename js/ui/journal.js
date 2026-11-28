/* CoroK — 旅の手帳（js/ui/journal.js）
   行った場所に押した朱印を、新しい順に並べる。写真は、端末に保存済みのものだけを薄く敷く（通信しない）。 */

let journalShown = 30;
let _jrBlobs = [];
const currentStreak = () => {
  const st = loadStreak(), key = CK.Budget.dayKey(Date.now());
  return st.count && (st.last === key || st.last === CK.Daily.prevDay(key)) ? st.count : 0;
};

function renderJournal(more) {
  const list = document.getElementById('journal-list'); if (!list) return;
  if (!more) journalShown = 30;
  const all = (LS.get(LS_JOURNAL) || []).slice().reverse();
  const t = loadToday(), streak = currentStreak();
  const places = new Set(all.map(e => e.idx)).size;
  const multiDeck = new Set(all.map(e => e.deck || '')).size > 1;   // 単語帳が1つなら、毎回書いても情報にならない
  document.getElementById('journal-tiles').innerHTML =
    `<span>今日<b>${t.studied}</b>問</span><span>連続<b>${streak}</b>日</span><span>訪れた場所<b>${places}</b>か所</span>`;
  _jrBlobs.forEach(u => { try { URL.revokeObjectURL(u); } catch (e) { /* 解放できなくても続ける */ } }); _jrBlobs = [];
  if (!all.length) {
    list.innerHTML = `<div class="empty-card">${ICON.journal(44, 1.5)}<h2>まだ旅の記録がありません</h2><p>学習を終えて目的地に着くと、行った場所の朱印がここに並びます。</p><button class="btn primary" onclick="showScreen('home')">ホームへ</button></div>`;
    return;
  }
  const shown = all.slice(0, journalShown);
  let month = '', html = '';
  shown.forEach((e, i) => {
    const d = new Date(e.t), m = d.getFullYear() + '年' + (d.getMonth() + 1) + '月';
    if (m !== month) { month = m; html += `<h2 class="jr-month">${m}</h2>`; }
    html += `<article class="jr-entry${i % 2 ? ' alt' : ''}"><div class="jr-frame"><div class="jr-photo" data-idx="${Number(e.idx)}" style="background-image:${CK.Scenery.gradientFor(e.city || '')}"></div></div>`
      + `<div class="jr-main"><div class="jr-city">${cityHtml(e.city)}</div>`
      + `<div class="jr-meta">${fmtMD(e.t)}　${e.n}問中 ${e.ok}問正解${multiDeck && e.deck ? `<br>${esc(e.deck)}` : ''}</div></div>`
      + sealHtml(e.city || '', { size: 72 }) + `</article>`;
  });
  if (all.length > shown.length) html += `<button class="btn jr-more" onclick="renderJournal(true)">さらに表示（残り ${all.length - shown.length} 件）</button>`;
  list.innerHTML = html;
  list.querySelectorAll('.jr-photo').forEach(el => {
    CK.Scenery.thumb(Number(el.dataset.idx)).then(u => { if (u) { _jrBlobs.push(u); el.style.backgroundImage = `url("${u}")`; } }).catch(() => { /* 写真が無くても、朱印と文字で足りる */ });
  });
}
