import { useEffect } from 'react';
import { native, on } from '../native';
import { useShield } from '../hooks/useShield';
import { finishSignIn } from '../hooks/useAccount';
import { useLibrary } from '../store/library';
import { useSettings } from '../store/settings';
import { useTabs } from '../store/tabs';
import { NEW_TAB, SEARCH_ENGINES } from '../lib/url';
import { useUi } from '../store/ui';
import { tabsMobile } from './bridge';
import { fileOnlyTab, incoming } from './links';
import { openers } from './popups';

const translate = (fr: string, en: string) => (useSettings.getState().language === 'fr' ? fr : en);

/** Ouvre ce qu'une autre app nous a passé : lien web, texte partagé, retour de connexion. */
export function openIncoming(raw: string) {
  const what = incoming(raw);
  if (!what) return;
  const tabs = useTabs.getState();
  switch (what.kind) {
    case 'auth':
      return void finishSignIn(what.href, translate);
    case 'shortcut':
      tabs.open(NEW_TAB, { isPrivate: what.action === 'private-tab' });
      if (what.action === 'search') useUi.getState().requestAddress();
      return;
    case 'open':
      return void tabs.open(what.url);
    case 'go':
      return tabs.go(tabs.open(), what.text);
    case 'search':
      return void tabs.open(SEARCH_ENGINES[useSettings.getState().searchEngine].url(encodeURIComponent(what.text)));
  }
}

/**
 * Services du plugin explore-tabs autres que les onglets : bloqueur de pubs (liste du bouclier),
 * liens reçus d'autres apps, téléchargements.
 */
export function useMobileServices() {
  useEffect(() => {
    let alive = true;
    let offs: (() => void)[] = [];

    // Bloqueur : la liste vient de Rust (bouclier), à chaque changement d'état ou de domaines.
    const push = () =>
      void native.shield
        .domains()
        .then(({ enabled, domains }) => tabsMobile.blocklist(enabled, domains))
        .then((blocked) => useShield.setState((s) => ({ blocked: Math.max(s.blocked, blocked) })));
    push();
    const offShield = useShield.subscribe((s, prev) => {
      if (s.enabled !== prev.enabled || s.user_domains !== prev.user_domains) push();
    });
    // iPhone : liens explore:// reçus par le système pendant que l'app tourne.
    const offDeep = on('deep-link', openIncoming);
    const offList = on('shield:list', () => {
      push();
      void useShield.getState().refresh();
    });

    void Promise.all([
      tabsMobile.on('blocked', ({ count }) => useShield.setState((s) => ({ blocked: Math.max(s.blocked, count) }))),
      tabsMobile.on('link', ({ url }) => openIncoming(url)),
      tabsMobile.on('download', ({ tab, path, size, ...d }) => {
        const tabs = useTabs.getState();
        const source = tabs.tabs.find((t) => t.id === tab);
        // Onglet ouvert pour le fichier seul : on revient d'où l'on venait, comme Chrome.
        if (source && d.state === 'progressing' && fileOnlyTab(source, d.url)) {
          const from = openers.get(source.id);
          if (from && tabs.tabs.some((t) => t.id === from)) tabs.activate(from);
          tabs.close(source.id);
        }
        // Rien d'un onglet privé dans la liste des téléchargements (le fichier, lui, est enregistré).
        if (source?.isPrivate) return;
        useLibrary.getState().trackDownload({ ...d, path: path ?? undefined, size: size ?? undefined });
      }),
    ]).then((fns) => {
      if (!alive) return fns.forEach((off) => off());
      offs = fns;
      // Écoute en place : on prend les liens reçus au lancement (Android : plugin ; iPhone : Rust).
      void tabsMobile.takeLinks().then((links) => links.forEach(openIncoming));
      void native.pendingLinks().then((links) => links.forEach(openIncoming));
    });

    return () => {
      alive = false;
      offs.forEach((off) => off());
      offShield();
      offList();
      offDeep();
    };
  }, []);
}
