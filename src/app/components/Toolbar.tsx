import { useRef } from 'react';
import { ArrowClockwise, ArrowsVertical, Camera, ArrowLeft, ArrowRight, BookOpenText, BookmarkSimple, ClockCounterClockwise, Code, Columns, DotsThreeVertical, DownloadSimple, EyeSlash, FloppyDisk, GearSix, GlobeHemisphereWest, Key, MagnifyingGlass, Minus, PictureInPicture, Plus, Shield, ShieldSlash, Sidebar, User, X } from '@phosphor-icons/react';
import { native } from '../native';
import { useLibrary } from '../store/library';
import { useSettings, useT } from '../store/settings';
import { useActiveTab, useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { ACTION_LABELS, runAction, takeScreenshot } from '../lib/actions';

// macOS (WKWebView) ne capture que la zone visible.
const fullPageCapture = !/Mac/.test(navigator.userAgent);
import { prettyCombo } from '../lib/keys';
import { isInternal } from '../lib/url';
import { AddressBar } from './AddressBar';
import { cloudConfigured } from '../lib/cloud';
import { useMenu } from '../hooks/useMenu';
import type { MenuEntry } from '../components/Menu';
import { WindowControls } from './WindowControls';
import { useShield } from '../hooks/useShield';

export function Toolbar({ controls }: { controls: 'start' | 'end' | null }) {
  const t = useT();
  const tab = useActiveTab();
  const tabs = useTabs();
  const settings = useSettings();
  const { panel, togglePanel, openDialog, setFind } = useUi();
  const downloads = useLibrary((s) => s.downloads);
  const account = useLibrary((s) => s.account);
  const shield = useShield();
  const menu = useMenu();
  const menuButton = useRef<HTMLButtonElement>(null);
  const web = tab.native && !isInternal(tab.url);
  const active = downloads.some((d) => d.state === 'progressing');
  const lang = settings.language;
  const hint = (id: keyof typeof ACTION_LABELS) => prettyCombo(settings.shortcuts[id], lang);

  const act = (type: 'back' | 'forward' | 'reload' | 'stop') => web && void native.tabs.action(tab.id, { type });

  const setZoom = (zoom: number) => {
    const level = Math.round(Math.min(3, Math.max(0.3, zoom)) * 10) / 10;
    tabs.patch(tab.id, { zoom: level });
    void native.tabs.action(tab.id, { type: 'zoom', level });
  };

  const openMenu = () => {
    const r = menuButton.current!.getBoundingClientRect();
    const items: MenuEntry[] = [
      { label: t('Nouvel onglet', 'New tab'), icon: <Plus size={14} />, hint: hint('newTab'), onSelect: () => runAction('newTab', t) },
      { label: t('Nouvel onglet privé', 'New private tab'), icon: <EyeSlash size={14} />, hint: hint('newPrivateTab'), onSelect: () => runAction('newPrivateTab', t) },
      'separator',
      { label: t('Historique', 'History'), icon: <ClockCounterClockwise size={14} />, hint: hint('history'), onSelect: () => tabs.open('explore://history') },
      { label: t('Favoris', 'Bookmarks'), icon: <BookmarkSimple size={14} />, onSelect: () => tabs.open('explore://bookmarks') },
      { label: t('Téléchargements', 'Downloads'), icon: <DownloadSimple size={14} />, hint: hint('downloads'), onSelect: () => togglePanel('downloads') },
      { label: t('Mots de passe', 'Passwords'), icon: <Key size={14} />, onSelect: () => tabs.open('explore://passwords') },
      { label: 'VPN', icon: <GlobeHemisphereWest size={14} />, onSelect: () => tabs.open('explore://vpn') },
      'separator',
      { label: t('Rechercher dans la page', 'Find in page'), icon: <MagnifyingGlass size={14} />, disabled: !web, onSelect: () => setFind(true) },
      {
        label: tab.reader ? t('Quitter le mode lecture', 'Exit reader view') : t('Mode lecture', 'Reader view'),
        icon: <BookOpenText size={14} />,
        disabled: !web,
        onSelect: () => {
          if (tab.reader) void native.tabs.action(tab.id, { type: 'reload' });
          else void native.tabs.action(tab.id, { type: 'reader', dark: settings.readerDark });
          tabs.patch(tab.id, { reader: !tab.reader });
        },
      },
      { label: t("Capture d'écran", 'Screenshot'), icon: <Camera size={14} />, disabled: !web, hint: hint('screenshot'), onSelect: () => void takeScreenshot(false, t) },
      ...(fullPageCapture
        ? [{ label: t('Capture de la page entière', 'Full-page screenshot'), icon: <ArrowsVertical size={14} />, disabled: !web, onSelect: () => void takeScreenshot(true, t) }]
        : []),
      { label: t('Vidéo en incrustation', 'Picture in picture'), icon: <PictureInPicture size={14} />, disabled: !web, hint: hint('pictureInPicture'), onSelect: () => runAction('pictureInPicture', t) },
      ...(settings.labs.splitView
        ? [{ label: tab.splitWith ? t("Quitter l'écran partagé", 'Exit split view') : t('Écran partagé', 'Split view'), icon: <Columns size={14} />, onSelect: () => (tab.splitWith ? tabs.unsplit(tab.id) : tabs.split('row')) }]
        : []),
      { label: t('Enregistrer la session', 'Save session'), icon: <FloppyDisk size={14} />, hint: hint('saveSession'), onSelect: () => runAction('saveSession', t) },
      { label: t('Outils de développement', 'Developer tools'), icon: <Code size={14} />, disabled: !web, onSelect: () => void native.tabs.action(tab.id, { type: 'devtools' }) },
      'separator',
      ...(cloudConfigured
        ? [{ label: account ? account.name : t('Se connecter', 'Sign in'), icon: <User size={14} />, onSelect: () => (account ? tabs.open('explore://settings?section=account') : openDialog('auth', 'login')) }]
        : []),
      { label: t('Réglages', 'Settings'), icon: <GearSix size={14} />, onSelect: () => tabs.open('explore://settings') },
    ];
    menu.open(r.right - 240, r.bottom + 6, items);
  };

  return (
    <div className="relative flex h-11 shrink-0 items-center gap-1 pr-1 pl-2" data-drag>
      {controls === 'start' && <WindowControls side="start" />}
      {settings.tabPosition !== 'top' && settings.tabPosition !== 'bottom' && settings.sidebarCollapsed && settings.tabPosition === 'left' && (
        <button className="btn-icon" title={ACTION_LABELS.toggleSidebar[lang === 'fr' ? 0 : 1]} onClick={() => runAction('toggleSidebar', t)}>
          <Sidebar size={16} />
        </button>
      )}
      <button className="btn-icon" disabled={!web} title={t('Précédent', 'Back')} onClick={() => act('back')}>
        <ArrowLeft size={16} />
      </button>
      <button className="btn-icon" disabled={!web} title={t('Suivant', 'Forward')} onClick={() => act('forward')}>
        <ArrowRight size={16} />
      </button>
      <button
        className="btn-icon"
        disabled={!web}
        title={tab.loading ? t('Arrêter', 'Stop') : t('Recharger', 'Reload')}
        onClick={() => {
          act(tab.loading ? 'stop' : 'reload');
          if (tab.loading) tabs.patch(tab.id, { loading: false });
        }}
      >
        {tab.loading ? <X size={16} /> : <ArrowClockwise size={15} />}
      </button>

      <div className="mx-1 flex min-w-0 flex-1 items-center gap-1">
        <AddressBar />
        {tab.zoom !== 1 && web && (
          <div className="flex items-center rounded-ctl bg-raised text-muted">
            <button className="btn-icon size-7" onClick={() => setZoom(tab.zoom - 0.1)} title={t('Dézoomer', 'Zoom out')}>
              <Minus size={13} />
            </button>
            <button className="tabular-nums hover:text-fg" onClick={() => setZoom(1)} title={t('Réinitialiser le zoom', 'Reset zoom')}>
              {Math.round(tab.zoom * 100)} %
            </button>
            <button className="btn-icon size-7" onClick={() => setZoom(tab.zoom + 0.1)} title={t('Zoomer', 'Zoom in')}>
              <Plus size={13} />
            </button>
          </div>
        )}
      </div>

      <button
        className={`btn-icon w-auto gap-1.5 px-2 ${panel === 'shield' ? 'bg-hover text-fg' : ''}`}
        title={t('Bouclier anti-pub', 'Ad shield')}
        onClick={() => togglePanel('shield')}
      >
        {shield.enabled ? <Shield size={15} /> : <ShieldSlash size={15} />}
        {shield.enabled && shield.blocked > 0 && <span className="text-xs tabular-nums">{shield.blocked > 999 ? `${Math.floor(shield.blocked / 1000)}k` : shield.blocked}</span>}
      </button>
      <button
        className={`btn-icon relative ${panel === 'downloads' ? 'bg-hover text-fg' : ''}`}
        title={t('Téléchargements', 'Downloads')}
        onClick={() => togglePanel('downloads')}
      >
        <DownloadSimple size={16} />
        {active && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-accent" />}
      </button>
      <button ref={menuButton} className="btn-icon" title={t('Menu', 'Menu')} onClick={openMenu}>
        <DotsThreeVertical size={16} />
      </button>
      {controls === 'end' && (
        <div className="-mr-1 ml-1 h-11">
          <WindowControls side="end" />
        </div>
      )}
      {menu.node}
      {web && tab.loading && <div className="loading-bar" aria-hidden />}
    </div>
  );
}

