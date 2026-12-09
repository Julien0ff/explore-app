import { describe, expect, it } from 'vitest';
import { notesToShow, WHATS_NEW } from './whatsNew';

describe('whatsNew', () => {
  it('shows the notes once after an update', () => {
    expect(notesToShow('2.3.2', '2.3.1')?.version).toBe('2.3.2');
  });
  it('stays quiet on first install, same version or without notes', () => {
    expect(notesToShow('2.3.2', null)).toBeNull();
    expect(notesToShow('2.3.2', '2.3.2')).toBeNull();
    expect(notesToShow('9.9.9', '2.3.1')).toBeNull();
  });
  it('has French and English for every version', () => {
    for (const notes of Object.values(WHATS_NEW)) {
      expect(notes.fr.length).toBeGreaterThan(0);
      expect(notes.en.length).toBe(notes.fr.length);
    }
  });
});
