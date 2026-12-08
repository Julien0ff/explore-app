import { useEffect } from 'react';
import { native, on, isTauri } from '../native';
import { useLibrary } from '../store/library';
import { useSettings, useT } from '../store/settings';
import { useTabs } from '../store/tabs';
import { entriesFor, offerKind, rememberPassword } from '../lib/passwords';
import { useUpdate } from '../store/update';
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
        library().trackDownload({ ...d, size: d.size ?? undefined });
        if (d.state === 'progressing') useUi.getState().setPanel('downloads');
        if (d.state === 'completed') useUi.getState().notify(t(`Téléchargé : ${d.filename}`, `Downloaded: ${d.filename}`));
      }),
      on('deep-link', openLink),
      on('password:fill', ({ id, site }) => {
        if (!useSettings.getState().savePasswords) return;
        void entriesFor(site).then(([entry]) => entry && native.tabs.fill(id, entry.site, entry.username, entry.password));
      }),
      on('password:offer', ({ id, site, username, password }) => void offerPassword(id, site, username ?? '', password)),
    ];
    void native.pendingLinks().then((urls) => urls.forEach(openLink));

    async function offerPassword(id: string, site: string, username: string, password: string | null) {
      if (!password || !useSettings.getState().savePasswords || known(id)?.isPrivate) return;
      const kind = await offerKind(site, username, password);
      if (!kind) return;
      const who = username ? ` (${username})` : '';
      useUi.getState().ask({
        title: kind === 'new' ? t(`Enregistrer le mot de passe pour ${site} ?`, `Save password for ${site}?`) : t(`Mettre à jour le mot de passe pour ${site} ?`, `Update password for ${site}?`),
        body: t(`Il sera chiffré sur cet ordinateur${who} et rempli à votre prochaine connexion.`, `It will be encrypted on this computer${who} and filled next time you sign in.`),
        confirm: kind === 'new' ? t('Enregistrer', 'Save') : t('Mettre à jour', 'Update'),
        onConfirm: () =>
          void rememberPassword(site, username, password).then(
            () => useUi.getState().notify(t('Mot de passe enregistré', 'Password saved')),
            (e) => useUi.getState().notify(String(e)),
          ),
      });
    }

    function openLink(url: string) {
      if (url.startsWith('explore://auth')) void handleAuth(url);
      else if (/^(https?|file):/.test(url)) tabs().open(url);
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
      // Hors ligne ou mise à jour non configurée : la phase passe à « error », sans bruit.
      const update = await useUpdate.getState().check();
      if (update)
        useUi.getState().notify(t(`Explore ${update.version} est disponible`, `Explore ${update.version} is available`), {
          label: t('Installer et redémarrer', 'Install and restart'),
          run: () => void useUpdate.getState().install(true),
        });
    }, 8000);
    return () => clearTimeout(timer);
  }, [t]);
}
