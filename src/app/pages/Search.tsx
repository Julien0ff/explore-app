import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { native } from '../native';
import { useT } from '../store/settings';
import { useTabs } from '../store/tabs';
import { splitForDisplay } from '../lib/url';
import { Favicon } from '../components/Favicon';
import { parseDuckDuckGo, type WebResult } from '../lib/ddg';

type Vertical = 'web' | 'images' | 'videos' | 'news';
type ImageResult = { image: string; thumbnail: string; title: string; url: string };
type VideoResult = { title: string; content: string; publisher?: string; duration?: string; images?: { medium?: string } };
type NewsResult = { title: string; url: string; excerpt: string; source: string; date: number; image?: string };

export default function SearchPage({ tabId, query, vertical }: { tabId: string; query: string; vertical: string | null }) {
  const t = useT();
  const { load, open } = useTabs();
  const kind = (['web', 'images', 'videos', 'news'].includes(vertical ?? '') ? vertical : 'web') as Vertical;
  const [input, setInput] = useState(query);
  const [state, setState] = useState<{ key: string; data: unknown[] | null; error?: boolean }>({ key: '', data: null });
  const key = `${kind}:${query}`;

  useEffect(() => {
    if (!query) return;
    let cancelled = false;
    const run = async () => {
      if (kind === 'web') {
        const html = await native.search.web(query);
        return html === null ? null : parseDuckDuckGo(html);
      }
      return native.search.vertical<unknown>(query, kind);
    };
    run().then((data) => !cancelled && setState({ key, data: data ?? [], error: data === null }));
    return () => {
      cancelled = true;
    };
  }, [key, kind, query]);

  const go = (q: string, v: Vertical = kind) => load(tabId, `explore://search?q=${encodeURIComponent(q)}${v === 'web' ? '' : `&type=${v}`}`);
  const loading = state.key !== key;
  const data = loading ? null : state.data;
  const tabs: [Vertical, string][] = [
    ['web', t('Web', 'Web')],
    ['images', t('Images', 'Images')],
    ['videos', t('Vidéos', 'Videos')],
    ['news', t('Actualités', 'News')],
  ];

  return (
    <div className="mx-auto max-w-4xl px-8 pt-8 pb-16">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (input.trim()) go(input.trim());
        }}
        className="flex h-10 items-center gap-2 rounded-panel border border-line bg-surface px-3 focus-within:border-accent"
      >
        <Search size={15} className="text-faint" />
        <input value={input} onChange={(e) => setInput(e.target.value)} className="flex-1 bg-transparent outline-none" aria-label={t('Rechercher', 'Search')} />
      </form>
      <nav className="mt-3 mb-6 flex gap-1 border-b border-line">
        {tabs.map(([v, label]) => (
          <button key={v} onClick={() => go(query, v)} className={`-mb-px border-b-2 px-3 py-2 ${v === kind ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg'}`}>
            {label}
          </button>
        ))}
      </nav>

      {loading && <p className="text-muted">{t('Recherche…', 'Searching…')}</p>}
      {!loading && state.error && <p className="text-muted">{t('DuckDuckGo ne répond pas. Vérifiez la connexion puis relancez la recherche.', 'DuckDuckGo is not responding. Check your connection and search again.')}</p>}
      {!loading && !state.error && data?.length === 0 && <p className="text-muted">{t('Aucun résultat.', 'No results.')}</p>}

      {kind === 'web' && data && (
        <ol className="flex max-w-[68ch] flex-col gap-6">
          {(data as WebResult[]).map((r) => (
            <li key={r.url}>
              <a
                href={r.url}
                onClick={(e) => {
                  e.preventDefault();
                  if (e.ctrlKey || e.metaKey) open(r.url, { focus: false });
                  else load(tabId, r.url);
                }}
                className="group block"
              >
                <span className="flex items-center gap-2 text-muted">
                  <Favicon url={r.url} size={14} />
                  {splitForDisplay(r.url).host}
                </span>
                <span className="mt-0.5 block text-[16px] text-fg group-hover:underline">{r.title}</span>
              </a>
              <p className="mt-1 text-muted">{r.snippet}</p>
            </li>
          ))}
        </ol>
      )}

      {kind === 'images' && data && (
        <div className="columns-2 gap-2 sm:columns-3 lg:columns-4">
          {(data as ImageResult[]).map((r) => (
            <button key={r.image} onClick={() => load(tabId, r.url)} className="mb-2 block w-full overflow-hidden rounded-ctl bg-surface" title={r.title}>
              <img src={r.thumbnail} alt={r.title} loading="lazy" className="w-full" />
            </button>
          ))}
        </div>
      )}

      {kind === 'videos' && data && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-5">
          {(data as VideoResult[]).map((r) => (
            <button key={r.content} onClick={() => load(tabId, r.content)} className="text-left">
              <div className="relative aspect-video overflow-hidden rounded-ctl bg-surface">
                {r.images?.medium && <img src={r.images.medium} alt="" loading="lazy" className="size-full object-cover" />}
                {r.duration && <span className="absolute right-1.5 bottom-1.5 rounded bg-black/70 px-1.5 text-xs text-white tabular-nums">{r.duration}</span>}
              </div>
              <div className="mt-2 line-clamp-2 text-fg">{r.title}</div>
              <div className="text-muted">{r.publisher}</div>
            </button>
          ))}
        </div>
      )}

      {kind === 'news' && data && (
        <ol className="flex max-w-[72ch] flex-col gap-5">
          {(data as NewsResult[]).map((r) => (
            <li key={r.url} className="flex gap-4">
              <div className="min-w-0 flex-1">
                <div className="text-muted">
                  {r.source} · {new Date(r.date * 1000).toLocaleDateString()}
                </div>
                <button onClick={() => load(tabId, r.url)} className="text-left text-[15px] text-fg hover:underline">
                  {r.title}
                </button>
                <p className="mt-1 line-clamp-2 text-muted">{r.excerpt}</p>
              </div>
              {r.image && <img src={r.image} alt="" loading="lazy" className="h-20 w-28 shrink-0 rounded-ctl object-cover" />}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
