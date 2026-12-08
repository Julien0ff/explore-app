/** Pont vers le plugin explore-tabs (Kotlin) : pages des sites et place de l'interface. */
import { addPluginListener, invoke } from '@tauri-apps/api/core';
import { isTauri } from '../native';
import type { UiLayout } from './bar';

export type { UiLayout } from './bar';

export const isMobileTauri = isTauri && /Android|iPhone|iPad/.test(navigator.userAgent);

export type TabEvents = {
  loading: { id: string; url: string };
  loaded: { id: string; url: string };
  title: { id: string; title: string };
  scroll: { id: string; direction: 'up' | 'down'; atTop: boolean };
  back: Record<string, never>;
};

const call = (cmd: string, args: Record<string, unknown>) => (isMobileTauri ? invoke<void>(`plugin:explore-tabs|${cmd}`, args) : Promise.resolve());

export const tabsMobile = {
  open: (id: string, url: string) => call('open', { id, url }),
  navigate: (id: string, url: string) => call('navigate', { id, url }),
  show: (id: string) => call('show', { id }),
  close: (id: string) => call('close', { id }),
  /** Page précédente du site (bouton retour de l'îlot). */
  back: (id: string) => call('go_back', { id }),
  setUi: (layout: UiLayout) => call('set_ui', layout),
  async on<K extends keyof TabEvents>(event: K, cb: (payload: TabEvents[K]) => void): Promise<() => void> {
    if (!isMobileTauri) return () => {};
    const listener = await addPluginListener<TabEvents[K]>('explore-tabs', event, cb);
    return () => void listener.unregister();
  },
};
