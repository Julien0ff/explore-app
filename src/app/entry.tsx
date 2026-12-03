import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/schibsted-grotesk';
import './styles.css';
import { watchTheme } from './lib/theme';
import { App } from './App';

export function mount(root: HTMLElement) {
  watchTheme();
  // Le menu contextuel natif de l'interface n'a pas de sens (les pages web gardent le leur).
  window.addEventListener('contextmenu', (e) => {
    const target = e.target as HTMLElement;
    if (!target.closest('input, textarea, [contenteditable]')) e.preventDefault();
  });
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
