import { useTabs } from '../store/tabs';
import { useThumbs } from '../store/thumbs';
import { useTabTitle } from '../hooks/useTabTitle';
import { hostOf, isInternal } from '../lib/url';
import { useT } from '../store/settings';

export type Shown = { id: string; x: number; y: number };

/** Carte d'aperçu d'un onglet : miniature, titre et domaine. */
export function PreviewCard({ id, x, y }: Shown) {
  const t = useT();
  const tab = useTabs((s) => s.tabs.find((x) => x.id === id));
  const thumb = useThumbs((s) => s.thumbs[id]);
  const title = useTabTitle();
  if (!tab) return null;
  const left = Math.min(x, window.innerWidth - 300);
  return (
    <div className="float pop pointer-events-none fixed z-[70] w-72 overflow-hidden" style={{ left, top: Math.min(y, window.innerHeight - 230) }}>
      {thumb ? (
        <img src={thumb} alt="" className="aspect-[16/10] w-full object-cover object-top" />
      ) : (
        <div className="grid aspect-[16/10] w-full place-items-center bg-base text-xs text-faint">
          {tab.asleep ? t('En veille — se recharge à l’ouverture', 'Asleep — reloads when opened') : t('Pas encore d’aperçu', 'No preview yet')}
        </div>
      )}
      <div className="border-t border-line px-3 py-2">
        <div className="truncate text-fg">{title(tab)}</div>
        {!isInternal(tab.url) && (
          <div className="truncate text-xs text-faint">
            {hostOf(tab.url)}
            {tab.asleep ? ` · ${t('en veille', 'asleep')}` : ''}
          </div>
        )}
      </div>
    </div>
  );
}
