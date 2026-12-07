/* CoroK — 長押しで開くリンク（js/ui/links.js）
   ・地名を長押し → Google マップ / Apple マップ
   ・学習中の単語（問題の札・単語一覧の行）を長押し → 辞書・検索などの Web ページ
   長押しできる要素には data-hold を付ける（data-hold="place" data-idx="地点の番号" ／ data-hold="lookup" data-item="項目のID"）。
   リンクは下から出るシート（#sheet-links）に並べ、押すと別のタブ（iPhone では Safari）で開く。アプリ自体は通信しない。 */
(function (root) {
  'use strict';
  const CK = root.CK = root.CK || {};

  const HOLD_MS = 520, MOVE_PX = 10;
  const enc = encodeURIComponent;

  /* ---------- リンクの組み立て（画面に依存しない。tests/test_links.js が検査する） ---------- */

  /** 地図で開く。座標は、その場所の景色の中心 */
  function mapLinks(p) {
    if (!p || !isFinite(p.lat) || !isFinite(p.lon)) return [];
    const ll = p.lat.toFixed(5) + ',' + p.lon.toFixed(5);
    return [
      { label: 'Google マップで開く', href: 'https://www.google.com/maps/search/?api=1&query=' + ll },
      { label: 'Apple マップで開く', href: 'https://maps.apple.com/?ll=' + ll + '&q=' + enc(p.city || '') },
    ];
  }

  /** 検索に使う文字に整える: 空欄の記号・括弧の補足・余分な空白を除く */
  function searchText(t) {
    return String(t == null ? '' : t)
      .replace(/\{\{|\}\}/g, '').replace(/[\[\]［］]/g, '')
      .replace(/[（(][^）)]*[）)]/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  const isEnglish = t => /[A-Za-z]/.test(t) && !/[\u3040-\u30ff\u3400-\u9fff]/.test(t);

  /** 項目 → 調べる文字と、種類ごとのリンク。英語は辞書・用例・発音、日本語（用語・古語）は百科事典・国語辞典 */
  function lookupTextOf(it) {
    if (!it) return '';
    if (it.kind === 'colloc') return searchText(CK.Colloc && CK.Colloc.parse ? (CK.Colloc.parse(it.phrase).full || it.phrase) : it.phrase);
    if (it.kind === 'term') return searchText(CK.Term && CK.Term.parse ? CK.Term.parse(it.term).main : it.term);
    return searchText(it.word);
  }
  function lookupLinks(text) {
    const t = searchText(text);
    if (!t) return [];
    if (isEnglish(t)) {
      const plus = t.split(' ').map(enc).join('+');
      const out = [
        { label: 'Weblio 英和・和英', sub: '意味・使い方', href: 'https://ejje.weblio.jp/content/' + plus },
        { label: 'Weblio 例文', sub: '実際の用例', href: 'https://ejje.weblio.jp/sentence/content/' + plus },
        { label: 'Cambridge Dictionary', sub: '英英・発音記号', href: 'https://dictionary.cambridge.org/ja/search/direct/?datasetsearch=english&q=' + enc(t) },
        { label: 'Google で用例を探す', sub: '“' + t + '”', href: 'https://www.google.com/search?q=' + enc('"' + t + '"') },
      ];
      if (!/\s/.test(t)) out.push({ label: 'Forvo（母語話者の発音）', sub: '', href: 'https://forvo.com/search/' + enc(t) + '/' });
      return out;
    }
    return [
      { label: 'Wikipedia', sub: '百科事典', href: 'https://ja.wikipedia.org/w/index.php?search=' + enc(t) },
      { label: 'Weblio 国語辞典', sub: '', href: 'https://www.weblio.jp/content/' + enc(t) },
      { label: 'Weblio 古語辞典', sub: '古文の単語', href: 'https://kobun.weblio.jp/content/' + enc(t) },
      { label: 'Google で調べる', sub: '', href: 'https://www.google.com/search?q=' + enc(t) },
    ];
  }

  /* ---------- 下から出るシート ---------- */
  function openLinks(title, sub, links) {
    const t = document.getElementById('links-title'), s = document.getElementById('links-sub'), l = document.getElementById('links-list');
    if (!t || !l) return;
    t.textContent = title || '';
    s.textContent = sub || ''; s.style.display = sub ? '' : 'none';
    l.innerHTML = links.filter(x => /^https:\/\//.test(x.href)).map(x =>
      `<a class="link-row" href="${esc(x.href)}" target="_blank" rel="noopener noreferrer" onclick="setTimeout(()=>closeModal('sheet-links'),50)"><span class="lr-main">${esc(x.label)}${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</span><span class="lr-go" aria-hidden="true">${ICON.chev(16)}</span></a>`).join('');
    openModal('sheet-links');
  }
  function openPlaceLinks(idx) {
    const p = CK.Scenery.place(Number(idx));
    openLinks(p.city, p.country || '', mapLinks(p));
  }
  function openItemLinks(id) {
    const it = loadWords().find(x => String(x.id) === String(id));
    const text = lookupTextOf(it);
    if (!text) return;
    openLinks(text, it && it.trans ? String(it.trans).replace(/[\[\]]/g, '') : '', lookupLinks(text));
  }

  /* ---------- 長押しの検出 ---------- */
  let timer = null, startX = 0, startY = 0, held = false, heldAt = 0;
  function clear() { if (timer) { clearTimeout(timer); timer = null; } }
  function fire(el) {
    held = true; heldAt = Date.now(); timer = null;
    try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) { /* 振動できなくても続ける */ }
    const kind = el.dataset.hold;
    if (kind === 'place' && el.dataset.idx != null) openPlaceLinks(el.dataset.idx);
    else if (kind === 'lookup' && el.dataset.item != null) openItemLinks(el.dataset.item);
  }
  function init() {
    document.addEventListener('pointerdown', e => {
      const el = e.target && e.target.closest ? e.target.closest('[data-hold]') : null;
      held = false; clear();
      if (!el || (e.pointerType === 'mouse' && e.button !== 0)) return;
      startX = e.clientX; startY = e.clientY;
      timer = setTimeout(() => fire(el), HOLD_MS);
    }, true);
    document.addEventListener('pointermove', e => { if (timer && (Math.abs(e.clientX - startX) > MOVE_PX || Math.abs(e.clientY - startY) > MOVE_PX)) clear(); }, true);
    ['pointerup', 'pointercancel', 'pointerleave', 'scroll'].forEach(n => document.addEventListener(n, clear, true));
    // 長押しのあとに続けて来るタップ（クリック）は、選択や編集として扱わない
    document.addEventListener('click', e => {
      if (held && Date.now() - heldAt < 700 && e.target.closest && e.target.closest('[data-hold]')) { e.stopPropagation(); e.preventDefault(); held = false; }
    }, true);
    // iPhone の長押しメニュー（文字の選択・拡大）が出ないようにする
    document.addEventListener('contextmenu', e => { if (e.target && e.target.closest && e.target.closest('[data-hold]')) e.preventDefault(); });
  }

  const api = { mapLinks, lookupLinks, lookupTextOf, searchText, isEnglish, openLinks, openPlaceLinks, openItemLinks, init, HOLD_MS };
  CK.Links = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
