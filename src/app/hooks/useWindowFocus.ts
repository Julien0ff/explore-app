import { useEffect, useState } from 'react';
import { isTauri } from '../native';

/**
 * La fenêtre d'Explore est-elle au premier plan ? (Les boutons macOS grisent sinon.) On écoute la
 * fenêtre elle-même : un clic dans un site retire le focus à l'interface, pas à la fenêtre.
 */
export function useWindowFocus() {
  const [focused, setFocused] = useState(true);
  useEffect(() => {
    if (!isTauri) return;
    let off: (() => void) | undefined;
    let alive = true;
    void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
      const win = getCurrentWindow();
      const unlisten = await win.onFocusChanged(({ payload }) => setFocused(payload));
      if (alive) off = unlisten;
      else unlisten();
    });
    return () => {
      alive = false;
      off?.();
    };
  }, []);
  return focused;
}
