// Recherche web d'Explore : l'app interroge cette fonction, qui interroge l'API Brave Search avec la clé du
// projet (variable d'environnement BRAVE_API_KEY, jamais dans l'app). Réponse : [{ title, url, snippet }].
// Les réponses identiques sont gardées une heure par le CDN : moins de requêtes envoyées à Brave.

const LANGS = { fr: { country: 'FR', search_lang: 'fr' }, en: { country: 'US', search_lang: 'en' } };

const json = (status, body, cache = 'no-store') =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'netlify-cdn-cache-control': cache,
    },
  });

/** Texte sans balises ni entités HTML courantes. */
export function clean(text = '') {
  return text
    .replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Résultats web de la réponse de Brave, adresses http(s) seulement. */
export function toResults(data) {
  return (data?.web?.results ?? [])
    .filter((r) => typeof r.url === 'string' && /^https?:\/\//.test(r.url))
    .map((r) => ({ title: clean(r.title) || r.url, url: r.url, snippet: clean(r.description) }));
}

export default async (req) => {
  const params = new URL(req.url).searchParams;
  const q = (params.get('q') ?? '').trim();
  if (!q || q.length > 400) return json(400, { error: 'recherche vide ou trop longue' });
  const key = process.env.BRAVE_API_KEY;
  if (!key) return json(503, { error: 'recherche non configurée' });
  const lang = LANGS[params.get('lang')] ?? LANGS.fr;
  const api = new URL('https://api.search.brave.com/res/v1/web/search');
  for (const [k, v] of Object.entries({ q, count: '20', safesearch: 'moderate', ...lang })) api.searchParams.set(k, v);
  let res;
  try {
    res = await fetch(api, { headers: { accept: 'application/json', 'x-subscription-token': key }, signal: AbortSignal.timeout(6000) });
  } catch {
    return json(502, { error: 'Brave ne répond pas' });
  }
  // Quota atteint ou autre refus : l'app passe à sa recherche de secours.
  if (!res.ok) return json(502, { error: `Brave : ${res.status}` });
  return json(200, toResults(await res.json()), 'public, s-maxage=3600');
};

export const config = { path: '/api/search' };
