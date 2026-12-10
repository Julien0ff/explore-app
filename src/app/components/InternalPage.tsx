import { lazy, Suspense } from 'react';
import type { Tab } from '../store/tabs';
import { internalPage } from '../lib/url';
import { NewTab } from '../pages/NewTab';

const HistoryPage = lazy(() => import('../pages/History'));
const BookmarksPage = lazy(() => import('../pages/Bookmarks'));
const SettingsPage = lazy(() => import('../pages/Settings'));
const PasswordsPage = lazy(() => import('../pages/Passwords'));
const VpnPage = lazy(() => import('../pages/Vpn'));
const DownloadsPage = lazy(() => import('../pages/Downloads'));
const SearchPage = lazy(() => import('../pages/Search'));
const PdfPage = lazy(() => import('../pages/Pdf'));

/** Page interne d'Explore (explore://…), peinte par l'interface. */
export function InternalPage({ tab }: { tab: Tab }) {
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
      case 'pdf':
        return <PdfPage tab={tab} />;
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
