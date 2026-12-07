/* CoroK Service Worker — オフライン動作
   同じ origin（github.io）で VocaAir / Temper も動くので、キャッシュの掃除は 'corok-' で始まるものに限る */
const VERSION = 'corok-shell-v2.0.0';
const KEEP = [VERSION, 'corok-photos-v1', 'corok-runtime-v1'];
const RUNTIME = 'corok-runtime-v1';
const V = '?v=2.0.0'; // index.html が指すファイル名と必ず同じにする（新旧のファイルが混ざらないように）
const SHELL = [
  './', 'index.html', 'css/styles.css' + V, 'js/core/version.js' + V, 'js/core/io.js' + V, 'js/core/snapshot.js' + V,   'vendor/ts-fsrs.umd.js' + V, 'js/core/colloc.js' + V, 'js/core/learn.js' + V, 'js/core/term.js' + V, 'js/core/srs.js' + V, 'js/core/budget.js' + V, 'js/core/load.js' + V, 'js/core/daily.js' + V, 'js/scenery/scenery-data.js' + V,
  'js/scenery/scenery.js' + V, 'js/ui/kit.js' + V, 'vendor/globe-lib.js' + V, 'js/ui/speech.js' + V, 'js/ui/links.js' + V, 'js/ui/globe.js' + V, 'js/app/store.js' + V, 'js/app/quiz.js' + V, 'js/app/journey.js' + V, 'js/ui/home.js' + V, 'js/ui/session.js' + V, 'js/ui/arrival.js' + V,
  'js/ui/journal.js' + V, 'js/ui/words.js' + V, 'js/ui/data.js' + V, 'js/ui/settings.js' + V, 'js/sync/sync-core.js' + V,
  'js/sync/sync-firebase.js' + V, 'js/sync/sync.js' + V, 'js/ui/boot.js' + V, 'manifest.webmanifest', 'vendor/xlsx.full.min.js' + V, 'icons/icon-180.png', 'icons/icon-192.png',
  'icons/icon-512.png'
];
const RUNTIME_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

// 起動に必要なファイル（1つでも保存できなければ、この版は有効にしない）。xlsx と アイコンは無くても動く
const OPTIONAL = ['vendor/xlsx.full.min.js' + V, 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    const req = u => new Request(u, { cache: 'reload' });
    // v1.18.0: 以前は失敗を無視して有効にしていたため、通信が不安定なときに一部のファイル（例: settings.js）が欠けたまま
    // 動き続け、「initSettings is not defined」になっていた。必要なものが全部そろわなければ失敗にして、次の機会にやり直す
    await Promise.all(SHELL.filter(u => !OPTIONAL.includes(u)).map(u => c.add(req(u))));
    await Promise.allSettled(OPTIONAL.map(u => c.add(req(u))));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.indexOf('corok-') === 0 && !KEEP.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function staleWhileRevalidate(req, cacheName) {
  const c = await caches.open(cacheName);
  const hit = await c.match(req);
  const net = fetch(req).then(res => { if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone()); return res; }).catch(() => null);
  return hit || (await net) || Response.error();
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 3500);
        const res = await fetch(req, { signal: ctrl.signal, cache: 'no-cache' }); clearTimeout(t);
        const c = await caches.open(VERSION); c.put('index.html', res.clone());
        return res;
      } catch (err) {
        const c = await caches.open(VERSION); return (await c.match('index.html')) || (await c.match('./')) || Response.error();
      }
    })());
    return;
  }
  if (url.origin === self.location.origin && url.searchParams.has('v')) {
    // 版つきのファイル（?v=）は中身が変わらない: 保存済みがあればそれを返す（通信が遅くても欠けない）。無ければ通信して保存
    e.respondWith((async () => {
      const c = await caches.open(VERSION);
      const hit = await c.match(req);
      if (hit) return hit;
      let lastErr;
      for (let i = 0; i < 3; i++) {
        try { const res = await fetch(req); if (res.ok) c.put(req, res.clone()); return res; } catch (err) { lastErr = err; await new Promise(r => setTimeout(r, 400 * (i + 1))); }
      }
      return Response.error();
    })());
    return;
  }
  if (url.origin === self.location.origin) {
    // 自分のファイルは「まずネットワーク(3秒で見切り)、だめなら保存済み」: 更新が次回起動まで遅れず、オフラインでも動く
    e.respondWith((async () => {
      const c = await caches.open(VERSION);
      try {
        const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 3000);
        const res = await fetch(req, { signal: ctrl.signal, cache: 'no-cache' }); clearTimeout(t);
        if (res.ok) c.put(req, res.clone());
        return res;
      } catch (err) { return (await c.match(req)) || Response.error(); }
    })());
    return;
  }
  if (RUNTIME_HOSTS.includes(url.hostname)) { e.respondWith(staleWhileRevalidate(req, RUNTIME)); return; }
});

self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });
