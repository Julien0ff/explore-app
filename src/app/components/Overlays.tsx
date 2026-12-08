import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowElbowDownLeft, BookmarkSimple, Cards, Clock, Globe, Lightning, MagnifyingGlass, X } from '@phosphor-icons/react';
import { useLibrary } from '../store/library';
import { useSettings, useT, type ActionId } from '../store/settings';
import { useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { ACTION_LABELS, runAction } from '../lib/actions';
import { prettyCombo } from '../lib/keys';
import { isInternal, resolveInput, SEARCH_ENGINES, splitForDisplay } from '../lib/url';
import { useThumbs } from '../store/thumbs';
import { Favicon } from './Favicon';
import { useTabTitle } from '../hooks/useTabTitle';

export function Dialog({ children, onClose, width = 'w-[420px]', label }: { children: ReactNode; onClose: () => void; width?: string; label: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fade-in fixed inset-0 z-50 flex items-start justify-center bg-black/35 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal aria-label={label} className={`float dialog-in max-w-[calc(100vw-32px)] ${width}`}>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog() {
  const confirm = useUi((s) => s.confirm);
  return confirm ? <ConfirmBody key={confirm.title + (confirm.input?.value ?? '')} confirm={confirm} /> : null;
}

function ConfirmBody({ confirm }: { confirm: NonNullable<ReturnType<typeof useUi.getState>['confirm']> }) {
  const ask = useUi((s) => s.ask);
  const t = useT();
  const [value, setValue] = useState(confirm.input?.value ?? '');
  const done = () => {
    confirm.onConfirm(confirm.input ? value : undefined);
    ask(null);
  };
  return (
    <Dialog onClose={() => ask(null)} label={confirm.title}>
      <form
        className="flex flex-col gap-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          done();
        }}
      >
        <h2 className="text-[15px] font-medium">{confirm.title}</h2>
        {confirm.body && <p className="text-muted">{confirm.body}</p>}
        {confirm.input && <input autoFocus className="field" value={value} placeholder={confirm.input.placeholder} onChange={(e) => setValue(e.target.value)} />}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={() => ask(null)}>
            {t('Annuler', 'Cancel')}
          </button>
          <button type="submit" autoFocus={!confirm.input} className={confirm.danger ? 'btn-primary bg-danger text-white' : 'btn-primary'}>
            {confirm.confirm}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function Toast() {
  const toast = useUi((s) => s.toast);
  const [hidden, setHidden] = useState<number | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setHidden(toast.key), toast.action ? 12000 : 2200);
    return () => clearTimeout(timer);
  }, [toast]);
  if (!toast || hidden === toast.key) return null;
  const close = () => setHidden(toast.key);
  return (
    <div key={toast.key} role="status" className="float toast-in fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-3 px-4 py-2">
      <span>{toast.text}</span>
      {toast.action && (
        <>
          <button
            className="btn-primary h-7 px-3 text-xs"
            onClick={() => {
              toast.action!.run();
              close();
            }}
          >
            {toast.action.label}
          </button>
          <button className="btn-icon -mr-2 size-7" aria-label="Fermer" onClick={close}>
            <X size={13} />
          </button>
        </>
      )}
    </div>
  );
}

type Group = 'go' | 'tabs' | 'spaces' | 'bookmarks' | 'history' | 'actions';
type Item = { id: string; group: Group; icon: ReactNode; label: string; detail?: string; hint?: string; tabId?: string; run: () => void };

export function CommandPalette() {
  const open = useUi((s) => s.palette);
  return open ? <PaletteBody /> : null;
}

