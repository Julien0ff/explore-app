import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUUpLeft, CaretRight, Desktop, DeviceMobile, Devices, Laptop } from '@phosphor-icons/react';
import { ago, resumeCandidate, type DevicePlatform, type RemoteDevice, type SharedTab } from '../lib/devices';
import { hostOf } from '../lib/url';
import { useDevicesMode, useNow, useOtherDevices } from '../store/devices';
import { useSettings, useT } from '../store/settings';
import { useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { Favicon } from './Favicon';

export function DeviceIcon({ platform, size = 14, className }: { platform: DevicePlatform; size?: number; className?: string }) {
  const Icon = platform === 'android' || platform === 'ios' ? DeviceMobile : platform === 'mac' ? Laptop : Desktop;
  return <Icon size={size} className={className} />;
}

const FOLDED_KEY = 'explore:devices-folded';
const readFolded = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

/** Ouvre l'onglet d'un autre appareil ici : nouvel onglet (au premier plan, ou derrière au clic du milieu). */
function openShared(tab: SharedTab, focus = true) {
  useTabs.getState().open(tab.url, { focus });
}

function TabRow({ tab, onOpen }: { tab: SharedTab; onOpen?: () => void }) {
  return (
    <button
      title={tab.url}
      onClick={() => {
        openShared(tab);
        onOpen?.();
      }}
      onAuxClick={(e) => e.button === 1 && openShared(tab, false)}
      className="flex h-8 w-full min-w-0 items-center gap-2.5 rounded-ctl px-2.5 text-left text-muted hover:bg-hover hover:text-fg"
    >
      <Favicon url={tab.url} />
      <span className="min-w-0 flex-1 truncate">{tab.title || hostOf(tab.url)}</span>
    </button>
  );
}

function DeviceHead({ device, open, onToggle }: { device: RemoteDevice; open: boolean; onToggle: () => void }) {
  const lang = useSettings((s) => s.language);
  const now = useNow();
  return (
    <button aria-expanded={open} onClick={onToggle} className="flex h-8 w-full min-w-0 items-center gap-2 rounded-ctl px-2.5 text-left text-muted hover:bg-hover hover:text-fg">
      <CaretRight size={11} className={`shrink-0 text-faint transition-transform duration-150 ${open ? 'rotate-90' : ''}`} />
      <DeviceIcon platform={device.platform} />
      <span className="min-w-0 flex-1 truncate text-fg">{device.name}</span>
      <span className="shrink-0 text-xs text-faint tabular-nums">{ago(device.updatedAt, now, lang === 'fr')}</span>
    </button>
  );
}

/** A : une catégorie repliable par appareil, sous les onglets de la barre latérale. */
export function DevicesSection() {
  const t = useT();
  const devices = useOtherDevices();
  const [folded, setFolded] = useState<string[]>(readFolded);
  if (devices.length === 0) return null;
  const toggle = (id: string) => {
    const next = folded.includes(id) ? folded.filter((x) => x !== id) : [...folded, id];
    setFolded(next);
    localStorage.setItem(FOLDED_KEY, JSON.stringify(next));
  };
  return (
    <section className="mt-3 border-t border-line pt-2" aria-label={t('Onglets des autres appareils', 'Tabs from other devices')}>
      <div className="flex h-7 items-center px-2.5 text-[11.5px] font-medium tracking-wide text-faint uppercase">{t('Autres appareils', 'Other devices')}</div>
      {devices.map((device) => {
        const open = !folded.includes(device.id);
        return (
          <div key={device.id}>
            <DeviceHead device={device} open={open} onToggle={() => toggle(device.id)} />
            {open && (
              <div className="ml-3 border-l border-line pl-1">
                {device.tabs.map((tab, i) => (
                  <TabRow key={`${i}-${tab.url}`} tab={tab} />
                ))}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

/** B : bouton « appareils » de la barre d'outils, avec la liste des onglets de chaque appareil. */
export function DevicesButton() {
  const t = useT();
  const devices = useOtherDevices();
  const cover = useUi((s) => s.cover);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, right: 0 });
  const [unfolded, setUnfolded] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const r = button.current.getBoundingClientRect();
    setPos({ top: r.bottom + 6, right: Math.max(6, innerWidth - r.right) });
    // Le panneau passe au-dessus de la page web : on la masque le temps qu'il est ouvert.
    cover('devices', true);
    return () => cover('devices', false);
  }, [open, cover]);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e.type === 'mousedown' && (panel.current?.contains(e.target as Node) || button.current?.contains(e.target as Node))) return;
      setOpen(false);
    };
    const blur = () => setOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', close);
      window.removeEventListener('blur', blur);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        className={`btn-icon ${open ? 'bg-hover text-fg' : ''}`}
        title={t('Onglets des autres appareils', 'Tabs from other devices')}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Devices size={16} />
      </button>
      {open && (
        <div ref={panel} role="dialog" aria-label={t('Onglets des autres appareils', 'Tabs from other devices')} className="float pop fixed z-50 max-h-[70vh] w-80 overflow-y-auto p-1.5" style={pos}>
          <div className="px-2.5 pt-1.5 pb-2 text-[11.5px] font-medium tracking-wide text-faint uppercase">{t('Autres appareils', 'Other devices')}</div>
          {devices.length === 0 && (
            <p className="px-2.5 pb-2 text-muted">
              {t('Connectez-vous à Explore sur un autre appareil : ses onglets apparaîtront ici.', 'Sign in to Explore on another device: its tabs will show up here.')}
            </p>
          )}
          {devices.map((device, i) => {
            // Le premier appareil est déplié ; un clic sur un autre le déplie à sa place.
            const isOpen = unfolded ? unfolded === device.id : i === 0;
            return (
              <div key={device.id}>
                <DeviceHead device={device} open={isOpen} onToggle={() => setUnfolded(isOpen ? '' : device.id)} />
                {isOpen && (
                  <div className="ml-3 border-l border-line pl-1">
                    {device.tabs.map((tab, j) => (
                      <TabRow key={`${j}-${tab.url}`} tab={tab} onOpen={() => setOpen(false)} />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

/** C : carte « Reprendre » sur le nouvel onglet (avec le bouton B) : la page ouverte sur le dernier appareil utilisé. */
export function ResumeCard({ onGo }: { onGo: (url: string) => void }) {
  const t = useT();
  const lang = useSettings((s) => s.language);
  const mode = useDevicesMode();
  const devices = useOtherDevices();
  const now = useNow();
  const pick = mode === 'button' ? resumeCandidate(devices, now) : null;
  if (!pick) return null;
  return (
    <button
      onClick={() => onGo(pick.tab.url)}
      title={pick.tab.url}
      className="resume-card group mt-6 flex w-full items-center gap-3 rounded-panel border border-line bg-surface/80 px-4 py-3 text-left backdrop-blur-sm hover:border-line-strong"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-ctl bg-raised">
        <Favicon url={pick.tab.url} size={18} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-xs text-faint">
          <DeviceIcon platform={pick.device.platform} size={12} />
          {t(`Reprendre depuis ${pick.device.name}`, `Pick up from ${pick.device.name}`)} · {ago(pick.device.updatedAt, now, lang === 'fr')}
        </span>
        <span className="mt-0.5 block truncate text-fg">{pick.tab.title || hostOf(pick.tab.url)}</span>
      </span>
      <ArrowUUpLeft size={16} className="shrink-0 -scale-x-100 text-faint group-hover:text-fg" />
    </button>
  );
}
