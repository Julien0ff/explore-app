/** Pont vers le plugin explore-tabs (Kotlin) : pages des sites, place de l'interface, barres système. */
import { addPluginListener, invoke } from '@tauri-apps/api/core';
import type { TabAction } from '../native';
import type { UiLayout } from './bar';

export type { UiLayout } from './bar';

/** Téléphone ou tablette ; l'iPad se présente comme un Mac, mais tactile. */
export const isTouchDevice = () =>
  /Android|iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export const isMobileTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window && isTouchDevice();

export type Insets = {
  top: number;
  bottom: number;
  left: number;
  right: number;
};

export type TabEvents = {
  loading: { id: string; url: string };
  loaded: { id: string; url: string };
  /** Adresse changée sans rechargement (applications web, ancres). */
  url: { id: string; url: string };
  title: { id: string; title: string };
  scroll: { id: string; direction: 'up' | 'down'; atTop: boolean };
  /** Retour Android que l'interface doit traiter (panneau ouvert, début de l'historique). */
  back: Record<string, never>;
  /** Le site a ouvert une fenêtre (target=_blank, window.open) : un onglet natif existe déjà sous cet id. */
  opened: { id: string; url: string; opener: string };
  /** Le site a demandé à fermer sa fenêtre (window.close). */
  closed: { id: string };
  insets: Insets;
  /** Requêtes bloquées par le bloqueur de pubs depuis le lancement. */
  blocked: { count: number };
  /** Lien reçu d'une autre app (lien web, partage, retour de connexion) pendant que l'app tourne. */
  link: { url: string };
  /** Téléchargement commencé, fini ou raté ; `path` : download:<id> (gestionnaire d'Android) ou content:<uri> (fichier créé par la page). */
  download: { tab: string; url: string; filename: string; state: 'progressing' | 'completed' | 'failed'; path: string | null; size: number | null };
  /** Recherche dans la page (Android) : résultat affiché (à partir de 1) et nombre de résultats. */
  found: { id: string; active: number; count: number };
  /** Appui long sur un lien ou une image (Android) : l'interface propose ses choix. */
  longpress: { id: string; url: string | null; title: string | null; image: string | null };
  /** Choix du menu d'appui long d'iOS : ouvrir le lien dans un nouvel onglet, derrière, ou en privé. */
  linkopen: { id: string; url: string; mode: 'tab' | 'background' | 'private' };
  /** Mise à jour d'Explore (Android) : téléchargement, autorisation d'installer demandée, installeur ouvert. */
  update: { state: 'downloading' | 'permission' | 'installing' | 'failed' };
};

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

const plugin = (cmd: string) => `plugin:explore-tabs|${cmd}`;

/** Le contrat de `native.tabs` (PC) branché sur le plugin mobile. */
export function createNativeTabs(call: Invoke) {
  return {
    open: (id: string, url: string, isPrivate: boolean) => call<void>(plugin('open'), { id, url, incognito: isPrivate }),
    navigate: (id: string, url: string) => call<void>(plugin('navigate'), { id, url }),
    close: (id: string) => call<void>(plugin('close'), { id }),
    url: (id: string) => call<{ url: string | null }>(plugin('url'), { id }).then((r) => r?.url ?? null),
    /** Sur mobile, une seule page est montrée à la fois : voir `tabsMobile.show`. */
    layout: () => Promise.resolve(),
    action: (id: string, action: TabAction) => {
      if (action.type === 'back' || action.type === 'forward' || action.type === 'reload' || action.type === 'stop') {
        return call<void>(plugin('action'), { id, type: action.type });
      }
      return Promise.resolve();
    },
    clearData: () => Promise.resolve(),
    fill: () => Promise.resolve(),
    ambient: () => Promise.resolve<string | null>(null),
    playing: () => Promise.resolve(false),
  };
}

const call: Invoke = (cmd, args) => (isMobileTauri ? invoke(cmd, args) : Promise.resolve(undefined as never));

