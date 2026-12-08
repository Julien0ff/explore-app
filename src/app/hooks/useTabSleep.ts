import { useEffect } from 'react';
import { native } from '../native';
import { useSettings } from '../store/settings';
import { sleepTab, useTabs } from '../store/tabs';

const CHECK_EVERY_MS = 60_000;

/** Dernière fois que chaque onglet a été affiché. */
const seen = new Map<string, number>();

/** Met en veille les onglets web restés en arrière-plan plus de `sleepAfter` minutes. */
export function useTabSleep() {
  const minutes = useSettings((s) => s.sleepAfter);

  useEffect(
    () =>
      useTabs.subscribe((s, prev) => {
        const now = Date.now();
        if (s.activeId !== prev.activeId) seen.set(prev.activeId, now);
        seen.set(s.activeId, now);
      }),
    [],
  );

  useEffect(() => {
    if (!minutes) return;
    const timer = window.setInterval(async () => {
      const { tabs, activeId } = useTabs.getState();
      const now = Date.now();
      const limit = minutes * 60_000;
      for (const tab of tabs) {
        if (!tab.native || tab.id === activeId) continue;
        if (!seen.has(tab.id)) seen.set(tab.id, now);
        if (now - seen.get(tab.id)! < limit) continue;
        // Musique ou vidéo en fond : on n'y touche pas.
        if (await native.tabs.playing(tab.id).catch(() => true)) continue;
        sleepTab(tab.id);
      }
      for (const id of seen.keys()) if (!tabs.some((t) => t.id === id)) seen.delete(id);
    }, CHECK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [minutes]);
}
