import { useRef } from 'react';
import { swipeStep } from './session';

/**
 * Glissement horizontal sur l'îlot ou la pastille : change d'onglet. Un glissement n'est pas un appui :
 * `consumed()` dit au gestionnaire de clic qu'il doit s'abstenir.
 */
export function useSwipe(onStep: (step: 1 | -1) => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  return {
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        start.current = { x: e.clientX, y: e.clientY };
        swiped.current = false;
      },
      onPointerUp: (e: React.PointerEvent) => {
        const from = start.current;
        start.current = null;
        if (!from || Math.abs(e.clientY - from.y) > Math.abs(e.clientX - from.x)) return;
        const step = swipeStep(e.clientX - from.x);
        if (step !== 0) {
          swiped.current = true;
          onStep(step);
        }
      },
      onPointerCancel: () => {
        start.current = null;
      },
    },
    consumed: () => {
      const was = swiped.current;
      swiped.current = false;
      return was;
    },
  };
}
