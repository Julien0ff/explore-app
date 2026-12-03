import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CaretDown, CaretUp, X } from '@phosphor-icons/react';
import { native, type TabRect } from '../native';
import { useT } from '../store/settings';
import { useTabs, type Tab } from '../store/tabs';
import { useUi, useWebCovered } from '../store/ui';
import { internalPage, isInternal } from '../lib/url';
import { NewTab } from '../pages/NewTab';

const HistoryPage = lazy(() => import('../pages/History'));
const BookmarksPage = lazy(() => import('../pages/Bookmarks'));
const SettingsPage = lazy(() => import('../pages/Settings'));
const PasswordsPage = lazy(() => import('../pages/Passwords'));
const VpnPage = lazy(() => import('../pages/Vpn'));
const DownloadsPage = lazy(() => import('../pages/Downloads'));
const SearchPage = lazy(() => import('../pages/Search'));

function InternalPage({ tab }: { tab: Tab }) {
  const page = internalPage(tab.url);
  const content = (() => {
    switch (page?.page) {
      case 'history':
        return <HistoryPage />;
      case 'bookmarks':
        return <BookmarksPage />;
      case 'settings':
        return <SettingsPage key={page.params.get('section') ?? ''} section={page.params.get('section')} />;
      case 'passwords':
        return <PasswordsPage />;
      case 'vpn':
        return <VpnPage />;
      case 'downloads':
        return <DownloadsPage />;
      case 'search':
        return <SearchPage key={page.params.get('q') ?? ''} tabId={tab.id} query={page.params.get('q') ?? ''} vertical={page.params.get('type')} />;
      default:
        return <NewTab tabId={tab.id} />;
    }
  })();
  return (
    <div key={page?.page ?? 'newtab'} className="page-in absolute inset-0 overflow-y-auto bg-base">
      <Suspense fallback={null}>{content}</Suspense>
    </div>
  );
}

function FindBar({ tabId }: { tabId: string }) {
  const t = useT();
  const setFind = useUi((s) => s.setFind);
  const [query, setQuery] = useState('');
  const find = (backwards: boolean) => query && void native.tabs.action(tabId, { type: 'find', query, backwards });
  return (
    <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line bg-surface px-3">
      <input
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') find(e.shiftKey);
          if (e.key === 'Escape') setFind(false);
        }}
        placeholder={t('Rechercher dans la page', 'Find in page')}
        className="field h-7 max-w-72"
      />
      <button className="btn-icon" title={t('Précédent', 'Previous')} onClick={() => find(true)}>
        <CaretUp size={15} />
      </button>
      <button className="btn-icon" title={t('Suivant', 'Next')} onClick={() => find(false)}>
        <CaretDown size={15} />
      </button>
      <div className="flex-1" />
      <button className="btn-icon" title={t('Fermer', 'Close')} onClick={() => setFind(false)}>
        <X size={15} />
      </button>
    </div>
  );
}

/**
 * Zone de contenu. Les pages internes sont rendues ici ; pour les pages web,
 * on mesure l'emplacement et on y place la webview native correspondante.
 */
export function Viewport() {
  const tabs = useTabs((s) => s.tabs);
  const activeId = useTabs((s) => s.activeId);
  const covered = useWebCovered();
  const pushDown = useUi((s) => s.pushDown);
  const findOpen = useUi((s) => s.findOpen);
  const root = useRef<HTMLDivElement>(null);

  const active = tabs.find((t) => t.id === activeId)!;
  const partner = active.splitWith ? tabs.find((t) => t.id === active.splitWith) : undefined;
  const panes = partner ? [active, partner] : [active];
  const [ratio, setRatio] = useState(0.5);

  const layout = useCallback(() => {
    if (!root.current) return;
    const rects: TabRect[] = [];
    if (!covered) {
      root.current.querySelectorAll<HTMLElement>('[data-web-pane]').forEach((el) => {
        const r = el.getBoundingClientRect();
        rects.push({ id: el.dataset.webPane!, x: r.left, y: r.top + pushDown, width: r.width, height: r.height });
      });
    }
    void native.tabs.layout(rects);
  }, [covered, pushDown]);

  useLayoutEffect(layout);

  useEffect(() => {
    const observer = new ResizeObserver(() => layout());
    if (root.current) observer.observe(root.current);
    window.addEventListener('resize', layout);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', layout);
    };
  }, [layout]);

  const dir = active.splitDir;
  const startResize = (e: React.PointerEvent) => {
    const box = root.current!.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const r = dir === 'row' ? (ev.clientX - box.left) / box.width : (ev.clientY - box.top) / box.height;
      setRatio(Math.min(0.8, Math.max(0.2, r)));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      useUi.getState().cover('resize', false);
    };
    // Pendant le redimensionnement, les webviews capteraient le pointeur : on les masque.
    useUi.getState().cover('resize', true);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    e.preventDefault();
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-base">
      {findOpen && active.native && !isInternal(active.url) && <FindBar tabId={active.id} />}
      <div ref={root} data-viewport className={`flex min-h-0 flex-1 ${dir === 'column' ? 'flex-col' : 'flex-row'}`}>
        {panes.map((tab, i) => (
          <div key={tab.id} className="contents">
            {i === 1 && (
              <div
                onPointerDown={startResize}
                className={`shrink-0 bg-line hover:bg-accent ${dir === 'row' ? 'w-1 cursor-col-resize' : 'h-1 cursor-row-resize'}`}
              />
            )}
            <div
              className={`relative min-h-0 min-w-0 ${tab.id === activeId && partner ? 'ring-1 ring-accent/40 ring-inset' : ''}`}
              style={{ flex: partner ? `${i === 0 ? ratio : 1 - ratio} 1 0` : '1 1 0' }}
              onMouseDown={() => tab.id !== activeId && useTabs.getState().activate(tab.id)}
            >
              {isInternal(tab.url) ? <InternalPage tab={tab} /> : <div data-web-pane={tab.id} className="absolute inset-0" />}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
