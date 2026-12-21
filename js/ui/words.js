/* CoroK — 項目の管理と、追加・編集のシート（js/ui/words.js） */

let wordsDeckId = null, editingWordId = null, editKind = 'word', wordsFilter = 'all', wordsShown = 100;
let wordsSel = null;        // 選択中の項目の id（Set）。null のときは通常の表示
let wordsListNow = [];      // いま絞り込みに合っている項目（「すべて選ぶ」の対象）
const WORDS_PAGE = 100;

function openWords(deckId) {
  wordsDeckId = deckId; wordsFilter = 'all'; wordsShown = WORDS_PAGE; wordsSel = null;
  document.getElementById('word-search').value = '';
  showScreen('words');
  const io = document.getElementById('words-io');
  try { if (io) io.open = (loadWords().filter(w => w.deckId === deckId).length === 0); } catch (e) { /* 開閉は見た目だけ */ }
}
function wordsReset() { wordsShown = WORDS_PAGE; renderWords(); }
function setWordsFilter(f) { wordsFilter = f; wordsShown = WORDS_PAGE; renderWords(); }
function moreWords() { wordsShown += WORDS_PAGE; renderWords(); }

/** 項目の学習の状態（保留中・未学習・復習待ち・次回◯日後）。filter 用の判定にも使う */
function itemStatus(w, now) {
  if (w.held) return { key: 'held', text: '保留中' };
  const dues = CK.SRS.keysOf(w).map(k => CK.SRS.dueOf(w, k, now)).filter(d => d != null);
  if (!dues.length) return { key: 'new', text: '未学習' };
  const min = Math.min(...dues);
  return min <= now ? { key: 'due', text: '復習待ち' } : { key: 'later', text: `次回 ${Math.ceil((min - now) / 86400000)}日後` };
}

