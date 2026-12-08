import { isMobileTauri } from '../mobile/bridge';

/**
 * Explore mobile (Android, iPhone). En développement, `?mobile` dans l'adresse affiche l'interface
 * mobile dans un navigateur ordinaire, pour la vérifier sans téléphone.
 */
export const isMobile = isMobileTauri || (import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).has('mobile'));
