import { create } from 'zustand';
import { native, on, type ShieldInfo } from '../native';

type ShieldStore = ShieldInfo & { refresh: () => Promise<void>; setEnabled: (on: boolean) => Promise<void> };

/** État du bouclier (source de vérité côté Rust). */
export const useShield = create<ShieldStore>()((set, get) => ({
  enabled: true,
  blocked: 0,
  list_size: 0,
  user_domains: [],
  refresh: async () => set(await native.shield.info()),
  setEnabled: async (enabled) => {
    set({ enabled });
    await native.shield.setEnabled(enabled);
    await get().refresh();
  },
}));

void useShield.getState().refresh();
on('shield:stats', (blocked) => useShield.setState({ blocked }));
