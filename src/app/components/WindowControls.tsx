import { Minus, Square, X } from '@phosphor-icons/react';
import { win } from '../native';
import { useSettings, useT } from '../store/settings';
import { useWindowFocus } from '../hooks/useWindowFocus';

/** Boutons de fenêtre dessinés par l'app (la fenêtre n'a pas de décorations). */
export function WindowControls({ side }: { side: 'start' | 'end' }) {
  const style = useSettings((s) => s.windowStyle);
  const t = useT();
  const focused = useWindowFocus();
  if ((style === 'mac') !== (side === 'start')) return null;

  if (style === 'mac')
    return (
      <div className="mac-lights group flex items-center gap-2 px-3" data-focused={focused ? '' : undefined}>
        {[
          { kind: 'close', label: t('Fermer', 'Close'), run: win.close, glyph: <path d="M3.5 3.5l5 5M8.5 3.5l-5 5" /> },
          { kind: 'min', label: t('Réduire', 'Minimize'), run: win.minimize, glyph: <path d="M2.8 6h6.4" /> },
          { kind: 'max', label: t('Agrandir', 'Maximize'), run: win.toggleMaximize, glyph: <path d="M3.2 3.2h4L3.2 7.2zM8.8 8.8h-4l4-4z" fill="currentColor" stroke="none" /> },
        ].map((b) => (
          <button key={b.kind} aria-label={b.label} onClick={() => b.run()} className={`mac-light mac-${b.kind}`}>
            <svg viewBox="0 0 12 12" aria-hidden>
              {b.glyph}
            </svg>
          </button>
        ))}
      </div>
    );

  return (
    <div className="flex h-full items-stretch">
      <button aria-label={t('Réduire', 'Minimize')} onClick={() => win.minimize()} className="flex w-11 items-center justify-center text-muted hover:bg-hover hover:text-fg">
        <Minus size={15} />
      </button>
      <button aria-label={t('Agrandir', 'Maximize')} onClick={() => win.toggleMaximize()} className="flex w-11 items-center justify-center text-muted hover:bg-hover hover:text-fg">
        <Square size={12} />
      </button>
      <button aria-label={t('Fermer', 'Close')} onClick={() => win.close()} className="flex w-11 items-center justify-center text-muted hover:bg-[#c42b1c] hover:text-white">
        <X size={16} />
      </button>
    </div>
  );
}
