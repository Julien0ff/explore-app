import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, MagnifyingGlass } from '@phosphor-icons/react';
import { native, type Answer } from '../native';
import { useSettings, useT } from '../store/settings';
import { useTabs } from '../store/tabs';
import { splitForDisplay } from '../lib/url';
import { Favicon } from '../components/Favicon';
import { Compass, Graticule, Wordmark } from '../components/Compass';
import { parseDuckDuckGo, type WebResult } from '../lib/ddg';

type Vertical = 'web' | 'images' | 'videos' | 'news';
type ImageResult = {
  image: string;
  thumbnail: string;
  title: string;
  url: string;
  width?: number;
  height?: number;
};
type VideoResult = {
  title: string;
  content: string;
  publisher?: string;
  duration?: string;
  published?: string;
  images?: { medium?: string };
};
type NewsResult = {
  title: string;
  url: string;
  excerpt: string;
  source: string;
  date: number;
  image?: string;
};

/** Chemin lisible d'une URL : « exemple.com › docs › guide ». */
function crumbs(url: string) {
  try {
    const u = new URL(url);
    const parts = u.pathname
      .split('/')
      .filter(Boolean)
      .slice(0, 3)
      .map((p) =>
        decodeURIComponent(p)
          .replace(/[-_]/g, ' ')
          .replace(/\.\w+$/, '')
      );
    return { host: u.hostname.replace(/^www\./, ''), path: parts };
  } catch {
    return { host: url, path: [] };
  }
}

function SearchField({ initial, onSubmit, large = false }: { initial: string; onSubmit: (q: string) => void; large?: boolean }) {
  const t = useT();
  const [value, setValue] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  // « / » place le curseur dans le champ, comme sur la plupart des moteurs.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && !(e.target as HTMLElement).closest('input, textarea')) {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) onSubmit(value.trim());
      }}
      className={`flex items-center gap-3 rounded-panel border border-line-strong bg-surface transition-colors focus-within:border-accent ${
        large ? 'h-13 px-4' : 'h-11 px-3.5'
      }`}
    >
      <MagnifyingGlass size={large ? 18 : 16} className="shrink-0 text-faint" />
      <input
        ref={input}
        autoFocus={large || !initial}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={t('Rechercher sur le web', 'Search the web')}
        aria-label={t('Rechercher', 'Search')}
        className={`min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint ${large ? 'text-[16px]' : 'text-[14px]'}`}
      />
      <kbd className="hidden rounded border border-line px-1.5 font-sans text-[11px] text-faint sm:block">/</kbd>
    </form>
  );
}

/** Accueil d'Explore Recherche (explore://search sans requête). */
function SearchHome({ onSubmit }: { onSubmit: (q: string) => void }) {
  const t = useT();
  return (
    <div className="relative flex min-h-full flex-col items-center px-8">
      <Graticule />
      <div className="relative flex w-full max-w-[600px] flex-1 flex-col justify-center pb-[12vh]">
        <div className="mb-7 flex items-center gap-2.5">
          <Wordmark size={30} className="text-fg" />
          <span className="display text-[30px] font-[680] tracking-[-0.03em] text-muted">{t('Recherche', 'Search')}</span>
        </div>
        <SearchField initial="" onSubmit={onSubmit} large />
        <p className="mt-4 max-w-[52ch] text-muted">
          {t(
            'Résultats web de DuckDuckGo, affichés sans publicité ni pistage. Vos recherches restent dans l’historique d’Explore, sur cet ordinateur.',
            'Web results from DuckDuckGo, shown without ads or tracking. Your searches stay in Explore’s history, on this computer.'
          )}
        </p>
      </div>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="flex max-w-[640px] flex-col gap-7" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex flex-col gap-2" style={{ opacity: 1 - i * 0.2 }}>
          <span className="h-3 w-40 rounded bg-raised" />
          <span className="h-4 w-4/5 rounded bg-raised" />
          <span className="h-3 w-full rounded bg-surface" />
        </div>
      ))}
    </div>
  );
}

function AnswerCard({ answer, onOpen }: { answer: Answer; onOpen: (url: string) => void }) {
  const t = useT();
  return (
    <aside className="rounded-panel border border-line bg-surface p-5">
      {answer.image && <img src={answer.image} alt="" className="mb-4 max-h-44 rounded-ctl object-contain" />}
      <h2 className="display text-[20px] text-fg">{answer.heading}</h2>
      <p className="mt-2 line-clamp-[9] leading-relaxed text-muted">{answer.text}</p>
      {answer.url && (
        <button onClick={() => onOpen(answer.url)} className="mt-3 inline-flex items-center gap-1 text-accent hover:underline">
          {t(`Lire sur ${answer.source}`, `Read on ${answer.source}`)}
          <ArrowUpRight size={13} />
        </button>
      )}
    </aside>
  );
}

