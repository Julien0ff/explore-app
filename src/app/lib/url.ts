export type SearchEngine = 'google' | 'duckduckgo' | 'bing' | 'brave' | 'ecosia' | 'qwant' | 'explore';

export const SEARCH_ENGINES: Record<SearchEngine, { name: string; url: (q: string) => string }> = {
  google: { name: 'Google', url: (q) => `https://www.google.com/search?q=${q}` },
  duckduckgo: { name: 'DuckDuckGo', url: (q) => `https://duckduckgo.com/?q=${q}` },
  bing: { name: 'Bing', url: (q) => `https://www.bing.com/search?q=${q}` },
  brave: { name: 'Brave Search', url: (q) => `https://search.brave.com/search?q=${q}` },
  ecosia: { name: 'Ecosia', url: (q) => `https://www.ecosia.org/search?q=${q}` },
  qwant: { name: 'Qwant', url: (q) => `https://www.qwant.com/?q=${q}` },
  explore: { name: 'Explore', url: (q) => `explore://search?q=${q}` },
};

export const INTERNAL_PAGES = ['newtab', 'history', 'bookmarks', 'settings', 'passwords', 'vpn', 'downloads', 'search'] as const;
export type InternalPage = (typeof INTERNAL_PAGES)[number];

export const NEW_TAB = 'explore://newtab';

export function isInternal(url: string) {
  return url.startsWith('explore://');
}

export function internalPage(url: string): { page: InternalPage; params: URLSearchParams } | null {
  if (!isInternal(url)) return null;
  const rest = url.slice('explore://'.length);
  const [path, query = ''] = rest.split('?');
  const page = path.replace(/\/+$/, '') as InternalPage;
  if (!INTERNAL_PAGES.includes(page)) return null;
  return { page, params: new URLSearchParams(query) };
}

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const HOSTLIKE = /^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:]+\]|([a-z0-9-]+\.)+[a-z]{2,})(:\d+)?(\/.*)?$/i;

/** Transforme une saisie de la barre d'adresse en URL à charger. */
export function resolveInput(input: string, engine: SearchEngine): string {
  const text = input.trim();
  if (!text) return NEW_TAB;
  if (isInternal(text)) return text;
  if (/^(https?|file):\/\//i.test(text)) return text;
  if (!/\s/.test(text) && HOSTLIKE.test(text)) {
    const local = /^(localhost|\d{1,3}(\.\d{1,3}){3})/.test(text);
    return `${local ? 'http' : 'https'}://${text}`;
  }
  if (SCHEME.test(text) && !/\s/.test(text) && /^(about|data|view-source):/i.test(text)) return text;
  return SEARCH_ENGINES[engine].url(encodeURIComponent(text));
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function faviconOf(url: string): string | null {
  const host = hostOf(url);
  return host && !isInternal(url) ? `https://icons.duckduckgo.com/ip3/${host}.ico` : null;
}

/** Affichage de l'URL : hôte mis en avant, reste atténué. */
export function splitForDisplay(url: string): { host: string; rest: string; secure: boolean } {
  if (isInternal(url)) return { host: url, rest: '', secure: true };
  try {
    const u = new URL(url);
    const rest = (u.pathname === '/' ? '' : u.pathname) + u.search + u.hash;
    return { host: u.hostname.replace(/^www\./, ''), rest, secure: u.protocol === 'https:' };
  } catch {
    return { host: url, rest: '', secure: false };
  }
}

export function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}
