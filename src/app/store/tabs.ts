import { create } from 'zustand';
import { native } from '../native';
import { isMobileTauri } from '../mobile/bridge';
import { isInternal, isPdfUrl, NEW_TAB, pdfViewerUrl, resolveInput, uid } from '../lib/url';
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
  /** Une vidéo ou un son audible joue dans l'onglet. */
  playing?: boolean;
  /** Espace auquel appartient l'onglet (Perso, Cours…). */
  space: string;
  /** Épinglé : toujours en tête de liste, en icône, épargné par « Fermer les autres ». */
  pinned?: boolean;
};

/** Espace : un groupe d'onglets, avec sa couleur d'accent. */
export type Space = { id: string; name: string; color: string | null };

type ClosedTab = { url: string; title: string; index: number };

type TabsStore = {
  tabs: Tab[];
  activeId: string;
  spaces: Space[];
  /** Espace affiché : seuls ses onglets apparaissent dans la liste. */
  space: string;
  setSpace: (id: string) => void;
  addSpace: (name: string, color: string | null) => string;
  updateSpace: (id: string, patch: Partial<Omit<Space, 'id'>>) => void;
  /** Supprime l'espace ; ses onglets rejoignent le premier espace restant. */
  removeSpace: (id: string) => void;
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
  /** Onglet dont la page native existe déjà (fenêtre ouverte par un site, sur mobile) : placé après son ouvreur et activé. */
  adopt: (id: string, url: string, opener: string) => void;
  patch: (id: string, patch: Partial<Tab>) => void;
  duplicate: (id: string) => void;
  /** Épingle ou désépingle l'onglet (il rejoint la fin du groupe épinglé, ou le quitte). */
  togglePin: (id: string) => void;
  closeOthers: (id: string) => void;
  split: (dir: 'row' | 'column') => void;
  unsplit: (id: string) => void;
  replaceAll: (urls: string[]) => void;
};

const STORAGE_KEY = 'explore:tabs';
const SPACES_KEY = 'explore:spaces';
const DEFAULT_SPACE: Space = { id: 'perso', name: 'Perso', color: null };

/** Couleurs proposées pour les espaces. */
export const SPACE_COLORS = ['#5b95ff', '#a78bfa', '#f472b6', '#fb923c', '#facc15', '#4ade80', '#2dd4bf'];

function loadSpaces(): { spaces: Space[]; space: string } {
  try {
    const saved = JSON.parse(localStorage.getItem(SPACES_KEY) || 'null') as { spaces: Space[]; space: string } | null;
    if (saved?.spaces?.length) return { spaces: saved.spaces, space: saved.spaces.some((x) => x.id === saved.space) ? saved.space : saved.spaces[0].id };
  } catch {
    /* espaces illisibles : on repart de l'espace par défaut */
  }
  return { spaces: [DEFAULT_SPACE], space: DEFAULT_SPACE.id };
}

const initialSpaces = loadSpaces();
/** Espace des nouveaux onglets créés avant que le magasin existe (restauration). */
let currentSpace = initialSpaces.space;
/** Dernier onglet actif de chaque espace, pour y revenir en changeant d'espace. */
const lastActive = new Map<string, string>();

function blank(url: string, isPrivate = false, space = currentSpace): Tab {
  return {
    space,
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
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null') as { urls: string[]; titles: string[]; spaces?: string[]; pinned?: boolean[]; active: number } | null;
    if (!saved?.urls?.length) throw new Error('vide');
    const known = new Set(initialSpaces.spaces.map((x) => x.id));
    const tabs = saved.urls.map((url, i) => {
      const space = saved.spaces?.[i];
      return { ...blank(url, false, space && known.has(space) ? space : initialSpaces.spaces[0].id), title: saved.titles?.[i] ?? '', ...(saved.pinned?.[i] ? { pinned: true } : {}) };
    });
    const active = tabs[Math.min(saved.active, tabs.length - 1)] ?? tabs[0];
    currentSpace = active.space;
    return { tabs, activeId: active.id };
  } catch {
    return { tabs: [fallback], activeId: fallback.id };
  }
}

const initial = restore();

