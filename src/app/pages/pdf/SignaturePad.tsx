import { useEffect, useRef, useState } from 'react';
import { X } from '@phosphor-icons/react';
import { useT } from '../../store/settings';

const INKS = ['#0d1426', '#1f5ad6', '#3b2a8f'];
const KEY = 'explore.pdf.signature';

/**
 * Signature tracée à la main : un trait lissé, d'épaisseur variable selon la vitesse (comme un stylo),
 * rendu en SVG rogné. La dernière est gardée sur cet appareil pour signer en un clic.
 */
export function SignaturePad({ onClose, onUse }: { onClose: () => void; onUse: (file: File) => void }) {
  const t = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<{ x: number; y: number; w: number }[][]>([]);
  const [ink, setInk] = useState(INKS[0]);
  const [empty, setEmpty] = useState(true);
  const [saved, setSaved] = useState<string | null>(() => localStorage.getItem(KEY));
  const [remember, setRemember] = useState(true);

  const redraw = (color = ink) => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const dpr = c.width / c.clientWidth;
    for (const stroke of strokes.current) {
      if (stroke.length === 1) {
        const p = stroke[0];
        ctx.beginPath();
        ctx.arc(p.x * dpr, p.y * dpr, (p.w * dpr) / 2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      for (let i = 1; i < stroke.length; i++) {
        const a = stroke[i - 1];
        const b = stroke[i];
        const prev = stroke[i - 2] ?? a;
        ctx.lineWidth = ((a.w + b.w) / 2) * dpr;
        ctx.beginPath();
        ctx.moveTo(((prev.x + a.x) / 2) * dpr, ((prev.y + a.y) / 2) * dpr);
        ctx.quadraticCurveTo(a.x * dpr, a.y * dpr, ((a.x + b.x) / 2) * dpr, ((a.y + b.y) / 2) * dpr);
        ctx.stroke();
      }
    }
  };

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = Math.max(2, window.devicePixelRatio || 1);
    c.width = c.clientWidth * dpr;
    c.height = c.clientHeight * dpr;
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const point = (e: React.PointerEvent, last?: { x: number; y: number; w: number; t?: number }) => {
    const r = canvas.current!.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : null;
    let w = 3.2;
    if (pressure != null) w = 1.2 + pressure * 4;
    else if (last) {
      const speed = Math.hypot(x - last.x, y - last.y);
      w = Math.max(1.4, Math.min(3.6, 3.8 - speed * 0.12));
      w = last.w * 0.6 + w * 0.4;
    }
    return { x, y, w };
  };

  const down = (e: React.PointerEvent) => {
    canvas.current!.setPointerCapture(e.pointerId);
    strokes.current.push([point(e)]);
    setEmpty(false);
    redraw();
  };
  const move = (e: React.PointerEvent) => {
    if (!(e.buttons & 1)) return;
    const stroke = strokes.current.at(-1);
    if (!stroke) return;
    stroke.push(point(e, stroke.at(-1)));
    redraw();
  };

  const clear = () => {
    strokes.current = [];
    setEmpty(true);
    redraw();
  };

  /**
   * SVG du tracé, rogné avec une marge. Vectoriel : net à tous les zooms. Sa largeur (en points PDF,
   * que pdf.js reprend telle quelle) est celle d'une vraie signature, quelle que soit la taille du pavé.
   */
  const exportSvg = (): Blob | null => {
    const pts = strokes.current.flat();
    if (!pts.length) return null;
    const pad = 6;
    const x0 = Math.min(...pts.map((p) => p.x - p.w)) - pad;
    const y0 = Math.min(...pts.map((p) => p.y - p.w)) - pad;
    const x1 = Math.max(...pts.map((p) => p.x + p.w)) + pad;
    const y1 = Math.max(...pts.map((p) => p.y + p.w)) + pad;
    const w = x1 - x0;
    const h = y1 - y0;
    const f = (n: number) => n.toFixed(1);
    const shapes: string[] = [];
    for (const stroke of strokes.current) {
      if (stroke.length === 1) {
        const p = stroke[0];
        shapes.push(`<circle cx="${f(p.x - x0)}" cy="${f(p.y - y0)}" r="${f(p.w / 2)}"/>`);
        continue;
      }
      for (let i = 1; i < stroke.length; i++) {
        const a = stroke[i - 1];
        const b = stroke[i];
        const prev = stroke[i - 2] ?? a;
        const m0 = [(prev.x + a.x) / 2 - x0, (prev.y + a.y) / 2 - y0];
        const m1 = [(a.x + b.x) / 2 - x0, (a.y + b.y) / 2 - y0];
        shapes.push(`<path stroke-width="${f((a.w + b.w) / 2)}" d="M${f(m0[0])} ${f(m0[1])}Q${f(a.x - x0)} ${f(a.y - y0)} ${f(m1[0])} ${f(m1[1])}"/>`);
      }
    }
    const width = Math.min(220, Math.max(90, w * 0.42));
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${f(width)}" height="${f((width * h) / w)}" viewBox="0 0 ${f(w)} ${f(h)}">` +
      `<g fill="${ink}" stroke="${ink}" stroke-linecap="round" stroke-linejoin="round">${shapes.join('')}</g></svg>`;
    return new Blob([svg], { type: 'image/svg+xml' });
  };

  const use = async () => {
    const blob = exportSvg();
    if (!blob) return;
    if (remember) {
      const url = await new Promise<string>((r) => {
        const reader = new FileReader();
        reader.onload = () => r(String(reader.result));
        reader.readAsDataURL(blob);
      });
      localStorage.setItem(KEY, url);
    }
    onUse(new File([blob], 'signature.svg', { type: 'image/svg+xml' }));
  };

  const placeSaved = async () => {
    if (!saved) return;
    // data: hors de connect-src (CSP) : décodé ici plutôt que par fetch.
    const bin = atob(saved.slice(saved.indexOf(',') + 1));
    const type = saved.slice(5, saved.indexOf(';'));
    const blob = new Blob([Uint8Array.from(bin, (ch) => ch.charCodeAt(0))], { type });
    onUse(new File([blob], type === 'image/svg+xml' ? 'signature.svg' : 'signature.png', { type }));
  };

  const forget = () => {
    localStorage.removeItem(KEY);
    setSaved(null);
  };

  return (
    <div className="pdf-modal-scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pdf-modal" role="dialog" aria-modal="true" aria-label={t('Signature', 'Signature')}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="pdf-kicker">{t('Signature', 'Signature')}</div>
            <h2 className="pdf-title">
              {t('Signez ', 'Sign ')}
              <em>{t('à la main.', 'by hand.')}</em>
            </h2>
          </div>
          <button className="btn-icon" onClick={onClose} aria-label={t('Fermer', 'Close')}>
            <X size={15} />
          </button>
        </div>

        {saved && (
          <button className="pdf-saved-sig" onClick={() => void placeSaved()}>
            <img src={saved} alt="" />
            <span>
              <strong>{t('Votre signature', 'Your signature')}</strong>
              <small>{t('Gardée sur cet appareil · cliquer pour la poser', 'Kept on this device · click to place it')}</small>
            </span>
            <span
              role="button"
              tabIndex={0}
              className="pdf-forget"
              onClick={(e) => {
                e.stopPropagation();
                forget();
              }}
            >
              {t('Oublier', 'Forget')}
            </span>
          </button>
        )}

        <div className="pdf-pad">
          <canvas ref={canvas} onPointerDown={down} onPointerMove={move} style={{ touchAction: 'none' }} />
          <div className="pdf-pad-line">
            <span>×</span>
          </div>
          {empty && <div className="pdf-pad-hint">{t('Signez ici avec la souris, le pavé ou un stylet', 'Sign here with a mouse, trackpad or pen')}</div>}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            {INKS.map((c) => (
              <button
                key={c}
                className={`pdf-swatch ${ink === c ? 'is-active' : ''}`}
                style={{ '--c': c } as React.CSSProperties}
                aria-label={c}
                onClick={() => {
                  setInk(c);
                  redraw(c);
                }}
              />
            ))}
          </div>
          <label className="flex items-center gap-2 text-muted">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="accent-[var(--accent)]" />
            {t('Garder sur cet appareil', 'Keep on this device')}
          </label>
          <div className="ml-auto flex gap-2">
            <button className="btn" disabled={empty} onClick={clear}>
              {t('Effacer', 'Clear')}
            </button>
            <button className="btn-primary" disabled={empty} onClick={() => void use()}>
              {t('Poser sur la page', 'Place on page')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
