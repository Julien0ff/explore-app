import { native } from '../native';
import { uid } from './url';

export type PasswordEntry = { id: string; site: string; username: string; password: string; note?: string; updatedAt: number };

function bareHost(site: string): string | null {
  try {
    const host = new URL(/^[a-z]+:\/\//i.test(site) ? site : `https://${site}`).hostname.toLowerCase();
    return host.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** Même règle que l'application (tabs.rs) : même site ou sous-domaine. */
export function siteMatches(site: string, host: string): boolean {
  const a = bareHost(site);
  const b = bareHost(host);
  return !!a && !!b && (b === a || b.endsWith(`.${a}`));
}

/** Entrées valables pour un site, la plus récente d'abord. */
export async function entriesFor(host: string): Promise<PasswordEntry[]> {
  const all = await native.vault.load<PasswordEntry>();
  return all.filter((e) => siteMatches(e.site, host)).sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Ajoute l'identifiant, ou met à jour le mot de passe d'un identifiant déjà connu. */
export async function rememberPassword(site: string, username: string, password: string): Promise<void> {
  const all = await native.vault.load<PasswordEntry>();
  const same = all.find((e) => siteMatches(e.site, site) && e.username === username);
  const next = same
    ? all.map((e) => (e === same ? { ...e, password, updatedAt: Date.now() } : e))
    : [...all, { id: uid(), site, username, password, updatedAt: Date.now() }];
  await native.vault.save(next);
}

/** Ce que la page vient d'envoyer est-il nouveau (rien, ou un mot de passe différent) ? */
export async function offerKind(site: string, username: string, password: string): Promise<'new' | 'update' | null> {
  const known = (await entriesFor(site)).find((e) => e.username === username);
  if (!known) return 'new';
  return known.password === password ? null : 'update';
}
