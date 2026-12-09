/** Ce qu'Explore fait d'un lien ou d'un texte reçu d'une autre app (voir IncomingLink.kt). */
export type Incoming =
  | { kind: 'auth'; href: string }
  /** Raccourcis de l'icône (Android) : nouvel onglet, onglet privé, recherche (adresse ouverte). */
  | { kind: 'shortcut'; action: 'new-tab' | 'private-tab' | 'search' }
  | { kind: 'open'; url: string }
  /** Tapé dans la barre d'adresse : site ou recherche. */
  | { kind: 'go'; text: string }
  /** Toujours une recherche (texte qui ressemble à un autre type de lien). */
  | { kind: 'search'; text: string };

export function incoming(raw: string): Incoming | null {
  const text = raw.trim();
  if (!text) return null;
  if (/^explore:\/\/auth\b/i.test(text)) return { kind: 'auth', href: text };
  const shortcut = /^explore:\/\/(new-tab|private-tab|search)\/?$/i.exec(text);
  if (shortcut) return { kind: 'shortcut', action: shortcut[1].toLowerCase() as 'new-tab' | 'private-tab' | 'search' };
  if (/^explore:\/\/open\b/i.test(text)) {
    const target = new URLSearchParams(text.slice(text.indexOf('?') + 1 || text.length)).get('url') ?? '';
    return /^https?:\/\//i.test(target) ? { kind: 'open', url: target } : null;
  }
  if (/^explore:/i.test(text)) return null;
  if (/^https?:\/\//i.test(text)) return { kind: 'open', url: text };
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/\s/.test(text) && !/^[^:]+:\d+(\/|$)/.test(text)) return { kind: 'search', text };
  return { kind: 'go', text };
}

/**
 * L'onglet n'a servi qu'à recevoir un fichier (lien direct vers un PDF, une archive…) : sa page est
 * le fichier lui-même, ou elle n'a jamais affiché de titre. On le ferme après le début du téléchargement.
 */
export function fileOnlyTab(tab: { url: string; title: string; loading: boolean }, fileUrl: string) {
  return tab.url === fileUrl || (tab.loading && !tab.title);
}
