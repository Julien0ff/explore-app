import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { SearchEngine } from '../lib/url';

export type Mode = 'dark' | 'light' | 'system';
export type TabPosition = 'left' | 'right' | 'top' | 'bottom';
export type Language = 'fr' | 'en';

export const ACCENTS = {
  explore: { fr: 'Bleu Explore', en: 'Explore blue', dark: '#5b95ff', light: '#1f5ad6' },
  lagoon: { fr: 'Lagon', en: 'Lagoon', dark: '#4cc3d6', light: '#0d7a8f' },
  green: { fr: 'Vert', en: 'Green', dark: '#6fcf97', light: '#1f7a45' },
  violet: { fr: 'Violet', en: 'Violet', dark: '#a99cf0', light: '#5b45c9' },
  amber: { fr: 'Ambre', en: 'Amber', dark: '#e9b04f', light: '#9a6510' },
  red: { fr: 'Corail', en: 'Coral', dark: '#f0806f', light: '#b8362e' },
} as const;
export type Accent = keyof typeof ACCENTS;

export type ActionId =
  | 'newTab'
  | 'closeTab'
  | 'reopenTab'
  | 'focusUrl'
  | 'reloadTab'
  | 'newPrivateTab'
  | 'commandPalette'
  | 'bookmarkPage'
  | 'history'
  | 'downloads'
  | 'nextTab'
  | 'prevTab'
  | 'saveSession'
  | 'restoreSession'
  | 'pictureInPicture'
  | 'toggleSidebar'
  | 'screenshot';

/** `mod` = Ctrl (Windows/Linux) ou Cmd (macOS). */
export const DEFAULT_SHORTCUTS: Record<ActionId, string> = {
  newTab: 'mod+t',
  closeTab: 'mod+w',
  reopenTab: 'mod+shift+t',
  focusUrl: 'mod+l',
  reloadTab: 'mod+r',
  newPrivateTab: 'mod+shift+p',
  commandPalette: 'mod+k',
  bookmarkPage: 'mod+d',
  history: 'mod+h',
  downloads: 'mod+j',
  nextTab: 'mod+tab',
  prevTab: 'mod+shift+tab',
  saveSession: 'mod+shift+s',
  restoreSession: 'mod+shift+r',
  pictureInPicture: 'mod+shift+e',
  toggleSidebar: 'mod+shift+b',
  screenshot: 'mod+shift+x',
};

export type QuickLink = { id: string; title: string; url: string };
export type Widget = 'clock' | 'quicklinks' | 'weather' | 'notes' | 'shield';

export type Settings = {
  language: Language;
  mode: Mode;
  accent: Accent;
  themeId: string | null;
  fontSize: number;
  tabPosition: TabPosition;
  sidebarWidth: number;
  sidebarCollapsed: boolean;
  windowStyle: 'mac' | 'windows';
  showBookmarksBar: boolean;
  searchEngine: SearchEngine;
  shortcuts: Record<ActionId, string>;
  discordPresence: boolean;
  savePasswords: boolean;
  /** Lecteur PDF d'Explore (bureau) ; coupé, les PDF passent par le moteur web ou se téléchargent. */
  pdfViewer: boolean;
  ambient: boolean;
  /** Page web présentée en carte, détachée du cadre de la fenêtre. */
  cardLayout: boolean;
  /** Sites où le bouclier est coupé (hôtes sans « www. ») : ceux qui cassent avec le bloqueur. */
  shieldOff: string[];
  /** Dernière version lancée : la carte « Quoi de neuf » s'affiche une fois après une mise à jour. */
  seenVersion: string | null;
  /** Mises à jour installées sans rien demander (bureau) ou téléchargées d'elles-mêmes (Android). */
  autoUpdate: boolean;
  /** Barre d'adresse : le domaine seul, centré ; l'adresse complète au survol et au clic. */
  compactAddress: boolean;
  cloudSync: boolean;
  /** Onglets ouverts ici visibles sur les autres appareils du compte (et les leurs, ici). */
  shareTabs: boolean;
  /** Nom de cet appareil pour les autres ; vide : nom par défaut (« PC Windows », « iPhone »…). */
  deviceName: string;
  /** Onglets des autres appareils : sous les onglets (`list`) ou derrière un bouton de la barre d'outils (`button`). */
  devicesView: 'list' | 'button';
  restoreTabs: boolean;
  /** Minutes d'inactivité avant de mettre un onglet en veille (0 : jamais). */
  sleepAfter: number;
  readerDark: boolean;
  labs: { splitView: boolean };
  onboarded: boolean;
  widgets: Widget[];
  quickLinks: QuickLink[];
  notes: string;
};

const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);

export const DEFAULT_SETTINGS: Settings = {
  language: typeof navigator !== 'undefined' && !navigator.language.startsWith('fr') ? 'en' : 'fr',
  mode: 'dark',
  accent: 'explore',
  themeId: null,
  fontSize: 13,
  tabPosition: 'left',
  sidebarWidth: 232,
  sidebarCollapsed: false,
  windowStyle: isMac ? 'mac' : 'windows',
  showBookmarksBar: false,
  searchEngine: 'explore',
  shortcuts: DEFAULT_SHORTCUTS,
  discordPresence: true,
  savePasswords: true,
  pdfViewer: true,
  ambient: true,
  cardLayout: false,
  autoUpdate: false,
  seenVersion: null,
  shieldOff: [],
  compactAddress: true,
  cloudSync: true,
  shareTabs: true,
  deviceName: '',
  devicesView: 'list',
  restoreTabs: true,
  sleepAfter: 30,
  readerDark: true,
  labs: { splitView: false },
  onboarded: false,
  widgets: ['clock', 'quicklinks', 'weather', 'shield'],
  quickLinks: [
    { id: 'yt', title: 'YouTube', url: 'https://www.youtube.com' },
    { id: 'wiki', title: 'Wikipédia', url: 'https://fr.wikipedia.org' },
    { id: 'gh', title: 'GitHub', url: 'https://github.com' },
    { id: 'reddit', title: 'Reddit', url: 'https://www.reddit.com' },
  ],
  notes: '',
};

type SettingsStore = Settings & {
  set: (patch: Partial<Settings>) => void;
  reset: () => void;
};

export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      set: (patch) => set(patch),
      reset: () => set({ ...DEFAULT_SETTINGS, onboarded: true }),
    }),
    {
      name: 'explore:settings',
      version: 2,
      // 2 : la page en carte (marges et angles droits autour du site sur PC) n'est plus activée d'office.
      migrate: (persisted, version) => (version < 2 ? { ...(persisted as object), cardLayout: false } : persisted) as SettingsStore,
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Settings>;
        // Les accents de la 2.0 (laiton, ardoise…) n'existent plus : retour au bleu Explore.
        const accent = p.accent && p.accent in ACCENTS ? p.accent : current.accent;
        return { ...current, ...p, accent, shortcuts: { ...DEFAULT_SHORTCUTS, ...p.shortcuts }, labs: { ...current.labs, ...p.labs } };
      },
    },
  ),
);

/** Traduction en ligne : t('Texte FR', 'English text'). */
export function useT() {
  const lang = useSettings((s) => s.language);
  return (fr: string, en: string) => (lang === 'fr' ? fr : en);
}
