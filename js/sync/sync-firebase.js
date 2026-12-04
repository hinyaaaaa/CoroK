/* ============================================================
   sync-firebase.js — Firebase（Auth + Firestore）のバックエンド（v1.9.0 新設）
   ------------------------------------------------------------
   Firebase SDK は設定されたときだけ、gstatic の ES モジュールとして動的に読み込む
   （同期を使わない人・オフラインの人には一切影響しない）。
   sync-core.js の「バックエンド」インターフェースを実装する薄い層で、同期のロジックはここに置かない。

   Firestore の構成（すべて users/{uid} の下。ルールは firestore.rules。Temper と同じルールで足りる）:
     cr_decks/{deckId}   { id, json, updatedAt, deletedAt }
     cr_items/{wordId}   { id, json, updatedAt, deletedAt }
     cr_meta/settings    { id, json, updatedAt }
   Temper と同じ Firebase プロジェクトを共有しても、コレクション名の接頭辞 cr_ で分かれるので混ざらない。
   Firebase アプリも別名（'corok'）で初期化するので、ログイン状態・オフライン用キャッシュも Temper とは独立
   （ログイン・ログアウトが Temper に影響しない。メールアドレスとパスワードは同じものを使える）。

   SDK のバージョンは Temper と同じ 11.0.2 に揃えること（同じ端末のキャッシュ形式が食い違わないように）。
   ============================================================ */
