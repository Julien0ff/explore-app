import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { cloud, cloudConfigured, type CloudUser } from '../lib/cloud';
import { isInternal, uid } from '../lib/url';
import { useSettings } from './settings';

export type HistoryEntry = { id: string; url: string; title: string; visitedAt: number };
export type Bookmark = { id: string; title: string; url: string; parentId: string | null; folder: boolean; createdAt: number };
export type SavedSession = { id: string; name: string; urls: string[]; savedAt: number };
export type Download = {
  url: string;
  filename: string;
  path?: string;
  state: 'progressing' | 'completed' | 'failed';
  startedAt: number;
  size?: number;
};
export type Account = { id: string; email: string; name: string; avatar?: string };

type LibraryStore = {
  history: HistoryEntry[];
  bookmarks: Bookmark[];
  sessions: SavedSession[];
  downloads: Download[];
  account: Account | null;

  visit: (url: string, title: string) => void;
  retitle: (url: string, title: string) => void;
  removeHistory: (ids: string[]) => void;
  clearHistory: () => void;

  isBookmarked: (url: string) => Bookmark | undefined;
  toggleBookmark: (url: string, title: string) => void;
  addBookmark: (b: Omit<Bookmark, 'id' | 'createdAt'>) => void;
  updateBookmark: (id: string, patch: Partial<Bookmark>) => void;
  removeBookmark: (id: string) => void;
  importBookmarks: (items: Omit<Bookmark, 'createdAt'>[]) => void;

  saveSession: (name: string, urls: string[]) => void;
  removeSession: (id: string) => void;

  trackDownload: (d: Omit<Download, 'startedAt'>) => void;
  clearDownloads: () => void;
  removeDownload: (startedAt: number, url: string) => void;

  setAccount: (user: CloudUser | null) => void;
  pull: () => Promise<void>;
};

const HISTORY_LIMIT = 5000;
const remote = () => {
  const { account } = useLibrary.getState();
  return account && cloudConfigured && useSettings.getState().cloudSync ? account : null;
};

