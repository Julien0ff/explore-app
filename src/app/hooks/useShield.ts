import { create } from 'zustand';
import { native, on, type ShieldInfo } from '../native';

type ShieldStore = ShieldInfo & { refresh: () => Promise<void>; setEnabled: (on: boolean) => Promise<void> };

/** État du bouclier (source de vérité côté Rust). */
export const useShield = create<ShieldStore>()((set, get) => ({
  enabled: true,
  blocked: 0,
  list_size: 0,
  user_domains: [],
  // Le compteur ne fait que monter ; sur mobile il vient du plugin (évènement blocked), pas de Rust.
  refresh: async () => {
    const info = await native.shield.info();
    set({ ...info, blocked: Math.max(info.blocked, get().blocked) });
  },
  setEnabled: async (enabled) => {
    set({ enabled });
    await native.shield.setEnabled(enabled);
    await get().refresh();
  },
}));

void useShield.getState().refresh();
on('shield:stats', (blocked) => useShield.setState({ blocked }));
