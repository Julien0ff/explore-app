import { describe, expect, it } from 'vitest';
import { siteMatches } from './passwords';

describe('siteMatches', () => {
  it('accepte le même site et ses sous-domaines', () => {
    expect(siteMatches('github.com', 'github.com')).toBe(true);
    expect(siteMatches('https://www.github.com/login', 'github.com')).toBe(true);
    expect(siteMatches('github.com', 'gist.github.com')).toBe(true);
  });
  it('refuse les sites qui ne font que ressembler', () => {
    expect(siteMatches('github.com', 'evilgithub.com')).toBe(false);
    expect(siteMatches('github.com', 'github.com.evil.io')).toBe(false);
    expect(siteMatches('', 'github.com')).toBe(false);
  });
});
