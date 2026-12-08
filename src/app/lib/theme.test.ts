// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

vi.mock('../native', () => ({ win: { setTheme: () => Promise.resolve() } }));

import { applyTheme } from './theme';
import { useSettings } from '../store/settings';

describe('applyTheme', () => {
  it('garde les marges des barres système (mobile) posées sur la racine', () => {
    const root = document.documentElement.style;
    root.setProperty('--sa-top', '40px');
    root.setProperty('--kb', '300px');
    applyTheme(useSettings.getState());
    expect(root.getPropertyValue('--sa-top')).toBe('40px');
    expect(root.getPropertyValue('--kb')).toBe('300px');
  });
});
