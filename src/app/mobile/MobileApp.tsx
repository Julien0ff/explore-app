import { useCallback, useEffect, useRef, useState } from 'react';
import { useSpaceTabs, useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { useT } from '../store/settings';
import { WhatsNew } from '../components/WhatsNew';
import { useShieldSites } from '../hooks/useShieldSites';
import { isInternal, NEW_TAB, splitForDisplay } from '../lib/url';
import { InternalPage } from '../components/InternalPage';
import { ConfirmDialog, Toast } from '../components/Overlays';
import { AuthDialog } from '../components/AuthDialog';
import { useAccountSync } from '../hooks/useAccount';
import { useDeviceSync } from '../store/devices';
import { createBar, type BarView } from './bar';
import { tabsMobile } from './bridge';
import { Island } from './Island';
import { usePageLabel } from './pageLabel';
import { Menu } from './Menu';
import { Pill } from './Pill';
import { FindBar } from './FindBar';
import { LinkSheet, type Pressed } from './LinkSheet';
import { isIOS } from '../lib/platform';
import { backAction } from './session';
import { Sheet } from './Sheet';
import { TabGrid } from './TabGrid';
import { openers } from './popups';
import { captureThumb, useMobileTabs } from './useMobileTabs';
import { useMobileServices } from './useMobileServices';
import { useMobileUpdates } from './useMobileUpdates';

/** Panneau plein écran ouvert au-dessus du site : adresse, vue des onglets ou menu. */
type Panel = 'sheet' | 'grid' | 'menu' | 'link';

export function MobileApp() {
  const t = useT();
  useMobileTabs();
  useMobileServices();
  useShieldSites();
  useMobileUpdates();
  useAccountSync();
  useDeviceSync();
  const active = useTabs((s) => s.tabs.find((t) => t.id === s.activeId)!);
  const count = useSpaceTabs().filter((t) => t.isPrivate === active.isPrivate).length;
  const confirm = useUi((s) => s.confirm);
  const dialog = useUi((s) => s.dialog);
  const pageLabel = usePageLabel();
  const [view, setView] = useState<BarView>({
    state: 'island',
    shrinking: false,
    growing: false,
    visible: false,
    pillWidth: 140,
    page: false,
  });
  const [panel, setPanel] = useState<Panel | null>(null);
  const panelRef = useRef<Panel | null>(null);
  /** Lien ou image touché longtemps (Android) : ses choix s'affichent dans un panneau. */
  const [pressed, setPressed] = useState<Pressed | null>(null);
  /** Recherche dans la page (Android) : la barre prend la place de l'îlot, pour cet onglet seulement. */
  const [findTab, setFindTab] = useState<string | null>(null);
  const findingRef = useRef(false);
  const [bar] = useState(() =>
    createBar({
      setUi: tabsMobile.setUi,
      render: setView,
      measurePill: () => document.querySelector<HTMLElement>('.m-pill-measure')?.offsetWidth ?? 140,
      glass: (zone) => void tabsMobile.glass(zone),
    })
  );
  // Une boîte de dialogue (réglages, raccourcis) a besoin de tout l'écran, comme une page interne.
  const page = isInternal(active.url) || confirm !== null || dialog !== null;

  const openPanel = useCallback(
    (p: Panel) => {
      panelRef.current = p;
      setPanel(p);
      bar.dispatch({ type: 'tapAddress' });
      // La vue des onglets est opaque : inutile de flouter le site dessous.
      if (p === 'grid') void tabsMobile.glass({ mode: 'none' });
    },
    [bar]
  );
  const closePanel = useCallback(() => {
    panelRef.current = null;
    bar.dispatch({ type: 'close' });
    setPanel(null);
  }, [bar]);

  // Dès que l'interface est affichée (îlot visible), les écrans de lancement (Android, puis le nôtre) s'effacent.
  const shown = view.visible;
  useEffect(() => {
    if (!shown) return;
    (window as { __hideSplash?: () => void }).__hideSplash?.();
    void tabsMobile.ready();
  }, [shown]);

  useEffect(() => bar.setPage(page), [bar, page]);

  // Autre onglet ou page interne : la recherche dans la page ne s'affiche plus.
  const finding = findTab === active.id && !isInternal(active.url) && active.native;
  useEffect(() => {
    findingRef.current = finding;
  }, [finding]);

  // Raccourci « Rechercher » de l'icône : le panneau d'adresse s'ouvre sur le nouvel onglet.
  useEffect(
    () =>
      useUi.subscribe((state, prev) => {
        if (state.addressRequest !== prev.addressRequest) openPanel('sheet');
      }),
    [openPanel]
  );

  const startFind = () => {
    // iPhone : la barre de recherche du système (iOS 16 et plus).
    if (isIOS)
      return void tabsMobile.find(active.id, '').then((ok) => !ok && useUi.getState().notify(t('Recherche indisponible sur cette version d’iOS', 'Find in page needs a newer iOS')));
    setFindTab(active.id);
    bar.dispatch({ type: 'tapPill' });
  };

  /** Retour que le site n'a pas pris (début de l'historique, page interne) ; `button` : celui de l'îlot. */
  const runBack = useCallback(
    (button: boolean) => {
      // Une fenêtre ouverte (connexion, confirmation) se ferme d'abord, puis la recherche dans la page.
      if (findingRef.current && panelRef.current === null) return setFindTab(null);
      const ui = useUi.getState();
      if (ui.confirm) return ui.ask(null);
      if (ui.dialog) return ui.openDialog(null);
      const store = useTabs.getState();
      const tab = store.tabs.find((t) => t.id === store.activeId);
      if (!tab) return;
      const opener = openers.get(tab.id) ?? null;
      switch (backAction({ panel: panelRef.current !== null, tab, opener, button })) {
        case 'closePanel':
          return closePanel();
        case 'closeTab':
          if (opener && store.tabs.some((t) => t.id === opener)) store.activate(opener);
          return store.close(tab.id);
        case 'home':
          return store.load(tab.id, NEW_TAB);
        case 'minimize':
          return void tabsMobile.minimize();
        case 'none':
          return;
      }
    },
    [closePanel]
  );

  useEffect(() => {
    let alive = true;
    let offs: (() => void)[] = [];
    void Promise.all([
      // Pendant une recherche dans la page, la barre reste en place (pas de pastille).
      tabsMobile.on('scroll', ({ id, direction, atTop }) => id === useTabs.getState().activeId && !findingRef.current && bar.dispatch({ type: 'scroll', direction, atTop })),
      tabsMobile.on('longpress', (p) => {
        if (p.id !== useTabs.getState().activeId) return;
        setPressed(p);
        openPanel('link');
      }),
      // iPhone : choix du menu d'appui long du système.
      tabsMobile.on('linkopen', ({ id, url, mode }) => {
        const store = useTabs.getState();
        const source = store.tabs.find((t) => t.id === id);
        const next = store.open(url, { after: id, focus: mode !== 'background', isPrivate: mode === 'private' || !!source?.isPrivate });
        if (mode !== 'background') openers.set(next, id);
      }),
      tabsMobile.on('loaded', ({ id }) => id === useTabs.getState().activeId && bar.dispatch({ type: 'loaded' })),
      tabsMobile.on('back', () => runBack(false)),
    ]).then((fns) => {
      if (!alive) return fns.forEach((off) => off());
      offs = fns;
    });
    return () => {
      alive = false;
      offs.forEach((off) => off());
    };
  }, [bar, runBack, openPanel]);

  // Une notification sur un site s'affiche dans l'îlot : la pastille se redéploie pour la montrer.
  useEffect(
    () =>
      useUi.subscribe((state, prev) => {
        if (state.toast && state.toast !== prev.toast) bar.dispatch({ type: 'tapPill' });
      }),
    [bar]
  );

    const go = (input: string) => {
    useTabs.getState().go(active.id, input);
    closePanel();
  };
  /** Page interne ouverte depuis le menu : nouvel onglet, le retour ramène à l'onglet actuel. */
  const openPage = (url: string) => {
    const from = active.id;
    const id = useTabs.getState().open(url);
    openers.set(id, from);
  };
  const showTabs = () => void captureThumb(active.id).finally(() => openPanel('grid'));
  const swipe = (step: 1 | -1) => useTabs.getState().cycle(step);
  const host = pageLabel(active.url) ?? splitForDisplay(active.url).host;
  // Sur une page interne sans rien derrière (l'accueil), le bouton retour n'a rien à faire.
  const backIdle = view.page && backAction({ panel: false, tab: active, opener: openers.get(active.id) ?? null, button: true }) === 'none';

  return (
    <>
      {view.page && (
        <div className="m-page">
          <InternalPage tab={active} />
          {/* Le haut de la page se floute sous la barre d'état, le bas sous l'îlot. */}
          <div className="m-page-top" aria-hidden />
          <div className="m-page-glass" aria-hidden />
        </div>
      )}
      {view.state === 'sheet' && view.visible && panel === 'sheet' && (
        <Sheet url={active.url} onGo={go} onTab={(id) => (useTabs.getState().activate(id), closePanel())} onClose={closePanel} />
      )}
      {view.state === 'sheet' && view.visible && panel === 'grid' && <TabGrid onDone={closePanel} />}
      {view.state === 'sheet' && view.visible && panel === 'menu' && <Menu tab={active} onClose={closePanel} onPage={openPage} onFind={startFind} />}
      {view.state === 'sheet' && view.visible && panel === 'link' && pressed && <LinkSheet pressed={pressed} onClose={closePanel} />}
      {view.state === 'pill' && view.visible && (
        <Pill host={host} count={count} isPrivate={active.isPrivate} width={view.pillWidth} onTap={() => bar.dispatch({ type: 'tapPill' })} onSwipe={swipe} />
      )}
      {view.state === 'island' && view.visible && confirm === null && dialog === null && finding && (
        <FindBar tabId={active.id} onClose={() => setFindTab(null)} />
      )}
      {view.state === 'island' && view.visible && confirm === null && dialog === null && !finding && (
        <Island
          url={active.url}
          count={count}
          isPrivate={active.isPrivate}
          loading={active.loading}
          shrinking={view.shrinking}
          growing={view.growing}
          docked={view.page}
          pillWidth={view.pillWidth}
          backIdle={backIdle}
          onBack={() => void tabsMobile.back().then((handled) => !handled && runBack(true))}
          onAddress={() => openPanel('sheet')}
          onTabs={showTabs}
          onMenu={() => openPanel('menu')}
          onSwipe={swipe}
        />
      )}
      {view.page && <ConfirmDialog />}
      {view.page && <AuthDialog />}
      {view.page && <Toast />}
      {view.page && <WhatsNew />}
    </>
  );
}
