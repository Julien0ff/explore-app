import { useEffect } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, cloudConfigured, completeAuth } from '../lib/cloud';
import { useLibrary } from '../store/library';
import { useUi } from '../store/ui';

type Translate = (fr: string, en: string) => string;

/** Compte Explore (Firebase) : suit la connexion et récupère favoris et historique du compte. */
export function useAccountSync() {
  useEffect(() => {
    if (!cloudConfigured) return;
    return onAuthStateChanged(auth, (user) => {
      const before = useLibrary.getState().account?.id;
      useLibrary.getState().setAccount(user);
      if (user && user.uid !== before) void useLibrary.getState().pull().catch(() => {});
    });
  }, []);
}

/** Termine une connexion revenue par explore://auth?… (PC : lien profond ; Android : intent). */
export async function finishSignIn(href: string, t: Translate) {
  try {
    if (await completeAuth(href)) {
      useUi.getState().openDialog(null);
      useUi.getState().notify(t('Connecté', 'Signed in'));
    }
  } catch (e) {
    useUi.getState().notify(e instanceof Error ? e.message : String(e));
  }
}
