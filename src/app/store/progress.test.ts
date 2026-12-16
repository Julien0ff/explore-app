import { beforeEach, describe, expect, it } from 'vitest';
import { useProgress } from './progress';

describe('avancement des téléchargements', () => {
  beforeEach(() => useProgress.setState({ byUrl: {} }));

  it('calcule la vitesse entre deux mesures', () => {
    const { update } = useProgress.getState();
    update('u', 1000, 10_000, 0);
    expect(useProgress.getState().byUrl.u.speed).toBeNull();
    update('u', 3000, 10_000, 500);
    expect(useProgress.getState().byUrl.u).toMatchObject({ received: 3000, total: 10_000, speed: 4000 });
  });

  it('oublie un téléchargement terminé', () => {
    useProgress.getState().update('u', 1, null, 0);
    useProgress.getState().remove('u');
    expect(useProgress.getState().byUrl).toEqual({});
  });
});
