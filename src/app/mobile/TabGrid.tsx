import { useRef, useState } from 'react';
import { CaretDown, Check, Compass as CompassIcon, Devices, EyeSlash, Plus, PushPin, X } from '@phosphor-icons/react';
import { useDevicesEnabled, useNow, useOtherDevices } from '../store/devices';
import { DeviceIcon } from '../components/OtherDevices';
import { ago } from '../lib/devices';
import { hostOf } from '../lib/url';
import { useSettings } from '../store/settings';
import { useT } from '../store/settings';
import { useSpaceTabs, useTabs, type Tab } from '../store/tabs';
import { useThumbs } from '../store/thumbs';
import { isInternal, NEW_TAB, splitForDisplay } from '../lib/url';
import { Favicon } from '../components/Favicon';
import { usePageLabel } from './pageLabel';

type List = 'normal' | 'private';

/** Part de la largeur d'une carte à glisser pour fermer l'onglet. */
const CLOSE_SWIPE = 0.4;

function Card({ tab, active, onOpen, onClose }: { tab: Tab; active: boolean; onOpen: () => void; onClose: () => void }) {
  const t = useT();
  const thumb = useThumbs((s) => s.thumbs[tab.id]);
  const label = usePageLabel()(tab.url);
  const [dx, setDx] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const drag = useRef<{
    x: number;
    y: number;
    width: number;
    horizontal: boolean | null;
  } | null>(null);
  /** Le dernier geste était un glissement : le clic qui suit ne doit pas ouvrir l'onglet. */
  const dragged = useRef(false);
  const title = tab.title || label || (isInternal(tab.url) ? t('Accueil', 'Home') : splitForDisplay(tab.url).host);

  return (
    <div
      className={`m-card ${active ? 'is-active' : ''} ${dx && !leaving ? 'is-dragging' : ''}`}
      style={{
        transform: dx ? `translateX(${dx}px)` : undefined,
        opacity: dx ? Math.max(0.2, 1 - Math.abs(dx) / 240) : undefined,
      }}
      onPointerDown={(e) => {
        drag.current = {
          x: e.clientX,
          y: e.clientY,
          width: e.currentTarget.offsetWidth,
          horizontal: null,
        };
        dragged.current = false;
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const mx = e.clientX - d.x;
        const my = e.clientY - d.y;
        if (d.horizontal === null && Math.hypot(mx, my) > 8) d.horizontal = Math.abs(mx) > Math.abs(my);
        if (d.horizontal) setDx(mx);
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        dragged.current = !!d?.horizontal;
        if (!d?.horizontal) return setDx(0);
        if (Math.abs(dx) > d.width * CLOSE_SWIPE) {
          setLeaving(true);
          setDx(Math.sign(dx) * d.width * 1.2);
          window.setTimeout(onClose, 160);
        } else setDx(0);
      }}
      onPointerCancel={() => {
        drag.current = null;
        setDx(0);
      }}
    >
      <div className="m-card-head">
        <Favicon url={tab.url} loading={tab.loading} isPrivate={tab.isPrivate} size={14} />
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {tab.pinned && (
          <button className="m-card-pin" onClick={() => useTabs.getState().togglePin(tab.id)} aria-label={t('Désépingler', 'Unpin')}>
            <PushPin size={12} weight="fill" />
          </button>
        )}
        <button className="m-card-close" onClick={onClose} aria-label={t('Fermer l’onglet', 'Close tab')}>
          <X size={13} />
        </button>
      </div>
      <button className="m-card-shot" onClick={() => !dragged.current && onOpen()} aria-label={title}>
        {thumb && !isInternal(tab.url) ? (
          <img src={thumb} alt="" draggable={false} />
        ) : (
          <span className="m-card-home">
            <CompassIcon size={34} />
          </span>
        )}
      </button>
    </div>
  );
}

/** Onglets des autres appareils du compte : une liste par appareil ; toucher un onglet l'ouvre ici. */
function OtherDevices({ onOpen, heading }: { onOpen: (url: string) => void; heading: boolean }) {
  const t = useT();
  const lang = useSettings((s) => s.language);
  const devices = useOtherDevices();
  const now = useNow();
  if (devices.length === 0)
    return heading ? null : (
      <p className="m-grid-empty">{t('Connectez-vous à Explore sur un autre appareil : ses onglets apparaîtront ici.', 'Sign in to Explore on another device: its tabs will show up here.')}</p>
    );
  return (
    <section className="m-devices" aria-label={t('Onglets des autres appareils', 'Tabs from other devices')}>
      {heading && <h2 className="m-devices-title">{t('Sur vos autres appareils', 'On your other devices')}</h2>}
      {devices.map((device) => (
        <div key={device.id} className="m-device">
          <div className="m-device-head">
            <DeviceIcon platform={device.platform} size={16} />
            <span className="min-w-0 flex-1 truncate">{device.name}</span>
            <span className="text-faint tabular-nums">{ago(device.updatedAt, now, lang === 'fr')}</span>
          </div>
          {device.tabs.map((tab, i) => (
            <button key={`${i}-${tab.url}`} className="m-device-tab" onClick={() => onOpen(tab.url)}>
              <Favicon url={tab.url} size={16} />
              <span className="min-w-0 flex-1 truncate">{tab.title || hostOf(tab.url)}</span>
            </button>
          ))}
        </div>
      ))}
    </section>
  );
}

