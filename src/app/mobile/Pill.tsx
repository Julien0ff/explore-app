/** Pastille : l'îlot rétracté pendant qu'on lit la page. La toucher fait revenir l'îlot. */
export function PillContent({ host, count }: { host: string; count: number }) {
  return (
    <>
      <span className="m-dot" />
      <span>{host || 'Explore'}</span>
      <span className="m-count">{count}</span>
    </>
  );
}

export function Pill({ host, count, onTap }: { host: string; count: number; onTap: () => void }) {
  return (
    <button className="m-pill m-glass" onClick={onTap} aria-label="Afficher la barre">
      <PillContent host={host} count={count} />
    </button>
  );
}