function PaletteBody() {
  const setPalette = useUi((s) => s.setPalette);
  const t = useT();
  const lang = useSettings((s) => s.language);
  const shortcuts = useSettings((s) => s.shortcuts);
  const tabs = useTabs();
  const title = useTabTitle();
  const history = useLibrary((s) => s.history);
  const bookmarks = useLibrary((s) => s.bookmarks);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const engine = useSettings((s) => s.searchEngine);
  const thumbs = useThumbs((s) => s.thumbs);
  const groupNames: Record<Group, string> = {
    go: t('Aller', 'Go'),
    tabs: t('Onglets', 'Tabs'),
    spaces: t('Espaces', 'Spaces'),
    bookmarks: t('Favoris', 'Bookmarks'),
    history: t('Historique', 'History'),
    actions: t('Actions', 'Actions'),
  };

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase();
    const match = (...fields: string[]) => !q || fields.some((f) => f.toLowerCase().includes(q));
    const out: Item[] = [];
    // Avec une saisie, l'action la plus probable d'abord : ouvrir l'adresse ou lancer la recherche.
    if (q) {
      const target = resolveInput(query, engine);
      const isAddress = !target.startsWith(SEARCH_ENGINES[engine].url(''));
      out.push(
        isAddress
          ? { id: 'go', group: 'go', icon: <Globe size={14} />, label: t(`Ouvrir ${splitForDisplay(target).host}`, `Open ${splitForDisplay(target).host}`), detail: target, run: () => tabs.open(target) }
          : { id: 'search', group: 'go', icon: <MagnifyingGlass size={14} />, label: t(`Rechercher « ${query.trim()} »`, `Search for “${query.trim()}”`), detail: SEARCH_ENGINES[engine].name, run: () => tabs.go(tabs.open(), query) },
      );
    }
    for (const tab of tabs.tabs)
      if (match(title(tab), tab.url))
        out.push({
          id: `tab-${tab.id}`,
          group: 'tabs',
          tabId: tab.id,
          icon: <Favicon url={tab.url} size={14} />,
          label: title(tab),
          // Onglet d'un autre espace : on le précise.
          detail: [isInternal(tab.url) ? '' : splitForDisplay(tab.url).host, tab.space !== tabs.space ? tabs.spaces.find((x) => x.id === tab.space)?.name : ''].filter(Boolean).join(' · ') || undefined,
          run: () => tabs.activate(tab.id),
        });
    if (tabs.spaces.length > 1)
      for (const sp of tabs.spaces)
        if (sp.id !== tabs.space && match(sp.name))
          out.push({ id: `sp-${sp.id}`, group: 'spaces', icon: <span className="block size-2.5 rounded-full" style={{ background: sp.color ?? 'var(--accent)' }} />, label: sp.name, detail: t('Espace', 'Space'), run: () => tabs.setSpace(sp.id) });
    if (q) {
      for (const b of bookmarks.filter((b) => !b.folder && match(b.title, b.url)).slice(0, 5))
        out.push({ id: `bm-${b.id}`, group: 'bookmarks', icon: <BookmarkSimple size={14} />, label: b.title, detail: splitForDisplay(b.url).host, run: () => tabs.open(b.url) });
      for (const h of history.filter((h) => match(h.title, h.url)).slice(0, 6))
        out.push({ id: `h-${h.id}`, group: 'history', icon: <Clock size={14} />, label: h.title, detail: splitForDisplay(h.url).host, run: () => tabs.open(h.url) });
    }
    for (const id of Object.keys(ACTION_LABELS) as ActionId[]) {
      const label = ACTION_LABELS[id][lang === 'fr' ? 0 : 1];
      if (id !== 'commandPalette' && match(label)) out.push({ id: `act-${id}`, group: 'actions', icon: <Lightning size={14} />, label, hint: prettyCombo(shortcuts[id], lang), run: () => runAction(id, t) });
    }
    return out.slice(0, 40);
  }, [query, tabs, title, history, bookmarks, shortcuts, lang, t, engine]);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const run = (item?: Item) => {
    if (!item) return;
    setPalette(false);
    item.run();
  };

  return (
    <Dialog onClose={() => setPalette(false)} width="w-[640px]" label={t('Palette de commandes', 'Command palette')}>
      <div className="flex items-center gap-2 border-b border-line px-3">
        <Cards size={15} className="text-faint" />
        <input
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelected(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setSelected((s) => Math.min(items.length - 1, s + 1));
            else if (e.key === 'ArrowUp') setSelected((s) => Math.max(0, s - 1));
            else if (e.key === 'Enter') run(items[selected]);
            else return;
            e.preventDefault();
          }}
          placeholder={t('Onglets, actions, historique…', 'Tabs, actions, history…')}
          className="h-11 flex-1 bg-transparent text-[14px] outline-none placeholder:text-faint"
        />
      </div>
      <div className="flex">
      <div ref={listRef} className="max-h-[50vh] min-w-0 flex-1 overflow-y-auto p-1" role="listbox">
        {items.length === 0 && <div className="px-3 py-6 text-center text-muted">{t('Aucun résultat', 'No results')}</div>}
        {items.map((item, i) => (
          <div key={item.id} className="contents">
          {item.group !== items[i - 1]?.group && item.group !== 'go' && (
            <div className="px-2.5 pt-2.5 pb-1 text-[11px] font-medium tracking-wide text-faint uppercase">{groupNames[item.group]}</div>
          )}
          <button
            key={item.id}
            role="option"
            aria-selected={i === selected}
            onMouseMove={() => setSelected(i)}
            onClick={() => run(item)}
            className={`menu-item ${i === selected ? 'bg-hover' : ''}`}
          >
            <span className="flex w-4 justify-center text-muted">{item.icon}</span>
            <span className="truncate">{item.label}</span>
            <span className="min-w-0 flex-1 truncate text-faint">{item.detail}</span>
            {item.hint && <kbd className="font-sans text-faint">{item.hint}</kbd>}
            {i === selected && !item.hint && <ArrowElbowDownLeft size={13} className="text-faint" />}
          </button>
          </div>
        ))}
      </div>
      {/* Aperçu de l'onglet sélectionné, quand on en a une image. */}
      {items[selected]?.tabId && thumbs[items[selected].tabId!] && (
        <div className="hidden w-56 shrink-0 border-l border-line p-2 sm:block">
          <img src={thumbs[items[selected].tabId!]} alt="" className="fade-in aspect-[16/10] w-full rounded-ctl object-cover object-top ring-1 ring-line" />
          <div className="mt-2 line-clamp-2 text-xs text-muted">{items[selected].label}</div>
        </div>
      )}
      </div>
    </Dialog>
  );
}
