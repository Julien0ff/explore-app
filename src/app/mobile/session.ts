/** Règles de la session mobile : retour Android, pages gardées en mémoire, glissement d'onglet. */
import { isInternal, NEW_TAB } from '../lib/url';

export type BackAction = 'closePanel' | 'closeTab' | 'home' | 'minimize';

/**
 * Retour Android quand le site n'a plus d'historique (ou que l'interface est plein écran) :
 * panneau ouvert → on le ferme ; onglet ouvert par un autre → on le ferme (retour à l'ouvreur) ;
 * page interne → l'accueil ; sinon l'app passe en arrière-plan, comme Chrome.
 */
export function backAction(s: { panel: boolean; tab: { url: string }; opener: string | null }): BackAction {
  if (s.panel) return 'closePanel';
  if (s.opener) return 'closeTab';
  if (isInternal(s.tab.url) && s.tab.url !== NEW_TAB) return 'home';
  return 'minimize';
}

/** Pages de sites gardées vivantes en même temps ; les autres se rechargent à leur retour. */
export const MAX_LIVE = 5;

type LiveTab = { id: string; url: string; native: boolean; isPrivate: boolean };

/**
 * Onglets dont la page doit être libérée : au-delà des `max` pages vivantes, les moins récemment
 * affichées. L'onglet actif compte dans la limite et n'est jamais libéré ; un onglet privé non plus
 * (il perdrait sa session).
 */
export function toSleep(tabs: LiveTab[], recent: string[], activeId: string, max = MAX_LIVE): string[] {
  const rank = (id: string) => {
    const i = recent.indexOf(id);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  const others = tabs.filter((t) => t.native && !isInternal(t.url) && t.id !== activeId).sort((a, b) => rank(a.id) - rank(b.id));
  return others
    .slice(Math.max(0, max - 1))
    .filter((t) => !t.isPrivate)
    .map((t) => t.id);
}

/** Glisser la pastille ou l'îlot : vers la gauche = onglet suivant, vers la droite = précédent. */
export function swipeStep(dx: number, threshold = 56): -1 | 0 | 1 {
  if (dx <= -threshold) return 1;
  if (dx >= threshold) return -1;
  return 0;
}
