/**
 * Barre d'Explore mobile : l'îlot en bas, qui se rétracte en pastille quand on fait défiler
 * la page, et le panneau (adresse, onglets) qui passe en plein écran.
 */

/** Place de la vue de l'interface au-dessus des sites (px CSS), appliquée par le plugin explore-tabs. */
export type UiLayout =
  | { mode: 'full' }
  | { mode: 'overlay'; anchor: 'bottom' | 'bottom-right'; width: number | null; height: number; margin: number; bottom: number };

export type BarState = 'island' | 'pill' | 'sheet';

export type BarEvent =
  | { type: 'scroll'; direction: 'up' | 'down'; atTop: boolean }
  | { type: 'tapPill' }
  | { type: 'tapAddress' }
  | { type: 'close' }
  | { type: 'loaded' }
  | { type: 'back' };

export function nextBar(state: BarState, event: BarEvent): BarState {
  switch (event.type) {
    case 'scroll':
      if (state === 'sheet') return state;
      // En haut de page, l'îlot revient toujours, même après un geste rapide vers le bas.
      if (event.atTop) return 'island';
      return event.direction === 'down' ? 'pill' : 'island';
    case 'tapPill':
      return 'island';
    case 'tapAddress':
      return 'sheet';
    case 'close':
    case 'back':
      return state === 'sheet' ? 'island' : state;
    case 'loaded':
      return state === 'sheet' ? state : 'island';
  }
}

export function layoutFor(state: BarState, pillWidth: number): UiLayout {
  switch (state) {
    case 'island':
      return { mode: 'overlay', anchor: 'bottom', width: null, height: 52, margin: 10, bottom: 18 };
    case 'pill':
      return { mode: 'overlay', anchor: 'bottom-right', width: pillWidth, height: 40, margin: 12, bottom: 12 };
    case 'sheet':
      return { mode: 'full' };
  }
}