(function (root) {
  'use strict';
  const FB = 'https://www.gstatic.com/firebasejs/11.0.2';
  const APP_NAME = 'corok';
  const BATCH = 400; // Firestore の1回の書き込みは500件まで

  let appSingleton = null;
  let dbSingleton = null;

  const safeId = (id) => String(id).replace(/[^0-9.]/g, '_');

  async function loadFirebase(config) {
    const [appMod, authMod, fsMod] = await Promise.all([
      import(`${FB}/firebase-app.js`),
      import(`${FB}/firebase-auth.js`),
      import(`${FB}/firebase-firestore.js`),
    ]);
    if (!appSingleton) appSingleton = appMod.initializeApp(config, APP_NAME);
    // メール／パスワードのログインだけを使うので、ポップアップ用の部品（apis.google.com のスクリプトと認証用の枠を読み込む）は付けない
    let auth;
    try {
      auth = authMod.initializeAuth(appSingleton, { persistence: [authMod.indexedDBLocalPersistence, authMod.browserLocalPersistence, authMod.browserSessionPersistence] });
    } catch (e) {
      // すでに初期化済みなら、その Auth を取り直すだけ（部品は足されない）。それ以外の失敗で getAuth に頼ると、CSP が止める Google のスクリプトを読みにいくので、失敗として扱う
      if (e && e.code === 'auth/already-initialized') auth = authMod.getAuth(appSingleton); else throw e;
    }
    if (!dbSingleton) {
      try {
        dbSingleton = fsMod.initializeFirestore(appSingleton, {
          localCache: fsMod.persistentLocalCache({ tabManager: fsMod.persistentMultipleTabManager() }),
        });
      } catch (e) {
        dbSingleton = fsMod.getFirestore(appSingleton); // 永続キャッシュが使えない環境
      }
    }
    const db = dbSingleton;

    return {
      onAuthChanged: (cb, onError) => authMod.onAuthStateChanged(auth, cb, onError),
      signIn: (email, pw) => authMod.signInWithEmailAndPassword(auth, email, pw),
      signUp: (email, pw) => authMod.createUserWithEmailAndPassword(auth, email, pw),
      signOut: () => authMod.signOut(auth),

      /** sync-core のバックエンド（uid ごと） */
      makeBackend(uid) {
        const base = `users/${uid}`;
        let unsubs = [];
        let pushStatus = () => {};
        return {
          /** 1日の記録（cr_daily/{yyyy-mm-dd}）。書くだけで、読まない。同じ日は上書き */
          writeDaily(rec) { return fsMod.setDoc(fsMod.doc(db, `${base}/cr_daily/${rec.date}`), rec); },
          start(handlers) {
            pushStatus = handlers.onStatus;
            const pending = { decks: false, words: false, settings: false };
            const first = (k, docs) => {
              handlers.onDocs(docs);
              if (!pending[k]) {
                pending[k] = true;
                if (pending.decks && pending.words && pending.settings) handlers.onStatus('synced'); // 3つとも取り込み終わってから
              }
            };
            const fail = (e) => handlers.onStatus('error:' + (e && e.code ? e.code : 'unknown'));
            const toDocs = (snap, kind) => snap.docChanges()
              .filter((c) => c.type !== 'removed' && !c.doc.metadata.hasPendingWrites) // 自分の未確定の書き込みは取り込まない
              .map((c) => {
                const d = c.doc.data();
                return { kind, id: String(d.id == null ? c.doc.id : d.id), json: d.json == null ? null : d.json, updatedAt: Number(d.updatedAt) || 0, deletedAt: d.deletedAt || null };
              });
            unsubs.push(fsMod.onSnapshot(fsMod.collection(db, `${base}/cr_decks`), (s) => first('decks', toDocs(s, 'deck')), fail));
            unsubs.push(fsMod.onSnapshot(fsMod.collection(db, `${base}/cr_items`), (s) => first('words', toDocs(s, 'word')), fail));
            unsubs.push(fsMod.onSnapshot(fsMod.doc(db, `${base}/cr_meta/settings`), (s) => {
              const d = s.exists() && !s.metadata.hasPendingWrites ? s.data() : null;
              first('settings', d ? [{ kind: 'settings', id: 'settings', json: d.json, updatedAt: Number(d.updatedAt) || 0 }] : []);
            }, fail));
          },
          stop() { unsubs.forEach((u) => { try { u(); } catch (e) { /* 解除に失敗しても続ける */ } }); unsubs = []; },
          /** 送信する。失敗した分を配列で返す（sync-core が「送った」記録を取り消して、あとで再送する） */
          async push(items) {
            const failed = [];
            const jobs = [];
            for (let i = 0; i < items.length; i += BATCH) {
              const part = items.slice(i, i + BATCH);
              const batch = fsMod.writeBatch(db);
              part.forEach((it) => {
                if (it.kind === 'settings') {
                  batch.set(fsMod.doc(db, `${base}/cr_meta/settings`), { id: 'settings', json: it.json, updatedAt: it.updatedAt });
                } else {
                  const coll = it.kind === 'deck' ? 'cr_decks' : 'cr_items';
                  batch.set(fsMod.doc(db, `${base}/${coll}/${safeId(it.id)}`), { id: it.id, json: it.json, updatedAt: it.updatedAt, deletedAt: it.deletedAt });
                }
              });
              jobs.push(batch.commit().catch((e) => { failed.push(...part); pushStatus('error:' + (e && e.code ? e.code : 'unknown')); }));
            }
            await Promise.all(jobs);
            return failed;
          },
          /** クラウドの全件を、キャッシュではなくサーバーから読む（全件照合用。語数ぶんの読み取りが発生する） */
          async fetchAll() {
            const read = async (name, kind) => {
              const snap = await fsMod.getDocsFromServer(fsMod.collection(db, `${base}/${name}`));
              return snap.docs.map((d) => {
                const x = d.data();
                return { kind, id: String(x.id == null ? d.id : x.id), json: x.json == null ? null : x.json, updatedAt: Number(x.updatedAt) || 0, deletedAt: x.deletedAt || null };
              });
            };
            const [decks, words] = await Promise.all([read('cr_decks', 'deck'), read('cr_items', 'word')]);
            return { decks, words };
          },
        };
      },
    };
  }

  root.CK = root.CK || {};
  root.CK.SyncFirebase = { loadFirebase };
})(typeof window !== 'undefined' ? window : globalThis);
