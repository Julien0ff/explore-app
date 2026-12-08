import { useEffect, useState } from 'react';
import { splitForDisplay } from '../lib/url';
import { createBar, layoutFor, type BarView } from './bar';
import { tabsMobile } from './bridge';
import { Island } from './Island';
import { Pill } from './Pill';
import { Sheet } from './Sheet';

/** Prototype : un seul onglet. Les onglets multiples, la vue en cartes et la synchro viennent à l'étape 2. */
const TAB = 'm1';
const HOME = 'https://explore.thefoxy.me';

export function MobileApp() {
  const [view, setView] = useState<BarView>({ state: 'island', shrinking: false, growing: false, visible: true, pillWidth: 140 });
  const [page, setPage] = useState({ url: HOME, title: '' });
  const [ready, setReady] = useState(false);
  const [bar] = useState(() =>
    createBar({ setUi: tabsMobile.setUi, render: setView, measurePill: () => document.querySelector<HTMLElement>('.m-pill-measure')?.offsetWidth ?? 140 }),
  );

  useEffect(() => {
    let alive = true;
    let offs: (() => void)[] = [];
    void Promise.all([
      tabsMobile.on('loading', ({ url }) => setPage((p) => ({ ...p, url }))),
      tabsMobile.on('loaded', ({ url }) => {
        setPage((p) => ({ ...p, url }));
        bar.dispatch({ type: 'loaded' });
      }),
      tabsMobile.on('title', ({ title }) => setPage((p) => ({ ...p, title }))),
      tabsMobile.on('scroll', ({ direction, atTop }) => bar.dispatch({ type: 'scroll', direction, atTop })),
      tabsMobile.on('back', () => bar.dispatch({ type: 'back' })),
    ]).then((fns) => {
      if (!alive) return fns.forEach((off) => off());
      offs = fns;
      // Les écouteurs sont en place : la page peut se charger sans qu'on rate ses premiers évènements.
      void tabsMobile.open(TAB, HOME);
    });
    // L'écran de lancement occupe tout l'écran ; une fois effacé, l'interface se réduit à l'îlot.
    (window as { __hideSplash?: () => void }).__hideSplash?.();
    const t = window.setTimeout(() => void tabsMobile.setUi(layoutFor('island', 0)).finally(() => setReady(true)), 280);
    return () => {
      alive = false;
      clearTimeout(t);
      offs.forEach((off) => off());
    };
  }, [bar]);

  const { host } = splitForDisplay(page.url);
  if (!ready || !view.visible) return null;
  if (view.state === 'pill') return <Pill host={host} count={1} width={view.pillWidth} onTap={() => bar.dispatch({ type: 'tapPill' })} />;
  if (view.state === 'sheet')
    return (
      <Sheet
        url={page.url}
        onClose={() => bar.dispatch({ type: 'close' })}
        onGo={(url) => {
          void tabsMobile.navigate(TAB, url);
          bar.dispatch({ type: 'close' });
        }}
      />
    );
  return (
    <Island
      url={page.url}
      count={1}
      shrinking={view.shrinking}
      growing={view.growing}
      pillWidth={view.pillWidth}
      onBack={() => void tabsMobile.back(TAB)}
      onAddress={() => bar.dispatch({ type: 'tapAddress' })}
    />
  );
}
