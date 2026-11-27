/* CoroK — スナップショット（js/core/snapshot.js）
   取り込み・形式更新の直前に、いまのデータを IndexedDB（corok-snapshots）へ 3 世代まで保存する。
   localStorage は容量が小さいので、大きいデータはここに置く。 */
(function (root) {
  'use strict';
  const CK = root.CK = root.CK || {};
  const DB = 'corok-snapshots', STORE = 'snaps', KEEP = 3;

  function open() {
    return new Promise((resolve, reject) => {
      if (!root.indexedDB) { reject(new Error('この環境では IndexedDB が使えません')); return; }
      const r = root.indexedDB.open(DB, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true }); };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error || new Error('IndexedDB を開けませんでした'));
      r.onblocked = () => reject(new Error('IndexedDB が他のタブで使われています'));
    });
  }
  const done = (tx) => new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || new Error('中断されました')); });

  /** payload（バックアップ形式のオブジェクト）を保存し、古いものを消して 3 世代にする。保存した id を返す */
  async function save(payload, reason) {
    const db = await open();
    try {
      const tx = db.transaction(STORE, 'readwrite');
      const st = tx.objectStore(STORE);
      let id;
      const req = st.add({ at: Date.now(), reason: String(reason || ''), counts: { decks: (payload.decks || []).length, items: (payload.items || []).length }, payload });
      req.onsuccess = () => {
        id = req.result;
        const keysReq = st.getAllKeys();
        keysReq.onsuccess = () => { const keys = keysReq.result.sort((a, b) => a - b); keys.slice(0, Math.max(0, keys.length - KEEP)).forEach(k => st.delete(k)); };
      };
      await done(tx);
      return id;
    } finally { db.close(); }
  }
  /** 新しい順の一覧（中身は含めない） */
  async function list() {
    const db = await open();
    try {
      const tx = db.transaction(STORE, 'readonly');
      const out = [];
      await new Promise((resolve, reject) => {
        const c = tx.objectStore(STORE).openCursor();
        c.onsuccess = () => { const cur = c.result; if (cur) { const v = cur.value; out.push({ id: v.id, at: v.at, reason: v.reason, counts: v.counts }); cur.continue(); } else resolve(); };
        c.onerror = () => reject(c.error);
      });
      return out.sort((a, b) => b.id - a.id);
    } finally { db.close(); }
  }
  async function get(id) {
    const db = await open();
    try {
      const tx = db.transaction(STORE, 'readonly');
      const v = await new Promise((resolve, reject) => { const r = tx.objectStore(STORE).get(id); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
      return v ? v.payload : null;
    } finally { db.close(); }
  }
  CK.Snapshots = { KEEP, save, list, get };
})(typeof window !== 'undefined' ? window : globalThis);
