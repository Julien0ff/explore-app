import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { SearchEngine } from '../lib/url';

export type Mode = 'dark' | 'light' | 'system';
export type TabPosition = 'left' | 'right' | 'top' | 'bottom';
export type Language = 'fr' | 'en';

export const ACCENTS = {
  brass: { fr: 'Laiton', en: 'Brass', dark: '#c9a24b', light: '#8c6a1c' },
  blue: { fr: 'Bleu', en: 'Blue', dark: '#7aa2f7', light: '#2f5fd0' },
  green: { fr: 'Vert', en: 'Green', dark: '#7fbf8e', light: '#2f7d4a' },
  violet: { fr: 'Violet', en: 'Violet', dark: '#a99cf0', light: '#5b45c9' },
  red: { fr: 'Rouge', en: 'Red', dark: '#ec7f76', light: '#b8362e' },
  slate: { fr: 'Ardoise', en: 'Slate', dark: '#b7bcc6', light: '#4a5160' },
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
  | 'toggleSidebar';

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
};

export type QuickLink = { id: string; title: string; url: string };
export type Widget = 'quicklinks' | 'weather' | 'notes' | 'shield';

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
  cloudSync: boolean;
  restoreTabs: boolean;
  readerDark: boolean;
  labs: { splitView: boolean; exploreSearch: boolean };
  onboarded: boolean;
  widgets: Widget[];
  quickLinks: QuickLink[];
  notes: string;
};

const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);

export const DEFAULT_SETTINGS: Settings = {
  language: typeof navigator !== 'undefined' && !navigator.language.startsWith('fr') ? 'en' : 'fr',
  mode: 'dark',
  accent: 'brass',
  themeId: null,
  fontSize: 13,
  tabPosition: 'left',
  sidebarWidth: 232,
  sidebarCollapsed: false,
  windowStyle: isMac ? 'mac' : 'windows',
  showBookmarksBar: false,
  searchEngine: 'google',
  shortcuts: DEFAULT_SHORTCUTS,
  discordPresence: true,
  cloudSync: true,
  restoreTabs: true,
  readerDark: true,
  labs: { splitView: false, exploreSearch: false },
  onboarded: false,
  widgets: ['quicklinks', 'weather', 'shield'],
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
      version: 1,
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Settings>;
        return { ...current, ...p, shortcuts: { ...DEFAULT_SHORTCUTS, ...p.shortcuts }, labs: { ...current.labs, ...p.labs } };
      },
    },
  ),
);

/** Traduction en ligne : t('Texte FR', 'English text'). */
export function useT() {
  const lang = useSettings((s) => s.language);
  return (fr: string, en: string) => (lang === 'fr' ? fr : en);
}
