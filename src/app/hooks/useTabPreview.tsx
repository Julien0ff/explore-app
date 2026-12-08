import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { useTabs, type Tab } from '../store/tabs';
import { useUi } from '../store/ui';
import { PreviewCard, type Shown } from '../components/TabPreviewCard';

const DELAY_MS = 450;


/**
 * Aperçu d'un onglet au survol : miniature, titre et domaine.
 * Il déborde sur la zone web : la page passe en image figée le temps de l'aperçu.
 */
export function useTabPreview(axis: 'x' | 'y') {
  const [shown, setShown] = useState<Shown | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const hide = () => {
    window.clearTimeout(timer.current);
    setShown(null);
  };

  useEffect(() => {
    useUi.getState().cover('preview', shown !== null);
  }, [shown]);
  useEffect(() => () => useUi.getState().cover('preview', false), []);

  const bind = (tab: Tab) => ({
    onMouseEnter: (e: MouseEvent<HTMLElement>) => {
      window.clearTimeout(timer.current);
      const r = e.currentTarget.getBoundingClientRect();
      const at = axis === 'y' ? { x: r.right + 10, y: r.top - 4 } : { x: r.left, y: r.bottom + 8 };
      // Rien à montrer pour l'onglet affiché ; les autres, après un court délai (ou tout de suite si un aperçu est déjà ouvert).
      if (tab.id === useTabs.getState().activeId) return hide();
      const show = () => setShown({ id: tab.id, ...at });
      if (shown) show();
      else timer.current = window.setTimeout(show, DELAY_MS);
    },
    onMouseLeave: hide,
  });

  return { bind, hide, node: shown ? <PreviewCard {...shown} /> : null };
}