export const useTabs = create<TabsStore>()((set, get) => ({
  ...initial,
  spaces: initialSpaces.spaces,
  space: currentSpace,
  closed: [],

  setSpace(id) {
    const { spaces, tabs, space, activeId } = get();
    if (id === space || !spaces.some((x) => x.id === id)) return;
    lastActive.set(space, activeId);
    currentSpace = id;
    const remembered = lastActive.get(id);
    const target = tabs.find((t) => t.id === remembered && t.space === id) ?? tabs.find((t) => t.space === id);
    if (target) set({ space: id, activeId: target.id });
    else {
      set({ space: id });
      get().open(NEW_TAB);
    }
  },

  addSpace(name, color) {
    const space: Space = { id: uid(), name: name.trim() || 'Espace', color };
    set((s) => ({ spaces: [...s.spaces, space] }));
    get().setSpace(space.id);
    return space.id;
  },

  updateSpace(id, patch) {
    set((s) => ({ spaces: s.spaces.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  },

  removeSpace(id) {
    const { spaces } = get();
    if (spaces.length <= 1) return;
    const rest = spaces.filter((x) => x.id !== id);
    const home = rest[0].id;
    set((s) => ({ spaces: rest, tabs: s.tabs.map((t) => (t.space === id ? { ...t, space: home } : t)) }));
    if (get().space === id) {
      currentSpace = home;
      set({ space: home });
      const tab = get().tabs.find((t) => t.id === get().activeId);
      if (tab) set({ activeId: tab.id });
    }
  },

  open(url = NEW_TAB, { focus = true, isPrivate = false, after } = {}) {
    // Un onglet ouvert depuis un autre reste dans son espace ; sinon, l'espace affiché.
    const opener = after ? get().tabs.find((t) => t.id === after) : undefined;
    const tab = blank(url, isPrivate, opener?.space ?? get().space);
    set((s) => {
      const tabs = [...s.tabs];
      const anchor = after ? tabs.findIndex((t) => t.id === after) : -1;
      // Jamais au milieu des onglets épinglés.
      const pins = tabs.filter((t) => t.pinned).length;
      tabs.splice(anchor >= 0 ? Math.max(anchor + 1, pins) : tabs.length, 0, tab);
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
    if (activeId !== id) return set({ tabs: rest, activeId, closed });
    // Onglet voisin dans le même espace ; s'il n'y en a plus, un nouvel onglet dans cet espace.
    const sameSpace = rest.filter((t) => t.space === tab.space);
    const after = tabs.slice(index + 1).find((t) => t.space === tab.space);
    const before = tabs.slice(0, index).reverse().find((t) => t.space === tab.space);
    const next = after ?? before ?? sameSpace[0];
    if (next) return set({ tabs: rest, activeId: next.id, closed });
    const fresh = blank(NEW_TAB, false, tab.space);
    set({ tabs: [...rest, fresh], activeId: fresh.id, closed });
  },

  reopen() {
    const last = get().closed.at(-1);
    if (!last) return;
    set((s) => ({ closed: s.closed.slice(0, -1) }));
    get().open(last.url);
  },

  activate(id) {
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab) return;
    // Onglet d'un autre espace (palette, lien) : on passe dans son espace.
    if (tab.space !== get().space) {
      lastActive.set(get().space, get().activeId);
      currentSpace = tab.space;
      set({ space: tab.space, activeId: id });
    } else set({ activeId: id });
  },

  cycle(dir) {
    const { tabs, activeId, space } = get();
    const list = tabs.filter((t) => t.space === space);
    const i = list.findIndex((t) => t.id === activeId);
    if (list.length) set({ activeId: list[(i + dir + list.length) % list.length].id });
  },

  move(id, toIndex) {
    set((s) => {
      const tabs = [...s.tabs];
      const from = tabs.findIndex((t) => t.id === id);
      if (from < 0) return s;
      const [tab] = tabs.splice(from, 1);
      // Les épinglés restent entre eux, en tête ; les autres, après eux.
      const pins = tabs.filter((t) => t.pinned).length;
      const at = tab.pinned ? Math.min(toIndex, pins) : Math.max(toIndex, pins);
      tabs.splice(Math.max(0, Math.min(at, tabs.length)), 0, tab);
      return { tabs };
    });
  },

  go(id, input) {
    get().load(id, resolveInput(input, useSettings.getState().searchEngine));
  },

  load(id, url) {
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab) return;
    // Lecteur PDF d'Explore : au bureau pour l'instant (sur mobile, le fichier se télécharge).
    if (!isMobileTauri && useSettings.getState().pdfViewer && isPdfUrl(url)) url = pdfViewerUrl(url);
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

  adopt(id, url, opener) {
    const parent = get().tabs.find((t) => t.id === opener);
    const tab = { ...blank(url, parent?.isPrivate ?? false, parent?.space ?? get().space), id, native: true, loading: true };
    set((s) => {
      const tabs = [...s.tabs];
      const anchor = tabs.findIndex((t) => t.id === opener);
      const pins = tabs.filter((t) => t.pinned).length;
      tabs.splice(anchor >= 0 ? Math.max(anchor + 1, pins) : tabs.length, 0, tab);
      return { tabs, activeId: id };
    });
  },

  patch(id, patch) {
    set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
  },

  duplicate(id) {
    const tab = get().tabs.find((t) => t.id === id);
    if (tab) get().open(tab.url, { after: id, isPrivate: tab.isPrivate });
  },

  togglePin(id) {
    set((s) => {
      const tab = s.tabs.find((t) => t.id === id);
      if (!tab) return s;
      const rest = s.tabs.filter((t) => t.id !== id);
      const pins = rest.filter((t) => t.pinned).length;
      const next = { ...tab, pinned: !tab.pinned };
      rest.splice(pins, 0, next);
      return { tabs: rest };
    });
  },

  closeOthers(id) {
    const space = get().tabs.find((t) => t.id === id)?.space;
    for (const t of get().tabs) if (t.id !== id && t.space === space && !t.pinned) get().close(t.id);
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
  patch(id, { native: false, loading: false, asleep: true, color: null, playing: false });
  lazy.add(id);
}
useTabs.subscribe((s, prev) => {
  if (s.activeId !== prev.activeId) {
    wake(s.activeId);
    const partner = s.tabs.find((t) => t.id === s.activeId)?.splitWith;
    if (partner) wake(partner);
  }
  // Sauvegarde de la session (hors navigation privée).
  if (s.spaces !== prev.spaces || s.space !== prev.space) localStorage.setItem(SPACES_KEY, JSON.stringify({ spaces: s.spaces, space: s.space }));
  if (s.tabs !== prev.tabs || s.activeId !== prev.activeId) {
    const visible = s.tabs.filter((t) => !t.isPrivate);
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        urls: visible.map((t) => t.url),
        titles: visible.map((t) => t.title),
        spaces: visible.map((t) => t.space),
        pinned: visible.map((t) => !!t.pinned),
        active: Math.max(0, visible.findIndex((t) => t.id === s.activeId)),
      }),
    );
  }
});

/** Onglets de l'espace affiché, dans l'ordre. */
export const useSpaceTabs = () => {
  const tabs = useTabs((s) => s.tabs);
  const space = useTabs((s) => s.space);
  return tabs.filter((t) => t.space === space);
};

export const useActiveTab = () => useTabs((s) => s.tabs.find((t) => t.id === s.activeId)!);
