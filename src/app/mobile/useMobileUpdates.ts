import { useEffect } from 'react';
import { native } from '../native';
import { useSettings, useT } from '../store/settings';
import { useUi } from '../store/ui';
import { isIOS } from '../lib/platform';
import { tabsMobile } from './bridge';

/**
 * Mises à jour d'Explore sur Android : nouvelle release cherchée au lancement puis toutes les 6 heures.
 * En automatique, l'APK se télécharge seul et l'installeur d'Android s'ouvre (l'installation se confirme
 * toujours d'un geste) ; sinon, une notification propose de l'installer. Sur iPhone : AltStore s'en charge.
 */
export function useMobileUpdates() {
  const t = useT();
  useEffect(() => {
    if (isIOS || import.meta.env.DEV) return;
    let offered = '';
    const run = async () => {
      const release = await native.latestRelease('_android.apk');
      if (!release || offered === release.version) return;
      offered = release.version;
      if (useSettings.getState().autoUpdate) {
        void tabsMobile.installUpdate(release.url);
        return;
      }
      useUi.getState().notify(t(`Explore ${release.version} est disponible`, `Explore ${release.version} is available`), {
        label: t('Installer', 'Install'),
        run: () => void tabsMobile.installUpdate(release.url),
      });
    };
    const first = setTimeout(run, 8000);
    const every = setInterval(run, 6 * 60 * 60 * 1000);
    const off = tabsMobile.on('update', ({ state }) => {
      const notify = useUi.getState().notify;
      if (state === 'downloading') notify(t('Téléchargement de la mise à jour…', 'Downloading the update…'));
      if (state === 'permission') notify(t('Autorisez Explore à installer des applis : l’installation suivra.', 'Allow Explore to install apps: the installation will follow.'));
      if (state === 'failed') {
        offered = '';
        notify(t('La mise à jour n’a pas pu être téléchargée.', 'The update could not be downloaded.'));
      }
    });
    return () => {
      clearTimeout(first);
      clearInterval(every);
      void off.then((unlisten) => unlisten());
    };
  }, [t]);
}
