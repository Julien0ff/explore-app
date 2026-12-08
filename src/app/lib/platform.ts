import { isMobileTauri } from '../mobile/bridge';

/**
 * Explore mobile (Android, iPhone). En développement, `?mobile` dans l'adresse affiche l'interface
 * mobile dans un navigateur ordinaire, pour la vérifier sans téléphone.
 */
export const isMobile = isMobileTauri || (import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).has('mobile'));

/** iPhone ou iPad (l'iPad se présente comme un Mac tactile). Mises à jour par AltStore, pas par Explore. */
export const isIOS =
  isMobile && typeof navigator !== 'undefined' && (/iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
