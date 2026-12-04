/* CoroK — 版と識別子の唯一の定義場所（ここだけを書き換える）
   index.html の ?v= / <meta name="corok-build">、sw.js の VERSION / V、manifest.webmanifest の corok_version、
   CHANGES.md の見出しは、この値と必ず一致させる（tools/audit.py が検査する）。 */
(function (root) {
  'use strict';
  var CK = root.CK = root.CK || {};
  CK.APP = 'CoroK';
  CK.ID = 'corok';
  CK.VERSION = '1.16.2';
  CK.PREFIX = 'cr_';            // localStorage / Firestore コレクションの接頭辞
  CK.CACHE_PREFIX = 'corok-';   // Cache Storage / IndexedDB の接頭辞
  if (typeof module !== 'undefined' && module.exports) module.exports = CK;
})(typeof window !== 'undefined' ? window : globalThis);
