import { isInternal } from './url';

/** Marque posée au lancement et retirée à la fermeture normale : présente au démarrage, Explore s'est mal fermé. */
export const RUNNING_KEY = 'explore:running';

/**
 * Onglets à proposer de rouvrir après une fermeture inattendue (plantage, coupure de courant) :
 * seulement si la réouverture automatique est désactivée, sinon ils sont déjà rouverts.
 */
export function tabsToOffer(running: string | null, restoreTabs: boolean, saved: string | null): string[] {
  if (!running || restoreTabs || !saved) return [];
  try {
    const session = JSON.parse(saved) as { urls?: unknown };
    return Array.isArray(session.urls) ? session.urls.filter((u): u is string => typeof u === 'string' && !isInternal(u)) : [];
  } catch {
    return [];
  }
}