/** Vue des onglets : cartes sur deux colonnes, liste « Onglets » ou « Privé » au choix en haut. */
export function TabGrid({ onDone }: { onDone: () => void }) {
  const t = useT();
  const all = useSpaceTabs();
  const activeId = useTabs((s) => s.activeId);
  const { activate, close, open } = useTabs.getState();
  const activeTab = all.find((x) => x.id === activeId);
  const [list, setList] = useState<List>(activeTab?.isPrivate ? 'private' : 'normal');
  const [picking, setPicking] = useState(false);
  const devicesOn = useDevicesEnabled();
  const devicesView = useSettings((s) => s.devicesView);
  /** Réglage B : la liste des appareils s'ouvre par un bouton de l'en-tête, à la place des cartes. */
  const [showDevices, setShowDevices] = useState(false);
  const openRemote = (url: string) => {
    open(url);
    onDone();
  };
  const normal = all.filter((x) => !x.isPrivate);
  const priv = all.filter((x) => x.isPrivate);
  const shown = list === 'private' ? priv : normal;

  const choose = (id: string) => {
    activate(id);
    onDone();
  };
  const add = () => {
    open(NEW_TAB, { isPrivate: list === 'private' });
    onDone();
  };
  const closeAll = () => {
    // Les onglets épinglés restent.
    for (const tab of shown) if (!tab.pinned) close(tab.id);
    if (list === 'private') setList('normal');
  };

  return (
    <div className="m-grid-screen">
      <header className="m-grid-top">
        <div className="relative">
          <button className="m-grid-pick" onClick={() => setPicking((v) => !v)} aria-expanded={picking}>
            {list === 'private' ? <EyeSlash size={16} /> : null}
            <span>
              {list === 'private' ? t('Privé', 'Private') : t('Onglets', 'Tabs')} · {shown.length}
            </span>
            <CaretDown size={14} />
          </button>
          {picking && (
            <div className="m-dropdown" role="menu">
              {(
                [
                  ['normal', t('Onglets', 'Tabs'), normal.length],
                  ['private', t('Privé', 'Private'), priv.length],
                ] as const
              ).map(([id, name, n]) => (
                <button
                  key={id}
                  role="menuitem"
                  onClick={() => {
                    setList(id);
                    setPicking(false);
                  }}
                >
                  {id === 'private' ? <EyeSlash size={16} /> : <span className="w-4" />}
                  <span className="flex-1 text-left">{name}</span>
                  <span className="text-faint tabular-nums">{n}</span>
                  {list === id && <Check size={14} />}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1">
          {devicesOn && devicesView === 'button' && (
            <button
              className={`m-icon-btn ${showDevices ? 'is-on' : ''}`}
              onClick={() => setShowDevices((v) => !v)}
              aria-pressed={showDevices}
              aria-label={t('Onglets des autres appareils', 'Tabs from other devices')}
            >
              <Devices size={20} />
            </button>
          )}
          <button className="m-text-btn" onClick={onDone}>
            {t('Terminé', 'Done')}
          </button>
        </div>
      </header>

      {showDevices && devicesOn && devicesView === 'button' ? (
        <div className="m-grid m-grid-list">
          <OtherDevices onOpen={openRemote} heading={false} />
        </div>
      ) : (
      <div className="m-grid">
        {shown.map((tab) => (
          <Card key={tab.id} tab={tab} active={tab.id === activeId} onOpen={() => choose(tab.id)} onClose={() => close(tab.id)} />
        ))}
        {shown.length === 0 && (
          <p className="m-grid-empty">
            {list === 'private'
              ? t('Aucun onglet privé. Rien de ce que vous y faites n’est gardé.', 'No private tabs. Nothing you do there is kept.')
              : t('Aucun onglet.', 'No tabs.')}
          </p>
        )}
        {devicesOn && devicesView === 'list' && list === 'normal' && <OtherDevices onOpen={openRemote} heading />}
      </div>
      )}

      <footer className="m-grid-bottom">
        <button className="m-text-btn" onClick={closeAll} disabled={!shown.some((x) => !x.pinned)}>
          {t('Tout fermer', 'Close all')}
        </button>
        <button className="m-fab" onClick={add} aria-label={list === 'private' ? t('Nouvel onglet privé', 'New private tab') : t('Nouvel onglet', 'New tab')}>
          <Plus size={22} />
        </button>
        <span className="w-[86px]" />
      </footer>
    </div>
  );
}
