import { Minus, Square, X } from 'lucide-react';
import { win } from '../native';
import { useSettings, useT } from '../store/settings';

/** Boutons de fenêtre dessinés par l'app (la fenêtre n'a pas de décorations). */
export function WindowControls({ side }: { side: 'start' | 'end' }) {
  const style = useSettings((s) => s.windowStyle);
  const t = useT();
  if ((style === 'mac') !== (side === 'start')) return null;

  if (style === 'mac')
    return (
      <div className="group flex items-center gap-2 px-3">
        {[
          { color: '#ec6a5e', label: t('Fermer', 'Close'), run: win.close },
          { color: '#f4bf4f', label: t('Réduire', 'Minimize'), run: win.minimize },
          { color: '#61c554', label: t('Agrandir', 'Maximize'), run: win.toggleMaximize },
        ].map((b) => (
          <button key={b.label} aria-label={b.label} onClick={() => b.run()} className="size-3 rounded-full" style={{ background: b.color }} />
        ))}
      </div>
    );

  return (
    <div className="flex h-full items-stretch">
      <button aria-label={t('Réduire', 'Minimize')} onClick={() => win.minimize()} className="flex w-11 items-center justify-center text-muted hover:bg-hover hover:text-fg">
        <Minus size={15} strokeWidth={1.5} />
      </button>
      <button aria-label={t('Agrandir', 'Maximize')} onClick={() => win.toggleMaximize()} className="flex w-11 items-center justify-center text-muted hover:bg-hover hover:text-fg">
        <Square size={12} strokeWidth={1.5} />
      </button>
      <button aria-label={t('Fermer', 'Close')} onClick={() => win.close()} className="flex w-11 items-center justify-center text-muted hover:bg-[#c42b1c] hover:text-white">
        <X size={16} strokeWidth={1.5} />
      </button>
    </div>
  );
}
