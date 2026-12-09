import { useEffect } from 'react';
import { useLibrary } from '../store/library';
import { useSettings } from '../store/settings';
import { sleepTab, useTabs, type Tab } from '../store/tabs';
import { useThumbs } from '../store/thumbs';
import { isInternal } from '../lib/url';
import { tabsMobile, type Insets } from './bridge';
import { closeWindow, openers } from './popups';
import { toSleep } from './session';


/** Page de site à montrer pour cet onglet (aucune pour une page interne ou un onglet sans page). */
const shownFor = (tab: Tab | undefined) => (tab && !isInternal(tab.url) && tab.native ? tab.id : undefined);

function applyInsets(i: Insets | undefined) {
  if (!i) return;
  const root = document.documentElement.style;
  root.setProperty('--sa-top', `${i.top}px`);
  root.setProperty('--sa-bottom', `${i.bottom}px`);
  root.setProperty('--sa-left', `${i.left}px`);
  root.setProperty('--sa-right', `${i.right}px`);
}

/** Barre d'état à la couleur de fond du thème (lue sur la page, après application du thème). */
function pushChrome() {
  requestAnimationFrame(() => {
    const root = document.documentElement;
    const base = getComputedStyle(root).getPropertyValue('--base').trim();
    if (/^#[0-9a-f]{6}$/i.test(base)) void tabsMobile.chrome(base, root.dataset.mode === 'light');
  });
}

function base64ToBytes(dataUrl: string) {
  const bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Garde la miniature d'un onglet web pour la vue des onglets (sa page doit être affichée). */
export function captureThumb(id: string) {
  const tab = useTabs.getState().tabs.find((t) => t.id === id);
  if (!tab?.native || isInternal(tab.url)) return Promise.resolve();
  return tabsMobile.capture(id).then((data) => (data ? useThumbs.getState().save(id, base64ToBytes(data), tab.isPrivate ? undefined : tab.url) : undefined));
}

/**
 * Relie le plugin explore-tabs au magasin des onglets : évènements des pages, page montrée,
 * pages libérées au-delà de la limite, miniatures, barres système.
 */
export function useMobileTabs() {
  useEffect(() => {
    const tabs = () => useTabs.getState();
    const known = (id: string) => tabs().tabs.find((t) => t.id === id);
    const library = () => useLibrary.getState();
    let alive = true;
    let offs: (() => void)[] = [];

    // Onglets rouverts au lancement : leurs miniatures de la dernière fois.
    for (const t of tabs().tabs) if (!t.isPrivate && !isInternal(t.url)) void useThumbs.getState().restore(t.id, t.url);
    void Promise.all([
      tabsMobile.on('loading', ({ id, url }) => known(id) && tabs().patch(id, { loading: true, url })),
      tabsMobile.on('loaded', ({ id, url }) => {
        const tab = known(id);
        if (!tab) return;
        tabs().patch(id, { loading: false, url });
        if (!tab.isPrivate) library().visit(url, tab.title);
      }),
      tabsMobile.on('url', ({ id, url }) => known(id) && known(id)!.url !== url && tabs().patch(id, { url })),
      tabsMobile.on('title', ({ id, title }) => {
        const tab = known(id);
        if (!tab) return;
        tabs().patch(id, { title });
        if (!tab.isPrivate) library().retitle(tab.url, title);
      }),
      tabsMobile.on('opened', ({ id, url, opener }) => {
        openers.set(id, opener);
        tabs().adopt(id, url, opener);
      }),
      tabsMobile.on('closed', ({ id }) => closeWindow(id)),
      tabsMobile.on('insets', applyInsets),
    ]).then((fns) => {
      if (!alive) return fns.forEach((off) => off());
      offs = fns;
    });
    // Barres système : demandées tout de suite, puis de nouveau un peu plus tard et à chaque
    // changement de taille (le premier passage des insets peut arriver après le démarrage).
    const askInsets = () => void tabsMobile.insets().then(applyInsets);
    askInsets();
    const later = [300, 1200].map((ms) => window.setTimeout(askInsets, ms));
    window.addEventListener('resize', askInsets);

    // Page montrée : celle de l'onglet actif. Avant de le quitter, sa miniature.
    let shown: string | undefined;
    const recent: string[] = [];
    const sync = () => {
      const { tabs: list, activeId } = tabs();
      const active = list.find((t) => t.id === activeId);
      const next = shownFor(active);
      if (next !== shown) {
        if (shown) void captureThumb(shown);
        shown = next;
        void tabsMobile.show(next);
      }
      if (recent[0] !== activeId) {
        const i = recent.indexOf(activeId);
        if (i >= 0) recent.splice(i, 1);
        recent.unshift(activeId);
        for (const id of toSleep(list, recent, activeId)) sleepTab(id);
      }
    };
    sync();
    const unsubscribe = useTabs.subscribe((s, prev) => {
      if (s.tabs !== prev.tabs || s.activeId !== prev.activeId) sync();
      // Ménage : miniatures et ouvreurs des onglets fermés.
      if (s.tabs !== prev.tabs)
        for (const t of prev.tabs)
          if (!s.tabs.some((x) => x.id === t.id)) {
            useThumbs.getState().drop(t.id);
            openers.delete(t.id);
          }
    });

    pushChrome();
    const unTheme = useSettings.subscribe((s, prev) => {
      if (s.mode !== prev.mode || s.themeId !== prev.themeId) pushChrome();
    });
    const scheme = matchMedia('(prefers-color-scheme: light)');
    scheme.addEventListener('change', pushChrome);

    return () => {
      alive = false;
      offs.forEach((off) => off());
      later.forEach((t) => window.clearTimeout(t));
      window.removeEventListener('resize', askInsets);
      unsubscribe();
      unTheme();
      scheme.removeEventListener('change', pushChrome);
    };
  }, []);
}
