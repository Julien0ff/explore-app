import { useEffect } from 'react';
import { native, isTauri } from '../native';
import { tabsMobile } from '../mobile/bridge';
import { isMobile } from '../lib/platform';
import { siteKey } from '../lib/shieldSites';
import { useSettings } from '../store/settings';
import { useTabs } from '../store/tabs';

/**
 * Bouclier coupé par site : la liste suit le réglage. Sur PC, le bloqueur (un proxy pour tous les
 * onglets) apprend aussi quelle page est affichée, puisque l'exception vaut pour la page à l'écran.
 */
export function useShieldSites() {
  const sites = useSettings((s) => s.shieldOff);
  useEffect(() => {
    if (!isTauri) return;
    void (isMobile ? tabsMobile.shieldExceptions(sites) : native.shield.setExceptions(sites)).catch(() => undefined);
  }, [sites]);

  const page = useTabs((s) => {
    const tab = s.tabs.find((t) => t.id === s.activeId);
    return tab ? siteKey(tab.url) : null;
  });
  useEffect(() => {
    if (isTauri && !isMobile) void native.shield.setPage(page).catch(() => undefined);
  }, [page]);
}
