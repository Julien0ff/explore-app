import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
const close = vi.fn().mockResolvedValue(undefined);
vi.mock('./bridge', () => ({ tabsMobile: {}, nativeTabsMobile: { close }, isMobileTauri: false }));
const { useTabs } = await import('../store/tabs');
const { closeWindow, openers } = await import('./popups');

describe('closeWindow (window.close d’un site)', () => {
  beforeEach(() => {
    const base = useTabs.getState().tabs[0];
    const tab = (id: string) => ({ ...base, id, url: `https://${id}.fr` });
    useTabs.setState({ tabs: [tab('a'), tab('w1'), tab('b')], activeId: 'w1' });
    openers.clear();
    openers.set('w1', 'a');
    close.mockClear();
  });
  it('revient à l’ouvreur, pas à l’onglet voisin', () => {
    closeWindow('w1');
    expect(useTabs.getState().activeId).toBe('a');
    expect(useTabs.getState().tabs.map((t) => t.id)).toEqual(['a', 'b']);
  });
  it('libère la page native d’une fenêtre inconnue de l’interface', () => {
    closeWindow('w9');
    expect(close).toHaveBeenCalledWith('w9');
  });
});
