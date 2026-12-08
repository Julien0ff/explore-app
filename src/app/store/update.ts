import { create } from 'zustand';
import type { Update } from '@tauri-apps/plugin-updater';
import { isTauri } from '../native';

/** `downloaded` : téléchargée, installée à la fermeture d'Explore (Windows : l'installeur ferme l'app). */
export type UpdatePhase = 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'downloaded' | 'ready' | 'error';

/** Sous Windows, installer ferme Explore : on attend que l'utilisateur le ferme lui-même. */
const installQuitsApp = typeof navigator !== 'undefined' && /Windows/.test(navigator.userAgent);

type UpdateStore = {
  phase: UpdatePhase;
  version?: string;
  /** Avancement du téléchargement, de 0 à 1. */
  progress: number;
  error?: string;
  /** La pastille de la barre d'outils a été fermée pour cette session. */
  dismissed: boolean;
  check: () => Promise<Update | null>;
  /** Télécharge et installe ; `restart` relance l'application dès que c'est prêt. */
  install: (restart?: boolean) => Promise<void>;
  restart: () => Promise<void>;
  /**
   * Mise à jour automatique : téléchargée en arrière-plan, puis installée tout de suite (macOS, Linux :
   * appliquée au prochain lancement) ou à la fermeture d'Explore (Windows).
   */
  prepare: () => Promise<void>;
  /** Installe la mise à jour téléchargée qui attendait la fermeture. */
  installPending: () => Promise<void>;
  dismiss: () => void;
};

let found: Update | null = null;

/** Mise à jour de l'application, partagée entre la pastille, la notification et les réglages. */
export const useUpdate = create<UpdateStore>()((set, get) => ({
  phase: 'idle',
  progress: 0,
  dismissed: false,
  async check() {
    if (!isTauri) return null;
    set({ phase: 'checking', error: undefined });
    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      found = await check();
      set(found ? { phase: 'available', version: found.version } : { phase: 'none' });
      return found;
    } catch (e) {
      set({ phase: 'error', error: String(e) });
      return null;
    }
  },
  async install(restart = false) {
    const { phase } = get();
    if (phase === 'downloading') return;
    if (phase === 'ready') return restart ? get().restart() : undefined;
    const update = found ?? (await get().check());
    if (!update) return;
    let total = 0;
    let done = 0;
    set({ phase: 'downloading', progress: 0 });
    try {
      await update.downloadAndInstall((ev) => {
        if (ev.event === 'Started') total = ev.data.contentLength ?? 0;
        if (ev.event === 'Progress') {
          done += ev.data.chunkLength;
          set({ progress: total ? done / total : 0 });
        }
      });
      set({ phase: 'ready', progress: 1 });
      if (restart) await get().restart();
    } catch (e) {
      set({ phase: 'error', error: String(e) });
    }
  },
  async restart() {
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
  },
  async prepare() {
    const { phase } = get();
    if (phase === 'downloading' || phase === 'downloaded' || phase === 'ready') return;
    const update = found ?? (await get().check());
    if (!update) return;
    let total = 0;
    let done = 0;
    set({ phase: 'downloading', progress: 0 });
    try {
      await update.download((ev) => {
        if (ev.event === 'Started') total = ev.data.contentLength ?? 0;
        if (ev.event === 'Progress') {
          done += ev.data.chunkLength;
          set({ progress: total ? done / total : 0 });
        }
      });
      if (installQuitsApp) return set({ phase: 'downloaded', progress: 1 });
      await update.install();
      set({ phase: 'ready', progress: 1 });
    } catch (e) {
      set({ phase: 'error', error: String(e) });
    }
  },
  async installPending() {
    if (get().phase !== 'downloaded' || !found) return;
    try {
      await found.install();
      set({ phase: 'ready' });
    } catch (e) {
      set({ phase: 'error', error: String(e) });
    }
  },
  dismiss: () => set({ dismissed: true }),
}));
