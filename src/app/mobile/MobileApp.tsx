import { useCallback, useEffect, useRef, useState } from 'react';
import { splitForDisplay } from '../lib/url';
import { layoutFor, nextBar, type BarEvent, type BarState } from './bar';
import { tabsMobile } from './bridge';
import { Island } from './Island';
import { Pill } from './Pill';
import { Sheet } from './Sheet';

/** Prototype : un seul onglet. Les onglets multiples, la vue en cartes et la synchro viennent à l'étape 2. */
const TAB = 'm1';
const HOME = 'https://explore.thefoxy.me';
/** Durée de la rétractation de l'îlot (doit suivre la transition de `.m-island` dans mobile.css). */
const SHRINK_MS = 220;

export function MobileApp() {
  const [bar, setBar] = useState<BarState>('island');
  const [shrinking, setShrinking] = useState(false);
  const [page, setPage] = useState({ url: HOME, title: '' });
  const [pillWidth, setPillWidth] = useState(140);
  const [ready, setReady] = useState(false);
  const current = useRef<BarState>('island');
  const shrinkTimer = useRef<number>(undefined);
  const measure = useRef<HTMLSpanElement>(null);

  const go = useCallback((event: BarEvent) => {
    const from = current.current;
    // Un évènement pendant la rétractation l'annule : on repart de l'îlot.
    if (shrinkTimer.current !== undefined) {
      clearTimeout(shrinkTimer.current);
      shrinkTimer.current = undefined;
      setShrinking(false);
    }
    const to = nextBar(from, event);
    if (to === from) return;
    current.current = to;

    if (from === 'island' && to === 'pill') {
      // D'abord la pastille se dessine dans le cadre de l'îlot, puis la vue est réduite.
      const width = Math.ceil(measure.current?.offsetWidth ?? 140);
      setPillWidth(width);
      setShrinking(true);
      shrinkTimer.current = window.setTimeout(() => {
        shrinkTimer.current = undefined;
        void tabsMobile.setUi(layoutFor('pill', width)).then(() => {
          setShrinking(false);
          setBar('pill');
        });
      }, SHRINK_MS);
    } else if (to === 'island' && from === 'sheet') {
      // Le panneau disparaît avant que la vue ne rétrécisse : il ne doit pas être écrasé.
      setBar(to);
      requestAnimationFrame(() => void tabsMobile.setUi(layoutFor(to, 0)));
    } else {
      // La vue s'agrandit d'abord, puis l'interface s'y dessine.
      void tabsMobile.setUi(layoutFor(to, 0)).then(() => setBar(to));
    }
  }, []);

  useEffect(() => {
    let alive = true;
    let offs: (() => void)[] = [];
    void tabsMobile.open(TAB, HOME);
    void Promise.all([
      tabsMobile.on('loading', ({ url }) => setPage((p) => ({ ...p, url }))),
      tabsMobile.on('loaded', ({ url }) => {
        setPage((p) => ({ ...p, url }));
        go({ type: 'loaded' });
      }),
      tabsMobile.on('title', ({ title }) => setPage((p) => ({ ...p, title }))),
      tabsMobile.on('scroll', ({ direction, atTop }) => go({ type: 'scroll', direction, atTop })),
      tabsMobile.on('back', () => go({ type: 'back' })),
    ]).then((fns) => {
      if (alive) offs = fns;
      else fns.forEach((off) => off());
    });
    // L'écran de lancement occupe tout l'écran ; une fois effacé, l'interface se réduit à l'îlot.
    (window as { __hideSplash?: () => void }).__hideSplash?.();
    const t = window.setTimeout(() => void tabsMobile.setUi(layoutFor('island', 0)).then(() => setReady(true)), 280);
    return () => {
      alive = false;
      clearTimeout(t);
      offs.forEach((off) => off());
    };
  }, [go]);

  const { host } = splitForDisplay(page.url);
  if (!ready) return null;
  if (bar === 'pill') return <Pill host={host} count={1} onTap={() => go({ type: 'tapPill' })} />;
  if (bar === 'sheet')
    return (
      <Sheet
        url={page.url}
        onClose={() => go({ type: 'close' })}
        onGo={(url) => {
          void tabsMobile.navigate(TAB, url);
          go({ type: 'close' });
        }}
      />
    );
  return (
    <Island
      ref={measure}
      url={page.url}
      count={1}
      shrinking={shrinking}
      pillWidth={pillWidth}
      onBack={() => void tabsMobile.back(TAB)}
      onAddress={() => go({ type: 'tapAddress' })}
    />
  );
}
