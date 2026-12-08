import { useEffect } from 'react';
import { native } from '../native';
import { useSettings } from '../store/settings';
import { useTabs } from '../store/tabs';
import { isInternal } from '../lib/url';

/** Intervalle de lecture de la couleur : assez court pour suivre une vidéo, sans charger la page. */
const EVERY_MS = 1500;

/**
 * Éclairage ambiant : lit régulièrement la couleur dominante de l'onglet actif.
 * C'est l'application qui demande (la page ne peut pas nous écrire sans clic sous WebKit).
 */
export function useAmbient() {
  const enabled = useSettings((s) => s.ambient);
  const activeId = useTabs((s) => s.activeId);
  // Relancer la lecture dès qu'une page finit de charger ou change d'adresse.
  const key = useTabs((s) => {
    const tab = s.tabs.find((t) => t.id === s.activeId);
    return tab && tab.native && !isInternal(tab.url) ? `${tab.url}|${tab.loading}` : null;
  });

  useEffect(() => {
    if (!enabled || !key) return;
    let stopped = false;
    const read = async () => {
      if (stopped || document.visibilityState !== 'visible') return;
      const color = await native.tabs.ambient(activeId).catch(() => undefined);
      if (stopped || color === undefined) return;
      const tab = useTabs.getState().tabs.find((t) => t.id === activeId);
      if (tab && (tab.color ?? null) !== color) useTabs.getState().patch(activeId, { color });
    };
    void read();
    const timer = window.setInterval(read, EVERY_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [enabled, activeId, key]);
}
