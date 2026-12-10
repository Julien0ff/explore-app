import { memo, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';

const WIDTH = 132;

/** Colonne de vignettes : chacune n'est dessinée qu'en approchant de l'écran. */
export function Thumbnails({ doc, page, onPick, rotation }: { doc: PDFDocumentProxy; page: number; onPick: (n: number) => void; rotation: number }) {
  const list = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState(1.414);

  useEffect(() => {
    let alive = true;
    void doc.getPage(1).then((p) => {
      const vp = p.getViewport({ scale: 1, rotation: (p.rotate + rotation) % 360 });
      if (alive) setRatio(vp.height / vp.width);
    });
    return () => {
      alive = false;
    };
  }, [doc, rotation]);

  // La vignette de la page affichée reste visible dans la colonne.
  useEffect(() => {
    const el = list.current?.querySelector<HTMLElement>(`[data-page="${page}"]`);
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [page]);

  return (
    <aside className="pdf-thumbs" ref={list}>
      {Array.from({ length: doc.numPages }, (_, i) => (
        <Thumb key={`${i}-${rotation}`} doc={doc} n={i + 1} active={page === i + 1} ratio={ratio} rotation={rotation} onPick={onPick} root={list} />
      ))}
    </aside>
  );
}

const Thumb = memo(function Thumb({
  doc,
  n,
  active,
  ratio,
  rotation,
  onPick,
  root,
}: {
  doc: PDFDocumentProxy;
  n: number;
  active: boolean;
  ratio: number;
  rotation: number;
  onPick: (n: number) => void;
  root: React.RefObject<HTMLDivElement | null>;
}) {
  const box = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting || task) return;
        io.disconnect();
        void doc.getPage(n).then((p) => {
          const c = canvas.current;
          if (!c) return;
          const base = p.getViewport({ scale: 1, rotation: (p.rotate + rotation) % 360 });
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          const vp = p.getViewport({ scale: (WIDTH / base.width) * dpr, rotation: (p.rotate + rotation) % 360 });
          c.width = Math.floor(vp.width);
          c.height = Math.floor(vp.height);
          task = p.render({ canvas: c, viewport: vp });
          task.promise.then(
            () => setDrawn(true),
            () => {},
          );
        });
      },
      { root: root.current, rootMargin: '400px 0px' },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      task?.cancel();
    };
  }, [doc, n, rotation, root]);

  return (
    <button ref={box} data-page={n} className={`pdf-thumb ${active ? 'is-active' : ''}`} onClick={() => onPick(n)} aria-label={`Page ${n}`} aria-current={active ? 'page' : undefined}>
      <span className="pdf-thumb-paper" style={{ height: WIDTH * ratio }}>
        <canvas ref={canvas} className={drawn ? 'is-drawn' : ''} />
      </span>
      <span className="pdf-thumb-n">{n}</span>
    </button>
  );
});
