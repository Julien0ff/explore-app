// @ts-nocheck — ancienne interface (mobile), voir src/legacy/entry.tsx
// Ancienne interface, utilisée uniquement par l'app mobile Capacitor
// en attendant son portage (voir README, « Mobile »). Ne pas faire évoluer.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import './mobile.css';
import App from './LegacyApp';

export function mount(root: HTMLElement) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
