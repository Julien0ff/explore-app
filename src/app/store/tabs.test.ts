import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
const { useTabs } = await import('./tabs');

describe('adopt', () => {
  beforeEach(() => {
    const a = { ...useTabs.getState().tabs[0], id: 'a', url: 'https://a.fr' };
    const b = { ...a, id: 'b', url: 'https://b.fr' };
    useTabs.setState({ tabs: [a, b], activeId: 'b' });
  });
  it('place l’onglet ouvert par le site juste après son ouvreur, actif, avec sa page native', () => {
    useTabs.getState().adopt('w1', 'https://login.fr', 'a');
    const { tabs, activeId } = useTabs.getState();
    expect(tabs.map((t) => t.id)).toEqual(['a', 'w1', 'b']);
    expect(activeId).toBe('w1');
    expect(tabs[1]).toMatchObject({ url: 'https://login.fr', native: true, loading: true, space: tabs[0].space });
  });
  it('hérite du mode privé de l’ouvreur', () => {
    useTabs.getState().patch('a', { isPrivate: true });
    useTabs.getState().adopt('w2', '', 'a');
    expect(useTabs.getState().tabs.find((t) => t.id === 'w2')?.isPrivate).toBe(true);
  });
});

describe('onglets épinglés', () => {
  beforeEach(() => {
    const base = { ...useTabs.getState().tabs[0], url: 'explore://newtab', native: false };
    useTabs.setState({ tabs: ['a', 'b', 'c'].map((id) => ({ ...base, id, pinned: false })), activeId: 'a' });
  });
  const ids = () => useTabs.getState().tabs.map((t) => t.id);

  it('épingler place l’onglet à la fin du groupe épinglé, en tête', () => {
    useTabs.getState().togglePin('c');
    expect(ids()).toEqual(['c', 'a', 'b']);
    useTabs.getState().togglePin('b');
    expect(ids()).toEqual(['c', 'b', 'a']);
  });
  it('désépingler le remet juste après les épinglés', () => {
    useTabs.getState().togglePin('c');
    useTabs.getState().togglePin('b');
    useTabs.getState().togglePin('c');
    expect(ids()).toEqual(['b', 'c', 'a']);
    expect(useTabs.getState().tabs.find((t) => t.id === 'c')?.pinned).toBe(false);
  });
  it('un nouvel onglet ou un déplacement ne passe pas parmi les épinglés', () => {
    useTabs.getState().togglePin('a');
    useTabs.getState().togglePin('b');
    useTabs.getState().open('explore://newtab', { after: 'a' });
    expect(ids().slice(0, 2)).toEqual(['a', 'b']);
    useTabs.getState().move('c', 0);
    expect(ids().slice(0, 3)).toEqual(['a', 'b', 'c']);
  });
  it('« Fermer les autres » garde les épinglés', () => {
    useTabs.getState().togglePin('a');
    useTabs.getState().closeOthers('c');
    expect(ids()).toEqual(['a', 'c']);
  });
});
