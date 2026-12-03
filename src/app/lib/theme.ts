import { ACCENTS, useSettings, type Settings } from '../store/settings';
import { win } from '../native';

/** Thèmes complets : ils remplacent les surfaces, l'accent reste réglable. */
export type Theme = {
  id: string;
  name: { fr: string; en: string };
  mode: 'dark' | 'light';
  vars: Partial<Record<'base' | 'surface' | 'raised' | 'hover' | 'line' | 'line-strong' | 'fg' | 'muted' | 'faint', string>>;
};

export const THEMES: Theme[] = [
  {
    id: 'encre',
    name: { fr: 'Encre', en: 'Ink' },
    mode: 'dark',
    vars: { base: '#14171c', surface: '#1a1e25', raised: '#222731', hover: '#272d38', line: '#2c323d', 'line-strong': '#3b4350', fg: '#e3e6ea', muted: '#9aa2ae', faint: '#646c78' },
  },
  {
    id: 'foret',
    name: { fr: 'Forêt', en: 'Forest' },
    mode: 'dark',
    vars: { base: '#171b18', surface: '#1d221e', raised: '#252b26', hover: '#2b322c', line: '#313932', 'line-strong': '#414b42', fg: '#e2e6e0', muted: '#9ba59b', faint: '#667066' },
  },
  {
    id: 'charbon',
    name: { fr: 'Charbon', en: 'Coal' },
    mode: 'dark',
    vars: { base: '#000000', surface: '#0d0d0e', raised: '#18181a', hover: '#202023', line: '#242427', 'line-strong': '#36363a', fg: '#ececec', muted: '#9c9c9f', faint: '#636366' },
  },
  {
    id: 'papier',
    name: { fr: 'Papier', en: 'Paper' },
    mode: 'light',
    vars: { base: '#efeeea', surface: '#fbfaf7', raised: '#e6e4de', hover: '#dedbd4', line: '#d6d3cb', 'line-strong': '#c2beb4', fg: '#22211e', muted: '#5f5c55', faint: '#8f8b82' },
  },
  {
    id: 'givre',
    name: { fr: 'Givre', en: 'Frost' },
    mode: 'light',
    vars: { base: '#eef2f6', surface: '#ffffff', raised: '#e3e9ef', hover: '#d9e1e9', line: '#d3dbe3', 'line-strong': '#bcc7d2', fg: '#17202b', muted: '#536170', faint: '#8794a2' },
  },
];

function resolveMode(s: Settings): 'dark' | 'light' {
  const theme = THEMES.find((t) => t.id === s.themeId);
  if (theme) return theme.mode;
  if (s.mode === 'system') return matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  return s.mode;
}

export function applyTheme(s: Settings = useSettings.getState()) {
  const root = document.documentElement;
  const mode = resolveMode(s);
  root.dataset.mode = mode;
  root.lang = s.language;
  root.style.cssText = '';
  const theme = THEMES.find((t) => t.id === s.themeId);
  for (const [k, v] of Object.entries(theme?.vars ?? {})) root.style.setProperty(`--${k}`, v);
  root.style.setProperty('--accent', ACCENTS[s.accent][mode]);
  root.style.setProperty('--ui-scale', `${s.fontSize}px`);
  void win.setTheme(s.mode === 'system' && !theme ? null : mode);
}

export function watchTheme() {
  applyTheme();
  useSettings.subscribe((s, prev) => {
    if (s.mode !== prev.mode || s.accent !== prev.accent || s.themeId !== prev.themeId || s.fontSize !== prev.fontSize || s.language !== prev.language)
      applyTheme(s);
  });
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => applyTheme());
}
