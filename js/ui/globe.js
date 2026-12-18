/* CoroK — 訪れた場所の地球儀（js/ui/globe.js）
   旅の手帳の上に、3D の地球儀を置く。到着した場所にピンが立つ。指でまわせて、ピンを押すとその場所の地図リンクが開く。
   描画は vendor/globe-lib.js（d3-geo の正射図法 + Natural Earth の陸地 1:110m。通信なし・オフラインで動く）に、canvas で描く。
   訪れた場所の記録は CK.Scenery の cr_visited（旅の手帳の 300 件の上限とは別に、ずっと残す）。 */
(function (root) {
  'use strict';
  const CK = root.CK = root.CK || {};

  /** 訪れた場所の一覧 → ピン。同じ基準地点（街）の区画は、地球儀では同じ点になるので1つにまとめる（最新の到着を代表にする） */
  function groupPins(list) {
    const by = new Map();
    (list || []).forEach(v => {
      const p = v.place; if (!p) return;
      const g = by.get(p.anchor) || { anchor: p.anchor, city: p.city, code: p.code, country: p.country, lat: 0, lon: 0, n: 0, t: 0, idx: p.idx };
      g.n++;
      if ((v.t || 0) >= g.t) { g.t = v.t || 0; g.idx = p.idx; }
      by.set(p.anchor, g);
    });
    // 位置は基準地点（区画のずれは数 km〜25km で、地球儀では見えない）
    return [...by.values()].map(g => { const p = CK.Scenery.place(g.anchor * CK.Scenery.CELLS_PER); g.lat = p.lat; g.lon = p.lon; return g; });
  }
  /** ピンの数え方: 場所（区画）の数・街の数・国の数 */
  function summarize(list) {
    const pins = groupPins(list);
    return { places: (list || []).length, towns: pins.length, countries: new Set(pins.map(p => p.code)).size };
  }
  /** 旅の手帳の記録を、地球儀の記録に足す（この版より前の到着も、手帳にある分は拾う。何度呼んでも増えない） */
  function seedFromJournal(journal) {
    (Array.isArray(journal) ? journal : []).forEach(e => { if (e && typeof e.idx === 'number') CK.Scenery.addVisited(e.idx, e.t); });
  }

  /* ---------- 描画 ---------- */
  const st = { canvas: null, ctx: null, proj: null, path: null, pins: [], rot: [0, -15], size: 300, dpr: 1, raf: 0, dragging: false, lastInput: 0, selected: -1, moved: 0, hit: [] };
  const cssVar = (n, d) => { try { return getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d; } catch (e) { return d; } };

  function fit() {
    const c = st.canvas, card = c.parentElement;
    const w = Math.max(220, Math.min(340, (card.clientWidth || 300) - 24));
    st.size = w; st.dpr = Math.min(3, root.devicePixelRatio || 1);
    c.style.width = w + 'px'; c.style.height = w + 'px';
    c.width = Math.round(w * st.dpr); c.height = Math.round(w * st.dpr);
    st.ctx = c.getContext('2d');
    st.ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    const R = w / 2 - 6;
    st.proj = root.CKGeo.geoOrthographic().scale(R).translate([w / 2, w / 2]).clipAngle(90).precision(0.4);
    st.path = root.CKGeo.geoPath(st.proj, st.ctx);
  }

  function draw() {
    const G = root.CKGeo, ctx = st.ctx, w = st.size, R = w / 2 - 6, proj = st.proj;
    if (!ctx || !proj) return;
    const accent = cssVar('--accent-text', '#6cb8ff'), shu = cssVar('--shu', '#ff6961');
    proj.rotate([-st.rot[0], -st.rot[1]]);
    ctx.clearRect(0, 0, w, w);
    // 海（球の陰影）
    const g = ctx.createRadialGradient(w * 0.38, w * 0.34, R * 0.1, w / 2, w / 2, R);
    g.addColorStop(0, '#24456f'); g.addColorStop(1, '#0b1a30');
    ctx.beginPath(); ctx.arc(w / 2, w / 2, R, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
    // 経緯線
    ctx.beginPath(); st.path(G.geoGraticule10()); ctx.strokeStyle = 'rgba(255,255,255,.07)'; ctx.lineWidth = 0.6; ctx.stroke();
    // 陸
    ctx.beginPath(); st.path(G.land); ctx.fillStyle = '#5b7ea3'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 0.5; ctx.stroke();
    // ふち
    ctx.beginPath(); ctx.arc(w / 2, w / 2, R, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 1; ctx.stroke();
    // ピン（見えている側だけ）。いちばん新しい到着は砂色で大きく、光の輪をつける
    const center = [st.rot[0], st.rot[1]];
    const newest = st.pins.reduce((m, p) => (p.t > m ? p.t : m), 0);
    st.hit = [];
    st.pins.forEach((p, i) => {
      if (G.geoDistance([p.lon, p.lat], center) >= Math.PI / 2 - 0.02) return;
      const xy = proj([p.lon, p.lat]); if (!xy) return;
      const latest = p.t === newest && newest > 0, r = latest ? 5.5 : 4;
      if (latest) { ctx.beginPath(); ctx.arc(xy[0], xy[1], r + 5, 0, Math.PI * 2); ctx.fillStyle = 'rgba(108,184,255,.34)'; ctx.fill(); }
      ctx.beginPath(); ctx.arc(xy[0], xy[1], r, 0, Math.PI * 2); ctx.fillStyle = latest ? accent : shu; ctx.fill();
      ctx.lineWidth = 1.6; ctx.strokeStyle = '#fff'; ctx.stroke();
      if (i === st.selected) { ctx.beginPath(); ctx.arc(xy[0], xy[1], r + 4, 0, Math.PI * 2); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2; ctx.stroke(); }
      st.hit.push({ i, x: xy[0], y: xy[1] });
    });
  }

  function loop(t) {
    st.raf = 0;
    const c = st.canvas;
    if (!c || !document.contains(c) || document.body.dataset.screen !== 'journal' || document.hidden) return;   // 手帳を見ていないあいだは止める
    const idle = !st.dragging && Date.now() - st.lastInput > 2500;
    if (idle && !(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
      const dt = st.prev ? Math.min(64, t - st.prev) : 16;
      st.rot[0] = (st.rot[0] + dt * 0.006) % 360;   // 約 6度/秒
    }
    st.prev = t;
    draw();
    st.raf = root.requestAnimationFrame(loop);
  }
  function start() { if (!st.raf) { st.prev = 0; st.raf = root.requestAnimationFrame(loop); } }
  function stop() { if (st.raf) { root.cancelAnimationFrame(st.raf); st.raf = 0; } }

  function bind(c) {
    if (c._bound) return; c._bound = true;
    let sx = 0, sy = 0, r0 = [0, 0], id = null;
    c.addEventListener('pointerdown', e => {
      id = e.pointerId; try { c.setPointerCapture(id); } catch (x) { /* つかめなくても続ける */ }
      st.dragging = true; st.lastInput = Date.now(); st.moved = 0; sx = e.clientX; sy = e.clientY; r0 = [st.rot[0], st.rot[1]];
    });
    c.addEventListener('pointermove', e => {
      if (!st.dragging || e.pointerId !== id) return;
      const dx = e.clientX - sx, dy = e.clientY - sy; st.moved = Math.max(st.moved, Math.abs(dx) + Math.abs(dy));
      const k = 0.4;
      st.rot[0] = (r0[0] - dx * k + 360) % 360; st.rot[1] = Math.max(-75, Math.min(75, r0[1] + dy * k));
      st.lastInput = Date.now(); draw();
    });
    const up = e => {
      if (e.pointerId !== id) return;
      st.dragging = false; st.lastInput = Date.now(); id = null;
      if (st.moved < 6 && e.type === 'pointerup') tap(e);   // ほとんど動かなければ、タップ
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  }
  function tap(e) {
    const r = st.canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = 18 * 18;
    st.hit.forEach(h => { const d = (h.x - x) ** 2 + (h.y - y) ** 2; if (d < bd) { bd = d; best = h; } });
    const cap = document.getElementById('globe-cap');
    if (!best) { st.selected = -1; draw(); if (cap) cap.textContent = capText(); return; }
    st.selected = best.i; draw();
    const p = st.pins[best.i];
    if (cap) cap.textContent = `${p.city}（${p.country}）　ピンをもう一度押すと地図を開きます`;
    if (st.lastTapPin === best.i && Date.now() - (st.lastTapAt || 0) < 4000) { st.lastTapPin = -1; if (CK.Links) CK.Links.openPlaceLinks(p.idx); }
    else { st.lastTapPin = best.i; st.lastTapAt = Date.now(); }
  }
  const capText = () => {
    const s = summarize(CK.Scenery.visitedList());
    return s.places ? `${s.places} か所・${s.countries} か国に行きました。指でまわせます` : '到着した場所に、ピンが立ちます';
  };

  /** 旅の手帳を開くたびに呼ぶ。地球儀の部品が読めていなければ、カードごと隠す（手帳は使える） */
  function render() {
    const card = document.getElementById('globe-card'), c = document.getElementById('globe-canvas');
    if (!card || !c) return;
    if (!root.CKGeo || !root.CKGeo.land) { card.hidden = true; return; }
    try {
      card.hidden = false;
      seedFromJournal(LS.get(LS_JOURNAL));
      const list = CK.Scenery.visitedList();
      st.canvas = c; st.pins = groupPins(list); st.selected = -1; st.lastTapPin = -1;
      fit(); bind(c);
      const latest = st.pins.reduce((m, p) => (!m || p.t > m.t ? p : m), null);
      if (latest) st.rot = [latest.lon, Math.max(-50, Math.min(50, latest.lat))];      // 最新のピンを正面に
      else st.rot = [139.7, 25];
      st.lastInput = Date.now() - 2000;
      document.getElementById('globe-cap').textContent = capText();
      draw(); start();
    } catch (e) { console.warn('[CoroK] globe', e); card.hidden = true; }
  }

  const api = { groupPins, summarize, seedFromJournal, render, start, stop };
  CK.Globe = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
