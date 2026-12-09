import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type MouseEvent } from 'react';
import { Columns, Copy, EyeSlash, LinkBreak, Plus, PushPin, PushPinSlash, Rows, SpeakerHigh, SpeakerSlash, X, XSquare } from '@phosphor-icons/react';
import { native } from '../native';
import { useSettings, useT } from '../store/settings';
import { useTabs, type Tab } from '../store/tabs';
import { focusAddressBar } from '../lib/actions';
import { NEW_TAB } from '../lib/url';
import { useTabTitle } from '../hooks/useTabTitle';
import { Favicon } from './Favicon';
import { useTabPreview } from '../hooks/useTabPreview';
import { useMenu } from '../hooks/useMenu';
import { DevicesSection } from './OtherDevices';
import { useDevicesMode } from '../store/devices';

/** Son de l'onglet : indique ce qui joue et coupe ou rétablit le son d'un clic. */
function AudioButton({ tab, size = 13 }: { tab: Tab; size?: number }) {
  const t = useT();
  if (!tab.muted && !tab.playing) return null;
  const toggle = () => {
    void native.tabs.action(tab.id, { type: 'mute', muted: !tab.muted });
    useTabs.getState().patch(tab.id, { muted: !tab.muted });
  };
  return (
    <button
      aria-label={tab.muted ? t('Réactiver le son', 'Unmute') : t('Couper le son', 'Mute')}
      title={tab.muted ? t('Réactiver le son', 'Unmute') : t('Couper le son', 'Mute')}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        toggle();
      }}
      className={`grid size-5 shrink-0 place-items-center rounded hover:bg-hover hover:text-fg ${tab.muted ? 'text-faint' : 'audio-live text-accent'}`}
    >
      {tab.muted ? <SpeakerSlash size={size} /> : <SpeakerHigh size={size} weight="fill" />}
    </button>
  );
}

/** Position de l'onglet actif dans la liste verticale, pour le surlignage qui glisse. */
function useActiveGlider() {
  const list = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ top: number; height: number } | null>(null);
  const measure = useCallback(() => {
    const root = list.current;
    const el = root?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    // Position dans la liste elle-même (chaque onglet est enveloppé : `offsetTop` vaudrait 0).
    const next = root && el ? { top: Math.round(el.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop), height: el.offsetHeight } : null;
    setBox((old) => (old && next && old.top === next.top && old.height === next.height ? old : next));
  }, []);
  // À chaque rendu de la liste (onglet actif, ajout, fermeture, déplacement, changement d'espace)…
  // Mesure de la mise en page : elle ne peut se faire qu'après le rendu.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useLayoutEffect(measure);
  // … et quand la liste change de taille ou que ses lignes bougent sans nouveau rendu (animations).
  useEffect(() => {
    const root = list.current;
    if (!root) return;
    const resize = new ResizeObserver(measure);
    resize.observe(root);
    const mutations = new MutationObserver(measure);
    mutations.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-selected'] });
    root.addEventListener('animationend', measure, true);
    return () => {
      resize.disconnect();
      mutations.disconnect();
      root.removeEventListener('animationend', measure, true);
    };
  }, [measure]);
  return { list, box };
}

