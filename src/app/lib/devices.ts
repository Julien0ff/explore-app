import { isInternal } from './url';

/** Système d'un appareil, pour son icône et son nom par défaut. */
export type DevicePlatform = 'windows' | 'mac' | 'linux' | 'android' | 'ios';

/** Onglet partagé avec les autres appareils du compte. */
export type SharedTab = { url: string; title: string };

/** Un appareil du compte et ses onglets ouverts (document users/{uid}/devices/{id}). */
export type RemoteDevice = {
  id: string;
  name: string;
  platform: DevicePlatform;
  tabs: SharedTab[];
  /** Position de l'onglet affiché dans `tabs` (-1 : une page d'Explore). */
  active: number;
  updatedAt: number;
};

/** Au-delà, les onglets ne sont pas partagés (les plus récents d'abord : ceux du début de la liste restent). */
export const SHARED_TABS_LIMIT = 100;
/** Un appareil silencieux depuis plus longtemps n'est plus montré (il reste dans les réglages). */
export const DEVICE_STALE_MS = 30 * 24 * 3600_000;

export function detectPlatform(ua: string, touchPoints = 0): DevicePlatform {
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1)) return 'ios';
  if (/Mac/i.test(ua)) return 'mac';
  if (/Windows/i.test(ua)) return 'windows';
  return 'linux';
}

export function defaultDeviceName(platform: DevicePlatform, fr: boolean): string {
  switch (platform) {
    case 'windows':
      return fr ? 'PC Windows' : 'Windows PC';
    case 'mac':
      return 'Mac';
    case 'linux':
      return fr ? 'PC Linux' : 'Linux PC';
    case 'android':
      return fr ? 'Téléphone Android' : 'Android phone';
    case 'ios':
      return 'iPhone';
  }
}

/** Ce qu'on partage des onglets : pages web seulement, jamais les onglets privés. */
export function sharedTabs(tabs: { url: string; title: string; isPrivate: boolean }[], activeId: string | null, ids: string[]): { tabs: SharedTab[]; active: number } {
  const out: SharedTab[] = [];
  let active = -1;
  tabs.forEach((tab, i) => {
    if (tab.isPrivate || isInternal(tab.url) || !/^https?:\/\//i.test(tab.url) || out.length >= SHARED_TABS_LIMIT) return;
    if (ids[i] === activeId) active = out.length;
    out.push({ url: tab.url.slice(0, 4096), title: (tab.title || '').slice(0, 300) });
  });
  return { tabs: out, active };
}

/** Lit un document d'appareil venu du compte, sans faire confiance à sa forme. */
export function readDevice(id: string, data: Record<string, unknown>, millis: (v: unknown) => number): RemoteDevice {
  const platforms: DevicePlatform[] = ['windows', 'mac', 'linux', 'android', 'ios'];
  const platform = platforms.includes(data.platform as DevicePlatform) ? (data.platform as DevicePlatform) : 'linux';
  const tabs = Array.isArray(data.tabs)
    ? data.tabs
        .filter((x): x is { url: string; title?: unknown } => !!x && typeof (x as { url?: unknown }).url === 'string' && /^https?:\/\//i.test((x as { url: string }).url))
        .map((x) => ({ url: x.url, title: typeof x.title === 'string' ? x.title : '' }))
    : [];
  return {
    id,
    name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : defaultDeviceName(platform, true),
    platform,
    tabs,
    active: typeof data.active === 'number' && data.active < tabs.length ? data.active : -1,
    updatedAt: millis(data.updatedAt),
  };
}

/** « à l'instant », « il y a 5 min », « il y a 3 h », « il y a 2 j ». */
export function ago(at: number, now: number, fr: boolean): string {
  const min = Math.max(0, Math.floor((now - at) / 60_000));
  if (min < 1) return fr ? 'à l’instant' : 'just now';
  if (min < 60) return fr ? `il y a ${min} min` : `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return fr ? `il y a ${h} h` : `${h} h ago`;
  const d = Math.round(h / 24);
  return fr ? `il y a ${d} j` : `${d} d ago`;
}

/** Appareil à reprendre (carte « Reprendre ») : le plus récent, s'il a une page affichée depuis moins d'un jour. */
export function resumeCandidate(devices: RemoteDevice[], now: number): { device: RemoteDevice; tab: SharedTab } | null {
  const recent = devices.filter((d) => d.active >= 0 && now - d.updatedAt < 24 * 3600_000).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  return recent ? { device: recent, tab: recent.tabs[recent.active] } : null;
}
