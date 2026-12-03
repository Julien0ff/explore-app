/** Normalise un raccourci : Ctrl et Cmd deviennent `mod`, ordre fixe mod+alt+shift+touche. */
export function normalizeCombo(combo: string): string {
  const parts = combo.toLowerCase().split('+').map((p) => p.trim()).filter(Boolean);
  const key = parts.filter((p) => !['ctrl', 'control', 'meta', 'cmd', 'command', 'mod', 'alt', 'option', 'shift'].includes(p)).pop() ?? '';
  const mods = [
    parts.some((p) => ['ctrl', 'control', 'meta', 'cmd', 'command', 'mod'].includes(p)) && 'mod',
    parts.some((p) => p === 'alt' || p === 'option') && 'alt',
    parts.includes('shift') && 'shift',
  ].filter(Boolean);
  return [...mods, key].join('+');
}

export function comboFromEvent(e: KeyboardEvent): string | null {
  if (['Control', 'Meta', 'Shift', 'Alt'].includes(e.key)) return null;
  const key = e.key === ' ' ? 'space' : e.key.toLowerCase();
  return normalizeCombo([e.ctrlKey && 'ctrl', e.metaKey && 'meta', e.altKey && 'alt', e.shiftKey && 'shift', key].filter(Boolean).join('+'));
}

const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);

/** Affichage lisible : « Ctrl+Maj+T » ou « ⌘⇧T ». */
export function prettyCombo(combo: string, lang: 'fr' | 'en'): string {
  const parts = normalizeCombo(combo).split('+');
  const names: Record<string, string> = isMac
    ? { mod: '⌘', alt: '⌥', shift: '⇧', tab: '⇥' }
    : { mod: 'Ctrl', alt: 'Alt', shift: lang === 'fr' ? 'Maj' : 'Shift', tab: 'Tab' };
  const shown = parts.map((p) => names[p] ?? (p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1)));
  return shown.join(isMac ? '' : '+');
}
