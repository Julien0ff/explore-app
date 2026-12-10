/**
 * pdf.js, chargé à la première ouverture d'un PDF seulement (il pèse plus que le reste de l'interface).
 * Le module du lecteur lit la bibliothèque sur `globalThis.pdfjsLib` : elle doit y être avant lui.
 */
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import 'pdfjs-dist/web/pdf_viewer.css';

export type Engine = {
  lib: typeof import('pdfjs-dist');
  viewer: typeof import('pdfjs-dist/web/pdf_viewer.mjs');
};

let loading: Promise<Engine> | null = null;

export function loadEngine(): Promise<Engine> {
  loading ??= (async () => {
    const lib = await import('pdfjs-dist');
    lib.GlobalWorkerOptions.workerSrc = workerUrl;
    (globalThis as { pdfjsLib?: unknown }).pdfjsLib = lib;
    const viewer = await import('pdfjs-dist/web/pdf_viewer.mjs');
    return { lib, viewer };
  })();
  loading.catch(() => (loading = null));
  return loading;
}

/** Ce que le lecteur utilise du gestionnaire d'annotations de pdf.js (non typé par la bibliothèque). */
export type EditorUi = {
  currentLayer?: { pasteEditor: (options: { mode: number }, params: { bitmapFile: File }) => Promise<void> };
};