export const useLibrary = create<LibraryStore>()(
  persist(
    (set, get) => ({
      history: [],
      bookmarks: [],
      sessions: [],
      downloads: [],
      account: null,

      visit(url, title) {
        if (isInternal(url) || !/^https?:/.test(url)) return;
        const last = get().history[0];
        if (last?.url === url) return;
        const entry = { id: uid(), url, title: title || url, visitedAt: Date.now() };
        set((s) => ({ history: [entry, ...s.history].slice(0, HISTORY_LIMIT) }));
        const acc = remote();
        if (acc) void cloud.addVisit(acc.id, url, entry.title).catch(() => {});
      },

      retitle(url, title) {
        if (!title) return;
        set((s) => {
          const first = s.history[0];
          if (!first || first.url !== url || first.title === title) return s;
          return { history: [{ ...first, title }, ...s.history.slice(1)] };
        });
      },

      removeHistory(ids) {
        const drop = new Set(ids);
        const urls = get().history.filter((h) => drop.has(h.id)).map((h) => h.url);
        set((s) => ({ history: s.history.filter((h) => !drop.has(h.id)) }));
        const acc = remote();
        if (acc && urls.length) void cloud.removeVisits(acc.id, urls).catch(() => {});
      },

      clearHistory() {
        set({ history: [] });
        const acc = remote();
        if (acc) void cloud.clearVisits(acc.id).catch(() => {});
      },

      isBookmarked: (url) => get().bookmarks.find((b) => !b.folder && b.url === url),

      toggleBookmark(url, title) {
        const existing = get().isBookmarked(url);
        if (existing) get().removeBookmark(existing.id);
        else get().addBookmark({ url, title: title || url, parentId: null, folder: false });
      },

      addBookmark(b) {
        const bookmark: Bookmark = { ...b, id: crypto.randomUUID(), createdAt: Date.now() };
        set((s) => ({ bookmarks: [...s.bookmarks, bookmark] }));
        const acc = remote();
        if (acc) void cloud.putBookmarks(acc.id, [bookmark]).catch(() => {});
      },

      updateBookmark(id, patch) {
        set((s) => ({ bookmarks: s.bookmarks.map((b) => (b.id === id ? { ...b, ...patch } : b)) }));
        const acc = remote();
        if (acc) void cloud.patchBookmark(acc.id, id, { title: patch.title, url: patch.url, parentId: patch.parentId }).catch(() => {});
      },

      removeBookmark(id) {
        // Supprime aussi le contenu d'un dossier.
        const all = get().bookmarks;
        const doomed = new Set([id]);
        let grew = true;
        while (grew) {
          grew = false;
          for (const b of all)
            if (b.parentId && doomed.has(b.parentId) && !doomed.has(b.id)) {
              doomed.add(b.id);
              grew = true;
            }
        }
        set({ bookmarks: all.filter((b) => !doomed.has(b.id)) });
        const acc = remote();
        if (acc) void cloud.removeBookmarks(acc.id, [...doomed]).catch(() => {});
      },

      importBookmarks(items) {
        const now = Date.now();
        const added = items.map((b) => ({ ...b, createdAt: now }));
        set((s) => ({ bookmarks: [...s.bookmarks, ...added] }));
        const acc = remote();
        if (acc) void cloud.putBookmarks(acc.id, added).catch(() => {});
      },

      saveSession(name, urls) {
        set((s) => ({ sessions: [{ id: uid(), name, urls, savedAt: Date.now() }, ...s.sessions] }));
      },
      removeSession: (id) => set((s) => ({ sessions: s.sessions.filter((x) => x.id !== id) })),

      trackDownload(d) {
        set((s) => {
          const i = s.downloads.findIndex((x) => x.url === d.url && x.state === 'progressing');
          if (i >= 0) {
            const downloads = [...s.downloads];
            downloads[i] = { ...downloads[i], ...d, filename: d.filename || downloads[i].filename, path: d.path ?? downloads[i].path };
            return { downloads };
          }
          return { downloads: [{ ...d, startedAt: Date.now() }, ...s.downloads].slice(0, 100) };
        });
      },
      clearDownloads: () => set((s) => ({ downloads: s.downloads.filter((d) => d.state === 'progressing') })),
      removeDownload: (startedAt, url) => set((s) => ({ downloads: s.downloads.filter((d) => !(d.startedAt === startedAt && d.url === url)) })),

      setAccount(user) {
        if (!user) return set({ account: null });
        set({
          account: {
            id: user.uid,
            email: user.email ?? '',
            name: user.displayName || user.email?.split('@')[0] || '',
            avatar: user.photoURL ?? undefined,
          },
        });
      },

      /** Récupère l'historique et les favoris du compte et les fusionne avec les données locales. */
      async pull() {
        const acc = remote();
        if (!acc) return;
        const { visits, bookmarks } = await cloud.fetch(acc.id);
        const local = get().history;
        const seen = new Set(local.map((h) => `${h.url}|${Math.round(h.visitedAt / 60000)}`));
        const incoming = visits
          .filter((h) => !seen.has(`${h.url}|${Math.round(h.visitedAt / 60000)}`))
          .map((h) => ({ id: uid(), ...h }));
        set({ history: [...local, ...incoming].sort((a, b) => b.visitedAt - a.visitedAt).slice(0, HISTORY_LIMIT) });
        const known = new Set(get().bookmarks.map((b) => b.id));
        set((s) => ({ bookmarks: [...s.bookmarks, ...bookmarks.filter((b) => !known.has(b.id))] }));
      },
    }),
    {
      name: 'explore:library',
      version: 1,
      partialize: ({ history, bookmarks, sessions, downloads }) => ({
        history,
        bookmarks,
        sessions,
        downloads: downloads.filter((d) => d.state !== 'progressing'),
      }),
    },
  ),
);
