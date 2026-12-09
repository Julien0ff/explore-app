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
  deleteDoc,
  limit,
  onSnapshot,
  orderBy,
  setDoc,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { readDevice, type RemoteDevice } from './devices';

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
const devicesCol = (uid: string) => collection(db, 'users', uid, 'devices');
const deviceDoc = (uid: string, id: string) => doc(db, 'users', uid, 'devices', id);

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
  /** Onglets ouverts sur cet appareil, pour les autres appareils du compte. */
  putDevice: (uid: string, id: string, d: Omit<RemoteDevice, 'id' | 'updatedAt'>) =>
    setDoc(deviceDoc(uid, id), { name: d.name, platform: d.platform, tabs: d.tabs, active: d.active, updatedAt: serverTimestamp() }),

  removeDevice: (uid: string, id: string) => deleteDoc(deviceDoc(uid, id)),

  /** Suit les appareils du compte ; rend la fonction qui arrête de suivre. */
  watchDevices: (uid: string, cb: (devices: RemoteDevice[]) => void, fail?: (e: Error) => void) =>
    onSnapshot(
      devicesCol(uid),
      (snap) => cb(snap.docs.map((d) => readDevice(d.id, d.data(), millis))),
      (e) => fail?.(e),
    ),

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
 * Les connexions passent par https://explore.thefoxy.me/auth, qui renvoie vers explore://auth?….
 * Chaque connexion porte un `state` aléatoire gardé ici : un lien explore://auth fabriqué par un
 * autre site ne peut pas connecter l'app à un compte qui n'est pas le sien.
 */
export const AUTH_PAGE = 'https://explore.thefoxy.me/auth';
const AUTH_STATE = 'explore:auth-state';

/** State de la connexion en cours (réutilisé tant qu'il n'a pas servi, valable un jour). */
export function authState(): string {
  try {
    const saved = JSON.parse(localStorage.getItem(AUTH_STATE) ?? 'null') as { value: string; at: number } | null;
    if (saved && Date.now() - saved.at < 86_400_000) return saved.value;
  } catch {
    /* state illisible : on en crée un autre */
  }
  const value = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  localStorage.setItem(AUTH_STATE, JSON.stringify({ value, at: Date.now() }));
  return value;
}

/** Adresse de retour d'un lien de connexion envoyé par e-mail. */
export const linkReturnUrl = () => `${AUTH_PAGE}?state=${authState()}`;

/** Page Google (flux implicite : un jeton d'accès revient dans le fragment de l'URL). */
export function googleSignInUrl() {
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.search = new URLSearchParams({
    client_id: googleClientId,
    redirect_uri: AUTH_PAGE,
    response_type: 'token',
    scope: 'openid email profile',
    prompt: 'select_account',
    state: authState(),
  }).toString();
  return u.toString();
}

/**
 * Termine une connexion revenue par explore://auth?… :
 * lien magique Firebase (`mode=signIn&oobCode=…`) ou jeton Google.
 */
export async function completeAuth(href: string): Promise<'signed-in' | null> {
  const u = new URL(href);
  const pending = JSON.parse(localStorage.getItem(AUTH_STATE) ?? 'null') as { value: string } | null;
  if (!pending || u.searchParams.get('state') !== pending.value) throw new Error('Lien de connexion expiré. Relancez la connexion depuis Explore.');
  localStorage.removeItem(AUTH_STATE);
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
