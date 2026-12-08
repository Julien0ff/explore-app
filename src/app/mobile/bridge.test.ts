import { describe, expect, it, vi } from 'vitest';
import { createNativeTabs } from './bridge';

function setup(result: unknown = undefined) {
  const invoke = vi.fn().mockResolvedValue(result);
  return { invoke, tabs: createNativeTabs(invoke) };
}

describe('native.tabs sur mobile', () => {
  it('ouvre un onglet privé avec le drapeau incognito', async () => {
    const { invoke, tabs } = setup();
    await tabs.open('a', 'https://x.fr', true);
    expect(invoke).toHaveBeenCalledWith('plugin:explore-tabs|open', {
      id: 'a',
      url: 'https://x.fr',
      incognito: true,
    });
  });
  it('recharge via action', async () => {
    const { invoke, tabs } = setup();
    await tabs.action('a', { type: 'reload' });
    expect(invoke).toHaveBeenCalledWith('plugin:explore-tabs|action', {
      id: 'a',
      type: 'reload',
    });
  });
  it('ignore les actions sans équivalent mobile', async () => {
    const { invoke, tabs } = setup();
    await tabs.action('a', { type: 'zoom', level: 2 });
    await tabs.action('a', { type: 'devtools' });
    expect(invoke).not.toHaveBeenCalled();
  });
  it('renvoie l’adresse courante', async () => {
    const { tabs } = setup({ url: 'https://y.fr/' });
    await expect(tabs.url('a')).resolves.toBe('https://y.fr/');
  });
  it('la disposition des rectangles du PC est sans objet', async () => {
    const { invoke, tabs } = setup();
    await tabs.layout();
    expect(invoke).not.toHaveBeenCalled();
  });
});
