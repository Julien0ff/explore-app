import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBar, glassFor, nextBar, layoutFor, type BarView } from './bar';

describe('nextBar', () => {
  it('se rétracte en pastille quand on descend', () => expect(nextBar('island', { type: 'scroll', direction: 'down', atTop: false })).toBe('pill'));
  it('revient en îlot quand on remonte', () => expect(nextBar('pill', { type: 'scroll', direction: 'up', atTop: false })).toBe('island'));
  it('revient en îlot en haut de page, quel que soit le sens', () => expect(nextBar('pill', { type: 'scroll', direction: 'down', atTop: true })).toBe('island'));
  it('reste en îlot si on remonte déjà en îlot', () => expect(nextBar('island', { type: 'scroll', direction: 'up', atTop: false })).toBe('island'));
  it('ignore le défilement quand le panneau est ouvert', () => expect(nextBar('sheet', { type: 'scroll', direction: 'down', atTop: false })).toBe('sheet'));
  it('toucher la pastille rouvre l’îlot', () => expect(nextBar('pill', { type: 'tapPill' })).toBe('island'));
  it('toucher l’adresse ouvre le panneau', () => expect(nextBar('island', { type: 'tapAddress' })).toBe('sheet'));
  it('retour ferme le panneau', () => expect(nextBar('sheet', { type: 'back' })).toBe('island'));
  it('une page chargée remet l’îlot', () => expect(nextBar('pill', { type: 'loaded' })).toBe('island'));
  it('une page chargée ne ferme pas le panneau', () => expect(nextBar('sheet', { type: 'loaded' })).toBe('sheet'));
});

describe('layoutFor', () => {
  it('îlot pleine largeur en bas', () => expect(layoutFor('island', 0)).toEqual({ mode: 'overlay', anchor: 'bottom', width: null, frame: 520, height: 52, margin: 10, bottom: 6 }));
  it('pastille dans le coin', () => expect(layoutFor('pill', 140)).toEqual({ mode: 'overlay', anchor: 'bottom-right', width: 140, frame: 520, height: 36, margin: 10, bottom: 14 }));
  it('panneau plein écran', () => expect(layoutFor('sheet', 0)).toEqual({ mode: 'full' }));
});

describe('glassFor', () => {
  it('flou sous l’îlot, autour de la pastille, partout sous un panneau, nulle part sur une page interne', () => {
    expect(glassFor('island', 140)).toEqual(layoutFor('island', 140));
    expect(glassFor('pill', 140)).toEqual(layoutFor('pill', 140));
    expect(glassFor('sheet', 140)).toEqual({ mode: 'full' });
    expect(glassFor('island', 140, true)).toEqual({ mode: 'none' });
  });
});

describe('flou des sites', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const setup = () => {
    const glass: string[] = [];
    const bar = createBar({
      setUi: async () => undefined,
      render: () => undefined,
      measurePill: () => 150,
      glass: (l) => void glass.push(l.mode === 'overlay' ? (l.anchor === 'bottom' ? 'island' : `pill:${l.width}`) : l.mode),
    });
    return { bar, glass };
  };
  it('suit l’îlot dès le début de la rétractation, avec la largeur de la pastille', () => {
    const { bar, glass } = setup();
    bar.setPage(false);
    bar.dispatch({ type: 'scroll', direction: 'down', atTop: false });
    expect(glass).toEqual(['island', 'pill:150']);
    bar.dispatch({ type: 'tapPill' });
    bar.dispatch({ type: 'tapAddress' });
    expect(glass).toEqual(['island', 'pill:150', 'island', 'full']);
  });
  it('aucun flou sur une page interne', () => {
    const { bar, glass } = setup();
    bar.setPage(true);
    expect(glass).toEqual(['none']);
  });
});

