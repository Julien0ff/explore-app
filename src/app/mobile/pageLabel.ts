import { useT } from '../store/settings';
import { internalPage } from '../lib/url';

/** Nom affiché dans l'îlot pour une page interne. */
export function usePageLabel() {
  const t = useT();
  return (url: string) => {
    const page = internalPage(url)?.page;
    const names: Record<string, string> = {
      history: t('Historique', 'History'),
      bookmarks: t('Favoris', 'Bookmarks'),
      settings: t('Réglages', 'Settings'),
      downloads: t('Téléchargements', 'Downloads'),
      passwords: t('Mots de passe', 'Passwords'),
      search: t('Recherche', 'Search'),
      pdf: 'PDF',
    };
    return page ? names[page] ?? null : null;
  };
}
