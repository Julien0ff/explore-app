import { create } from 'zustand';
import { native } from '../native';
import { isInternal, NEW_TAB, resolveInput, uid } from '../lib/url';
import { useSettings } from './settings';
import { useUi } from './ui';

export type Tab = {
  id: string;
  url: string;
  title: string;
  loading: boolean;
  isPrivate: boolean;
  /** Une webview native existe pour cet onglet (créée au premier chargement web). */
  native: boolean;
  muted: boolean;
  zoom: number;
  reader: boolean;
  splitWith: string | null;
  splitDir: 'row' | 'column';
  /** Couleur dominante de la page, pour l'éclairage ambiant. */
  color?: string | null;
  /** En veille : la webview a été libérée, elle sera recréée à la prochaine activation. */
  asleep?: boolean;
};

type ClosedTab = { url: string; title: string; index: number };

type TabsStore = {
  tabs: Tab[];
  activeId: string;
  closed: ClosedTab[];
  open: (url?: string, opts?: { focus?: boolean; isPrivate?: boolean; after?: string }) => string;
  close: (id: string) => void;
  reopen: () => void;
  activate: (id: string) => void;
  cycle: (dir: 1 | -1) => void;
  move: (id: string, toIndex: number) => void;
  /** Charge une saisie (URL ou recherche) dans l'onglet. */
  go: (id: string, input: string) => void;
  load: (id: string, url: string) => void;
  patch: (id: string, patch: Partial<Tab>) => void;
  duplicate: (id: string) => void;
  closeOthers: (id: string) => void;
  split: (dir: 'row' | 'column') => void;
  unsplit: (id: string) => void;
  replaceAll: (urls: string[]) => void;
};

const STORAGE_KEY = 'explore:tabs';

function blank(url: string, isPrivate = false): Tab {
  return {
    id: uid(),
    url,
    title: '',
    loading: false,
    isPrivate,
    native: false,
    muted: false,
    zoom: 1,
    reader: false,
    splitWith: null,
    splitDir: 'row',
  };
}

function restore(): { tabs: Tab[]; activeId: string } {
  const fallback = blank(NEW_TAB);
  try {
    if (!useSettings.getState().restoreTabs) throw new Error('off');
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null') as { urls: string[]; titles: string[]; active: number } | null;
    if (!saved?.urls?.length) throw new Error('vide');
    const tabs = saved.urls.map((url, i) => ({ ...blank(url), title: saved.titles?.[i] ?? '' }));
    return { tabs, activeId: tabs[Math.min(saved.active, tabs.length - 1)]?.id ?? tabs[0].id };
  } catch {
    return { tabs: [fallback], activeId: fallback.id };
  }
}

const initial = restore();

