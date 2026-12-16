/**
 * Pont vers le backend Rust (src-tauri). Toute la communication native passe ici.
 * Hors Tauri (aperçu dans un navigateur, tests), les appels sont des no-op.
 */
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { isMobileTauri, nativeTabsMobile, tabsMobile } from './mobile/bridge';

export type WebResult = { title: string; url: string; snippet: string };

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

function call<T>(cmd: string, args?: Record<string, unknown>, fallback?: T): Promise<T> {
  if (!isTauri) return Promise.resolve(fallback as T);
  return invoke<T>(cmd, args);
}

export type TabRect = { id: string; x: number; y: number; width: number; height: number };

export type TabAction =
  | { type: 'back' | 'forward' | 'reload' | 'stop' | 'focus' | 'devtools' | 'pictureInPicture' }
  | { type: 'zoom'; level: number }
  | { type: 'mute'; muted: boolean }
  | { type: 'reader'; dark: boolean }
  | { type: 'find'; query: string; backwards: boolean };

export type ShieldInfo = { enabled: boolean; blocked: number; list_size: number; user_domains: string[] };
export type Answer = { heading: string; text: string; source: string; url: string; image: string | null };
export type DefaultBrowserStatus = { supported: boolean; isDefault: boolean; pdfDefault?: boolean };
export type Weather = { city: string; temperature: number; code: number };

/** Onglets du PC : une webview native par onglet, placée par rectangles. */
const desktopTabs = {
  open: (id: string, url: string, isPrivate: boolean) => call<void>('tab_open', { id, url, private: isPrivate }),
  navigate: (id: string, url: string) => call<void>('tab_navigate', { id, url }),
  close: (id: string) => call<void>('tab_close', { id }),
  url: (id: string) => call<string | null>('tab_url', { id }, null),
  layout: (visible: TabRect[]) => call<void>('tabs_layout', { visible, scale: window.devicePixelRatio }),
  action: (id: string, action: TabAction) => call<void>('tab_action', { id, action }),
  clearData: () => call<void>('clear_browsing_data'),
  fill: (id: string, site: string, username: string, password: string) => call<void>('tab_fill', { id, site, username, password }),
  /** Couleur dominante de la page (`#rrggbb`), pour l'éclairage ambiant. */
  ambient: (id: string) => call<string | null>('tab_ambient', { id }, null),
  /** Vrai si une vidéo ou un son joue dans l'onglet (on ne le met pas en veille). */
  playing: (id: string) => call<boolean>('tab_playing', { id }, false),
};

export type NativeTabs = typeof desktopTabs;

/** Sur Android et iPhone, les mêmes appels passent par le plugin explore-tabs. */
const tabs: NativeTabs = isMobileTauri ? nativeTabsMobile : desktopTabs;

export const native = {
  tabs,
  shield: {
    info: () => call<ShieldInfo>('shield_info', undefined, { enabled: true, blocked: 0, list_size: 0, user_domains: [] }),
    setEnabled: (enabled: boolean) => call<void>('shield_set_enabled', { enabled }),
    block: (domain: string) => call<void>('shield_block_domain', { domain }),
    unblock: (domain: string) => call<void>('shield_unblock_domain', { domain }),
    /** Sites où le bouclier est coupé. */
    setExceptions: (sites: string[]) => call<void>('shield_set_exceptions', { sites }),
    /** Page affichée (hôte, null pour une page interne) : l'exception et le compteur de page la suivent. */
    setPage: (host: string | null) => call<void>('shield_set_page', { host }),
    pageBlocked: () => call<number>('shield_page_blocked', undefined, 0),
    /** Mobile : état et liste complète, pour le bloqueur du plugin. */
    domains: () => call<{ enabled: boolean; domains: string[] }>('shield_domains', undefined, { enabled: false, domains: [] }),
  },
  vpn: {
    set: (country: string | null) => call<void>('vpn_set', { country }),
    ping: () => call<[string, number | null][]>('vpn_ping', undefined, []),
  },
  search: {
    /** Recherche web d'Explore (plusieurs index, fusionnés et classés) ; null si aucun n'a répondu. */
    web: (query: string, region: string) => call<WebResult[] | null>('search_web', { query, region }, null),
    vertical: <T>(query: string, kind: 'images' | 'videos' | 'news', region: string) => call<T[]>('search_vertical', { query, kind, region }, []),
    answer: (query: string, lang: string) => call<Answer | null>('search_answer', { query, lang }, null),
    suggest: (query: string) => call<string[]>('search_suggest', { query }, []),
  },
  vault: {
    load: <T>() => call<T[]>('vault_load', undefined, []),
    save: <T>(entries: T[]) => call<void>('vault_save', { entries }),
  },
  weather: () => call<Weather | null>('weather', undefined, null),
  feedback: (message: string) => call<void>('feedback_send', { message }),
  /** Version plus récente publiée sur GitHub, avec l'adresse de son fichier (« _android.apk »), ou null. */
  latestRelease: (suffix: string) => call<{ version: string; url: string } | null>('latest_release', { suffix }, null),
  /** Liens explore:// reçus au lancement, avant que l'interface écoute. */
  pendingLinks: () => call<string[]>('take_deep_links', undefined, []),
  defaultBrowser: {
    status: (): Promise<DefaultBrowserStatus> =>
      isMobileTauri ? tabsMobile.defaultBrowserStatus() : call<DefaultBrowserStatus>('default_browser_status', undefined, { supported: false, isDefault: false }),
    /** Déclare Explore comme navigateur ; le système demande ensuite à l'utilisateur de confirmer. */
    /** `pdf` : Explore aussi pour les fichiers PDF (bureau). */
    set: (pdf = false) => (isMobileTauri ? tabsMobile.defaultBrowserSet() : call<void>('default_browser_set', { pdf })),
  },
  presence: (enabled: boolean) => call<void>('presence_set', { enabled }),
  importBookmarks: () => call<string | null>('import_bookmarks_file', undefined, null),

  async openExternal(url: string) {
    if (!isTauri) return void window.open(url, '_blank');
    // Android : jamais Explore lui-même (navigateur par défaut) ; Google refuse les connexions dans une vue web.
    if (isMobileTauri && url.startsWith('https://')) return tabsMobile.openOutside(url);
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(url);
  },
  async reveal(path: string) {
    if (!isTauri) return;
    const { revealItemInDir } = await import('@tauri-apps/plugin-opener');
    await revealItemInDir(path);
  },
  async openPath(path: string) {
    if (!isTauri) return;
    if (path.startsWith('download:') || path.startsWith('content:')) return tabsMobile.openDownload(path);
    const { openPath } = await import('@tauri-apps/plugin-opener');
    await openPath(path);
  },
  async version() {
    if (!isTauri) return 'dev';
    const { getVersion } = await import('@tauri-apps/api/app');
    return getVersion();
  },
};

