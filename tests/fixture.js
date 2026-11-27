// 実データ（VocaAir_save_data.json）なしでテストを動かすための、決まった形のサンプルデータ。
// VocaAir の実データの特徴を再現する: 3冊・1,929語・ID重複あり（v1.9.0 で見つかった 126 件）
function sample() {
  const decks = [1, 2, 3].map(i => ({ id: 1700000000000 + i, name: '単語帳' + i, createdAt: 1700000000000 + i }));
  const words = [];
  for (let i = 0; i < 1929; i++) {
    words.push({ id: 1700000100000 + i + 0.25, deckId: decks[i % 3].id, word: 'word' + i, trans: '意味' + i, memo: '',
      ef: 2.5, interval: 0, reps: 0, lapses: 0, nextDue: 0, state: 'new' });
  }
  // 126 語を直前の語と同じ ID にする（旧版の重複を再現）
  for (let k = 0; k < 126; k++) { const i = 10 + k * 15; words[i].id = words[i - 1].id; }
  return { decks, words, settings: { dim: 0.45 } };
}
module.exports = { sample };
if (require.main === module) {
  const out = process.argv[2];
  if (!out) { console.error('usage: node fixture.js <out.json>'); process.exit(2); }
  require('fs').writeFileSync(out, JSON.stringify(sample()));
}