/** Commandes propres au mobile. */
export const tabsMobile = {
  /** Montre la page de cet onglet ; sans id, aucune (page interne peinte par l'interface). */
  show: (id?: string) => call<void>(plugin('show'), id ? { id } : {}),
  /** Miniature JPEG (data URL) de la page affichée. */
  capture: (id: string) => call<{ data: string | null } | undefined>(plugin('capture'), { id }).then((r) => r?.data ?? null),
  setUi: (layout: UiLayout) => call<void>(plugin('set_ui'), layout),
  /** Fond de la barre d'état et couleur de ses icônes. */
  chrome: (color: string, light: boolean) => call<void>(plugin('chrome'), { color, light }),
  insets: () => call<Insets | undefined>(plugin('insets'), {}),
  /** Bouton retour de l'îlot : page précédente du site. Faux s'il n'y en a pas (l'interface décide alors). */
  back: () => call<{ handled: boolean } | undefined>(plugin('back'), { fromUi: true }).then((r) => r?.handled ?? false),
  /** Zone où les sites sont floutés, sous l'interface (Android 12 et plus). */
  glass: (zone: UiLayout) => call<void>(plugin('glass'), zone),
  /** L'interface est affichée : l'écran de lancement d'Android peut s'effacer. */
  ready: () => call<void>(plugin('ready'), {}),
  /** Domaines du bouclier (mêmes que sur PC) : le plugin bloque les requêtes des pages vers eux. */
  shieldExceptions: (sites: string[]) => call<void>(plugin('shield_exceptions'), { sites }),
  /** Pubs bloquées sur la page de cet onglet ; null si le système ne les compte pas (iPhone). */
  pageBlocked: (id: string) => call<{ blocked: number | null }>(plugin('page_blocked'), { id }).then((r) => r?.blocked ?? null),
  blocklist: (enabled: boolean, domains: string[]) => call<{ blocked: number } | undefined>(plugin('blocklist'), { enabled, domains }).then((r) => r?.blocked ?? 0),
  /** Liens reçus au lancement ; les suivants arrivent par l'évènement link. */
  takeLinks: () => call<{ links: string[] } | undefined>(plugin('take_links'), {}).then((r) => r?.links ?? []),
  /** Ouvre une page https dans un autre navigateur (connexion Google : refusée dans une vue web). */
  openOutside: (url: string) => call<void>(plugin('open_outside'), { url }),
  openDownload: (path: string) => call<void>(plugin('open_download'), { path }),
  /** Feuille de partage d'Android pour cette page. */
  share: (url: string, title: string) => call<void>(plugin('share'), { url, title }),
  /** Télécharge l'APK d'une release puis ouvre l'installeur d'Android (Android seulement). */
  installUpdate: (url: string) => call<void>(plugin('install_update'), { url }),
  defaultBrowserStatus: () =>
    call<{ supported: boolean; isDefault: boolean } | undefined>(plugin('default_browser_status'), {}).then((r) => r ?? { supported: false, isDefault: false }),
  defaultBrowserSet: () => call<void>(plugin('default_browser_set'), {}),
  /** Recherche dans la page. iPhone : ouvre la barre de recherche du système (`native`). */
  find: (id: string, query: string) => call<{ native?: boolean } | undefined>(plugin('find'), { id, query }).then((r) => r?.native === true),
  findNext: (id: string, forward: boolean) => call<void>(plugin('find_next'), { id, forward }),
  findClear: (id: string) => call<void>(plugin('find_clear'), { id }),
  /** Vidéo de la page en fenêtre flottante ; faux s'il n'y a pas de vidéo. */
  pip: (id: string) => call<{ ok: boolean } | undefined>(plugin('pip'), { id }).then((r) => r?.ok === true),
  /** Télécharge une adresse comme si la page l'avait demandé (image d'un appui long). */
  download: (id: string, url: string) => call<void>(plugin('download'), { id, url }),
  /** Passe l'app en arrière-plan (retour Android sans rien à fermer). */
  minimize: () => call<void>(plugin('minimize'), {}),
  async on<K extends keyof TabEvents>(event: K, cb: (payload: TabEvents[K]) => void): Promise<() => void> {
    if (!isMobileTauri) return () => {};
    const listener = await addPluginListener<TabEvents[K]>('explore-tabs', event, cb);
    return () => void listener.unregister();
  },
};

export const nativeTabsMobile = createNativeTabs(call);