function useTabMenu() {
  const t = useT();
  const menu = useMenu();
  const store = useTabs();
  const splitEnabled = useSettings((s) => s.labs.splitView);

  const openFor = (e: MouseEvent, tab: Tab) => {
    e.preventDefault();
    menu.open(e.clientX, e.clientY, [
      { label: t('Nouvel onglet à droite', 'New tab to the right'), icon: <Plus size={14} />, onSelect: () => store.open(NEW_TAB, { after: tab.id }) },
      { label: t('Dupliquer', 'Duplicate'), icon: <Copy size={14} />, onSelect: () => store.duplicate(tab.id) },
      {
        label: tab.pinned ? t('Désépingler', 'Unpin') : t('Épingler', 'Pin'),
        icon: tab.pinned ? <PushPinSlash size={14} /> : <PushPin size={14} />,
        onSelect: () => store.togglePin(tab.id),
      },
      {
        label: tab.muted ? t('Réactiver le son', 'Unmute') : t('Couper le son', 'Mute'),
        icon: tab.muted ? <SpeakerHigh size={14} /> : <SpeakerSlash size={14} />,
        disabled: !tab.native,
        onSelect: () => {
          void native.tabs.action(tab.id, { type: 'mute', muted: !tab.muted });
          store.patch(tab.id, { muted: !tab.muted });
        },
      },
      ...(splitEnabled
        ? tab.splitWith
          ? [{ label: t("Séparer l'écran partagé", 'Unsplit'), icon: <LinkBreak size={14} />, onSelect: () => store.unsplit(tab.id) }]
          : [
              {
                label: t('Partager l’écran côte à côte', 'Split side by side'),
                icon: <Columns size={14} />,
                onSelect: () => {
                  store.activate(tab.id);
                  store.split('row');
                },
              },
              {
                label: t('Partager l’écran en hauteur', 'Split top and bottom'),
                icon: <Rows size={14} />,
                onSelect: () => {
                  store.activate(tab.id);
                  store.split('column');
                },
              },
            ]
        : []),
      'separator',
      { label: t('Fermer les autres onglets', 'Close other tabs'), icon: <XSquare size={14} />, onSelect: () => store.closeOthers(tab.id) },
      { label: t("Fermer l'onglet", 'Close tab'), icon: <X size={14} />, onSelect: () => store.close(tab.id) },
    ]);
  };
  return { openFor, node: menu.node };
}

function useDragReorder() {
  const move = useTabs((s) => s.move);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  return {
    dragId,
    overIndex,
    bind: (tab: Tab, index: number, axis: 'x' | 'y') => ({
      draggable: true,
      onDragStart: (e: DragEvent) => {
        setDragId(tab.id);
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/uri-list', tab.url);
      },
      onDragOver: (e: DragEvent<HTMLElement>) => {
        if (!dragId) return;
        e.preventDefault();
        const r = e.currentTarget.getBoundingClientRect();
        const after = axis === 'y' ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2;
        setOverIndex(index + (after ? 1 : 0));
      },
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        if (dragId && overIndex !== null) {
          const from = useTabs.getState().tabs.findIndex((t) => t.id === dragId);
          move(dragId, overIndex > from ? overIndex - 1 : overIndex);
        }
        setDragId(null);
        setOverIndex(null);
      },
      onDragEnd: () => {
        setDragId(null);
        setOverIndex(null);
      },
    }),
  };
}

function NewTabButton({ compact }: { compact?: boolean }) {
  const t = useT();
  const open = useTabs((s) => s.open);
  return (
    <button
      onClick={() => {
        open(NEW_TAB);
        focusAddressBar();
      }}
      title={t('Nouvel onglet', 'New tab')}
      className={compact ? 'btn-icon' : 'flex h-8 w-full items-center gap-2.5 rounded-ctl px-2.5 text-muted hover:bg-hover hover:text-fg'}
    >
      <Plus size={15} />
      {!compact && <span>{t('Nouvel onglet', 'New tab')}</span>}
    </button>
  );
}

/** Onglet épinglé : une tuile carrée avec l'icône du site, en tête de la liste. */
function PinnedTile({
  tab,
  active,
  title,
  onActivate,
  onClose,
  onMenu,
  preview,
  drag,
  dropBefore,
}: {
  tab: Tab;
  active: boolean;
  title: string;
  onActivate: () => void;
  onClose: () => void;
  onMenu: (e: MouseEvent) => void;
  preview: ReturnType<typeof useTabPreview>;
  drag: ReturnType<ReturnType<typeof useDragReorder>['bind']>;
  dropBefore: boolean;
}) {
  return (
    <div
      role="tab"
      aria-selected={active}
      data-pinned=""
      data-asleep={tab.asleep ? '' : undefined}
      title={title}
      onMouseDown={(e) => {
        preview.hide();
        if (e.button === 0) onActivate();
      }}
      {...preview.bind(tab)}
      onAuxClick={(e) => e.button === 1 && onClose()}
      onContextMenu={onMenu}
      {...drag}
      className={`tab-in pin-tile relative grid h-9 min-w-9 place-items-center rounded-ctl transition-colors duration-150 ${
        active ? 'bg-raised text-fg ring-1 ring-accent/60 ring-inset' : 'bg-fg/[0.04] text-muted hover:bg-hover hover:text-fg'
      }`}
    >
      {dropBefore && <span className="absolute top-1.5 bottom-1.5 -left-[3px] w-0.5 rounded bg-accent" />}
      <Favicon url={tab.url} loading={tab.loading} isPrivate={tab.isPrivate} />
      {(tab.playing || tab.muted) && (
        <span className="absolute -top-1 -right-1 rounded-full bg-surface p-px">
          <AudioButton tab={tab} size={10} />
        </span>
      )}
    </div>
  );
}