/** Captures d'écran : les images passent en binaire brut (PNG), sans JSON. */
export const capture = {
  take: (id: string, full: boolean) =>
    isTauri ? invoke<ArrayBuffer>('tab_capture', { id, full }).then((b) => new Uint8Array(b)) : Promise.reject(new Error('Disponible dans l’application')),
  copy: (png: Uint8Array) => invoke<void>('capture_copy', png),
  save: (png: Uint8Array) => invoke<string>('capture_save', png),
  reveal: (path: string) => call<void>('capture_reveal', { path }),
};

/** Lecteur PDF : le fichier arrive et repart en binaire brut. */
export const pdf = {
  fetch: (url: string) =>
    isTauri ? invoke<ArrayBuffer>('pdf_fetch', { url }).then((b) => new Uint8Array(b)) : fetch(url).then((r) => r.arrayBuffer()).then((b) => new Uint8Array(b)),
  /** Boîte « Enregistrer sous » ; le chemin choisi, ou null si annulé. Bureau seulement. */
  save: (bytes: Uint8Array, name: string) => invoke<string | null>('pdf_save', bytes, { headers: { 'x-name': encodeURIComponent(name) } }),
  /** Choisit un PDF sur le disque ; l'adresse de sa page dans le lecteur. */
  pick: () => call<string | null>('pdf_pick', undefined, null),
  canSave: isTauri && !isMobileTauri,
  /** Le moteur web envoie (ou non) les liens PDF au lecteur. */
  setViewer: (enabled: boolean) => (isTauri && !isMobileTauri ? invoke<void>('pdf_viewer_set', { enabled }) : Promise.resolve()),
};

export const win = {
  async current() {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    return getCurrentWindow();
  },
  minimize: () => isTauri && win.current().then((w) => w.minimize()),
  toggleMaximize: () => isTauri && win.current().then((w) => w.toggleMaximize()),
  startDragging: () => isTauri && win.current().then((w) => w.startDragging()),
  close: () => isTauri && win.current().then((w) => w.close()),
  setTheme: (theme: 'light' | 'dark' | null) => isTauri && win.current().then((w) => w.setTheme(theme)),
};

export type NativeEvents = {
  'tab:loading': { id: string; url: string };
  'tab:loaded': { id: string; url: string };
  'tab:title': { id: string; title: string; url?: string };
  'tab:internal': { id: string; url: string };
  'tab:open': { url: string; opener: string };
  'tab:shortcut': string;
  download: { url: string; path?: string; filename: string; state: 'progressing' | 'completed' | 'failed'; size?: number | null };
  /** Windows : avancement d'un téléchargement, deux fois par seconde au plus. */
  'download:progress': { url: string; received: number; total: number | null };
  'shield:stats': number;
  /** Mobile : la liste distante du bouclier vient d'arriver, à renvoyer au plugin. */
  'shield:list': null;
  'vpn:down': null;
  'password:fill': { id: string; site: string };
  'password:offer': { id: string; site: string; username: string | null; password: string | null };
  'deep-link': string;
};

export function on<K extends keyof NativeEvents>(event: K, handler: (payload: NativeEvents[K]) => void): () => void {
  if (!isTauri) return () => {};
  let unlisten: UnlistenFn | undefined;
  let cancelled = false;
  listen<NativeEvents[K]>(event, (e) => handler(e.payload)).then((fn) => {
    if (cancelled) fn();
    else unlisten = fn;
  });
  return () => {
    cancelled = true;
    unlisten?.();
  };
}
