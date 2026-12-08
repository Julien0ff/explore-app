import { create } from 'zustand';

/** Largeur des miniatures : assez pour un aperçu, sans garder des captures pleine taille en mémoire. */
const WIDTH = 360;

type ThumbsStore = {
  thumbs: Record<string, string>;
  /** Réduit une capture PNG et la garde comme miniature de l'onglet. */
  save: (id: string, png: Uint8Array | Blob) => Promise<void>;
  drop: (id: string) => void;
};

export const useThumbs = create<ThumbsStore>()((set, get) => ({
  thumbs: {},
  async save(id, png) {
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
      const old = get().thumbs[id];
      set((s) => ({ thumbs: { ...s.thumbs, [id]: URL.createObjectURL(small) } }));
      if (old) URL.revokeObjectURL(old);
    } catch {
      /* image illisible : on garde l'ancienne miniature */
    }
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