export default function SearchPage({ tabId, query, vertical }: { tabId: string; query: string; vertical: string | null }) {
  const t = useT();
  const lang = useSettings((s) => s.language);
  const { load, open } = useTabs();
  const kind = (['web', 'images', 'videos', 'news'].includes(vertical ?? '') ? vertical : 'web') as Vertical;
  const [state, setState] = useState<{
    key: string;
    data: unknown[] | null;
    error?: boolean;
  }>({ key: '', data: null });
  const [answer, setAnswer] = useState<{ query: string; data: Answer | null }>({
    query: '',
    data: null,
  });
  const [attempt, setAttempt] = useState(0);
  const key = `${kind}:${query}:${attempt}`;
  const region = lang === 'fr' ? 'fr-fr' : 'us-en';

  useEffect(() => {
    if (!query) return;
    let cancelled = false;
    const run = async () => {
      if (kind === 'web') {
        const html = await native.search.web(query, region);
        return html === null ? null : parseDuckDuckGo(html);
      }
      return native.search.vertical<unknown>(query, kind, region);
    };
    run().then((data) => !cancelled && setState({ key, data: data ?? [], error: data === null }));
    return () => {
      cancelled = true;
    };
  }, [key, kind, query, region]);

  useEffect(() => {
    if (!query || kind !== 'web') return;
    let cancelled = false;
    native.search.answer(query, lang).then((data) => !cancelled && setAnswer({ query, data }));
    return () => {
      cancelled = true;
    };
  }, [query, kind, lang]);

  const go = (q: string, v: Vertical = kind) => load(tabId, `explore://search?q=${encodeURIComponent(q)}${v === 'web' ? '' : `&type=${v}`}`);
  const visit = (url: string, e?: React.MouseEvent) => {
    if (e && (e.ctrlKey || e.metaKey || e.button === 1)) open(url, { focus: false });
    else load(tabId, url);
  };

  if (!query) return <SearchHome onSubmit={(q) => go(q, 'web')} />;

  const loading = state.key !== key;
  const data = loading ? null : state.data;
  const card = kind === 'web' && answer.query === query ? answer.data : null;
  const tabs: [Vertical, string][] = [
    ['web', t('Web', 'Web')],
    ['images', t('Images', 'Images')],
    ['videos', t('Vidéos', 'Videos')],
    ['news', t('Actualités', 'News')],
  ];

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-base/95 backdrop-blur">
        <div className="search-head mx-auto flex max-w-[1080px] items-center gap-5 px-8 pt-4">
          <button onClick={() => load(tabId, 'explore://search')} title={t('Accueil de la recherche', 'Search home')} className="shrink-0">
            <Compass size={26} tone="brand" />
          </button>
          <div className="max-w-[640px] flex-1">
            <SearchField key={query} initial={query} onSubmit={(q) => go(q)} />
          </div>
        </div>
        <nav className="search-indent mx-auto flex max-w-[1080px] gap-1 px-8 pl-[calc(2rem+26px+1.25rem)]" aria-label={t('Type de résultats', 'Result type')}>
          {tabs.map(([v, label]) => (
            <button
              key={v}
              onClick={() => go(query, v)}
              aria-current={v === kind ? 'page' : undefined}
              className={`-mb-px border-b-2 px-2.5 pt-3 pb-2.5 transition-colors ${
                v === kind ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>

      <main className="search-indent mx-auto max-w-[1080px] px-8 pt-6 pb-16 pl-[calc(2rem+26px+1.25rem)]">
        {loading && <Skeleton />}
        {!loading && state.error && (
          <div className="max-w-[60ch]">
            <p className="text-fg">{t('DuckDuckGo n’a pas renvoyé de résultats.', 'DuckDuckGo returned no results.')}</p>
            <p className="mt-1 text-muted">
              {t(
                'La connexion a échoué ou DuckDuckGo demande une vérification anti-robot. Réessayez dans un instant, ou ouvrez cette recherche sur son site.',
                'The connection failed or DuckDuckGo is asking for a bot check. Try again in a moment, or open this search on its website.'
              )}
            </p>
            <div className="mt-4 flex gap-2">
              <button className="btn" onClick={() => setAttempt((a) => a + 1)}>
                {t('Réessayer', 'Try again')}
              </button>
              <button className="btn" onClick={() => visit(`https://duckduckgo.com/?q=${encodeURIComponent(query)}`)}>
                {t('Ouvrir sur duckduckgo.com', 'Open on duckduckgo.com')}
              </button>
            </div>
          </div>
        )}
        {!loading && !state.error && data?.length === 0 && (
          <p className="text-muted">
            {t(`Aucun résultat pour « ${query} ». Essayez des mots plus généraux.`, `No results for “${query}”. Try more general words.`)}
          </p>
        )}

        {kind === 'web' && data && (
          <div className="grid grid-cols-1 gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,640px)_minmax(0,1fr)]">
            {card && (
              <div className="lg:col-start-2 lg:row-start-1">
                <div className="lg:sticky lg:top-28">
                  <AnswerCard answer={card} onOpen={(u) => visit(u)} />
                </div>
              </div>
            )}
            <ol className="flex flex-col gap-7 lg:col-start-1 lg:row-start-1">
              {(data as WebResult[]).map((r) => {
                const c = crumbs(r.url);
                return (
                  <li key={r.url}>
                    <a
                      href={r.url}
                      onClick={(e) => (e.preventDefault(), visit(r.url, e))}
                      onAuxClick={(e) => (e.preventDefault(), visit(r.url, e))}
                      className="group block"
                    >
                      <span className="flex min-w-0 items-center gap-2 text-[12.5px] text-muted">
                        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-raised">
                          <Favicon url={r.url} size={12} />
                        </span>
                        <span className="text-fg/85">{c.host}</span>
                        {c.path.length > 0 && <span className="truncate text-faint">› {c.path.join(' › ')}</span>}
                      </span>
                      <span className="mt-1.5 block text-[17px] leading-snug text-[color-mix(in_oklab,var(--accent)_70%,var(--fg))] group-hover:underline">
                        {r.title}
                      </span>
                    </a>
                    {r.snippet && <p className="mt-1 max-w-[70ch] leading-relaxed text-muted">{r.snippet}</p>}
                  </li>
                );
              })}
            </ol>
          </div>
        )}

        {kind === 'images' && data && (
          <div className="flex flex-wrap gap-2">
            {(data as ImageResult[]).map((r) => (
              <button
                key={r.image}
                onClick={(e) => visit(r.url, e)}
                className="group relative h-44 grow overflow-hidden rounded-ctl bg-surface"
                style={{
                  flexBasis: r.width && r.height ? `${Math.round((176 * r.width) / r.height)}px` : '220px',
                }}
                title={r.title}
              >
                <img src={r.thumbnail} alt={r.title} loading="lazy" className="size-full object-cover" />
                <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/75 px-2 pt-6 pb-1.5 text-left text-[12px] text-white opacity-0 transition-opacity group-hover:opacity-100">
                  {splitForDisplay(r.url).host}
                </span>
              </button>
            ))}
          </div>
        )}

        {kind === 'videos' && data && (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-x-5 gap-y-7">
            {(data as VideoResult[]).map((r) => (
              <button key={r.content} onClick={(e) => visit(r.content, e)} className="group text-left">
                <div className="relative aspect-video overflow-hidden rounded-ctl bg-surface">
                  {r.images?.medium && <img src={r.images.medium} alt="" loading="lazy" className="size-full object-cover" />}
                  {r.duration && (
                    <span className="absolute right-1.5 bottom-1.5 rounded bg-black/75 px-1.5 text-[11.5px] text-white tabular-nums">{r.duration}</span>
                  )}
                </div>
                <div className="mt-2 line-clamp-2 text-fg group-hover:underline">{r.title}</div>
                <div className="mt-0.5 text-muted">{r.publisher}</div>
              </button>
            ))}
          </div>
        )}

        {kind === 'news' && data && (
          <ol className="flex max-w-[760px] flex-col divide-y divide-line">
            {(data as NewsResult[]).map((r) => (
              <li key={r.url} className="flex gap-5 py-4 first:pt-0">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[12.5px] text-muted">
                    <Favicon url={r.url} size={12} />
                    <span className="text-fg/85">{r.source}</span>
                    <span className="text-faint">
                      {new Date(r.date * 1000).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-US', { day: 'numeric', month: 'short' })}
                    </span>
                  </div>
                  <button onClick={(e) => visit(r.url, e)} className="mt-1 text-left text-[16px] leading-snug text-fg hover:underline">
                    {r.title}
                  </button>
                  <p className="mt-1 line-clamp-2 text-muted">{r.excerpt}</p>
                </div>
                {r.image && <img src={r.image} alt="" loading="lazy" className="h-20 w-32 shrink-0 rounded-ctl object-cover" />}
              </li>
            ))}
          </ol>
        )}

        {!loading && !state.error && !!data?.length && (
          <p className="mt-12 text-faint">
            {kind === 'images' ? t('Images fournies par Bing.', 'Images provided by Bing.') : t('Résultats fournis par DuckDuckGo.', 'Results provided by DuckDuckGo.')}
          </p>
        )}
      </main>
    </div>
  );
}
