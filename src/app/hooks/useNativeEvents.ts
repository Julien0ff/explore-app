import { useEffect } from 'react';
import { native, on, isTauri } from '../native';
import { useLibrary } from '../store/library';
import { useProgress } from '../store/progress';
import { useSettings, useT } from '../store/settings';
import { useTabs } from '../store/tabs';
import { entriesFor, offerKind, rememberPassword } from '../lib/passwords';
import { useUpdate } from '../store/update';
import { useUi } from '../store/ui';
import { runShortcut } from '../lib/actions';
import { comboFromEvent } from '../lib/keys';
import { finishSignIn, useAccountSync } from './useAccount';
import { isInternal } from '../lib/url';
import { isMobile } from '../lib/platform';
import { RUNNING_KEY, tabsToOffer } from '../lib/session';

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
        if (d.state !== 'progressing') useProgress.getState().remove(d.url);
        if (d.state === 'progressing') useUi.getState().setPanel('downloads');
        if (d.state === 'completed') useUi.getState().notify(t(`Téléchargé : ${d.filename}`, `Downloaded: ${d.filename}`));
      }),
      on('download:progress', ({ url, received, total }) => useProgress.getState().update(url, received, total)),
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
      if (url.startsWith('explore://auth')) void finishSignIn(url, t);
      else if (/^(https?|file):/.test(url)) tabs().open(url);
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

  useAccountSync();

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

  // Mises à jour : vérification silencieuse au démarrage puis toutes les 6 heures (versions publiées
  // uniquement). En automatique, téléchargement en arrière-plan, sans rien demander.
  useEffect(() => {
    if (!isTauri || isMobile || import.meta.env.DEV) return;
    const run = async () => {
      const updates = useUpdate.getState();
      if (updates.phase === 'downloading' || updates.phase === 'downloaded' || updates.phase === 'ready') return;
      // Hors ligne ou mise à jour non configurée : la phase passe à « error », sans bruit.
      const update = await updates.check();
      if (!update) return;
      if (useSettings.getState().autoUpdate) {
        await useUpdate.getState().prepare();
        const phase = useUpdate.getState().phase;
        if (phase === 'downloaded' || phase === 'ready')
          useUi.getState().notify(
            phase === 'downloaded'
              ? t(`Explore ${update.version} s’installera à la fermeture`, `Explore ${update.version} will install when you close it`)
              : t(`Explore ${update.version} est installé : il s’appliquera au prochain lancement`, `Explore ${update.version} is installed: it applies at next launch`),
            { label: t('Redémarrer maintenant', 'Restart now'), run: () => void (phase === 'downloaded' ? useUpdate.getState().installPending() : useUpdate.getState().restart()) }
          );
        return;
      }
      useUi.getState().notify(t(`Explore ${update.version} est disponible`, `Explore ${update.version} is available`), {
        label: t('Installer et redémarrer', 'Install and restart'),
        run: () => void useUpdate.getState().install(true),
      });
    };
    const first = setTimeout(run, 8000);
    const every = setInterval(run, 6 * 60 * 60 * 1000);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [t]);

  // Fermeture inattendue au lancement précédent (plantage, coupure) : on propose de rouvrir les onglets,
  // si leur réouverture automatique est coupée (sinon ils sont déjà là).
  useEffect(() => {
    if (!isTauri || isMobile || import.meta.env.DEV) return;
    const urls = tabsToOffer(localStorage.getItem(RUNNING_KEY), useSettings.getState().restoreTabs, localStorage.getItem('explore:tabs'));
    localStorage.setItem(RUNNING_KEY, '1');
    if (urls.length === 0) return;
    const timer = setTimeout(
      () =>
        useUi.getState().notify(
          t('Explore s’est fermé de façon inattendue.', 'Explore closed unexpectedly.'),
          { label: t(`Rouvrir ${urls.length} onglet${urls.length > 1 ? 's' : ''}`, `Reopen ${urls.length} tab${urls.length > 1 ? 's' : ''}`), run: () => urls.forEach((url, i) => useTabs.getState().open(url, { focus: i === 0 })) }
        ),
      1500
    );
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mise à jour téléchargée qui attend la fermeture (Windows) : installée quand on ferme Explore.
  useEffect(() => {
    if (!isTauri || isMobile) return;
    let off: (() => void) | undefined;
    let closing = false;
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => {
      const win = getCurrentWindow();
      void win
        .onCloseRequested(async (event) => {
          // Fermeture normale : pas de « fermeture inattendue » au prochain lancement.
          localStorage.removeItem(RUNNING_KEY);
          if (closing || useUpdate.getState().phase !== 'downloaded') return;
          closing = true;
          event.preventDefault();
          await useUpdate.getState().installPending();
          await win.destroy();
        })
        .then((unlisten) => (off = unlisten));
    });
    return () => off?.();
  }, []);
}
