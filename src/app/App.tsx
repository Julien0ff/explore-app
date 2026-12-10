import { useEffect, useRef } from 'react';
import { pdf } from './native';
import { EyeSlash, GearSix as SettingsIcon, SidebarSimple } from '@phosphor-icons/react';
import { useSettings, useT } from './store/settings';
import { useTabs } from './store/tabs';
import { useWindowDrag } from './hooks/useWindowDrag';
import { useNativeEvents } from './hooks/useNativeEvents';
import { useAmbient } from './hooks/useAmbient';
import { useTabAudio, useTabSleep } from './hooks/useTabSleep';
import { useThumbCapture } from './hooks/useThumbs';
import { TabColumn, TabStrip } from './components/Tabs';
import { Toolbar } from './components/Toolbar';
import { Viewport } from './components/Viewport';
import { SidePanel } from './components/SidePanel';
import { BookmarksBar } from './components/BookmarksBar';
import { CommandPalette, ConfirmDialog, Toast } from './components/Overlays';
import { AuthDialog } from './components/AuthDialog';
import { CaptureDialog } from './components/CaptureDialog';
import { Onboarding } from './components/Onboarding';
import { WhatsNew } from './components/WhatsNew';
import { useShieldSites } from './hooks/useShieldSites';
import { useDeviceSync } from './store/devices';
import { WindowControls } from './components/WindowControls';
import { SpaceSwitcher } from './components/SpaceSwitcher';
import { isInternal, NEW_TAB } from './lib/url';

function Sidebar({ side }: { side: 'left' | 'right' }) {
  const t = useT();
  const { sidebarWidth, sidebarCollapsed, windowStyle, set } = useSettings();
  const open = useTabs((s) => s.open);
  const width = sidebarCollapsed ? 52 : sidebarWidth;
  const dragging = useRef(false);

  const resize = (e: React.PointerEvent) => {
    dragging.current = true;
    const startX = e.clientX;
    const start = sidebarWidth;
    const move = (ev: PointerEvent) => {
      const delta = side === 'left' ? ev.clientX - startX : startX - ev.clientX;
      set({ sidebarWidth: Math.round(Math.min(420, Math.max(180, start + delta))) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const controls = side === 'left' ? windowStyle === 'mac' : windowStyle === 'windows';

  return (
    <nav
      className={`relative flex shrink-0 flex-col bg-surface ${side === 'left' ? 'order-first border-r' : 'order-last border-l'} border-line`}
      style={{ width }}
      aria-label={t('Onglets', 'Tabs')}
    >
      <div className={`flex h-11 shrink-0 items-center ${side === 'right' ? 'flex-row-reverse' : ''}`} data-drag>
        {controls && !sidebarCollapsed && <WindowControls side={side === 'left' ? 'start' : 'end'} />}
        <div className="flex-1" data-drag />
        <button
          className="btn-icon mx-2"
          title={sidebarCollapsed ? t('Déplier', 'Expand') : t('Replier', 'Collapse')}
          onClick={() => set({ sidebarCollapsed: !sidebarCollapsed })}
        >
          {side === 'left' ? <SidebarSimple size={15} className={sidebarCollapsed ? 'rotate-180' : ''} /> : <SidebarSimple size={15} className={sidebarCollapsed ? 'rotate-180' : ''} />}
        </button>
      </div>

      <TabColumn collapsed={sidebarCollapsed} />

      <div className={`flex shrink-0 items-center gap-1 border-t border-line p-2 ${sidebarCollapsed ? 'flex-col' : ''}`} data-drag="soft">
        <SpaceSwitcher vertical={sidebarCollapsed} />
        <button className="btn-icon" title={t('Nouvel onglet privé', 'New private tab')} onClick={() => open(NEW_TAB, { isPrivate: true })}>
          <EyeSlash size={15} />
        </button>
        <button className="btn-icon" title={t('Réglages', 'Settings')} onClick={() => open('explore://settings')}>
          <SettingsIcon size={15} />
        </button>
      </div>

      {!sidebarCollapsed && (
        <div
          onPointerDown={resize}
          className={`absolute top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-accent/40 ${side === 'left' ? '-right-1' : '-left-1'}`}
          role="separator"
          aria-orientation="vertical"
        />
      )}
    </nav>
  );
}

export function App() {
  useNativeEvents();
  useWindowDrag();
  useAmbient();
  useTabSleep();
  useTabAudio();
  useThumbCapture();
  useShieldSites();
  useDeviceSync();
  // Le moteur web suit le réglage « Lecteur PDF d'Explore » pour les liens cliqués dans les pages.
  const pdfViewer = useSettings((x) => x.pdfViewer);
  useEffect(() => void pdf.setViewer(pdfViewer).catch(() => undefined), [pdfViewer]);
  const { tabPosition, windowStyle, showBookmarksBar, ambient, cardLayout } = useSettings();
  // Éclairage ambiant : couleur de la page web affichée (pas des pages internes).
  const ambientColor = useTabs((s) => {
    const tab = s.tabs.find((x) => x.id === s.activeId);
    return ambient && tab && !isInternal(tab.url) ? (tab.color ?? null) : null;
  });
  const vertical = tabPosition === 'left' || tabPosition === 'right';
  // Chaque espace peut avoir sa couleur d'accent.
  const spaceColor = useTabs((s) => s.spaces.find((x) => x.id === s.space)?.color ?? null);
  const rootStyle = {
    ...(ambient ? { '--ambient': ambientColor ?? 'var(--base)' } : {}),
    ...(spaceColor ? { '--accent': spaceColor, '--accent-soft': `color-mix(in oklab, ${spaceColor} 17%, transparent)` } : {}),
  } as React.CSSProperties;

  // Où placer les boutons de fenêtre selon la disposition.
  const toolbarControls: 'start' | 'end' | null =
    tabPosition === 'top' ? null : tabPosition === 'left' ? (windowStyle === 'windows' ? 'end' : null) : tabPosition === 'right' ? (windowStyle === 'mac' ? 'start' : null) : windowStyle === 'mac' ? 'start' : 'end';

  const strip = (
    <div className={`flex h-10 shrink-0 items-center bg-surface ${tabPosition === 'top' ? 'border-b' : 'border-t'} border-line`} data-drag>
      {tabPosition === 'top' && <WindowControls side="start" />}
      <SpaceSwitcher bare />
      <TabStrip />
      {tabPosition === 'top' && <WindowControls side="end" />}
    </div>
  );

  return (
    <div
      className="relative flex h-full w-full"
      data-ambient={ambient ? '' : undefined}
      // Sans couleur ambiante, retour en douceur à la teinte de base plutôt que d'un coup.
      style={rootStyle}
    >
      {ambient && <div className="ambient-glow" data-lit={ambientColor ? '' : undefined} aria-hidden />}
      {vertical && <Sidebar side={tabPosition} />}
      <main className="flex min-w-0 flex-1 flex-col">
        {tabPosition === 'top' && strip}
        <Toolbar controls={toolbarControls} />
        {showBookmarksBar && <BookmarksBar />}
        <div className={`flex min-h-0 flex-1 ${cardLayout ? 'card-host' : 'border-t border-line'}`}>
          <Viewport />
          <SidePanel />
        </div>
        {tabPosition === 'bottom' && strip}
      </main>
      <CommandPalette />
      <ConfirmDialog />
      <AuthDialog />
      <CaptureDialog />
      <Onboarding />
      <WhatsNew />
      <Toast />
    </div>
  );
}
