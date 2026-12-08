import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/schibsted-grotesk';
import '../styles.css';
import './mobile.css';
import { IconContext } from '@phosphor-icons/react';
import { watchTheme } from '../lib/theme';
import { MobileApp } from './MobileApp';

export function mount(root: HTMLElement) {
  document.documentElement.classList.add('mobile');
  watchTheme();
  createRoot(root).render(
    <StrictMode>
      <IconContext.Provider value={{ weight: 'bold' }}>
        <MobileApp />
      </IconContext.Provider>
    </StrictMode>,
  );
}
