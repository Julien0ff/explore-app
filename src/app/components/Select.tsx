import { useEffect, useId, useRef, useState } from 'react';
import { CaretDown, Check } from '@phosphor-icons/react';

/**
 * Liste déroulante aux couleurs d'Explore (le <select> natif garde le style du système).
 * Clavier : flèches, Entrée, Échap, Début/Fin, et une lettre pour sauter à l'option qui commence par elle.
 */
export function Select<T extends string>({
  value,
  onChange,
  options,
  label,
  className = 'w-48',
}: {
  value: T;
  onChange: (v: T) => void;
  options: [T, string][];
  label: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [above, setAbove] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const current = options.find(([v]) => v === value);

  const show = () => {
    const i = Math.max(0, options.findIndex(([v]) => v === value));
    setActive(i);
    // S'ouvre vers le haut quand la place manque en bas.
    const r = root.current?.getBoundingClientRect();
    setAbove(!!r && innerHeight - r.bottom < Math.min(280, options.length * 32 + 12) && r.top > innerHeight - r.bottom);
    setOpen(true);
  };
  const pick = (i: number) => {
    const option = options[i];
    if (option) onChange(option[0]);
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('blur', () => setOpen(false), { once: true });
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    const last = options.length - 1;
    const moves: Record<string, () => number> = {
      ArrowDown: () => Math.min(last, active + 1),
      ArrowUp: () => Math.max(0, active - 1),
      Home: () => 0,
      End: () => last,
    };
    if (moves[e.key]) {
      e.preventDefault();
      setActive(moves[e.key]());
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      pick(active);
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') e.preventDefault();
      setOpen(false);
    } else if (e.key.length === 1) {
      const letter = e.key.toLowerCase();
      const from = (active + 1) % options.length;
      const order = [...options.slice(from), ...options.slice(0, from)];
      const hit = order.findIndex(([, l]) => l.toLowerCase().startsWith(letter));
      if (hit >= 0) setActive((from + hit) % options.length);
    }
  };

  return (
    <div ref={root} className={`relative ${className}`}>
      <button
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKey}
        className={`field flex items-center justify-between gap-2 text-left transition-colors ${open ? 'border-accent' : 'hover:border-line-strong'}`}
      >
        <span className="truncate">{current?.[1] ?? ''}</span>
        <CaretDown size={14} className={`shrink-0 text-muted transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ul
          ref={list}
          id={id}
          role="listbox"
          aria-label={label}
          className={`float pop absolute right-0 left-0 z-50 max-h-[280px] overflow-y-auto p-1 ${above ? 'bottom-[calc(100%+4px)] origin-bottom' : 'top-[calc(100%+4px)] origin-top'}`}
        >
          {options.map(([v, l], i) => (
            <li
              key={v}
              id={`${id}-${i}`}
              role="option"
              aria-selected={v === value}
              onMouseMove={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
              className={`flex h-8 cursor-default items-center gap-2 rounded-ctl px-2.5 ${i === active ? 'bg-hover' : ''} ${v === value ? 'text-fg' : 'text-muted'}`}
            >
              <span className="flex-1 truncate">{l}</span>
              {v === value && <Check size={14} className="shrink-0 text-accent" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
