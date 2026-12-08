import { useTabs } from '../store/tabs';
import { nativeTabsMobile } from './bridge';

/** Onglets ouverts par un autre (fenêtre d'un site, page du menu) : on revient à l'ouvreur en les fermant. */
export const openers = new Map<string, string>();

/** Le site a appelé window.close() : on ferme sa fenêtre et on revient à l'onglet qui l'avait ouverte. */
export function closeWindow(id: string) {
  const store = useTabs.getState();
  if (!store.tabs.some((t) => t.id === id)) {
    // Fenêtre inconnue de l'interface (évènement `opened` manqué) : sa page native ne doit pas rester en vie.
    void nativeTabsMobile.close(id);
    return;
  }
  const opener = openers.get(id);
  if (opener && store.tabs.some((t) => t.id === opener)) store.activate(opener);
  store.close(id);
}
