import { describe, expect, it } from 'vitest';
import { ago, detectPlatform, readDevice, resumeCandidate, sharedTabs, SHARED_TABS_LIMIT } from './devices';

describe('appareils', () => {
  it('reconnaît le système', () => {
    expect(detectPlatform('Mozilla/5.0 (Linux; Android 14)')).toBe('android');
    expect(detectPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)')).toBe('ios');
    expect(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 5)).toBe('ios');
    expect(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X)')).toBe('mac');
    expect(detectPlatform('Mozilla/5.0 (Windows NT 10.0)')).toBe('windows');
    expect(detectPlatform('Mozilla/5.0 (X11; Linux x86_64)')).toBe('linux');
  });

  it('ne partage ni les onglets privés ni les pages d’Explore', () => {
    const tabs = [
      { url: 'https://a.fr', title: 'A', isPrivate: false },
      { url: 'explore://newtab', title: '', isPrivate: false },
      { url: 'https://secret.fr', title: 'S', isPrivate: true },
      { url: 'https://b.fr', title: 'B', isPrivate: false },
    ];
    expect(sharedTabs(tabs, '4', ['1', '2', '3', '4'])).toEqual({ tabs: [{ url: 'https://a.fr', title: 'A' }, { url: 'https://b.fr', title: 'B' }], active: 1 });
    expect(sharedTabs(tabs, '2', ['1', '2', '3', '4']).active).toBe(-1);
  });

  it('limite le nombre d’onglets partagés', () => {
    const many = Array.from({ length: 150 }, (_, i) => ({ url: `https://x.fr/${i}`, title: '', isPrivate: false }));
    expect(sharedTabs(many, null, []).tabs).toHaveLength(SHARED_TABS_LIMIT);
  });

  it('lit un document sans faire confiance à sa forme', () => {
    const d = readDevice('x', { name: '  ', platform: 'amiga', tabs: [{ url: 'javascript:alert(1)' }, { url: 'https://ok.fr', title: 3 }, null], active: 9, updatedAt: 5 }, Number);
    expect(d).toEqual({ id: 'x', name: 'PC Linux', platform: 'linux', tabs: [{ url: 'https://ok.fr', title: '' }], active: -1, updatedAt: 5 });
  });

  it('propose de reprendre la page de l’appareil le plus récent', () => {
    const now = 100 * 3600_000;
    const dev = (id: string, h: number, active = 0) => ({ id, name: id, platform: 'mac' as const, tabs: [{ url: `https://${id}.fr`, title: id }], active, updatedAt: now - h * 3600_000 });
    expect(resumeCandidate([dev('old', 5), dev('new', 1)], now)?.device.id).toBe('new');
    expect(resumeCandidate([dev('stale', 30)], now)).toBeNull();
    expect(resumeCandidate([dev('home', 1, -1)], now)).toBeNull();
  });

  it('dit depuis quand', () => {
    expect(ago(0, 30_000, true)).toBe('à l’instant');
    expect(ago(0, 5 * 60_000, true)).toBe('il y a 5 min');
    expect(ago(0, 3 * 3600_000, false)).toBe('3 h ago');
    expect(ago(0, 49 * 3600_000, true)).toBe('il y a 2 j');
  });
});
