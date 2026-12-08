/**
 * Barre d'Explore mobile : l'îlot en bas, qui se rétracte en pastille quand on fait défiler
 * la page, et le panneau (adresse, onglets) qui passe en plein écran.
 */

/**
 * Place de la vue de l'interface au-dessus des sites (px CSS), appliquée par le plugin explore-tabs.
 * `frame` : largeur maximale de l'îlot, centré (en paysage il ne s'étale pas) ; la pastille s'aligne
 * sur son bord droit. `bottom` : distance au-dessus de la barre de gestes.
 */
export type UiLayout =
  | { mode: 'full' }
  | { mode: 'none' }
  | { mode: 'overlay'; anchor: 'bottom' | 'bottom-right'; width: number | null; frame: number; height: number; margin: number; bottom: number };

/** Îlot : 52 px de haut, au ras de la barre de gestes. La pastille (36 px) est centrée dans son cadre. */
const ISLAND = { frame: 520, height: 52, margin: 10, bottom: 6 } as const;
export const PILL_HEIGHT = 36;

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

/** `page` : l'onglet affiché est une page interne (accueil, réglages…), peinte par l'interface en plein écran. */
export function layoutFor(state: BarState, pillWidth: number, page = false): UiLayout {
  if (page) return { mode: 'full' };
  switch (state) {
    case 'island':
      return { mode: 'overlay', anchor: 'bottom', width: null, ...ISLAND };
    case 'pill':
      return {
        mode: 'overlay',
        anchor: 'bottom-right',
        width: pillWidth,
        frame: ISLAND.frame,
        height: PILL_HEIGHT,
        margin: ISLAND.margin,
        bottom: ISLAND.bottom + (ISLAND.height - PILL_HEIGHT) / 2,
      };
    case 'sheet':
      return { mode: 'full' };
  }
}

/**
 * Zone où les sites sont floutés (plugin, commande glass) : sous l'îlot, autour de la pastille,
 * tout l'écran sous un panneau ; aucune sur une page interne (peinte par l'interface).
 */
export function glassFor(state: BarState, pillWidth: number, page = false): UiLayout {
  if (page) return { mode: 'none' };
  return layoutFor(state, pillWidth);
}

/**
 * Ce que l'interface dessine : l'état de la barre, la rétractation en cours, si elle est visible,
 * et `page` : une page interne occupe l'écran (l'îlot flotte au même endroit qu'au-dessus d'un site).
 */
export type BarView = { state: BarState; shrinking: boolean; growing: boolean; visible: boolean; pillWidth: number; page: boolean };

/** Durée de la rétractation de l'îlot (doit suivre la transition de `.m-island` dans mobile.css). */
export const SHRINK_MS = 220;

/**
 * Enchaîne les changements d'état avec la taille de la vue (plugin) pour que l'interface ne soit
 * jamais coupée ni étirée : la vue s'agrandit avant qu'on dessine plus grand, et rétrécit après.
 */
export function createBar(deps: {
  setUi: (layout: UiLayout) => Promise<void>;
  render: (view: BarView) => void;
  measurePill: () => number;
  /** Flou des sites : suit l'état dès qu'il change (avant l'animation de l'interface). */
  glass?: (zone: UiLayout) => void;
}) {
  let current: BarState = 'island';
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Inconnu au départ : le premier `setPage` place toujours la vue (l'interface démarre en plein écran). */
  let page: boolean | null = null;
  let view: BarView = { state: 'island', shrinking: false, growing: false, visible: false, pillWidth: 140, page: false };
  const show = (patch: Partial<BarView>) => {
    view = { ...view, ...patch };
    deps.render(view);
  };
  /** La vue prend sa nouvelle taille, puis on dessine — sauf si un autre état est arrivé entre-temps. */
  const resizeThenShow = (to: BarState, growing = false) =>
    void deps.setUi(layoutFor(to, view.pillWidth, page === true)).then(() => {
      if (current === to) show({ state: to, shrinking: false, growing, visible: true });
    });

  return {
    /**
     * Page interne affichée ou non. Vers une page : la vue passe en plein écran avant qu'on la peigne.
     * Vers un site : on cesse de peindre la page tout de suite (le site est déjà dessous), puis la vue se réduit.
     */
    setPage(next: boolean) {
      if (next === page) return;
      page = next;
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      if (current === 'pill') current = 'island';
      const state = current;
      deps.glass?.(glassFor(state, view.pillWidth, next));
      if (!next) show({ page: false, state, shrinking: false, growing: false });
      void deps.setUi(layoutFor(state, view.pillWidth, next)).then(() => {
        if (page === next && current === state) show({ page: next, state, shrinking: false, growing: false, visible: true });
      });
    },
    dispatch(event: BarEvent) {
      // Une page interne garde son îlot : pas de rétractation au défilement.
      if (page === true && event.type === 'scroll') return;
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
        deps.glass?.(glassFor('pill', width, page === true));
        show({ shrinking: true, pillWidth: width });
        timer = setTimeout(() => {
          timer = undefined;
          resizeThenShow('pill');
        }, SHRINK_MS);
      } else if (from === 'sheet') {
        // Le panneau disparaît, la vue rétrécit, puis l'îlot apparaît : rien n'est jamais étiré.
        deps.glass?.(glassFor(to, view.pillWidth, page === true));
        show({ visible: false });
        resizeThenShow(to);
      } else {
        deps.glass?.(glassFor(to, view.pillWidth, page === true));
        // Depuis la pastille, l'îlot grandit à partir d'elle (animation inverse de la rétractation).
        resizeThenShow(to, from === 'pill' && to === 'island');
      }
    },
  };
}
