/* CoroK — 触り心地（v2.1.0）
   ・バネ（CK.Motion.spring）: 速度を引き継ぎ、途中でつかみ直せる（指を離した速さのまま動きだす）
   ・触覚（CK.Haptic）: iPhone は Safari 17.4+ の switch 入力の触覚、Android は振動。使えない環境では何もしない
   ・シート: 持ち手と見出しを、指に1:1で追従して引き下ろして閉じる。速さと距離の両方で判断し、上へは抵抗をかける
   Apple「Designing Fluid Interfaces」の考え方（応答・直接操作・中断可能・運動量の投影）に沿う */
(function (root) {
  'use strict';
  var CK = root.CK = root.CK || {};
  var reduced = function () { return root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches; };

  /* ---------- バネ ---------- */
  function spring(o) {
    var w = 2 * Math.PI / (o.response || 0.4), k = w * w, c = 2 * (o.damping == null ? 1 : o.damping) * w;
    var x = o.from, v = o.velocity || 0, last = 0, raf = 0, stopped = false;
    function step(t) {
      if (stopped) return;
      var dt = Math.min((t - last) / 1000, 1 / 30); last = t;
      var n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
      for (var i = 0; i < n; i++) { v += (-k * (x - o.to) - c * v) * h; x += v * h; }
      if (Math.abs(x - o.to) < 0.4 && Math.abs(v) < 12) { o.onUpdate(o.to); if (o.onDone) o.onDone(); return; }
      o.onUpdate(x); raf = root.requestAnimationFrame(step);
    }
    raf = root.requestAnimationFrame(function (t) { last = t; raf = root.requestAnimationFrame(step); });
    return { cancel: function () { stopped = true; root.cancelAnimationFrame(raf); return { x: x, v: v }; } };
  }
  /** 指を離した速さ(px/s)から、止まる位置までの距離（スクロールの減速と同じ式） */
  function project(v, d) { d = d || 0.998; return (v / 1000) * d / (1 - d); }
  /** 端での抵抗: 越えた分だけ、だんだん動かなくなる */
  function rubber(over, dim, c) { c = c || 0.55; return (over * dim * c) / (dim + c * Math.abs(over)); }
  CK.Motion = { spring: spring, project: project, rubber: rubber };

  /* ---------- 触覚 ---------- */
  var label = null;
  function mountHaptic() {
    if (label || !document.body) return;
    try {
      var i = document.createElement('input'); i.type = 'checkbox'; i.setAttribute('switch', ''); i.id = 'ck-haptic'; i.tabIndex = -1;
      label = document.createElement('label'); label.htmlFor = 'ck-haptic'; label.setAttribute('aria-hidden', 'true');
      label.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
      label.appendChild(i); document.body.appendChild(label);
    } catch (e) { label = null; }
  }
  function tick() {
    if (reduced()) return;
    if (!label) mountHaptic();
    if (label) { try { label.click(); return; } catch (e) { /* 続ける */ } }
    if (root.navigator && navigator.vibrate) { try { navigator.vibrate(8); } catch (e) { /* 何もしない */ } }
  }
  CK.Haptic = {
    tap: tick,
    ok: tick,
    ng: function () { tick(); setTimeout(tick, 90); }
  };
  // 操作の「確定」の瞬間にだけ鳴らす（全部に付けない）
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest && e.target.closest('.nav-item,.chip,.seg-item,.kind-item,.switch,.count-pill,.deck-row,.deck-tile');
    if (t) tick();
  }, true);
  // iOS Safari は、touchstart の受け手がないと :active が付かない（押した瞬間の反応が遅れる）
  document.addEventListener('touchstart', function () {}, { passive: true });

  /* ---------- シートを指で閉じる ---------- */
  function wireSheet(overlay) {
    var panel = overlay.querySelector('.panel-sheet'); if (!panel || overlay._dragWired) return;
    overlay._dragWired = true;
    var scrim = document.createElement('div'); scrim.className = 'scrim'; overlay.insertBefore(scrim, overlay.firstChild);
    var zones = [panel.querySelector('.grab'), panel.querySelector('.sheet-head')].filter(Boolean);
    var y = 0, anim = null, st = null;
    function height() { return panel.offsetHeight + 24; }
    function setY(v) {
      y = v; panel.style.transform = v ? 'translate3d(0,' + v + 'px,0)' : '';
      scrim.style.opacity = String(Math.max(0, Math.min(1, 1 - v / height())));
    }
    function reset() { panel.style.transition = ''; panel.style.transform = ''; scrim.style.opacity = ''; y = 0; }
    overlay._sheetReset = function () { if (anim) anim.cancel(); anim = null; reset(); };
    zones.forEach(function (z) {
      z.addEventListener('pointerdown', function (e) {
        if (e.button > 0 || (e.target.closest && e.target.closest('button,a,input,select,textarea'))) return;
        if (anim) { var s = anim.cancel(); anim = null; y = s.x; }   // 動いている最中でも、そこからつかめる
        panel.style.transition = 'none';
        st = { id: e.pointerId, y0: e.clientY, base: y, s: [{ t: e.timeStamp, y: y }] };
        try { z.setPointerCapture(e.pointerId); } catch (x) { /* 続ける */ }
      });
      z.addEventListener('pointermove', function (e) {
        if (!st || e.pointerId !== st.id) return;
        var v = st.base + (e.clientY - st.y0);
        setY(v < 0 ? -rubber(-v, 160) : v);
        st.s.push({ t: e.timeStamp, y: v }); if (st.s.length > 8) st.s.shift();
      });
      function end(e) {
        if (!st || e.pointerId !== st.id) return;
        var a = st.s[0], b = st.s[st.s.length - 1], dt = Math.max(1, b.t - a.t);
        var vel = e.type === 'pointercancel' ? 0 : (b.y - a.y) / dt * 1000;
        st = null;
        var H = height(), end = y + project(vel);
        var close = y > 0 && (end > H * 0.5 || vel > 900);
        if (close) {
          anim = spring({ from: y, to: H, velocity: vel, response: 0.34, damping: 1, onUpdate: setY, onDone: function () {
            anim = null; closeModal(overlay.id); setTimeout(function () { if (!overlay.classList.contains('open')) reset(); }, 320);
          } });
        } else {
          if (CK.Haptic && y > 40) CK.Haptic.tap();
          anim = spring({ from: y, to: 0, velocity: vel, response: 0.38, damping: reduced() ? 1 : 0.78, onUpdate: setY, onDone: function () { anim = null; reset(); } });
        }
      }
      z.addEventListener('pointerup', end); z.addEventListener('pointercancel', end);
    });
  }
  function init() { document.querySelectorAll('.overlay.sheet').forEach(wireSheet); mountHaptic(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  CK.Touch = { wireSheet: wireSheet };
})(typeof window !== 'undefined' ? window : globalThis);
