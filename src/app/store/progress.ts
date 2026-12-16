import { create } from 'zustand';

/** Avancement d'un téléchargement ; `speed` en octets par seconde. */
export type Progress = { received: number; total: number | null; speed: number | null; at: number };

type ProgressStore = {
  /** Par adresse. Hors de la bibliothèque : elle est réécrite sur le disque à chaque changement. */
  byUrl: Record<string, Progress>;
  update: (url: string, received: number, total: number | null, at?: number) => void;
  remove: (url: string) => void;
};

export const useProgress = create<ProgressStore>()((set) => ({
  byUrl: {},
  update: (url, received, total, at = Date.now()) =>
    set((s) => {
      const last = s.byUrl[url];
      let speed = last?.speed ?? null;
      if (last && at > last.at && received >= last.received) {
        const now = ((received - last.received) * 1000) / (at - last.at);
        // Lissée, pour un chiffre lisible.
        speed = speed === null ? now : speed * 0.7 + now * 0.3;
      }
      return { byUrl: { ...s.byUrl, [url]: { received, total, speed, at } } };
    }),
  remove: (url) =>
    set((s) => {
      const byUrl = { ...s.byUrl };
      delete byUrl[url];
      return { byUrl };
    }),
}));
