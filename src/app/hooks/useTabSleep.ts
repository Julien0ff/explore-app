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

const AUDIO_EVERY_MS = 2500;

/** Repère les onglets qui jouent du son, pour l'indicateur de la liste d'onglets. */
export function useTabAudio() {
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      for (const tab of useTabs.getState().tabs) {
        if (!tab.native) continue;
        void native.tabs.playing(tab.id).then(
          (playing) => {
            const now = useTabs.getState().tabs.find((t) => t.id === tab.id);
            if (now && !!now.playing !== playing) useTabs.getState().patch(tab.id, { playing });
          },
          () => undefined,
        );
      }
    }, AUDIO_EVERY_MS);
    return () => window.clearInterval(timer);
  }, []);
}
