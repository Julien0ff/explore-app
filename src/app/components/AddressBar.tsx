import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BookmarkSimple, Clock, LockSimple, LockSimpleOpen, MagnifyingGlass, Star } from '@phosphor-icons/react';
import { native } from '../native';
import { useLibrary } from '../store/library';
import { useSettings, useT } from '../store/settings';
import { useActiveTab, useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { isInternal, NEW_TAB, SEARCH_ENGINES, splitForDisplay } from '../lib/url';
import { Compass } from './Compass';
import { Favicon } from './Favicon';

type Suggestion = { kind: 'search' | 'history' | 'bookmark' | 'url'; text: string; url?: string; title?: string };

export function AddressBar() {
  const t = useT();
  const tab = useActiveTab();
  const go = useTabs((s) => s.go);
  const engine = useSettings((s) => s.searchEngine);
  const history = useLibrary((s) => s.history);
  const bookmarks = useLibrary((s) => s.bookmarks);
  const starred = useLibrary((s) => s.bookmarks.some((b) => !b.folder && b.url === tab.url));
  const toggleBookmark = useLibrary((s) => s.toggleBookmark);
  const { togglePanel, setPushDown, notify } = useUi();

  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [remote, setRemote] = useState<{ query: string; list: string[] }>({ query: '', list: [] });
  const [selected, setSelected] = useState(-1);

  useEffect(() => {
    const focus = () => {
      input.current?.focus();
      input.current?.select();
    };
    window.addEventListener('explore:focus-url', focus);
    return () => window.removeEventListener('explore:focus-url', focus);
  }, []);

  // Changement d'onglet ou de page : on quitte l'édition (ajustement pendant le rendu).
  const location = `${tab.id}|${tab.url}`;
  const [seenLocation, setSeenLocation] = useState(location);
  if (seenLocation !== location) {
    setSeenLocation(location);
    setEditing(false);
  }
  // Un nouvel onglet vide met directement le curseur dans la barre.
  useEffect(() => {
    if (tab.url === NEW_TAB) requestAnimationFrame(() => input.current?.focus());
  }, [tab.id, tab.url]);

  const typed = value.trim();
  const wantsRemote = editing && typed.length >= 2 && !/^[a-z]+:\/\//i.test(typed);
  useEffect(() => {
    if (!wantsRemote) return;
    const timer = setTimeout(() => native.search.suggest(typed).then((list) => setRemote({ query: typed, list })), 140);
    return () => clearTimeout(timer);
  }, [typed, wantsRemote]);
  const remoteList = useMemo(() => (wantsRemote && remote.query === typed ? remote.list : []), [wantsRemote, remote, typed]);

  const suggestions = useMemo<Suggestion[]>(() => {
    const q = value.trim().toLowerCase();
    if (!editing || !q) return [];
    const out: Suggestion[] = [];
    const seen = new Set<string>();
    const push = (s: Suggestion) => {
      const key = s.url ?? s.text;
      if (seen.has(key)) return;
      seen.add(key);
      out.push(s);
    };
    for (const b of bookmarks)
      if (!b.folder && (b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q)) && out.length < 3)
        push({ kind: 'bookmark', text: b.title, url: b.url });
    for (const h of history) {
      if (out.length >= 6) break;
      if (h.title.toLowerCase().includes(q) || h.url.toLowerCase().includes(q)) push({ kind: 'history', text: h.title, url: h.url });
    }
    push({ kind: 'search', text: value.trim() });
    for (const r of remoteList) if (out.length < 11) push({ kind: 'search', text: r });
    return out;
  }, [value, editing, history, bookmarks, remoteList]);

  const open = editing && suggestions.length > 0;
  useLayoutEffect(() => {
    setPushDown(open && list.current && !isInternal(tab.url) ? list.current.offsetHeight + 6 : 0);
  }, [open, suggestions.length, setPushDown, tab.url]);
  useEffect(() => () => setPushDown(0), [setPushDown]);

  const submit = (s?: Suggestion) => {
    const target = s ? (s.url ?? s.text) : value;
    if (!target.trim()) return;
    go(tab.id, target);
    setEditing(false);
    input.current?.blur();
    if (tab.native) void native.tabs.action(tab.id, { type: 'focus' });
  };

  const display = splitForDisplay(tab.url);
  const compact = useSettings((x) => x.compactAddress);
  const internal = isInternal(tab.url);

  return (
    <div className="relative min-w-0 flex-1">
      <div
        className={`group/address flex h-8 items-center gap-2 rounded-ctl border px-2.5 transition-colors ${
          editing ? 'border-accent bg-base' : 'border-transparent bg-raised hover:bg-hover'
        }`}
      >
        <button
          onClick={() => !internal && togglePanel('shield')}
          title={internal ? 'Explore' : display.secure ? t('Connexion chiffrée — bouclier', 'Encrypted connection — shield') : t('Connexion non chiffrée', 'Not encrypted')}
          className="flex size-5 shrink-0 items-center justify-center text-muted hover:text-fg"
        >
          {editing ? (
            <MagnifyingGlass size={14} />
          ) : internal ? (
            <Compass size={15} />
          ) : display.secure ? (
            <LockSimple size={13} />
          ) : (
            <LockSimpleOpen size={13} className="text-danger" />
          )}
        </button>

        <div className="relative h-full min-w-0 flex-1">
          <input
            ref={input}
            value={editing ? value : ''}
            onChange={(e) => {
              setValue(e.target.value);
              setSelected(-1);
            }}
            onFocus={() => {
              setEditing(true);
              setValue(internal ? '' : tab.url);
              requestAnimationFrame(() => input.current?.select());
            }}
            onBlur={() => setTimeout(() => setEditing(false), 120)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const dir = e.key === 'ArrowDown' ? 1 : -1;
                const next = Math.max(-1, Math.min(suggestions.length - 1, selected + dir));
                setSelected(next);
                const s = suggestions[next];
                if (s) setValue(s.url ?? s.text);
              } else if (e.key === 'Enter') {
                submit(selected >= 0 ? suggestions[selected] : undefined);
              } else if (e.key === 'Escape') {
                setEditing(false);
                input.current?.blur();
              }
            }}
            spellCheck={false}
            aria-label={t('Adresse ou recherche', 'Address or search')}
            placeholder={editing ? t(`Rechercher avec ${SEARCH_ENGINES[engine].name} ou saisir une adresse`, `Search with ${SEARCH_ENGINES[engine].name} or enter an address`) : ''}
            className="absolute inset-0 w-full bg-transparent text-fg outline-none placeholder:text-faint"
          />
          {!editing && (
            <div className={`pointer-events-none absolute inset-0 flex items-center truncate ${compact ? 'justify-center' : ''}`}>
              {tab.url === NEW_TAB ? (
                <span className="text-faint">{t('Rechercher ou saisir une adresse', 'Search or enter an address')}</span>
              ) : (
                <>
                  <span className="text-fg">{display.host}</span>
                  {/* Adresse compacte : le chemin n'apparaît qu'au survol (et en entier au clic). */}
                  <span className={`truncate text-faint ${compact ? 'max-w-0 opacity-0 transition-all duration-200 group-hover/address:max-w-[60%] group-hover/address:opacity-100' : ''}`}>{display.rest}</span>
                </>
              )}
            </div>
          )}
        </div>

        {!internal && !editing && (
          <button
            title={starred ? t('Retirer des favoris', 'Remove bookmark') : t('Ajouter aux favoris', 'Bookmark')}
            onClick={() => {
              toggleBookmark(tab.url, tab.title);
              notify(starred ? t('Retiré des favoris', 'Removed from bookmarks') : t('Ajouté aux favoris', 'Bookmarked'));
            }}
            className="flex size-5 items-center justify-center text-muted hover:text-fg"
          >
            <Star size={14} className={starred ? 'fill-accent text-accent' : ''} />
          </button>
        )}
      </div>

      {open && (
        <div ref={list} className="float pop absolute top-9 right-0 left-0 z-40 p-1" role="listbox">
          {suggestions.map((s, i) => (
            <button
              key={`${s.kind}-${s.url ?? s.text}`}
              role="option"
              aria-selected={i === selected}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => submit(s)}
              className={`menu-item ${i === selected ? 'bg-hover' : ''}`}
            >
              <span className="flex w-4 justify-center text-faint">
                {s.kind === 'search' ? (
                  <MagnifyingGlass size={13} />
                ) : s.kind === 'bookmark' ? (
                  <BookmarkSimple size={13} />
                ) : s.url ? (
                  <Favicon url={s.url} size={14} />
                ) : (
                  <Clock size={13} />
                )}
              </span>
              <span className="truncate">{s.text}</span>
              {s.url && <span className="min-w-0 flex-1 truncate text-faint">{splitForDisplay(s.url).host}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
