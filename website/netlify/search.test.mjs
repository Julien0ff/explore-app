import { describe, expect, it } from 'vitest';
import { clean, toResults } from './functions/search.mjs';

describe('recherche (fonction Netlify)', () => {
  it('garde titre, adresse et résumé, sans balises ni entités', () => {
    const data = { web: { results: [
      { title: 'Cr&#234;pes <strong>faciles</strong>', url: 'https://a.fr/', description: 'P&acirc;te &amp; <strong>lait</strong>' },
      { title: 'Pas web', url: 'javascript:alert(1)', description: '' },
    ] } };
    expect(toResults(data)).toEqual([{ title: 'Crêpes faciles', url: 'https://a.fr/', snippet: 'P&acirc;te & lait' }]);
  });
  it('accepte une réponse sans résultats', () => {
    expect(toResults({})).toEqual([]);
    expect(clean()).toBe('');
  });
});
