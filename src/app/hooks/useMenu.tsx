import { useState } from 'react';
import { Menu, type MenuEntry } from '../components/Menu';

export function useMenu() {
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuEntry[] } | null>(null);
  const node = menu ? <Menu {...menu} onClose={() => setMenu(null)} /> : null;
  return { open: (x: number, y: number, items: MenuEntry[]) => setMenu({ x, y, items }), node };
}
