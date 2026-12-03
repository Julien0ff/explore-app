import type { Bookmark } from '../store/library';

/** Lit un export de favoris au format Netscape (Chrome, Firefox, Edge, Safari). */
export function parseBookmarksHtml(html: string): Omit<Bookmark, 'createdAt'>[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: Omit<Bookmark, 'createdAt'>[] = [];

  const walk = (dl: Element, parentId: string | null) => {
    for (const dt of Array.from(dl.children)) {
      if (dt.tagName !== 'DT') continue;
      const link = dt.querySelector(':scope > a');
      const heading = dt.querySelector(':scope > h3');
      if (link) {
        const url = link.getAttribute('href') ?? '';
        if (/^https?:/i.test(url)) out.push({ id: crypto.randomUUID(), title: link.textContent?.trim() || url, url, parentId, folder: false });
      } else if (heading) {
        const id = crypto.randomUUID();
        out.push({ id, title: heading.textContent?.trim() || 'Dossier', url: '', parentId, folder: true });
        const inner = dt.querySelector(':scope > dl') ?? dt.nextElementSibling;
        if (inner?.tagName === 'DL') walk(inner, id);
      }
    }
  };

  const root = doc.querySelector('dl');
  if (root) walk(root, null);
  return out;
}
