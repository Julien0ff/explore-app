export type WebResult = { title: string; url: string; snippet: string };

/** Lit la page HTML de DuckDuckGo et en extrait les résultats. */
export function parseDuckDuckGo(html: string): WebResult[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: WebResult[] = [];
  doc.querySelectorAll('.result').forEach((node) => {
    if (node.classList.contains('result--ad')) return;
    const a = node.querySelector<HTMLAnchorElement>('.result__a');
    if (!a) return;
    let href = a.getAttribute('href') ?? '';
    const redirect = href.match(/[?&]uddg=([^&]+)/);
    if (redirect) href = decodeURIComponent(redirect[1]);
    if (href.startsWith('//')) href = `https:${href}`;
    if (!/^https?:/.test(href)) return;
    out.push({ title: a.textContent?.trim() ?? href, url: href, snippet: node.querySelector('.result__snippet')?.textContent?.trim() ?? '' });
  });
  return out;
}
