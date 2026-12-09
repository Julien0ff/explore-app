/**
 * Miniatures d'onglets gardées sur le disque (IndexedDB), rangées par adresse : les identifiants
 * d'onglets changent à chaque lancement, l'adresse de la page reste. Jamais pour les onglets privés.
 */
const DB = 'explore-thumbs';
const STORE = 'thumbs';
/** Au-delà, les plus anciennes partent : quelques Mo au plus. */
const MAX = 80;

let db: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  if (!db) {
    db = new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
  }
  return db;
}

function done<T>(req: IDBRequest<T>): Promise<T | undefined> {
  return new Promise((resolve) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(undefined);
  });
}

type Entry = { blob: Blob; at: number };

export async function loadThumb(url: string): Promise<Blob | null> {
  const d = await open();
  if (!d) return null;
  const entry = (await done(d.transaction(STORE).objectStore(STORE).get(url))) as Entry | undefined;
  return entry?.blob ?? null;
}

export async function storeThumb(url: string, blob: Blob): Promise<void> {
  const d = await open();
  if (!d) return;
  const store = d.transaction(STORE, 'readwrite').objectStore(STORE);
  store.put({ blob, at: Date.now() } satisfies Entry, url);
  const keys = (await done(store.getAllKeys())) ?? [];
  if (keys.length <= MAX) return;
  const all = ((await done(d.transaction(STORE).objectStore(STORE).getAll())) ?? []) as Entry[];
  const cutoff = all.map((e) => e.at).sort((a, b) => b - a)[MAX - 1];
  const tx = d.transaction(STORE, 'readwrite').objectStore(STORE);
  keys.forEach((key, i) => all[i] && all[i].at < cutoff && tx.delete(key));
}
