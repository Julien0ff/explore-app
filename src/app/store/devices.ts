import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { cloud, cloudConfigured } from '../lib/cloud';
import { defaultDeviceName, detectPlatform, DEVICE_STALE_MS, sharedTabs, type RemoteDevice } from '../lib/devices';
import { uid } from '../lib/url';
import { useLibrary } from './library';
import { useSettings } from './settings';
import { useTabs } from './tabs';

const DEVICE_KEY = 'explore:device-id';

/** Identifiant de cet appareil, tiré une fois et gardé. */
export function deviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id || !/^[\w-]{6,40}$/.test(id)) {
    id = uid();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

export const devicePlatform = typeof navigator !== 'undefined' ? detectPlatform(navigator.userAgent, navigator.maxTouchPoints) : 'linux';

/** Nom de cet appareil, tel que les autres le voient. */
export function deviceName(): string {
  const { deviceName: name, language } = useSettings.getState();
  return name.trim().slice(0, 60) || defaultDeviceName(devicePlatform, language === 'fr');
}

type DevicesStore = {
  /** Tous les appareils du compte, celui-ci compris, du plus récent au plus ancien. */
  all: RemoteDevice[];
};

export const useDevices = create<DevicesStore>()(() => ({ all: [] }));

/** Heure actuelle, rafraîchie chaque minute (pour « il y a 5 min »). */
export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** Les autres appareils, récents, avec au moins un onglet. */
export const useOtherDevices = () => {
  const all = useDevices((s) => s.all);
  const now = useNow();
  return all.filter((d) => d.id !== deviceId() && d.tabs.length > 0 && now - d.updatedAt < DEVICE_STALE_MS);
};

/** Les onglets des autres appareils s'affichent-ils ici ? (compte connecté, synchro et partage actifs) */
export const useDevicesEnabled = () => {
  const account = useLibrary((s) => s.account);
  const sync = useSettings((s) => s.cloudSync && s.shareTabs);
  return cloudConfigured && !!account && sync;
};

/**
 * Où s'affichent les onglets des autres appareils sur PC : sous les onglets (A) si la barre latérale
 * est dépliée et que c'est le réglage choisi, sinon derrière un bouton de la barre d'outils (B).
 */
export function useDevicesMode(): 'list' | 'button' | null {
  const enabled = useDevicesEnabled();
  const view = useSettings((s) => s.devicesView);
  const vertical = useSettings((s) => (s.tabPosition === 'left' || s.tabPosition === 'right') && !s.sidebarCollapsed);
  if (!enabled) return null;
  return view === 'list' && vertical ? 'list' : 'button';
}

const PUSH_DELAY = 4000;

/**
 * Partage des onglets entre appareils (compte Explore) : publie les onglets ouverts ici quelques
 * secondes après chaque changement, et suit ceux des autres appareils.
 */
export function useDeviceSync() {
  const account = useLibrary((s) => s.account?.id ?? null);
  const enabled = useSettings((s) => cloudConfigured && s.cloudSync && s.shareTabs);

  useEffect(() => {
    if (!account || !enabled) {
      useDevices.setState({ all: [] });
      return;
    }
    const me = deviceId();
    let last = '';
    let timer: number | undefined;
    const push = () => {
      window.clearTimeout(timer);
      timer = undefined;
      const { tabs, activeId } = useTabs.getState();
      const shared = sharedTabs(tabs, activeId, tabs.map((t) => t.id));
      const doc = { name: deviceName(), platform: devicePlatform, ...shared };
      const key = JSON.stringify(doc);
      if (key === last) return;
      last = key;
      void cloud.putDevice(account, me, doc).catch(() => {
        last = '';
      });
    };
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(push, PUSH_DELAY);
    };
    push();
    const offTabs = useTabs.subscribe((s, prev) => {
      if (s.tabs !== prev.tabs || s.activeId !== prev.activeId) schedule();
    });
    const offName = useSettings.subscribe((s, prev) => {
      if (s.deviceName !== prev.deviceName) schedule();
    });
    // L'app passe en arrière-plan (mobile) ou se ferme : on publie tout de suite.
    const flush = () => timer !== undefined && push();
    const hidden = () => document.visibilityState === 'hidden' && flush();
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', flush);
    const stop = cloud.watchDevices(account, (all) => useDevices.setState({ all: all.sort((a, b) => b.updatedAt - a.updatedAt) }));
    return () => {
      window.clearTimeout(timer);
      offTabs();
      offName();
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', flush);
      stop();
      useDevices.setState({ all: [] });
    };
  }, [account, enabled]);
}

/** Partage coupé : cet appareil disparaît des autres. */
export function forgetThisDevice() {
  const account = useLibrary.getState().account?.id;
  if (account) void cloud.removeDevice(account, deviceId()).catch(() => undefined);
}