function renderWords() {
  if (document.body.dataset.screen !== 'words') return;   // 出題中の編集などで、一覧の画面でないときは何もしない
  const deck = loadDecks().find(d => d.id === wordsDeckId);
  if (!deck) { showScreen('home'); return; }
  const now = Date.now();
  const all = loadWords().filter(w => w.deckId === wordsDeckId);
  const st = new Map(all.map(w => [w, itemStatus(w, now)]));
  const cnt = { all: all.length, word: 0, colloc: 0, term: 0, due: 0, held: 0 };
  all.forEach(w => { cnt[CK.SRS.kindOf(w)]++; const k = st.get(w).key; if (k === 'due') cnt.due++; if (k === 'held') cnt.held++; });
  const FILTERS = [['all', 'すべて'], ['word', '単語'], ['colloc', 'コロケーション'], ['term', '用語'], ['due', '復習待ち'], ['held', '保留中']];
  document.getElementById('word-filters').innerHTML = FILTERS.filter(([k]) => k === 'all' || cnt[k] > 0 || wordsFilter === k)
    .map(([k, label]) => `<button class="chip" aria-pressed="${wordsFilter === k}" onclick="setWordsFilter('${k}')">${label}${(k === 'due' || k === 'held') ? `<span class="n">${cnt[k]}</span>` : ''}</button>`).join('');

  const q = normalizeKey(document.getElementById('word-search').value);
  const hay = w => (w.kind === 'colloc' ? [w.phrase, w.trans, w.example, w.head, w.memo] : w.kind === 'term' ? [w.term, w.trans, w.memo] : [w.word, w.trans, w.memo]).filter(Boolean).join(' ');
  const pass = w => wordsFilter === 'all' || CK.SRS.kindOf(w) === wordsFilter || st.get(w).key === wordsFilter;
  const list = all.filter(w => pass(w) && (!q || normalizeKey(hay(w)).includes(q)));
  wordsListNow = list;
  if (wordsSel) { const ids = new Set(all.map(w => String(w.id))); [...wordsSel].forEach(i => { if (!ids.has(i)) wordsSel.delete(i); }); }   // 消えた項目は選択から外す
  document.getElementById('words-title').textContent = deck.name;
  document.getElementById('words-count').textContent = (q || wordsFilter !== 'all') ? `${list.length} / ${all.length} 項目` : `${all.length} 項目`;

  const rows = list.slice(0, wordsShown).map(w => {
    const isC = w.kind === 'colloc', isT = w.kind === 'term';
    const title = isC ? CK.Colloc.parse(w.phrase).parts.map(p => p.blank ? `<mark class="wr-blank">${esc(p.text)}</mark>` : esc(p.text)).join('') : isT ? esc(CK.Term.parse(w.term).main) : esc(w.word);
    const bad = isC && !CK.Colloc.isValid(w) ? '<span class="wr-flag">空欄なし</span>' : isT && !CK.Term.isValid(w) ? '<span class="wr-flag">用語か説明なし</span>' : '';
    const s = st.get(w);
    // 行に出す状態は「いま手を付けるべきもの」だけ（復習待ち・保留中）。「未学習」「次回◯日後」は、編集の画面を開けば足りる
    const state = s.key === 'due' ? '<span class="wr-state due">復習待ち</span>' : s.key === 'held' ? '<span class="wr-state held">保留中</span>' : '';
    const id = esc(w.id);
    const picked = wordsSel && wordsSel.has(String(w.id));
    return `<div class="word-row${w.held ? ' held' : ''}${picked ? ' picked' : ''}" role="${wordsSel ? 'checkbox' : 'button'}"${wordsSel ? ` aria-checked="${!!picked}"` : ''} tabindex="0" data-id="${id}"${wordsSel ? '' : ` data-hold="lookup" data-item="${id}"`} onclick="rowTap(this.dataset.id)" onkeydown="if(event.target===this&&(event.key==='Enter'||event.key===' ')){event.preventDefault();rowTap(this.dataset.id)}">`
      + (wordsSel ? `<span class="wr-check${picked ? ' on' : ''}" aria-hidden="true">${picked ? ICON.check(14, 3) : ''}</span>` : '')
      + `<div class="wr-main"><div class="wr-word ${isC || isLatin(isT ? CK.Term.parse(w.term).main : w.word) ? 'lat' : 'ja'}">${title}${bad}</div><div class="wr-trans">${markBrackets(w.trans)}</div></div>${state}`
      + (w.held && !wordsSel ? `<button class="btn ghost sm" data-id="${id}" onclick="event.stopPropagation();releaseHeld(this.dataset.id)">戻す</button>` : '') + `</div>`;
  }).join('');
  const more = list.length > wordsShown ? `<button class="btn jr-more" onclick="moreWords()">さらに表示（残り ${list.length - wordsShown} 件）</button>` : '';
  renderSelBar();
  document.getElementById('word-list').innerHTML = list.length ? rows + more
    : `<div class="empty">${ICON.note(40, 1.5)}<p>${all.length ? '見つかりませんでした' : 'まだ項目がありません'}</p>${all.length ? '' : '<small>右上の「CSVから追加」か、「追加」で増やせます。</small>'}</div>`;
}
/* ---- 選んで、まとめて削除 ---- */
function rowTap(id) { if (wordsSel) toggleSel(id); else openWordModal(id); }
function setSelectMode(on) { wordsSel = on ? new Set() : null; renderWords(); }
function toggleSel(id) {
  const k = String(id);
  if (wordsSel.has(k)) wordsSel.delete(k); else wordsSel.add(k);
  renderWords();
}
/** 絞り込みに合っている項目を、表示していない分も含めて全部選ぶ。全部選んであれば、全部外す */
function selectAllWords() {
  const ids = wordsListNow.map(w => String(w.id));
  if (ids.length && ids.every(i => wordsSel.has(i))) ids.forEach(i => wordsSel.delete(i)); else ids.forEach(i => wordsSel.add(i));
  renderWords();
}
function renderSelBar() {
  const bar = document.getElementById('sel-bar'), btn = document.getElementById('sel-toggle');
  if (btn) btn.textContent = wordsSel ? '完了' : '選ぶ';
  if (!bar) return;
  bar.hidden = !wordsSel;
  document.body.classList.toggle('selecting', !!wordsSel);
  if (!wordsSel) return;
  const n = wordsSel.size, allOn = wordsListNow.length > 0 && wordsListNow.every(w => wordsSel.has(String(w.id)));
  document.getElementById('sel-all').textContent = allOn ? 'すべて外す' : `すべて選ぶ（${wordsListNow.length}）`;
  const del = document.getElementById('sel-del');
  del.textContent = n ? `${n}件を削除` : '削除する項目を選んでください'; del.disabled = !n;
}
function deleteSelected() {
  if (!wordsSel || !wordsSel.size) return;
  const ids = new Set(wordsSel), n = ids.size;
  confirm(`${n}件の項目を削除しますか？`, 'この操作は取り消せません', () => {
    saveWords(loadWords().filter(x => !(x.deckId === wordsDeckId && ids.has(String(x.id)))));
    wordsSel = new Set();
    renderWords();
    toast(`${n}件を削除しました`);
  });
}
function releaseHeld(id) {
  const words = loadWords();
  const w = words.find(x => String(x.id) === String(id));
  if (!w) return;
  CK.Budget.release(w); w.updatedAt = Date.now();
  saveWords(words);
  toast('出題に戻しました');
  if (document.getElementById('screen-words').classList.contains('active')) renderWords();
  if (document.getElementById('screen-settings').classList.contains('active')) renderHeldList();
}

