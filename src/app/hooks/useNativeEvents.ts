import { useEffect } from 'react';
import { native, on, isTauri } from '../native';
import { useLibrary } from '../store/library';
import { useSettings, useT } from '../store/settings';
import { useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { runShortcut } from '../lib/actions';
import { comboFromEvent } from '../lib/keys';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, cloudConfigured, completeAuth } from '../lib/cloud';
import { isInternal } from '../lib/url';

/** Relie les évènements du backend Rust, le clavier et le compte aux stores. */
export function useNativeEvents() {
  const t = useT();

  useEffect(() => {
    const tabs = () => useTabs.getState();
    const library = () => useLibrary.getState();
    const known = (id: string) => tabs().tabs.find((x) => x.id === id);

    const offs = [
      on('tab:loading', ({ id, url }) => known(id) && tabs().patch(id, { loading: true, url })),
      on('tab:loaded', ({ id, url }) => {
        const tab = known(id);
        if (!tab) return;
        tabs().patch(id, { loading: false, url });
        if (!tab.isPrivate) library().visit(url, tab.title);
      }),
      on('tab:title', ({ id, title, url }) => {
        const tab = known(id);
        if (!tab) return;
        const nextUrl = url && !isInternal(url) ? url : tab.url;
        tabs().patch(id, { title, url: nextUrl });
        if (!tab.isPrivate) {
          if (nextUrl !== tab.url) library().visit(nextUrl, title);
          else library().retitle(nextUrl, title);
        }
      }),
      on('tab:internal', ({ id, url }) => known(id) && tabs().load(id, url)),
      on('tab:open', ({ url, opener }) => {
        const parent = known(opener);
        tabs().open(url, { after: opener, isPrivate: parent?.isPrivate });
      }),
      on('tab:shortcut', (combo) => runShortcut(combo, t)),
      on('download', (d) => {
        library().trackDownload(d);
        if (d.state === 'progressing') useUi.getState().setPanel('downloads');
        if (d.state === 'completed') useUi.getState().notify(t(`Téléchargé : ${d.filename}`, `Downloaded: ${d.filename}`));
      }),
      on('deep-link', openLink),
    ];
    void native.pendingLinks().then((urls) => urls.forEach(openLink));

    function openLink(url: string) {
      if (url.startsWith('explore://auth')) void handleAuth(url);
      else if (/^https?:/.test(url)) tabs().open(url);
    }

    async function handleAuth(href: string) {
      try {
        if (await completeAuth(href)) {
          useUi.getState().openDialog(null);
          useUi.getState().notify(t('Connecté', 'Signed in'));
        }
      } catch (e) {
        useUi.getState().notify(e instanceof Error ? e.message : String(e));
      }
    }

    // Clavier : raccourcis quand le focus est dans l'interface.
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const combo = comboFromEvent(e);
      if (combo && runShortcut(combo, t)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey, true);

    // Les sites à une seule page changent d'URL sans recharger : on relit celle de l'onglet actif.
    const poll = setInterval(async () => {
      const tab = tabs().tabs.find((x) => x.id === tabs().activeId);
      if (!tab?.native || isInternal(tab.url) || document.hidden) return;
      const url = await native.tabs.url(tab.id);
      if (url && url !== tab.url && !isInternal(url) && !url.startsWith('about:')) tabs().patch(tab.id, { url });
    }, 1500);

    return () => {
      offs.forEach((off) => off());
      window.removeEventListener('keydown', onKey, true);
      clearInterval(poll);
    };
  }, [t]);

  // Compte Explore (Firebase).
  useEffect(() => {
    if (!cloudConfigured) return;
    return onAuthStateChanged(auth, (user) => {
      const before = useLibrary.getState().account?.id;
      useLibrary.getState().setAccount(user);
      if (user && user.uid !== before) void useLibrary.getState().pull().catch(() => {});
    });
  }, []);

  // Présence Discord et VPN mémorisé.
  const presence = useSettings((s) => s.discordPresence);
  useEffect(() => void native.presence(presence), [presence]);
  useEffect(() => {
    const off = () => {
      localStorage.removeItem('explore:vpn');
      const fr = useSettings.getState().language === 'fr';
      useUi.getState().notify(fr ? 'Le serveur VPN ne répond plus : VPN désactivé, connexion directe.' : 'The VPN server stopped responding: VPN turned off, direct connection.');
    };
    // Serveur tombé : on en cherche un autre dans le même pays avant d'abandonner.
    const reconnect = () => {
      const country = localStorage.getItem('explore:vpn');
      if (country) native.vpn.set(country).catch(off);
    };
    reconnect();
    return on('vpn:down', reconnect);
  }, []);

  // Mises à jour : vérification silencieuse au démarrage (versions publiées uniquement).
  useEffect(() => {
    if (!isTauri || import.meta.env.DEV) return;
    const timer = setTimeout(async () => {
      try {
        const { check } = await import('@tauri-apps/plugin-updater');
        const update = await check();
        if (update) useUi.getState().notify(t(`Explore ${update.version} est disponible — Réglages › À propos`, `Explore ${update.version} is available — Settings › About`));
      } catch {
        /* pas de réseau ou mise à jour non configurée */
      }
    }, 8000);
    return () => clearTimeout(timer);
  }, [t]);
}
