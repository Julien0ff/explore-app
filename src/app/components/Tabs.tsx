import { useState, type DragEvent, type MouseEvent } from 'react';
import { Columns, Copy, EyeSlash, LinkBreak, Plus, Rows, SpeakerHigh, SpeakerSlash, X, XSquare } from '@phosphor-icons/react';
import { native } from '../native';
import { useSettings, useT } from '../store/settings';
import { useTabs, type Tab } from '../store/tabs';
import { focusAddressBar } from '../lib/actions';
import { NEW_TAB } from '../lib/url';
import { useTabTitle } from '../hooks/useTabTitle';
import { Favicon } from './Favicon';
import { useMenu } from '../hooks/useMenu';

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

/** Liste verticale (barre latérale). */
export function TabColumn({ collapsed }: { collapsed: boolean }) {
  const { tabs, activeId, activate, close } = useTabs();
  const title = useTabTitle();
  const menu = useTabMenu();
  const drag = useDragReorder();
  const t = useT();

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto px-2 pb-2" role="tablist" aria-orientation="vertical" data-drag="soft">
      {tabs.map((tab, i) => {
        const active = tab.id === activeId;
        const partner = tab.splitWith && tab.splitWith === activeId;
        return (
          <div key={tab.id} className="relative">
            {drag.overIndex === i && drag.dragId && <div className="absolute -top-px right-1 left-1 h-0.5 rounded bg-accent" />}
            <div
              role="tab"
              aria-selected={active}
              data-asleep={tab.asleep ? '' : undefined}
              tabIndex={active ? 0 : -1}
              title={tab.url}
              onMouseDown={(e) => e.button === 0 && activate(tab.id)}
              onAuxClick={(e) => e.button === 1 && close(tab.id)}
              onContextMenu={(e) => menu.openFor(e, tab)}
              {...drag.bind(tab, i, 'y')}
              className={`tab-in group relative flex h-8 items-center gap-2.5 rounded-ctl px-2.5 transition-colors duration-150 ${
                active ? 'bg-raised text-fg' : partner ? 'bg-raised/50 text-fg' : 'text-muted hover:bg-hover hover:text-fg'
              } ${drag.dragId === tab.id ? 'opacity-40' : ''} ${collapsed ? 'justify-center px-0' : ''}`}
            >
              {active && <span className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-accent" />}
              <Favicon url={tab.url} loading={tab.loading} isPrivate={tab.isPrivate} />
              {!collapsed && (
                <>
                  <span className="min-w-0 flex-1 truncate">{title(tab)}</span>
                  {tab.muted && <SpeakerSlash size={13} className="text-faint" />}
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
      {menu.node}
    </div>
  );
}

/** Bande horizontale (onglets en haut ou en bas). */
export function TabStrip() {
  const { tabs, activeId, activate, close } = useTabs();
  const title = useTabTitle();
  const menu = useTabMenu();
  const drag = useDragReorder();
  const t = useT();
  const dense = tabs.length > 12;

  return (
    <div className="flex min-w-0 flex-1 items-center gap-px overflow-x-auto px-1" role="tablist">
      {tabs.map((tab, i) => {
        const active = tab.id === activeId;
        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={active}
            data-asleep={tab.asleep ? '' : undefined}
            title={title(tab)}
            onMouseDown={(e) => e.button === 0 && activate(tab.id)}
            onAuxClick={(e) => e.button === 1 && close(tab.id)}
            onContextMenu={(e) => menu.openFor(e, tab)}
            {...drag.bind(tab, i, 'x')}
            className={`tab-in-x group relative flex h-7 min-w-0 items-center gap-2 rounded-ctl px-2 transition-colors duration-150 ${
              dense ? 'w-9 shrink-0 justify-center' : 'max-w-52 min-w-24 flex-1'
            } ${active ? 'bg-raised text-fg' : 'text-muted hover:bg-hover hover:text-fg'} ${drag.dragId === tab.id ? 'opacity-40' : ''}`}
          >
            {drag.overIndex === i && drag.dragId && <span className="absolute top-1 bottom-1 -left-px w-0.5 rounded bg-accent" />}
            {active && <span className="absolute right-2 bottom-0 left-2 h-0.5 rounded-full bg-accent" />}
            <Favicon url={tab.url} loading={tab.loading} isPrivate={tab.isPrivate} />
            {!dense && (
              <>
                <span className="min-w-0 flex-1 truncate">{title(tab)}</span>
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
    </div>
  );
}
