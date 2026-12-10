import { useT } from '../store/settings';
import type { Tab } from '../store/tabs';
import { hostOf, internalPage, type InternalPage } from '../lib/url';

const INTERNAL_TITLES: Record<InternalPage, [string, string]> = {
  newtab: ['Nouvel onglet', 'New tab'],
  history: ['Historique', 'History'],
  bookmarks: ['Favoris', 'Bookmarks'],
  settings: ['Réglages', 'Settings'],
  passwords: ['Mots de passe', 'Passwords'],
  vpn: ['VPN', 'VPN'],
  downloads: ['Téléchargements', 'Downloads'],
  search: ['Recherche', 'Search'],
  pdf: ['PDF', 'PDF'],
};

export function useTabTitle() {
  const t = useT();
  return (tab: Tab) => {
    const page = internalPage(tab.url);
    if (page) {
      if (page.page === 'search' && page.params.get('q')) return page.params.get('q')!;
      if (page.page === 'pdf' && tab.title) return tab.title;
      const [fr, en] = INTERNAL_TITLES[page.page];
      return t(fr, en);
    }
    return tab.title || hostOf(tab.url) || tab.url;
  };
}
