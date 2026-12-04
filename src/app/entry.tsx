import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/schibsted-grotesk';
import './styles.css';
import { watchTheme } from './lib/theme';
import { IconContext } from '@phosphor-icons/react';
import { App } from './App';
import { useUi } from './store/ui';
import { useTabs } from './store/tabs';

export function mount(root: HTMLElement) {
  // Aperçu dans un navigateur : accès aux états pour les vérifications visuelles.
  if (import.meta.env.DEV) Object.assign(window, { __explore: { useUi, useTabs } });
  watchTheme();
  // Le menu contextuel natif de l'interface n'a pas de sens (les pages web gardent le leur).
  window.addEventListener('contextmenu', (e) => {
    const target = e.target as HTMLElement;
    if (!target.closest('input, textarea, [contenteditable]')) e.preventDefault();
  });
  createRoot(root).render(
    <StrictMode>
      {/* Épaisseur « bold » : à 14-16 px, le trait « regular » de Phosphor paraît trop fin. */}
      <IconContext.Provider value={{ weight: 'bold' }}>
        <App />
      </IconContext.Provider>
    </StrictMode>,
  );
}
