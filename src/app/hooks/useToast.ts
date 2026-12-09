import { useEffect, useState } from 'react';
import { useUi } from '../store/ui';

/** Notification en cours (null une fois passée ou fermée) et de quoi la fermer. */
export function useToast() {
  const toast = useUi((s) => s.toast);
  const [hidden, setHidden] = useState<number | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setHidden(toast.key), toast.action ? 12000 : 2200);
    return () => clearTimeout(timer);
  }, [toast]);
  const shown = toast && hidden !== toast.key ? toast : null;
  return { toast: shown, close: () => toast && setHidden(toast.key) };
}
