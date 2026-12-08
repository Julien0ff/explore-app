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
    id: 'abysse',
    name: { fr: 'Abysse', en: 'Abyss' },
    mode: 'dark',
    vars: { base: '#060a15', surface: '#0a1020', raised: '#111a2e', hover: '#16203a', line: '#151f36', 'line-strong': '#24314f', fg: '#e3e9f4', muted: '#93a0bb', faint: '#5a6785' },
  },
  {
    id: 'graphite',
    name: { fr: 'Graphite', en: 'Graphite' },
    mode: 'dark',
    vars: { base: '#1b1c1f', surface: '#222327', raised: '#2a2b30', hover: '#2f3036', line: '#34363c', 'line-strong': '#45474e', fg: '#e7e6e2', muted: '#a2a2a6', faint: '#6c6d73' },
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
  // On repart de zéro, sauf les marges des barres système et du clavier (mobile), posées à part.
  const kept = ['--sa-top', '--sa-bottom', '--sa-left', '--sa-right', '--kb'].map((k) => [k, root.style.getPropertyValue(k)] as const);
  root.style.cssText = '';
  for (const [k, v] of kept) if (v) root.style.setProperty(k, v);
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
