import { describe, expect, it } from 'vitest';
import { nextBar, layoutFor } from './bar';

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
  it('îlot pleine largeur en bas', () => expect(layoutFor('island', 0)).toEqual({ mode: 'overlay', anchor: 'bottom', width: null, height: 52, margin: 10, bottom: 18 }));
  it('pastille dans le coin', () => expect(layoutFor('pill', 140)).toEqual({ mode: 'overlay', anchor: 'bottom-right', width: 140, height: 40, margin: 12, bottom: 12 }));
  it('panneau plein écran', () => expect(layoutFor('sheet', 0)).toEqual({ mode: 'full' }));
});
