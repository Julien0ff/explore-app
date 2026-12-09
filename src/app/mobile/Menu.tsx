import { useEffect, useState } from 'react';
import {
  ArrowClockwise,
  ArrowRight,
  BookmarkSimple,
  ClockCounterClockwise,
  Copy,
  DownloadSimple,
  EyeSlash,
  GearSix,
  MagnifyingGlass,
  PictureInPicture,
  Plus,
  PushPin,
  ShareNetwork,
  ShieldCheck,
  ShieldSlash,
  Star,
} from '@phosphor-icons/react';
import { native } from '../native';
import { useShield } from '../hooks/useShield';
import { tabsMobile } from './bridge';
import { useLibrary } from '../store/library';
import { useSettings, useT } from '../store/settings';
import { shieldOffFor, toggleSite } from '../lib/shieldSites';
import { useTabs, type Tab } from '../store/tabs';
import { useUi } from '../store/ui';
import { isInternal, NEW_TAB } from '../lib/url';

type Props = {
  tab: Tab;
  onClose: () => void;
  /** Ouvre une page interne dans un nouvel onglet ; le retour Android y ramène à l'onglet actuel. */
  onPage: (url: string) => void;
  /** Rechercher dans la page. */
  onFind: () => void;
};

/** Menu de l'îlot (⋮) : actions de la page, nouveaux onglets, pages d'Explore. */
export function Menu({ tab, onClose, onPage, onFind }: Props) {
  const t = useT();
  const web = !isInternal(tab.url);
  const bookmarked = useLibrary((s) => (web ? s.isBookmarked(tab.url) : undefined));
  const shield = useShield();
  const offHere = useSettings((s) => web && shieldOffFor(s.shieldOff, tab.url));
  // Pubs bloquées sur cette page (null sur iPhone : WebKit ne les compte pas).
  const [pageBlocked, setPageBlocked] = useState<number | null>(null);
  useEffect(() => {
    if (web && tab.native) void tabsMobile.pageBlocked(tab.id).then(setPageBlocked, () => undefined);
  }, [web, tab.id, tab.native]);
  const run = (fn: () => void) => () => {
    fn();
    onClose();
  };

  const actions: {
    icon: React.ReactNode;
    label: string;
    onSelect: () => void;
    disabled?: boolean;
  }[] = [
    {
      icon: <ArrowRight size={20} />,
      label: t('Avancer', 'Forward'),
      onSelect: run(() => void native.tabs.action(tab.id, { type: 'forward' })),
      disabled: !web,
    },
    {
      icon: <ArrowClockwise size={20} />,
      label: t('Recharger', 'Reload'),
      onSelect: run(() => void native.tabs.action(tab.id, { type: 'reload' })),
      disabled: !web,
    },
    {
      icon: <Star size={20} weight={bookmarked ? 'fill' : 'bold'} />,
      label: bookmarked ? t('Retirer des favoris', 'Remove bookmark') : t('Ajouter aux favoris', 'Bookmark'),
      onSelect: run(() => useLibrary.getState().toggleBookmark(tab.url, tab.title || tab.url)),
      disabled: !web,
    },
    {
      icon: <Copy size={20} />,
      label: t('Copier le lien', 'Copy link'),
      onSelect: run(
        () =>
          void navigator.clipboard?.writeText(tab.url).then(
            () => useUi.getState().notify(t('Lien copié', 'Link copied')),
            () => undefined
          )
      ),
      disabled: !web,
    },
    {
      icon: <ShareNetwork size={20} />,
      label: t('Partager', 'Share'),
      onSelect: run(() => void tabsMobile.share(tab.url, tab.title)),
      disabled: !web,
    },
    {
      icon: <MagnifyingGlass size={20} />,
      label: t('Rechercher dans la page', 'Find in page'),
      onSelect: run(onFind),
      disabled: !web || !tab.native,
    },
    {
      icon: <PictureInPicture size={20} />,
      label: t('Vidéo flottante', 'Floating video'),
      onSelect: run(
        () =>
          void tabsMobile.pip(tab.id).then(
            (ok) => !ok && useUi.getState().notify(t('Aucune vidéo sur cette page', 'No video on this page')),
            () => undefined
          )
      ),
      disabled: !web || !tab.native,
    },
    {
      icon: <PushPin size={20} weight={tab.pinned ? 'fill' : 'bold'} />,
      label: tab.pinned ? t('Désépingler l’onglet', 'Unpin tab') : t('Épingler l’onglet', 'Pin tab'),
      onSelect: run(() => useTabs.getState().togglePin(tab.id)),
    },
    {
      icon: <Plus size={20} />,
      label: t('Nouvel onglet', 'New tab'),
      onSelect: run(() => useTabs.getState().open(NEW_TAB)),
    },
    {
      icon: <EyeSlash size={20} />,
      label: t('Onglet privé', 'Private tab'),
      onSelect: run(() => useTabs.getState().open(NEW_TAB, { isPrivate: true })),
    },
    {
      icon: <BookmarkSimple size={20} />,
      label: t('Favoris', 'Bookmarks'),
      onSelect: run(() => onPage('explore://bookmarks')),
    },
    {
      icon: <ClockCounterClockwise size={20} />,
      label: t('Historique', 'History'),
      onSelect: run(() => onPage('explore://history')),
    },
    {
      icon: <DownloadSimple size={20} />,
      label: t('Téléchargements', 'Downloads'),
      onSelect: run(() => onPage('explore://downloads')),
    },
    ...(web && shield.enabled
      ? [
          {
            icon: offHere ? <ShieldSlash size={20} /> : <ShieldCheck size={20} />,
            label: offHere
              ? t('Bouclier coupé sur ce site', 'Shield off on this site')
              : pageBlocked
                ? t(`Couper le bouclier ici (${pageBlocked} bloquées)`, `Turn shield off here (${pageBlocked} blocked)`)
                : t('Couper le bouclier sur ce site', 'Turn shield off on this site'),
            onSelect: run(() => {
              useSettings.getState().set({ shieldOff: toggleSite(useSettings.getState().shieldOff, tab.url) });
              // La page se recharge pour que le changement s'applique à tout ce qu'elle charge.
              window.setTimeout(() => void native.tabs.action(tab.id, { type: 'reload' }), 150);
            }),
          },
        ]
      : []),
    {
      icon: <ShieldCheck size={20} weight={shield.enabled ? 'fill' : 'regular'} />,
      label: !shield.enabled
        ? t('Bouclier coupé', 'Shield off')
        : shield.blocked > 0
          ? t(`${shield.blocked.toLocaleString('fr-FR')} pubs bloquées`, `${shield.blocked.toLocaleString('en-US')} ads blocked`)
          : t('Bouclier actif', 'Shield on'),
      onSelect: run(() => onPage('explore://settings?section=privacy')),
    },
    {
      icon: <GearSix size={20} />,
      label: t('Réglages', 'Settings'),
      onSelect: run(() => onPage('explore://settings')),
    },
  ];

  return (
    <>
      <div className="m-backdrop" onClick={onClose} />
      <div className="m-sheet m-glass m-menu" role="menu">
        {actions.map((a) => (
          <button key={a.label} role="menuitem" className="m-menu-item" onClick={a.onSelect} disabled={a.disabled}>
            {a.icon}
            <span>{a.label}</span>
          </button>
        ))}
      </div>
    </>
  );
}
