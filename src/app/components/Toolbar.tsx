import { useRef } from 'react';
import { ArrowCircleUp, ArrowClockwise, ArrowsVertical, Camera, ArrowLeft, ArrowRight, BookOpenText, BookmarkSimple, ClockCounterClockwise, Code, Columns, DotsThreeVertical, DownloadSimple, EyeSlash, FilePdf, FloppyDisk, GearSix, GlobeHemisphereWest, Key, MagnifyingGlass, Minus, PictureInPicture, Plus, Shield, ShieldSlash, User, X } from '@phosphor-icons/react';
import { native, pdf } from '../native';
import { useLibrary } from '../store/library';
import { useSettings, useT } from '../store/settings';
import { useActiveTab, useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { ACTION_LABELS, runAction, takeScreenshot } from '../lib/actions';

// macOS (WKWebView) ne capture que la zone visible.
const fullPageCapture = !/Mac/.test(navigator.userAgent);
import { prettyCombo } from '../lib/keys';
import { isInternal, pdfSource } from '../lib/url';
import { AddressBar } from './AddressBar';
import { cloudConfigured } from '../lib/cloud';
import { useMenu } from '../hooks/useMenu';
import type { MenuEntry } from '../components/Menu';
import { WindowControls } from './WindowControls';
import { useShield } from '../hooks/useShield';
import { useUpdate } from '../store/update';
import { DevicesButton } from './OtherDevices';
import { useDevicesMode } from '../store/devices';

/**
 * Pastille de mise à jour : reste visible dans la barre d'outils (la notification de démarrage,
 * elle, peut passer sous une page web). Un clic télécharge puis relance l'application.
 */
function UpdateChip() {
  const t = useT();
  const { phase, version, progress, dismissed, install, dismiss } = useUpdate();
  if (dismissed || (phase !== 'available' && phase !== 'downloading' && phase !== 'ready')) return null;
  const label =
    phase === 'downloading'
      ? `${Math.round(progress * 100)} %`
      : phase === 'ready'
        ? t('Redémarrer', 'Restart')
        : t('Mettre à jour', 'Update');
  return (
    <div className="update-chip flex h-7 items-center rounded-full bg-accent/15 pr-0.5 pl-2.5 text-xs text-accent">
      <button
        className="flex items-center gap-1.5 font-medium"
        disabled={phase === 'downloading'}
        title={t(`Installer Explore ${version} et redémarrer`, `Install Explore ${version} and restart`)}
        onClick={() => void install(true)}
      >
        <ArrowCircleUp size={15} weight="fill" />
        <span className="tabular-nums">{label}</span>
      </button>
      <button className="ml-1 grid size-6 place-items-center rounded-full opacity-60 hover:bg-accent/20 hover:opacity-100" aria-label={t('Plus tard', 'Later')} title={t('Plus tard', 'Later')} onClick={dismiss}>
        <X size={11} />
      </button>
    </div>
  );
}

export function Toolbar({ controls }: { controls: 'start' | 'end' | null }) {
  const t = useT();
  const tab = useActiveTab();
  const tabs = useTabs();
  const settings = useSettings();
  const { panel, togglePanel, openDialog, setFind } = useUi();
  const downloads = useLibrary((s) => s.downloads);
  const account = useLibrary((s) => s.account);
  const shield = useShield();
  const devicesMode = useDevicesMode();
  const menu = useMenu();
  const menuButton = useRef<HTMLButtonElement>(null);
  const web = tab.native && !isInternal(tab.url);
  // PDF ouvert depuis une page : elle est toujours dans la webview, « Précédent » la remontre.
  const backFromPdf = tab.native && pdfSource(tab.url) !== null;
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
      ...(pdf.canSave
        ? [{ label: t('Ouvrir un PDF…', 'Open a PDF…'), icon: <FilePdf size={14} />, onSelect: () => void pdf.pick().then((url) => url && tabs.open(url)) }]
        : []),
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
      <button
        className="btn-icon"
        disabled={!web && !backFromPdf}
        title={t('Précédent', 'Back')}
        onClick={() => (backFromPdf ? void native.tabs.url(tab.id).then((url) => url && /^https?:/.test(url) && tabs.patch(tab.id, { url, loading: false })) : act('back'))}
      >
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

      <UpdateChip />
      {devicesMode === 'button' && <DevicesButton />}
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