export const useTabs = create<TabsStore>()((set, get) => ({
  ...initial,
  closed: [],

  open(url = NEW_TAB, { focus = true, isPrivate = false, after } = {}) {
    const tab = blank(url, isPrivate);
    set((s) => {
      const tabs = [...s.tabs];
      const anchor = after ? tabs.findIndex((t) => t.id === after) : -1;
      tabs.splice(anchor >= 0 ? anchor + 1 : tabs.length, 0, tab);
      return { tabs, activeId: focus ? tab.id : s.activeId };
    });
    if (!isInternal(url)) get().load(tab.id, url);
    return tab.id;
  },

  close(id) {
    const { tabs, activeId } = get();
    const index = tabs.findIndex((t) => t.id === id);
    if (index < 0) return;
    const tab = tabs[index];
    if (tab.native) native.tabs.close(id);
    const rest = tabs
      .filter((t) => t.id !== id)
      .map((t) => (t.splitWith === id ? { ...t, splitWith: null } : t));
    const closed = tab.isPrivate || isInternal(tab.url) ? get().closed : [...get().closed.slice(-19), { url: tab.url, title: tab.title, index }];
    if (rest.length === 0) {
      const fresh = blank(NEW_TAB);
      set({ tabs: [fresh], activeId: fresh.id, closed });
      return;
    }
    const nextActive = activeId === id ? rest[Math.min(index, rest.length - 1)].id : activeId;
    set({ tabs: rest, activeId: nextActive, closed });
  },

  reopen() {
    const last = get().closed.at(-1);
    if (!last) return;
    set((s) => ({ closed: s.closed.slice(0, -1) }));
    get().open(last.url);
  },

  activate(id) {
    if (get().tabs.some((t) => t.id === id)) set({ activeId: id });
  },

  cycle(dir) {
    const { tabs, activeId } = get();
    const i = tabs.findIndex((t) => t.id === activeId);
    set({ activeId: tabs[(i + dir + tabs.length) % tabs.length].id });
  },

  move(id, toIndex) {
    set((s) => {
      const tabs = [...s.tabs];
      const from = tabs.findIndex((t) => t.id === id);
      if (from < 0) return s;
      const [tab] = tabs.splice(from, 1);
      tabs.splice(Math.max(0, Math.min(toIndex, tabs.length)), 0, tab);
      return { tabs };
    });
  },

  go(id, input) {
    get().load(id, resolveInput(input, useSettings.getState().searchEngine));
  },

  load(id, url) {
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab) return;
    if (isInternal(url)) {
      get().patch(id, { url, loading: false, reader: false });
      return;
    }
    get().patch(id, { url, loading: true, reader: false, asleep: false, title: tab.url === url ? tab.title : '' });
    // La webview n'existe qu'une fois tab_open réussi : en cas d'échec on revient à « pas de webview »
    // pour que l'essai suivant la recrée, et l'erreur s'affiche au lieu d'un onglet muet.
    const open = () => {
      get().patch(id, { native: true });
      return native.tabs.open(id, url, tab.isPrivate).catch((e: unknown) => {
        get().patch(id, { native: false });
        throw e;
      });
    };
    const request = tab.native ? native.tabs.navigate(id, url).catch(open) : open();
    request.catch((e: unknown) => {
      get().patch(id, { loading: false });
      useUi.getState().notify(`Impossible d’ouvrir la page : ${e instanceof Error ? e.message : String(e)}`);
    });
  },

  patch(id, patch) {
    set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
  },

  duplicate(id) {
    const tab = get().tabs.find((t) => t.id === id);
    if (tab) get().open(tab.url, { after: id, isPrivate: tab.isPrivate });
  },

  closeOthers(id) {
    for (const t of get().tabs) if (t.id !== id) get().close(t.id);
  },

  split(dir) {
    const { tabs, activeId } = get();
    const active = tabs.find((t) => t.id === activeId);
    if (!active) return;
    if (active.splitWith) {
      get().patch(activeId, { splitDir: dir });
      return;
    }
    const partner = tabs.find((t) => t.id !== activeId && !t.splitWith) ?? null;
    const partnerId = partner ? partner.id : get().open(NEW_TAB, { focus: false, after: activeId });
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === activeId ? { ...t, splitWith: partnerId, splitDir: dir } : t.id === partnerId ? { ...t, splitWith: activeId, splitDir: dir } : t,
      ),
    }));
  },

  unsplit(id) {
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab?.splitWith) return;
    const other = tab.splitWith;
    set((s) => ({ tabs: s.tabs.map((t) => (t.id === id || t.id === other ? { ...t, splitWith: null } : t)) }));
  },

  replaceAll(urls) {
    for (const t of get().tabs) if (t.native) native.tabs.close(t.id);
    const tabs = (urls.length ? urls : [NEW_TAB]).map((u) => blank(u));
    set({ tabs, activeId: tabs[0].id });
    for (const t of tabs) if (!isInternal(t.url)) get().load(t.id, t.url);
  },
}));

// Les onglets web restaurés ne chargent qu'à leur première activation (démarrage rapide).
const lazy = new Set(initial.tabs.filter((t) => !isInternal(t.url)).map((t) => t.id));
function wake(id: string) {
  if (!lazy.delete(id)) return;
  const tab = useTabs.getState().tabs.find((t) => t.id === id);
  if (tab && !tab.native) useTabs.getState().load(id, tab.url);
}
wake(initial.activeId);

/** Libère la webview d'un onglet en arrière-plan ; il se rechargera à sa prochaine activation. */
export function sleepTab(id: string) {
  const { tabs, activeId, patch } = useTabs.getState();
  const tab = tabs.find((t) => t.id === id);
  const active = tabs.find((t) => t.id === activeId);
  if (!tab?.native || tab.isPrivate || id === activeId || active?.splitWith === id || isInternal(tab.url)) return;
  void native.tabs.close(id);
  patch(id, { native: false, loading: false, asleep: true, color: null });
  lazy.add(id);
}
useTabs.subscribe((s, prev) => {
  if (s.activeId !== prev.activeId) {
    wake(s.activeId);
    const partner = s.tabs.find((t) => t.id === s.activeId)?.splitWith;
    if (partner) wake(partner);
  }
  // Sauvegarde de la session (hors navigation privée).
  if (s.tabs !== prev.tabs || s.activeId !== prev.activeId) {
    const visible = s.tabs.filter((t) => !t.isPrivate);
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        urls: visible.map((t) => t.url),
        titles: visible.map((t) => t.title),
        active: Math.max(0, visible.findIndex((t) => t.id === s.activeId)),
      }),
    );
  }
});

export const useActiveTab = () => useTabs((s) => s.tabs.find((t) => t.id === s.activeId)!);
