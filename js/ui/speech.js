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

  /** 英語の読みを整える（v2.0.0）。省略記号・記号・補足を、人が読むとおりに直す。TTS は書かれたとおりに読むので、整えないと誤読する:
      sb → 「エスビー」、sth → 「エスティーエイチ」、A/B → 「A スラッシュ B」、〜 や … → 記号を読む、[ ] や { } → 記号を読む */
  function readable(t) {
    let x = clean(t);
    x = x.replace(/[\[\]{}]/g, '');
    x = x.replace(/[（(]([^）)]*)[）)]/g, (m, inner) => (/[\u3040-\u30ff\u3400-\u9fff]/.test(inner) ? ' ' : ' ' + inner + ' '));   // 日本語の補足は読まない。英語の（of）などは読む
    x = x.replace(/\bsb['’]s\b/gi, "somebody's").replace(/\bsth['’]s\b/gi, "something's");
    x = x.replace(/\bsb\b/gi, 'somebody').replace(/\bsth\b/gi, 'something').replace(/\bsomebody\/something\b/gi, 'somebody or something');
    x = x.replace(/\bone['’]s\b/gi, "one's").replace(/\boneself\b/gi, 'oneself');
    x = x.replace(/\be\.g\./gi, 'for example').replace(/\bi\.e\./gi, 'that is');
    x = x.replace(/\b(\w+)\s*\/\s*(\w+)\b/g, '$1, or $2');          // A/B → A, or B
    x = x.replace(/[~〜～]/g, ' … ').replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
    x = x.replace(/\s*[=＝→⇒]\s*/g, ', ');
    return x.replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
  }
  /** 英語の連続（読む部分）だけを取り出す。日本語の説明は、英語の声で読むと崩れるので読まない。英語が無ければ全体を日本語で */
  function runs(text) {
    const t = readable(text);
    const isJa = ch => /[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f々ー]/.test(ch);
    const out = []; let cur = '', ja = null;
    for (const ch of t) {
      const j = isJa(ch);
      const neutral = /[\s\d.,;:!?'"()\-–—…・、。「」『』]/.test(ch) && !j;
      if (neutral || j === ja || ja === null) { cur += ch; if (!neutral && ja === null) ja = j; continue; }
      if (cur.trim()) out.push({ text: cur.trim(), ja });
      cur = ch; ja = j;
    }
    if (cur.trim()) out.push({ text: cur.trim(), ja: ja === null ? false : ja });
    const en = out.filter(r => !r.ja && /[A-Za-z]/.test(r.text));
    if (en.length) return en.map(r => ({ text: r.text.replace(/^[^A-Za-z0-9'"]+|[\s,;:]+$/g, ''), lang: 'en-US' })).filter(r => r.text);
    return t ? [{ text: t, lang: 'ja-JP' }] : [];
  }

  /** 声の選び方: 同じ言語の声から、品質の高いもの（Premium / Enhanced / Siri）を優先する。ロボットのような声や効果音の声（Albert・Zarvox など）は選ばない。
      英語は en-US を最優先（iPhone の Samantha など）。同点のときは名前順で、毎回同じ声になるようにする */
  const NOVELTY = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|kathy|ralph|princess|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/i;
  function pickVoice(voices, lang) {
    const base = lang.slice(0, 2).toLowerCase();
    const same = (voices || []).filter(v => String(v.lang || '').toLowerCase().replace('_', '-').startsWith(base));
    if (!same.length) return null;
    const score = v => (String(v.lang).replace('_', '-').toLowerCase() === lang.toLowerCase() ? 4 : 0)
      + (/premium/i.test(v.name || '') ? 5 : /enhanced|siri/i.test(v.name || '') ? 3 : /natural/i.test(v.name || '') ? 3 : 0)
      + (v.localService ? 1 : 0) - (NOVELTY.test(String(v.name || '').trim()) ? 20 : 0) - (/compact/i.test(v.name || '') ? 1 : 0);
    return same.slice().sort((a, b) => (score(b) - score(a)) || String(a.name).localeCompare(String(b.name)))[0];
  }

  let voices = [];
  const ss = () => (root.speechSynthesis && root.SpeechSynthesisUtterance ? root.speechSynthesis : null);
  function loadVoices() { try { voices = ss() ? ss().getVoices() : []; } catch (e) { voices = []; } }
  /** 読み上げる。日本語の説明が混ざる文は、英語の部分だけを en-US の声で、続けて読む。1語は、はっきり聞こえるよう少しゆっくり */
  function speak(text, lang) {
    const synth = ss();
    const parts = lang ? [{ text: readable(text), lang }] : runs(text);
    if (!synth || !parts.length || !parts.some(p => p.text)) return false;
    try {
      synth.cancel();
      if (!voices.length) loadVoices();
      const list = parts.map(p => {
        const u = new root.SpeechSynthesisUtterance(p.text);
        u.lang = p.lang; u.pitch = 1;
        u.rate = p.lang.startsWith('en') ? (/\s/.test(p.text) ? 0.9 : 0.8) : 1;
        const v = pickVoice(voices, p.lang); if (v) u.voice = v;
        return u;
      });
      setTimeout(() => { try { list.forEach(u => synth.speak(u)); } catch (e) { /* 読めなくても続ける */ } }, 30);   // cancel 直後の speak が落ちる端末への対策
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

  const api = { clean, readable, runs, langOf, speakable, pickVoice, speak, stop, init, supported: () => !!ss() };
  CK.Speech = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
