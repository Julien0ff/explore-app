import { useMemo, useState } from 'react';
import { MagnifyingGlass, X } from '@phosphor-icons/react';
import { useLibrary } from '../store/library';
import { useSettings, useT } from '../store/settings';
import { useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { splitForDisplay } from '../lib/url';
import { Favicon } from '../components/Favicon';
import { Empty, PageShell } from './PageShell';

export default function HistoryPage() {
  const t = useT();
  const lang = useSettings((s) => s.language);
  const history = useLibrary((s) => s.history);
  const { removeHistory, clearHistory } = useLibrary();
  const open = useTabs((s) => s.open);
  const ask = useUi((s) => s.ask);
  const [query, setQuery] = useState('');
  const [now] = useState(() => Date.now());
  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB';

  const groups = useMemo(() => {
    const q = query.toLowerCase();
    const filtered = (q ? history.filter((h) => h.title.toLowerCase().includes(q) || h.url.toLowerCase().includes(q)) : history).slice(0, 1500);
    const out = new Map<string, typeof filtered>();
    const today = new Date(now).toDateString();
    const yesterday = new Date(now - 864e5).toDateString();
    for (const h of filtered) {
      const d = new Date(h.visitedAt);
      const key =
        d.toDateString() === today
          ? t("Aujourd'hui", 'Today')
          : d.toDateString() === yesterday
            ? t('Hier', 'Yesterday')
            : d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
      if (!out.has(key)) out.set(key, []);
      out.get(key)!.push(h);
    }
    return [...out.entries()];
  }, [history, query, locale, t, now]);

  return (
    <PageShell
      title={t('Historique', 'History')}
      actions={
        history.length > 0 && (
          <button
            className="btn"
            onClick={() =>
              ask({
                title: t("Effacer tout l'historique ?", 'Clear all history?'),
                body: t('Les pages visitées sont supprimées de cet ordinateur et de votre compte.', 'Visited pages are removed from this computer and your account.'),
                confirm: t("Effacer l'historique", 'Clear history'),
                danger: true,
                onConfirm: clearHistory,
              })
            }
          >
            {t("Effacer l'historique", 'Clear history')}
          </button>
        )
      }
    >
      <label className="mb-6 flex h-9 items-center gap-2 rounded-ctl border border-line bg-surface px-3 focus-within:border-accent">
        <MagnifyingGlass size={14} className="text-faint" />
        <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Rechercher dans l'historique", 'Search history')} className="flex-1 bg-transparent outline-none placeholder:text-faint" />
      </label>

      {groups.length === 0 ? (
        <Empty>{query ? t('Aucune page ne correspond.', 'No matching pages.') : t('Les pages que vous visitez apparaîtront ici.', 'Pages you visit will appear here.')}</Empty>
      ) : (
        groups.map(([day, items]) => (
          <section key={day} className="mb-6">
            <h2 className="mb-1 px-2 text-muted first-letter:uppercase">{day}</h2>
            {items.map((h) => (
              <div key={h.id} className="group flex h-9 items-center gap-3 rounded-ctl px-2 hover:bg-hover">
                <span className="w-11 shrink-0 text-faint tabular-nums">{new Date(h.visitedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}</span>
                <Favicon url={h.url} size={14} />
                <button className="flex min-w-0 flex-1 items-baseline gap-3 text-left" onClick={() => open(h.url)}>
                  <span className="truncate text-fg">{h.title}</span>
                  <span className="shrink-0 text-faint">{splitForDisplay(h.url).host}</span>
                </button>
                <button className="btn-icon size-6 opacity-0 group-hover:opacity-100" title={t('Supprimer', 'Delete')} onClick={() => removeHistory([h.id])}>
                  <X size={13} />
                </button>
              </div>
            ))}
          </section>
        ))
      )}
    </PageShell>
  );
}
