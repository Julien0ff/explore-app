import { useEffect } from 'react';
import { win } from '../native';

/** Ce qui garde son propre comportement au clic, même dans une zone de déplacement. */
const INTERACTIVE =
  'button, a, input, select, textarea, [contenteditable], [role="button"], [role="tab"], [role="option"], [role="separator"], [draggable="true"], [data-no-drag]';

/**
 * Déplacement de la fenêtre (sans barre de titre système) depuis toute zone marquée `data-drag`,
 * enfants compris, sauf les éléments interactifs. Double-clic : agrandir ou restaurer.
 * Tauri ne regarde que l'élément cliqué lui-même ; ici un clic sur le vide d'une barre suffit.
 */
export function useWindowDrag() {
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const target = e.target as Element | null;
      if (!target?.closest('[data-drag]') || target.closest(INTERACTIVE)) return;
      e.preventDefault();
      if (e.detail === 2) void win.toggleMaximize();
      else void win.startDragging();
    };
    window.addEventListener('mousedown', down);
    return () => window.removeEventListener('mousedown', down);
  }, []);
}
