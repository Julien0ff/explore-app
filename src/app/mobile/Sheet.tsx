import { useEffect, useMemo, useState } from 'react';
import { ArrowSquareOut, ClockCounterClockwise, MagnifyingGlass, Star } from '@phosphor-icons/react';
import { native } from '../native';
import { useLibrary } from '../store/library';
import { useSettings, useT } from '../store/settings';
import { useTabs } from '../store/tabs';
import { isInternal, SEARCH_ENGINES } from '../lib/url';
import { Favicon } from '../components/Favicon';

/** Attente après la dernière frappe avant de demander des suggestions au moteur. */
const SUGGEST_MS = 150;
const MAX_LOCAL = 6;

type Item =
  | { kind: 'search'; text: string }
  | { kind: 'page'; url: string; title: string; from: 'history' | 'bookmark' }
  | { kind: 'tab'; id: string; url: string; title: string };

/** Panneau d'adresse, plein écran au-dessus du site ; reste au-dessus du clavier. */
export function Sheet({ url, onGo, onTab, onClose }: { url: string; onGo: (input: string) => void; onTab: (id: string) => void; onClose: () => void }) {
  const t = useT();
  const engine = useSettings((s) => s.searchEngine);
  const history = useLibrary((s) => s.history);
  const bookmarks = useLibrary((s) => s.bookmarks);
  const tabs = useTabs((s) => s.tabs);
  const activeId = useTabs((s) => s.activeId);
  const [text, setText] = useState(isInternal(url) ? '' : url);
  const [remote, setRemote] = useState<string[]>([]);
  const query = text.trim().toLowerCase();
  const typing = query !== '' && text !== url;

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const place = () => document.documentElement.style.setProperty('--kb', `${Math.max(0, window.innerHeight - vv.height - vv.offsetTop)}px`);
    vv.addEventListener('resize', place);
    return () => {
      vv.removeEventListener('resize', place);
      document.documentElement.style.removeProperty('--kb');
    };
  }, []);

  useEffect(() => {
    if (!typing) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      void native.search.suggest(text.trim()).then(
        (list) => alive && setRemote(list.slice(0, 5)),
        () => undefined
      );
    }, SUGGEST_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [text, typing]);

  const items = useMemo<Item[]>(() => {
    if (!typing) return [];
    const match = (s: string) => s.toLowerCase().includes(query);
    const privateNow = !!tabs.find((x) => x.id === activeId)?.isPrivate;
    const openTabs: Item[] = tabs
      // Un onglet privé ne se montre pas depuis un onglet normal (ni l'inverse).
      .filter((x) => x.id !== activeId && !!x.isPrivate === privateNow && !isInternal(x.url) && (match(x.url) || match(x.title)))
      .slice(0, 3)
      .map((x) => ({ kind: 'tab', id: x.id, url: x.url, title: x.title }));
    const seen = new Set(openTabs.map((x) => (x.kind === 'tab' ? x.url : '')));
    const pages: Item[] = [];
    for (const b of bookmarks) {
      if (b.folder || seen.has(b.url) || !(match(b.url) || match(b.title))) continue;
      seen.add(b.url);
      pages.push({
        kind: 'page',
        url: b.url,
        title: b.title,
        from: 'bookmark',
      });
    }
    for (const h of history) {
      if (pages.length >= MAX_LOCAL) break;
      if ((match(h.url) || match(h.title)) && !seen.has(h.url)) {
        seen.add(h.url);
        pages.push({
          kind: 'page',
          url: h.url,
          title: h.title,
          from: 'history',
        });
      }
    }
    const searches: Item[] = [text.trim(), ...remote.filter((r) => r.toLowerCase() !== query)].map((s) => ({ kind: 'search', text: s }));
    return [...searches.slice(0, 4), ...openTabs, ...pages.slice(0, MAX_LOCAL)];
  }, [typing, query, text, remote, tabs, activeId, bookmarks, history]);

  return (
    <>
      <div className="m-backdrop" onClick={onClose} />
      <div className="m-sheet m-glass">
        {items.length > 0 && (
          <ul className="m-suggest">
            {items.map((item) => (
              <li key={item.kind === 'search' ? `s:${item.text}` : item.kind === 'tab' ? `t:${item.id}` : `p:${item.url}`}>
                <button
                  onClick={() => (item.kind === 'search' ? onGo(item.text) : item.kind === 'tab' ? onTab(item.id) : onGo(item.url))}
                  className="m-suggest-row"
                >
                  {item.kind === 'search' ? <MagnifyingGlass size={16} className="flex-none text-faint" /> : <Favicon url={item.url} size={16} />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{item.kind === 'search' ? item.text : item.title || item.url}</span>
                    {item.kind !== 'search' && <span className="block truncate text-[12px] text-faint">{item.url}</span>}
                  </span>
                  {item.kind === 'tab' && <ArrowSquareOut size={15} className="flex-none text-muted" aria-label={t('Aller à l’onglet', 'Switch to tab')} />}
                  {item.kind === 'page' && item.from === 'bookmark' && <Star size={14} className="flex-none text-muted" />}
                  {item.kind === 'page' && item.from === 'history' && <ClockCounterClockwise size={14} className="flex-none text-faint" />}
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) onGo(text);
            else onClose();
          }}
        >
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={(e) => e.target.select()}
            enterKeyHint="go"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder={t(
              `Rechercher avec ${SEARCH_ENGINES[engine].name} ou saisir une adresse`,
              `Search with ${SEARCH_ENGINES[engine].name} or enter an address`
            )}
            aria-label={t('Adresse', 'Address')}
          />
        </form>
      </div>
    </>
  );
}