describe('createBar', () => {
  const setup = () => {
    const calls: string[] = [];
    const views: BarView[] = [];
    const bar = createBar({
      setUi: async (l) => void calls.push(l.mode !== 'overlay' ? 'full' : l.anchor === 'bottom' ? 'island' : 'pill'),
      render: (v) => void views.push(v),
      measurePill: () => 150,
    });
    return { bar, calls, views, last: () => views[views.length - 1] };
  };
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('va jusqu’à la pastille pendant un défilement continu', async () => {
    const { bar, calls, last } = setup();
    bar.dispatch({ type: 'scroll', direction: 'down', atTop: false });
    await vi.advanceTimersByTimeAsync(100);
    bar.dispatch({ type: 'scroll', direction: 'down', atTop: false });
    await vi.advanceTimersByTimeAsync(300);
    expect(calls).toEqual(['pill']);
    expect(last()).toMatchObject({ state: 'pill', shrinking: false, visible: true, pillWidth: 150 });
  });

  it('remonter pendant la rétractation garde l’îlot', async () => {
    const { bar, calls, last } = setup();
    bar.dispatch({ type: 'scroll', direction: 'down', atTop: false });
    await vi.advanceTimersByTimeAsync(100);
    bar.dispatch({ type: 'scroll', direction: 'up', atTop: false });
    await vi.advanceTimersByTimeAsync(300);
    expect(calls).not.toContain('pill');
    expect(last()).toMatchObject({ state: 'island', shrinking: false, visible: true });
  });

  it('la pastille est centrée verticalement dans le cadre de l’îlot (la rétractation y aboutit)', () => {
    const island = layoutFor('island', 0);
    const pill = layoutFor('pill', 140);
    if (island.mode !== 'overlay' || pill.mode !== 'overlay') throw new Error('overlay attendu');
    expect(pill.bottom - island.bottom).toBe((island.height - pill.height) / 2);
    expect(pill.margin).toBe(island.margin);
  });

  it('remonter fait grandir l’îlot depuis la pastille', async () => {
    const { bar, calls, last } = setup();
    bar.dispatch({ type: 'scroll', direction: 'down', atTop: false });
    await vi.advanceTimersByTimeAsync(300);
    bar.dispatch({ type: 'scroll', direction: 'up', atTop: false });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual(['pill', 'island']);
    expect(last()).toMatchObject({ state: 'island', growing: true, visible: true });
  });

  it('fermer le panneau masque l’interface tant que la vue n’est pas réduite', async () => {
    const { bar, calls, views, last } = setup();
    bar.dispatch({ type: 'tapAddress' });
    await vi.advanceTimersByTimeAsync(0);
    expect(last()).toMatchObject({ state: 'sheet', visible: true });
    const before = views.length;
    bar.dispatch({ type: 'close' });
    expect(views[before]).toMatchObject({ visible: false });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual(['full', 'island']);
    expect(last()).toMatchObject({ state: 'island', visible: true });
  });
});

describe('page interne', () => {
  const setup = () => {
    const calls: string[] = [];
    const views: BarView[] = [];
    const bar = createBar({
      setUi: async (l) => void calls.push(l.mode !== 'overlay' ? 'full' : l.anchor === 'bottom' ? 'island' : 'pill'),
      render: (v) => void views.push(v),
      measurePill: () => 150,
    });
    return { bar, calls, last: () => views[views.length - 1] };
  };
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('l’interface passe en plein écran pour une page interne', () => expect(layoutFor('island', 0, true)).toEqual({ mode: 'full' }));

  it('une page interne ne se rétracte pas au défilement', async () => {
    const { bar, calls, last } = setup();
    bar.setPage(true);
    await vi.advanceTimersByTimeAsync(10);
    bar.dispatch({ type: 'scroll', direction: 'down', atTop: false });
    await vi.advanceTimersByTimeAsync(400);
    expect(calls).toEqual(['full']);
    expect(last()).toMatchObject({ state: 'island', page: true, visible: true });
  });

  it('depuis la pastille, une page interne remet l’îlot', async () => {
    const { bar, last } = setup();
    bar.dispatch({ type: 'scroll', direction: 'down', atTop: false });
    await vi.advanceTimersByTimeAsync(400);
    bar.setPage(true);
    await vi.advanceTimersByTimeAsync(10);
    expect(last()).toMatchObject({ state: 'island', page: true });
  });

  it('revenir sur un site rend la place de l’îlot', async () => {
    const { bar, calls, last } = setup();
    bar.setPage(true);
    await vi.advanceTimersByTimeAsync(10);
    bar.setPage(false);
    await vi.advanceTimersByTimeAsync(10);
    expect(calls).toEqual(['full', 'island']);
    expect(last()).toMatchObject({ state: 'island', page: false });
  });
});

describe('démarrage', () => {
  it('le premier setPage(false) place l’îlot (l’interface démarre en plein écran)', async () => {
    const calls: string[] = [];
    const views: BarView[] = [];
    const bar = createBar({
      setUi: async (l) => void calls.push(l.mode !== 'overlay' ? 'full' : 'island'),
      render: (v) => void views.push(v),
      measurePill: () => 150,
    });
    bar.setPage(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual(['island']);
    expect(views[views.length - 1]).toMatchObject({ visible: true, page: false });
  });
});
