import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  isSignInWithEmailLink,
  signInWithCredential,
  signInWithEmailLink,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';

/**
 * Configuration web publique de l'app « Explore » (projet Firebase lunaverse-88e6c).
 * Ce n'est pas un secret : elle est lisible dans toute app web, la sécurité tient aux règles Firestore.
 * Les variables VITE_FIREBASE_* permettent de viser un autre projet.
 */
const env = import.meta.env;
const config = {
  apiKey: (env.VITE_FIREBASE_API_KEY as string | undefined) ?? 'AIzaSyDmvjX6wc5OoaG3Eyu2-hq_R3GcbCYBu14',
  authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined) ?? 'lunaverse-88e6c.firebaseapp.com',
  projectId: (env.VITE_FIREBASE_PROJECT_ID as string | undefined) ?? 'lunaverse-88e6c',
  appId: (env.VITE_FIREBASE_APP_ID as string | undefined) ?? '1:1083796264809:web:0fdb6bde9fcfcedc02cff8',
};

/** Client OAuth Web du projet (public), utilisé pour la connexion Google dans le navigateur. */
export const googleClientId =
  (env.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? '1083796264809-228u9djf202oe6o5q0flrqf9851i0p0c.apps.googleusercontent.com';

/** Faux si l'app est compilée sans projet Firebase : comptes et synchro masqués. */
export const cloudConfigured = Boolean(config.apiKey && config.authDomain && config.projectId && config.appId);

const app = initializeApp(
  cloudConfigured ? config : { apiKey: 'placeholder', authDomain: 'placeholder.firebaseapp.com', projectId: 'placeholder', appId: 'placeholder' },
);

export const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
export const db = getFirestore(app);

const historyCol = (uid: string) => collection(db, 'users', uid, 'history');
const bookmarksCol = (uid: string) => collection(db, 'users', uid, 'bookmarks');
const bookmarkDoc = (uid: string, id: string) => doc(db, 'users', uid, 'bookmarks', id);

/** Données synchronisées. Rangées sous users/{uid}/… : les règles Firestore n'ouvrent ce dossier qu'à son propriétaire. */
export type CloudBookmark = { id: string; url: string; title: string; parentId: string | null; folder: boolean; createdAt: number };
export type CloudVisit = { url: string; title: string; visitedAt: number };

/** Applique des écritures par lots de 500, la limite de Firestore. */
async function batched<T>(items: T[], apply: (batch: ReturnType<typeof writeBatch>, item: T) => void) {
  for (let i = 0; i < items.length; i += 500) {
    const batch = writeBatch(db);
    items.slice(i, i + 500).forEach((item) => apply(batch, item));
    await batch.commit();
  }
}

const deleteAll = (refs: DocumentReference[]) => batched(refs, (b, ref) => b.delete(ref));
const millis = (v: unknown) => (v instanceof Timestamp ? v.toMillis() : typeof v === 'number' ? v : Date.now());

export const cloud = {
  addVisit: (uid: string, url: string, title: string) => addDoc(historyCol(uid), { url, title, visitedAt: serverTimestamp() }),

  async removeVisits(uid: string, urls: string[]) {
    // `in` accepte 30 valeurs au plus par requête.
    for (let i = 0; i < urls.length; i += 30) {
      const found = await getDocs(query(historyCol(uid), where('url', 'in', urls.slice(i, i + 30))));
      await deleteAll(found.docs.map((d) => d.ref));
    }
  },

  async clearVisits(uid: string) {
    const found = await getDocs(historyCol(uid));
    await deleteAll(found.docs.map((d) => d.ref));
  },

  putBookmarks: (uid: string, items: CloudBookmark[]) =>
    batched(items, (b, { id, url, title, parentId, folder, createdAt }) => b.set(bookmarkDoc(uid, id), { url, title, parentId, folder, createdAt })),

  async patchBookmark(uid: string, id: string, patch: Partial<Omit<CloudBookmark, 'id'>>) {
    const fields = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    if (Object.keys(fields).length) await batched([fields], (b, f) => b.update(bookmarkDoc(uid, id), f));
  },

  removeBookmarks: (uid: string, ids: string[]) => deleteAll(ids.map((id) => bookmarkDoc(uid, id))),

  async fetch(uid: string): Promise<{ visits: CloudVisit[]; bookmarks: CloudBookmark[] }> {
    const [hist, marks] = await Promise.all([getDocs(query(historyCol(uid), orderBy('visitedAt', 'desc'), limit(500))), getDocs(bookmarksCol(uid))]);
    return {
      visits: hist.docs.map((d) => {
        const v = d.data();
        return { url: String(v.url ?? ''), title: String(v.title ?? v.url ?? ''), visitedAt: millis(v.visitedAt) };
      }),
      bookmarks: marks.docs.map((d) => {
        const v = d.data();
        return {
          id: d.id,
          url: String(v.url ?? ''),
          title: String(v.title ?? ''),
          parentId: typeof v.parentId === 'string' ? v.parentId : null,
          folder: v.folder === true,
          createdAt: millis(v.createdAt),
        };
      }),
    };
  },
};

export type CloudUser = User;

/** Adresse gardée le temps qu'un lien de connexion reçu par e-mail revienne dans l'app. */
const LINK_EMAIL = 'explore:link-email';
export const rememberLinkEmail = (email: string) => localStorage.setItem(LINK_EMAIL, email);

/**
 * Termine une connexion arrivée par le serveur local (127.0.0.1) :
 * lien magique Firebase (`mode=signIn&oobCode=…`) ou jeton Google renvoyé par la page de connexion.
 */
export async function completeAuth(href: string): Promise<'signed-in' | null> {
  const u = new URL(href);
  const idToken = u.searchParams.get('id_token');
  const accessToken = u.searchParams.get('access_token');
  const error = u.searchParams.get('error');
  if (error) throw new Error(error);
  if (idToken || accessToken) {
    await signInWithCredential(auth, GoogleAuthProvider.credential(idToken, accessToken));
    return 'signed-in';
  }
  if (isSignInWithEmailLink(auth, href)) {
    const email = localStorage.getItem(LINK_EMAIL);
    if (!email) throw new Error('Demandez un nouveau lien depuis cet ordinateur.');
    await signInWithEmailLink(auth, email, href);
    localStorage.removeItem(LINK_EMAIL);
    return 'signed-in';
  }
  return null;
}
