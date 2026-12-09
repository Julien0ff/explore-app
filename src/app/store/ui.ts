import { create } from 'zustand';

export type SidePanel = 'downloads' | 'shield' | 'menu' | null;
export type Dialog = 'auth' | 'onboarding' | 'capture' | null;

/** Dernière capture d'écran d'un onglet, affichée dans la fenêtre d'aperçu. */
export type Capture = { png: Uint8Array; url: string; width: number; height: number; full: boolean; title: string };

export type Confirm = {
  title: string;
  body?: string;
  confirm: string;
  danger?: boolean;
  input?: { placeholder: string; value: string };
  onConfirm: (value?: string) => void;
};

/** Notification discrète ; avec une action, elle reste plus longtemps et porte un bouton. */
export type Toast = { text: string; key: number; action?: { label: string; run: () => void } };

type UiStore = {
  panel: SidePanel;
  dialog: Dialog;
  authMode: 'login' | 'signup' | 'forgot' | 'reset';
  palette: boolean;
  confirm: Confirm | null;
  /** Éléments flottants qui recouvrent la zone web : les webviews sont alors masquées. */
  covers: Set<string>;
  /** Décalage vertical de la page (suggestions de la barre d'adresse). */
  pushDown: number;
  toast: Toast | null;
  findOpen: boolean;
  /** Mobile : demande d'ouvrir le panneau d'adresse (raccourci « Rechercher » de l'icône). */
  addressRequest: number;
  requestAddress: () => void;
  capture: Capture | null;
  setCapture: (c: Capture | null) => void;
  togglePanel: (p: Exclude<SidePanel, null>) => void;
  setPanel: (p: SidePanel) => void;
  openDialog: (d: Dialog, authMode?: UiStore['authMode']) => void;
  setPalette: (open: boolean) => void;
  ask: (c: Confirm | null) => void;
  cover: (key: string, on: boolean) => void;
  setPushDown: (px: number) => void;
  notify: (text: string, action?: Toast['action']) => void;
  setFind: (open: boolean) => void;
};

export const useUi = create<UiStore>()((set) => ({
  panel: null,
  dialog: null,
  authMode: 'login',
  palette: false,
  confirm: null,
  // L'écran de lancement recouvre tout jusqu'à sa disparition (voir index.html).
  covers: new Set(typeof document !== 'undefined' && document.getElementById('splash') ? ['splash'] : []),
  pushDown: 0,
  toast: null,
  findOpen: false,
  addressRequest: 0,
  requestAddress: () => set((s) => ({ addressRequest: s.addressRequest + 1 })),
  capture: null,
  setCapture: (capture) =>
    set((s) => {
      if (s.capture && s.capture !== capture) URL.revokeObjectURL(s.capture.url);
      return { capture };
    }),
  togglePanel: (p) => set((s) => ({ panel: s.panel === p ? null : p })),
  setPanel: (panel) => set({ panel }),
  openDialog: (dialog, authMode) => set((s) => ({ dialog, authMode: authMode ?? s.authMode })),
  setPalette: (palette) => set({ palette }),
  ask: (confirm) => set({ confirm }),
  cover: (key, on) =>
    set((s) => {
      if (s.covers.has(key) === on) return s;
      const covers = new Set(s.covers);
      if (on) covers.add(key);
      else covers.delete(key);
      return { covers };
    }),
  setPushDown: (pushDown) => set({ pushDown }),
  notify: (text, action) => set({ toast: { text, key: Date.now(), action } }),
  setFind: (findOpen) => set({ findOpen }),
}));

/** Vrai si quelque chose recouvre la zone web (dialogue, palette, menu…). */
export function useWebCovered() {
  return useUi((s) => s.covers.size > 0 || s.dialog !== null || s.palette || s.confirm !== null);
}

if (typeof window !== 'undefined') window.addEventListener('explore:splash-gone', () => useUi.getState().cover('splash', false));
