import { describe, expect, it } from 'vitest';
import { tabsToOffer } from './session';

const saved = JSON.stringify({ urls: ['https://a.fr/', 'explore://newtab', 'https://b.fr/x'], titles: [], active: 0 });

describe('tabsToOffer', () => {
  it('offers the web tabs of a session that ended unexpectedly', () => {
    expect(tabsToOffer('1', false, saved)).toEqual(['https://a.fr/', 'https://b.fr/x']);
  });
  it('offers nothing after a clean exit, or when tabs reopen anyway', () => {
    expect(tabsToOffer(null, false, saved)).toEqual([]);
    expect(tabsToOffer('1', true, saved)).toEqual([]);
  });
  it('survives a missing or broken session', () => {
    expect(tabsToOffer('1', false, null)).toEqual([]);
    expect(tabsToOffer('1', false, '{oops')).toEqual([]);
  });
});
