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

/** Ce que l'interface dessine : l'état de la barre, la rétractation en cours, et si elle est visible. */
export type BarView = { state: BarState; shrinking: boolean; visible: boolean; pillWidth: number };

/** Durée de la rétractation de l'îlot (doit suivre la transition de `.m-island` dans mobile.css). */
export const SHRINK_MS = 220;

/**
 * Enchaîne les changements d'état avec la taille de la vue (plugin) pour que l'interface ne soit
 * jamais coupée ni étirée : la vue s'agrandit avant qu'on dessine plus grand, et rétrécit après.
 */
export function createBar(deps: { setUi: (layout: UiLayout) => Promise<void>; render: (view: BarView) => void; measurePill: () => number }) {
  let current: BarState = 'island';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let view: BarView = { state: 'island', shrinking: false, visible: true, pillWidth: 140 };
  const show = (patch: Partial<BarView>) => {
    view = { ...view, ...patch };
    deps.render(view);
  };
  /** La vue prend sa nouvelle taille, puis on dessine — sauf si un autre état est arrivé entre-temps. */
  const resizeThenShow = (to: BarState) =>
    void deps.setUi(layoutFor(to, view.pillWidth)).then(() => {
      if (current === to) show({ state: to, shrinking: false, visible: true });
    });

  return {
    dispatch(event: BarEvent) {
      const from = current;
      const to = nextBar(from, event);
      // Un évènement qui ne change rien (un défilement de plus vers le bas) ne doit pas interrompre la rétractation.
      if (to === from) return;
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      current = to;

      if (from === 'island' && to === 'pill') {
        // La pastille se dessine d'abord dans le cadre de l'îlot, puis la vue est réduite.
        const width = Math.ceil(deps.measurePill());
        show({ shrinking: true, pillWidth: width });
        timer = setTimeout(() => {
          timer = undefined;
          resizeThenShow('pill');
        }, SHRINK_MS);
      } else if (from === 'sheet') {
        // Le panneau disparaît, la vue rétrécit, puis l'îlot apparaît : rien n'est jamais étiré.
        show({ visible: false });
        resizeThenShow(to);
      } else {
        resizeThenShow(to);
      }
    },
  };
}
