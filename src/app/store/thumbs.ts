import { create } from 'zustand';
import { loadThumb, storeThumb } from '../lib/thumbCache';

/** Largeur des miniatures : assez pour un aperçu, sans garder des captures pleine taille en mémoire. */
const WIDTH = 360;

type ThumbsStore = {
  thumbs: Record<string, string>;
  /**
   * Réduit une capture PNG et la garde comme miniature de l'onglet. Avec `url`, elle est aussi
   * enregistrée sur le disque pour le prochain lancement (onglets non privés seulement).
   */
  save: (id: string, png: Uint8Array | Blob, url?: string) => Promise<void>;
  /** Miniature enregistrée au lancement précédent pour cette adresse, si l'onglet n'en a pas encore. */
  restore: (id: string, url: string) => Promise<void>;
  drop: (id: string) => void;
};

export const useThumbs = create<ThumbsStore>()((set, get) => ({
  thumbs: {},
  async save(id, png, url) {
    try {
      const blob = png instanceof Blob ? png : new Blob([png as BlobPart], { type: 'image/png' });
      const bitmap = await createImageBitmap(blob);
      const scale = Math.min(1, WIDTH / bitmap.width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const small = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.75));
      if (!small) return;
      if (url) void storeThumb(url, small);
      const old = get().thumbs[id];
      set((s) => ({ thumbs: { ...s.thumbs, [id]: URL.createObjectURL(small) } }));
      if (old) URL.revokeObjectURL(old);
    } catch {
      /* image illisible : on garde l'ancienne miniature */
    }
  },
  async restore(id, url) {
    if (get().thumbs[id]) return;
    const blob = await loadThumb(url);
    if (blob && !get().thumbs[id]) set((s) => ({ thumbs: { ...s.thumbs, [id]: URL.createObjectURL(blob) } }));
  },
  drop(id) {
    const old = get().thumbs[id];
    if (!old) return;
    URL.revokeObjectURL(old);
    set((s) => {
      const thumbs = { ...s.thumbs };
      delete thumbs[id];
      return { thumbs };
    });
  },
}));
