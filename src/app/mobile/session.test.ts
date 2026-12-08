import { describe, expect, it } from 'vitest';
import { backAction, swipeStep, toSleep } from './session';

describe('backAction', () => {
  const site = { url: 'https://a.fr' };
  it('ferme d’abord le panneau', () => expect(backAction({ panel: true, tab: site, opener: 'x' })).toBe('closePanel'));
  it('ferme l’onglet ouvert par un autre', () => expect(backAction({ panel: false, tab: site, opener: 'x' })).toBe('closeTab'));
  it('revient à l’accueil depuis une page interne', () =>
    expect(
      backAction({
        panel: false,
        tab: { url: 'explore://settings' },
        opener: null,
      })
    ).toBe('home'));
  it('passe en arrière-plan depuis l’accueil', () =>
    expect(
      backAction({
        panel: false,
        tab: { url: 'explore://newtab' },
        opener: null,
      })
    ).toBe('minimize'));
  it('passe en arrière-plan au début de l’historique d’un site', () => expect(backAction({ panel: false, tab: site, opener: null })).toBe('minimize'));
  it('le bouton retour de l’îlot ne met jamais l’app en arrière-plan', () => {
    expect(backAction({ panel: false, tab: site, opener: null, button: true })).toBe('home');
    expect(backAction({ panel: false, tab: { url: 'explore://newtab' }, opener: null, button: true })).toBe('none');
    expect(backAction({ panel: false, tab: { url: 'explore://settings' }, opener: null, button: true })).toBe('home');
  });
});

describe('toSleep', () => {
  const web = (id: string, extra = {}) => ({
    id,
    url: `https://${id}.fr`,
    native: true,
    isPrivate: false,
    ...extra,
  });
  it('libère les pages web les plus anciennes au-delà de 5, jamais l’active ni une privée', () => {
    const tabs = [
      web('a'),
      web('b', { isPrivate: true }),
      web('c'),
      web('d'),
      web('e'),
      web('f'),
      web('g'),
      { id: 'h', url: 'explore://newtab', native: false, isPrivate: false },
    ];
    const recent = ['g', 'f', 'e', 'd', 'h', 'c', 'b', 'a'];
    expect(toSleep(tabs, recent, 'a').sort()).toEqual(['c']);
  });
  it('rien à libérer sous la limite', () => expect(toSleep([web('a'), web('b')], ['a', 'b'], 'a')).toEqual([]));
  it('un onglet jamais activé compte comme le plus ancien', () => {
    const tabs = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => web(id));
    expect(toSleep(tabs, ['a', 'b', 'c', 'd', 'e'], 'a')).toEqual(['f']);
  });
});

describe('swipeStep', () => {
  it('vers la gauche : onglet suivant', () => expect(swipeStep(-80)).toBe(1));
  it('vers la droite : onglet précédent', () => expect(swipeStep(80)).toBe(-1));
  it('un petit geste ne change rien', () => expect(swipeStep(20)).toBe(0));
});