/** Liste verticale (barre latérale). */
export function TabColumn({ collapsed }: { collapsed: boolean }) {
  const { tabs: allTabs, activeId, activate, close, space } = useTabs();
  const inSpace = allTabs.filter((tab) => tab.space === space);
  const pinned = inSpace.filter((tab) => tab.pinned);
  const tabs = inSpace.filter((tab) => !tab.pinned);
  const title = useTabTitle();
  const menu = useTabMenu();
  const drag = useDragReorder();
  const t = useT();
  const preview = useTabPreview('y');
  const pinPreview = useTabPreview('y');
  const { list: tabList, box: glide } = useActiveGlider();
  const devicesMode = useDevicesMode();

  return (
    <>
      {pinned.length > 0 && (
        <div className={`grid shrink-0 gap-1.5 px-2 pb-2 ${collapsed ? 'grid-cols-1 justify-items-center' : 'grid-cols-[repeat(auto-fill,minmax(36px,1fr))]'}`} role="tablist" aria-label={t('Onglets épinglés', 'Pinned tabs')} data-drag="soft">
          {pinned.map((tab) => (
            <PinnedTile
              key={tab.id}
              tab={tab}
              active={tab.id === activeId}
              title={title(tab)}
              onActivate={() => activate(tab.id)}
              onClose={() => close(tab.id)}
              onMenu={(e) => menu.openFor(e, tab)}
              preview={pinPreview}
              drag={drag.bind(tab, allTabs.indexOf(tab), 'x')}
              dropBefore={drag.overIndex === allTabs.indexOf(tab) && !!drag.dragId}
            />
          ))}
          {!drag.dragId && pinPreview.node}
        </div>
      )}
      <div ref={tabList} className="relative flex min-h-0 flex-1 flex-col gap-px overflow-y-auto px-2 pb-2" role="tablist" aria-orientation="vertical" data-drag="soft">
        {/* Surlignage de l'onglet actif : un seul, qui glisse d'un onglet à l'autre. */}
        {glide && (
          <div aria-hidden className="tab-glider pointer-events-none absolute right-2 left-2 rounded-ctl bg-raised" style={{ transform: `translateY(${glide.top}px)`, height: glide.height }}>
            <span className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-accent" />
          </div>
        )}
        {tabs.map((tab) => {
          const active = tab.id === activeId;
          const partner = tab.splitWith && tab.splitWith === activeId;
          return (
            <div key={tab.id} className="relative">
              {drag.overIndex === allTabs.indexOf(tab) && drag.dragId && <div className="absolute -top-px right-1 left-1 h-0.5 rounded bg-accent" />}
              <div
                role="tab"
                aria-selected={active}
                data-asleep={tab.asleep ? '' : undefined}
                tabIndex={active ? 0 : -1}
                title={tab.url}
                onMouseDown={(e) => {
                  preview.hide();
                  if (e.button === 0) activate(tab.id);
                }}
                {...preview.bind(tab)}
                onAuxClick={(e) => e.button === 1 && close(tab.id)}
                onContextMenu={(e) => menu.openFor(e, tab)}
                {...drag.bind(tab, allTabs.indexOf(tab), 'y')}
                className={`tab-in group relative flex h-8 items-center gap-2.5 rounded-ctl px-2.5 transition-colors duration-150 ${
                  active ? (glide ? 'text-fg' : 'bg-raised text-fg') : partner ? 'bg-raised/50 text-fg' : 'text-muted hover:bg-hover hover:text-fg'
                } ${drag.dragId === tab.id ? 'opacity-40' : ''} ${collapsed ? 'justify-center px-0' : ''}`}
              >
                {active && !glide && <span className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-accent" />}
                <Favicon url={tab.url} loading={tab.loading} isPrivate={tab.isPrivate} />
                {!collapsed && (
                  <>
                    <span className="min-w-0 flex-1 truncate">{title(tab)}</span>
                    <AudioButton tab={tab} />
                    {tab.splitWith && <Columns size={13} className="text-faint" />}
                    <button
                      aria-label={t("Fermer l'onglet", 'Close tab')}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={() => close(tab.id)}
                      className="btn-icon -mr-1 size-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <X size={13} />
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
        <div className={collapsed ? 'flex justify-center' : ''}>
          <NewTabButton compact={collapsed} />
        </div>
        {devicesMode === 'list' && !collapsed && <DevicesSection />}
        {menu.node}
        {!drag.dragId && preview.node}
      </div>
    </>
  );
}

/** Bande horizontale (onglets en haut ou en bas). */
export function TabStrip() {
  const { tabs: allTabs, activeId, activate, close, space } = useTabs();
  const tabs = allTabs.filter((tab) => tab.space === space);
  const title = useTabTitle();
  const menu = useTabMenu();
  const drag = useDragReorder();
  const t = useT();
  const dense = tabs.filter((tab) => !tab.pinned).length > 12;
  const preview = useTabPreview('x');
  const pinCount = tabs.filter((tab) => tab.pinned).length;

  return (
    <div className="flex min-w-0 flex-1 items-center gap-px overflow-x-auto px-1" role="tablist">
      {tabs.map((tab, i) => {
        const active = tab.id === activeId;
        const compact = dense || tab.pinned;
        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={active}
            data-asleep={tab.asleep ? '' : undefined}
            title={title(tab)}
            onMouseDown={(e) => {
              preview.hide();
              if (e.button === 0) activate(tab.id);
            }}
            {...preview.bind(tab)}
            onAuxClick={(e) => e.button === 1 && close(tab.id)}
            onContextMenu={(e) => menu.openFor(e, tab)}
            {...drag.bind(tab, allTabs.indexOf(tab), 'x')}
            data-pinned={tab.pinned ? '' : undefined}
            className={`tab-in-x group relative flex h-7 min-w-0 items-center gap-2 rounded-ctl px-2 transition-colors duration-150 ${
              compact ? 'w-9 shrink-0 justify-center' : 'max-w-52 min-w-24 flex-1'
            } ${active ? 'bg-raised text-fg' : 'text-muted hover:bg-hover hover:text-fg'} ${drag.dragId === tab.id ? 'opacity-40' : ''} ${
              pinCount > 0 && i === pinCount ? 'ml-1.5' : ''
            }`}
          >
            {drag.overIndex === allTabs.indexOf(tab) && drag.dragId && <span className="absolute top-1 bottom-1 -left-px w-0.5 rounded bg-accent" />}
            {active && <span className="absolute right-2 bottom-0 left-2 h-0.5 rounded-full bg-accent" />}
            <Favicon url={tab.url} loading={tab.loading} isPrivate={tab.isPrivate} />
            {!compact && (
              <>
                <span className="min-w-0 flex-1 truncate">{title(tab)}</span>
                <AudioButton tab={tab} size={12} />
                {tab.isPrivate && <EyeSlash size={12} className="text-faint" />}
                <button
                  aria-label={t("Fermer l'onglet", 'Close tab')}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => close(tab.id)}
                  className="btn-icon -mr-1 size-5 opacity-0 group-hover:opacity-100"
                >
                  <X size={12} />
                </button>
              </>
            )}
          </div>
        );
      })}
      <NewTabButton compact />
      {menu.node}
      {!drag.dragId && preview.node}
    </div>
  );
}
