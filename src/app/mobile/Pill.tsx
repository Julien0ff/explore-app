import { EyeSlash } from '@phosphor-icons/react';
import { useSwipe } from './useSwipe';

/** Pastille : l'îlot rétracté pendant qu'on lit la page. La toucher fait revenir l'îlot ; la glisser change d'onglet. */
export function PillContent({ host, count, isPrivate }: { host: string; count: number; isPrivate?: boolean }) {
  return (
    <>
      {isPrivate ? <EyeSlash size={12} className="flex-none text-muted" /> : <span className="m-dot" />}
      <span>{host || 'Explore'}</span>
      <span className="m-count">{count}</span>
    </>
  );
}

type Props = {
  host: string;
  count: number;
  isPrivate: boolean;
  width: number;
  onTap: () => void;
  onSwipe: (step: 1 | -1) => void;
};

export function Pill({ host, count, isPrivate, width, onTap, onSwipe }: Props) {
  const swipe = useSwipe(onSwipe);
  return (
    <button
      className="m-pill m-pill-row m-glass"
      style={{ width }}
      {...swipe.handlers}
      onClick={() => !swipe.consumed() && onTap()}
      aria-label="Afficher la barre"
    >
      <PillContent host={host} count={count} isPrivate={isPrivate} />
    </button>
  );
}
