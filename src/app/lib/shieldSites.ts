/** Sites où le bouclier est coupé (ils cassent avec le bloqueur) : rangés par hôte, sans « www. ». */

export function siteKey(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.hostname.toLowerCase().replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

/** Le bouclier est-il coupé pour cette page (le site ou l'un de ses sous-domaines) ? */
export function shieldOffFor(list: string[], url: string): boolean {
  const key = siteKey(url);
  return !!key && list.some((site) => key === site || key.endsWith(`.${site}`));
}

/** Ajoute ou retire le site de la page à la liste. */
export function toggleSite(list: string[], url: string): string[] {
  const key = siteKey(url);
  if (!key) return list;
  // Coupé par un domaine parent (lemonde.fr pour abonnes.lemonde.fr) : on le rallume aussi.
  const matches = (site: string) => key === site || key.endsWith(`.${site}`);
  return list.some(matches) ? list.filter((x) => !matches(x)) : [...list, key];
}
