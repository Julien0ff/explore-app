import { native } from '../native';
import { useLibrary } from '../store/library';
import { useSettings, type ActionId } from '../store/settings';
import { useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { isInternal, NEW_TAB } from './url';
import { normalizeCombo } from './keys';

type T = (fr: string, en: string) => string;

export const ACTION_LABELS: Record<ActionId, [string, string]> = {
  newTab: ['Nouvel onglet', 'New tab'],
  closeTab: ["Fermer l'onglet", 'Close tab'],
  reopenTab: ['Rouvrir le dernier onglet fermé', 'Reopen closed tab'],
  focusUrl: ["Aller à la barre d'adresse", 'Focus address bar'],
  reloadTab: ['Recharger la page', 'Reload page'],
  newPrivateTab: ['Nouvel onglet privé', 'New private tab'],
  commandPalette: ['Palette de commandes', 'Command palette'],
  bookmarkPage: ['Ajouter aux favoris', 'Bookmark page'],
  history: ['Historique', 'History'],
  downloads: ['Téléchargements', 'Downloads'],
  nextTab: ['Onglet suivant', 'Next tab'],
  prevTab: ['Onglet précédent', 'Previous tab'],
  saveSession: ['Enregistrer la session', 'Save session'],
  restoreSession: ['Restaurer la dernière session', 'Restore last session'],
  pictureInPicture: ['Vidéo en incrustation', 'Picture in picture'],
  toggleSidebar: ['Afficher ou masquer la barre latérale', 'Toggle sidebar'],
};

export function focusAddressBar() {
  window.dispatchEvent(new Event('explore:focus-url'));
}

export function runAction(id: ActionId, t: T) {
  const tabs = useTabs.getState();
  const ui = useUi.getState();
  const active = tabs.tabs.find((x) => x.id === tabs.activeId);
  switch (id) {
    case 'newTab':
      tabs.open(NEW_TAB);
      focusAddressBar();
      break;
    case 'newPrivateTab':
      tabs.open(NEW_TAB, { isPrivate: true });
      focusAddressBar();
      break;
    case 'closeTab':
      tabs.close(tabs.activeId);
      break;
    case 'reopenTab':
      tabs.reopen();
      break;
    case 'focusUrl':
      focusAddressBar();
      break;
    case 'reloadTab':
      if (active?.native && !isInternal(active.url)) void native.tabs.action(active.id, { type: 'reload' });
      break;
    case 'commandPalette':
      ui.setPalette(!ui.palette);
      break;
    case 'bookmarkPage':
      if (active && !isInternal(active.url)) {
        const had = useLibrary.getState().isBookmarked(active.url);
        useLibrary.getState().toggleBookmark(active.url, active.title);
        ui.notify(had ? t('Retiré des favoris', 'Removed from bookmarks') : t('Ajouté aux favoris', 'Bookmarked'));
      }
      break;
    case 'history':
      tabs.open('explore://history');
      break;
    case 'downloads':
      ui.togglePanel('downloads');
      break;
    case 'nextTab':
      tabs.cycle(1);
      break;
    case 'prevTab':
      tabs.cycle(-1);
      break;
    case 'saveSession': {
      const urls = tabs.tabs.filter((x) => !x.isPrivate).map((x) => x.url);
      const name = new Date().toLocaleString(useSettings.getState().language === 'fr' ? 'fr-FR' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
      useLibrary.getState().saveSession(name, urls);
      ui.notify(t(`Session enregistrée (${urls.length} onglets)`, `Session saved (${urls.length} tabs)`));
      break;
    }
    case 'restoreSession': {
      const last = useLibrary.getState().sessions[0];
      if (last) tabs.replaceAll(last.urls);
      else ui.notify(t('Aucune session enregistrée', 'No saved session'));
      break;
    }
    case 'pictureInPicture':
      if (active?.native) void native.tabs.action(active.id, { type: 'pictureInPicture' });
      break;
    case 'toggleSidebar': {
      const s = useSettings.getState();
      s.set({ sidebarCollapsed: !s.sidebarCollapsed });
      break;
    }
  }
}

/** Exécute l'action liée au raccourci, s'il y en a une. Renvoie vrai si traité. */
export function runShortcut(combo: string, t: T): boolean {
  const wanted = normalizeCombo(combo);
  const { shortcuts } = useSettings.getState();
  const action = (Object.keys(shortcuts) as ActionId[]).find((id) => normalizeCombo(shortcuts[id]) === wanted);
  if (action) {
    runAction(action, t);
    return true;
  }
  const digit = wanted.match(/^mod\+([1-9])$/);
  if (digit) {
    const { tabs, activate } = useTabs.getState();
    const n = Number(digit[1]);
    const target = n === 9 ? tabs.at(-1) : tabs[n - 1];
    if (target) activate(target.id);
    return true;
  }
  return false;
}
