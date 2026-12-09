import { useEffect } from 'react';
import { capture } from '../native';
import { useTabs } from '../store/tabs';
import { useThumbs } from '../store/thumbs';
import { useUi } from '../store/ui';
import { isInternal } from '../lib/url';

const EVERY_MS = 8000;

/** Garde une miniature à jour de l'onglet affiché, pour l'aperçu au survol des onglets. */
export function useThumbCapture() {
  useEffect(() => {
    // Onglets rouverts au lancement : leurs miniatures de la dernière fois.
    for (const t of useTabs.getState().tabs) if (!t.isPrivate && !isInternal(t.url)) void useThumbs.getState().restore(t.id, t.url);
    const shoot = () => {
      const { tabs, activeId } = useTabs.getState();
      const ui = useUi.getState();
      const tab = tabs.find((t) => t.id === activeId);
      const covered = ui.covers.size > 0 || ui.dialog !== null || ui.palette || ui.confirm !== null;
      if (!tab?.native || tab.loading || isInternal(tab.url) || covered || document.visibilityState !== 'visible') return;
      capture.take(tab.id, false).then((png) => useThumbs.getState().save(tab.id, png, tab.isPrivate ? undefined : tab.url), () => undefined);
    };
    const timer = window.setInterval(shoot, EVERY_MS);
    // Juste avant de quitter un onglet, sa dernière image ; et le ménage des onglets fermés.
    const unsubscribe = useTabs.subscribe((s, prev) => {
      if (s.tabs !== prev.tabs) for (const t of prev.tabs) if (!s.tabs.some((x) => x.id === t.id)) useThumbs.getState().drop(t.id);
      const tab = s.tabs.find((t) => t.id === s.activeId);
      if (s.activeId !== prev.activeId || (tab && prev.tabs.find((t) => t.id === tab.id)?.loading && !tab.loading)) window.setTimeout(shoot, 1200);
    });
    return () => {
      window.clearInterval(timer);
      unsubscribe();
    };
  }, []);
}