/* ---- 追加・編集（単語／コロケーション） ---- */
function setEditKind(kind) {
  editKind = kind === 'colloc' ? 'colloc' : kind === 'term' ? 'term' : 'word';
  document.querySelectorAll('#edit-kind .seg-item').forEach(b => { const on = b.dataset.kind === editKind; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  document.getElementById('fg-word').style.display = editKind === 'word' ? '' : 'none';
  document.getElementById('fg-term').style.display = editKind === 'term' ? '' : 'none';
  document.getElementById('trans-label').textContent = editKind === 'term' ? '説明' : '意味';
  document.getElementById('fg-colloc').style.display = editKind === 'colloc' ? '' : 'none';
  document.getElementById('fg-colloc-opt').style.display = editKind === 'colloc' ? '' : 'none';
  document.getElementById('opt-more-label').textContent = editKind === 'colloc' ? '例文・見出し語・メモ' : 'メモ';
  renderEditPreview();
}
function openWordModal(id) {
  const w = id != null ? loadWords().find(x => String(x.id) === String(id)) : null;
  editingWordId = w ? w.id : null;
  document.getElementById('word-modal-title').textContent = w ? '項目を編集' : '項目を追加';
  document.getElementById('word-in').value = w && CK.SRS.kindOf(w) === 'word' ? w.word : '';
  document.getElementById('term-in').value = w && w.kind === 'term' ? w.term : '';
  document.getElementById('phrase-in').value = w && w.kind === 'colloc' ? w.phrase : '';
  document.getElementById('example-in').value = w && w.kind === 'colloc' ? (w.example || '') : '';
  document.getElementById('head-in').value = w && w.kind === 'colloc' ? (w.head || '') : '';
  document.getElementById('trans-in').value = w ? w.trans : '';
  document.getElementById('memo-in').value = w ? (w.memo || '') : '';
  // 編集では種類を変えない（学習の記録が種類ごとに分かれているため）
  document.getElementById('edit-kind').style.display = w ? 'none' : '';
  document.getElementById('save-more-btn').style.display = w ? 'none' : '';
  document.getElementById('word-delete-btn').style.display = w && document.body.dataset.screen !== 'quiz' ? '' : 'none';   // 出題中は削除させない（問題が消えるため）
  setEditKind(w ? w.kind : (editKind || 'word'));
  document.getElementById('opt-more').open = !!(w && (w.memo || w.example || w.head));   // 入っているものがあれば、開いて見せる
  openModal('modal-word');
  setTimeout(() => document.getElementById(editFocusId()).focus({ preventScroll: true }), 80);
}
const editFocusId = () => (editKind === 'colloc' ? 'phrase-in' : editKind === 'term' ? 'term-in' : 'word-in');
/** 選んだ範囲を {{ }} で囲む（範囲が無ければ {{ }} を入れる） */
function wrapBlank() {
  const el = document.getElementById('phrase-in');
  const a = el.selectionStart, b = el.selectionEnd, v = el.value;
  el.value = v.slice(0, a) + '{{' + v.slice(a, b) + '}}' + v.slice(b);
  el.focus(); el.setSelectionRange(a + 2, a + 2 + (b - a));
  renderEditPreview();
}
function renderEditPreview() {
  const box = document.getElementById('edit-preview');
  if (!box) return;
  if (editKind !== 'colloc') { box.innerHTML = ''; return; }
  const phrase = document.getElementById('phrase-in').value;
  const p = CK.Colloc.parse(phrase);
  if (!phrase.trim()) { box.innerHTML = ''; return; }
  if (!p.ok) { box.innerHTML = '<p class="form-hint warn">隠す部分がありません。隠したい語句を選んで「隠す」を押すか、{{ }} で囲んでください。</p>'; return; }
  const item = { id: 0, deckId: 0, kind: 'colloc', phrase, trans: document.getElementById('trans-in').value.trim() || '（意味）', example: document.getElementById('example-in').value.trim(), head: document.getElementById('head-in').value.trim() };
  const row = k => {
    const q = CK.Colloc.build(item, k, { pool: [], format: 'input' });
    const v = k === 'pick' ? `<span class="ja">${esc(q.trans)}</span> → ${esc(q.full)}`
      : q.segs.map(s => s.blank ? '<span class="blank-slot">＿＿＿</span>' : esc(s.text)).join('') + (k === 'cloze' && !q.cloze ? ' <small class="ja">（例文に完成形が無いので、フレーズで出します）</small>' : '');
    return `<div class="pv-row"><span class="pv-k">${CK.Colloc.KEY_LABEL[k]}</span><span class="pv-v">${v}</span></div>`;
  };
  box.innerHTML = `<div class="pv"><div class="pv-title">出題のプレビュー</div>${['recall', 'cloze', 'pick'].map(row).join('')}</div>`;
}
function saveWord(keepOpen) {
  const trans = document.getElementById('trans-in').value.trim();
  const memo = document.getElementById('memo-in').value.trim();
  const words = loadWords();
  const old = editingWordId != null ? words.find(x => String(x.id) === String(editingWordId)) : null;
  let title = '';
  if (editKind === 'colloc') {
    let phrase = document.getElementById('phrase-in').value.trim();
    const example = document.getElementById('example-in').value.trim();
    const head = document.getElementById('head-in').value.trim();
    if (!phrase || !trans) { toast('フレーズと意味は必須です'); return; }
    if (!CK.Colloc.parse(phrase).ok) { toast('隠す部分を [ ] で囲んでください'); return; }
    title = CK.Colloc.parse(phrase).full;
    phrase = CK.Colloc.normalizePhrase(phrase);
    if (old) { Object.assign(old, { phrase, trans, memo, updatedAt: Date.now() }); if (example) old.example = example; else delete old.example; if (head) old.head = head; else delete old.head; }
    else words.push(makeItem(wordsDeckId, 'colloc', { phrase, trans, memo, example, head }));
  } else if (editKind === 'term') {
    const term = document.getElementById('term-in').value.trim();
    if (!term || !trans) { toast('用語と説明は必須です'); return; }
    title = CK.Term.parse(term).main;
    if (old) Object.assign(old, { term, trans, memo, updatedAt: Date.now() });
    else words.push(makeItem(wordsDeckId, 'term', { term, trans, memo }));
  } else {
    const word = document.getElementById('word-in').value.trim();
    if (!word || !trans) { toast('単語と意味は必須です'); return; }
    title = word;
    if (old) Object.assign(old, { word, trans, memo, updatedAt: Date.now() });
    else words.push(makeItem(wordsDeckId, 'word', { word, trans, memo }));
  }
  saveWords(words);
  if (keepOpen && !old) {      // 続けて入力する: 種類は残し、入力欄だけ空にする
    ['word-in', 'term-in', 'phrase-in', 'example-in', 'head-in', 'trans-in', 'memo-in'].forEach(i => { document.getElementById(i).value = ''; });
    renderEditPreview(); renderWords();
    toast(`「${title}」を追加しました`);
    document.getElementById(editFocusId()).focus({ preventScroll: true });
    return;
  }
  closeModal('modal-word');
  toast(old ? '更新しました' : '追加しました');
  renderWords();
}
/** 編集のシートの「削除」。行ごとの削除ボタンはやめた（隣の編集ボタンと押し間違えやすいため） */
function deleteEditingWord() {
  const id = editingWordId; closeModal('modal-word'); if (id != null) deleteWord(id);
}
function deleteWord(id) {
  const w = loadWords().find(x => String(x.id) === String(id));
  if (!w) return;
  confirm(`「${itemTitle(w)}」を削除しますか？`, 'この操作は取り消せません', () => {
    saveWords(loadWords().filter(x => String(x.id) !== String(id)));
    renderWords();
  });
}
