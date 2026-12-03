/* CoroK — 読み上げ（js/ui/speech.js）
   端末の音声合成（Web Speech API）で、問題文・選択肢・答え・例文の発音を流す。通信なし・自動では鳴らさない。
   画面の「うっすらしたスピーカー」を押したときだけ読む（js/ui/session.js が .spk[data-say] を描き、ここが押下を受ける）。 */
(function (root) {
  'use strict';
  const CK = root.CK = root.CK || {};

  /** 読み上げ用に整える: 空欄の記号を外し、空白をそろえる */
  const clean = t => String(t == null ? '' : t).replace(/\{\{|\}\}/g, '').replace(/[＿_]{2,}/g, ' … ').replace(/\s+/g, ' ').trim();
  /** かな・漢字を含めば日本語、そうでなければ英語 */
  const langOf = t => (/[぀-ヿ㐀-鿿]/.test(String(t)) ? 'ja-JP' : 'en-US');
  /** 読み上げる価値がある（英字を含む）か。日本語だけの意味は、ボタンを出さない */
  const speakable = t => /[A-Za-z]{2,}/.test(clean(t));

  /** 声の選び方: 同じ言語で、品質が高そうなもの（Enhanced / Premium / Siri）を優先。端末内のものを次に */
  function pickVoice(voices, lang) {
    const base = lang.slice(0, 2).toLowerCase();
    const same = (voices || []).filter(v => String(v.lang || '').toLowerCase().replace('_', '-').startsWith(base));
    if (!same.length) return null;
    const score = v => (String(v.lang).replace('_', '-').toLowerCase() === lang.toLowerCase() ? 4 : 0)
      + (/enhanced|premium|siri|natural/i.test(v.name || '') ? 3 : 0) + (v.localService ? 1 : 0);
    return same.slice().sort((a, b) => score(b) - score(a))[0];
  }

  let voices = [];
  const ss = () => (root.speechSynthesis && root.SpeechSynthesisUtterance ? root.speechSynthesis : null);
  function loadVoices() { try { voices = ss() ? ss().getVoices() : []; } catch (e) { voices = []; } }
  function speak(text, lang) {
    const synth = ss(), t = clean(text);
    if (!synth || !t) return false;
    lang = lang || langOf(t);
    try {
      synth.cancel();
      const u = new root.SpeechSynthesisUtterance(t);
      u.lang = lang; u.rate = lang.startsWith('en') ? 0.9 : 1; u.pitch = 1;
      if (!voices.length) loadVoices();
      const v = pickVoice(voices, lang); if (v) u.voice = v;
      setTimeout(() => { try { synth.speak(u); } catch (e) { /* 読めなくても続ける */ } }, 30);   // cancel 直後の speak が落ちる端末への対策
      return true;
    } catch (e) { return false; }
  }
  function stop() { try { if (ss()) ss().cancel(); } catch (e) { /* 何もしない */ } }

  /** 画面のスピーカーボタン（.spk[data-say]）の押下。ほかの押下処理（選択肢の選択など）より先に受ける */
  function init() {
    if (!ss()) return;
    loadVoices();
    try { ss().addEventListener('voiceschanged', loadVoices); } catch (e) { /* 何もしない */ }
    document.addEventListener('click', e => {
      const b = e.target && e.target.closest ? e.target.closest('.spk[data-say]') : null;
      if (!b) return;
      e.stopPropagation(); e.preventDefault();
      speak(b.dataset.say);
      if (typeof delayAdvance === 'function') delayAdvance(3800);   // 自動で次へ進む前に、聞き終わる時間をとる
    }, true);
  }

  const api = { clean, langOf, speakable, pickVoice, speak, stop, init, supported: () => !!ss() };
  CK.Speech = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
