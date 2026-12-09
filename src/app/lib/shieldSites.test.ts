import { describe, expect, it } from 'vitest';
import { shieldOffFor, siteKey, toggleSite } from './shieldSites';

describe('shieldSites', () => {
  it('keys a page by its host, without www', () => {
    expect(siteKey('https://www.lemonde.fr/article?x=1')).toBe('lemonde.fr');
    expect(siteKey('http://Sakura.TheFoxy.me/')).toBe('sakura.thefoxy.me');
    expect(siteKey('explore://newtab')).toBeNull();
    expect(siteKey('pas une adresse')).toBeNull();
  });
  it('turns the shield off for the site and its subdomains only', () => {
    const off = ['lemonde.fr'];
    expect(shieldOffFor(off, 'https://www.lemonde.fr/')).toBe(true);
    expect(shieldOffFor(off, 'https://abonnes.lemonde.fr/')).toBe(true);
    expect(shieldOffFor(off, 'https://faux-lemonde.fr/')).toBe(false);
    expect(shieldOffFor(off, 'https://lemonde.fr.evil.com/')).toBe(false);
  });
  it('toggles a site in the list', () => {
    expect(toggleSite([], 'https://www.a.com/x')).toEqual(['a.com']);
    expect(toggleSite(['a.com', 'b.com'], 'https://a.com/')).toEqual(['b.com']);
    expect(toggleSite(['a.com'], 'explore://settings')).toEqual(['a.com']);
    expect(toggleSite(['a.com'], 'https://shop.a.com/')).toEqual([]);
  });
});
