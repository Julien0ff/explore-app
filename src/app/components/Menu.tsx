import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useUi } from '../store/ui';

export type MenuEntry =
  | { label: string; icon?: ReactNode; hint?: string; danger?: boolean; disabled?: boolean; onSelect: () => void }
  | 'separator';

/** Menu contextuel positionné à l'écran ; masque les pages web s'il les recouvre. */
export function Menu({ x, y, items, onClose }: { x: number; y: number; items: MenuEntry[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  const cover = useUi((s) => s.cover);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ x: Math.min(x, innerWidth - r.width - 6), y: Math.min(y, innerHeight - r.height - 6) });
    const viewport = document.querySelector('[data-viewport]')?.getBoundingClientRect();
    const overlaps = viewport && !(r.right < viewport.left || x > viewport.right || r.bottom < viewport.top || y > viewport.bottom);
    if (overlaps) cover('menu', true);
    return () => cover('menu', false);
  }, [x, y, cover]);

  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e.type === 'mousedown' && ref.current?.contains(e.target as Node)) return;
      onClose();
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', close);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);

  return (
    <div ref={ref} role="menu" className="float pop fixed z-50 min-w-52 p-1" style={{ left: pos.x, top: pos.y }}>
      {items.map((item, i) =>
        item === 'separator' ? (
          <div key={i} className="my-1 h-px bg-line" />
        ) : (
          <button
            key={i}
            role="menuitem"
            disabled={item.disabled}
            className={`menu-item disabled:opacity-40 ${item.danger ? 'text-danger' : ''}`}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
          >
            <span className="flex w-4 justify-center text-muted">{item.icon}</span>
            <span className="flex-1 truncate">{item.label}</span>
            {item.hint && <span className="text-faint">{item.hint}</span>}
          </button>
        ),
      )}
    </div>
  );
}
