import { useEffect, useState } from 'react';
import { MagnifyingGlass, Plus, SlidersHorizontal } from '@phosphor-icons/react';
import { native, type Weather } from '../native';
import { useSettings, useT, type Widget } from '../store/settings';
import { useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { useShield } from '../hooks/useShield';
import { hostOf, SEARCH_ENGINES, uid } from '../lib/url';
import { Favicon } from '../components/Favicon';
import { Graticule } from '../components/Compass';
import { useMenu } from '../hooks/useMenu';
import { ResumeCard } from '../components/OtherDevices';
import { isMobile } from '../lib/platform';

const WEATHER: [number[], string, string][] = [
  [[0], 'Ciel dégagé', 'Clear sky'],
  [[1, 2], 'Quelques nuages', 'Partly cloudy'],
  [[3], 'Couvert', 'Overcast'],
  [[45, 48], 'Brouillard', 'Fog'],
  [[51, 53, 55, 56, 57], 'Bruine', 'Drizzle'],
  [[61, 63, 65, 66, 67, 80, 81, 82], 'Pluie', 'Rain'],
  [[71, 73, 75, 77, 85, 86], 'Neige', 'Snow'],
  [[95, 96, 99], 'Orage', 'Thunderstorm'],
];

let weatherCache: Weather | null = null;

/** Heure et date en grand : le premier repère de la page. */
function Clock() {
  const lang = useSettings((x) => x.language);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(timer);
  }, []);
  const locale = lang === 'fr' ? 'fr-FR' : 'en-US';
  const date = now.toLocaleDateString(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  return (
    <div className="mb-8">
      <div className="newtab-clock display text-[64px] leading-none font-[560] tracking-[-0.04em] text-fg">
        {now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
      </div>
      <div className="mt-2 text-[15px] text-muted first-letter:uppercase">{date}</div>
    </div>
  );
}

export function NewTab({ tabId }: { tabId: string }) {
  const t = useT();
  const s = useSettings();
  const aurora = useTabs((x) => [...x.tabs].reverse().find((tab) => tab.color)?.color) ?? 'var(--accent)';
  const go = useTabs((x) => x.go);
  const ask = useUi((x) => x.ask);
  const shield = useShield();
  const menu = useMenu();
  const [query, setQuery] = useState('');
  const [weather, setWeather] = useState<Weather | null>(weatherCache);
  const on = (w: Widget) => s.widgets.includes(w);

  useEffect(() => {
    if (!on('weather') || weatherCache) return;
    void native.weather().then((w) => {
      weatherCache = w;
      setWeather(w);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.widgets]);

  const weatherLabel = weather && WEATHER.find(([codes]) => codes.includes(weather.code));

  const addLink = () =>
    ask({
      title: t('Ajouter un raccourci', 'Add a shortcut'),
      confirm: t('Ajouter', 'Add'),
      input: { placeholder: 'https://exemple.com', value: '' },
      onConfirm: (value) => {
        if (!value?.trim()) return;
        const url = /^https?:\/\//.test(value) ? value.trim() : `https://${value.trim()}`;
        const host = hostOf(url);
        s.set({
          quickLinks: [
            ...s.quickLinks,
            {
              id: uid(),
              url,
              title: host.split('.')[0].replace(/^./, (c) => c.toUpperCase()),
            },
          ],
        });
      },
    });

  const linkMenu = (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    const link = s.quickLinks.find((l) => l.id === id)!;
    menu.open(e.clientX, e.clientY, [
      {
        label: t('Renommer', 'Rename'),
        onSelect: () =>
          ask({
            title: t('Renommer le raccourci', 'Rename shortcut'),
            confirm: t('Renommer', 'Rename'),
            input: { placeholder: link.title, value: link.title },
            onConfirm: (title) =>
              title &&
              s.set({
                quickLinks: s.quickLinks.map((l) => (l.id === id ? { ...l, title } : l)),
              }),
          }),
      },
      {
        label: t('Retirer', 'Remove'),
        danger: true,
        onSelect: () => s.set({ quickLinks: s.quickLinks.filter((l) => l.id !== id) }),
      },
    ]);
  };

  const widgetMenu = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const toggle = (w: Widget) =>
      s.set({
        widgets: on(w) ? s.widgets.filter((x) => x !== w) : [...s.widgets, w],
      });
    const mark = (w: Widget) => (on(w) ? '✓' : '');
    menu.open(r.right - 220, r.bottom + 4, [
      {
        label: t('Heure et date', 'Time and date'),
        hint: mark('clock'),
        onSelect: () => toggle('clock'),
      },
      {
        label: t('Raccourcis', 'Shortcuts'),
        hint: mark('quicklinks'),
        onSelect: () => toggle('quicklinks'),
      },
      {
        label: t('Météo', 'Weather'),
        hint: mark('weather'),
        onSelect: () => toggle('weather'),
      },
      {
        label: t('Bouclier', 'Shield'),
        hint: mark('shield'),
        onSelect: () => toggle('shield'),
      },
      {
        label: t('Notes', 'Notes'),
        hint: mark('notes'),
        onSelect: () => toggle('notes'),
      },
    ]);
  };

  return (
    <div className="relative min-h-full" style={{ '--aurora': aurora } as React.CSSProperties}>
      {/* Dégradé lent, teinté par le dernier site visité (sinon l'accent). */}
      <div className="newtab-aurora" aria-hidden />
      <Graticule />
      <div className="newtab-body stagger relative mx-auto flex min-h-full max-w-[680px] flex-col px-8 pt-[14vh] pb-10">
        {on('clock') && <Clock />}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim()) go(tabId, query);
          }}
          className="flex h-12 items-center gap-3 rounded-panel border border-line bg-surface px-4 focus-within:border-accent"
        >
          <MagnifyingGlass size={17} className="text-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(`Rechercher avec ${SEARCH_ENGINES[s.searchEngine].name}`, `Search with ${SEARCH_ENGINES[s.searchEngine].name}`)}
            className="h-full flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint"
            aria-label={t('Rechercher', 'Search')}
          />
        </form>
        {!isMobile && <ResumeCard onGo={(url) => go(tabId, url)} />}

        {on('quicklinks') && (
          <div className="mt-10 grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-x-2 gap-y-4">
            {s.quickLinks.map((link) => (
              <button
                key={link.id}
                onClick={() => go(tabId, link.url)}
                onContextMenu={(e) => linkMenu(e, link.id)}
                title={link.url}
                className="group flex flex-col items-center gap-2 rounded-panel py-2 text-muted hover:text-fg"
              >
                <span className="quick-tile flex size-14 items-center justify-center rounded-[14px] bg-surface/80 ring-1 ring-line backdrop-blur-sm group-hover:ring-line-strong">
                  <Favicon url={link.url} size={26} />
                </span>
                <span className="max-w-full truncate px-1">{link.title}</span>
              </button>
            ))}
            <button onClick={addLink} className="flex flex-col items-center gap-2 rounded-panel py-2 text-faint hover:text-fg">
              <span className="flex size-14 items-center justify-center rounded-[14px] border border-dashed border-line-strong">
                <Plus size={18} />
              </span>
              <span>{t('Ajouter', 'Add')}</span>
            </button>
          </div>
        )}

        {on('notes') && (
          <textarea
            value={s.notes}
            onChange={(e) => s.set({ notes: e.target.value })}
            placeholder={t('Notes rapides — enregistrées sur cet ordinateur', 'Quick notes — saved on this computer')}
            className="mt-10 min-h-28 resize-y rounded-panel border border-line bg-transparent p-3 leading-relaxed outline-none placeholder:text-faint focus:border-line-strong"
          />
        )}

        <div className="mt-auto flex items-end justify-between gap-6 pt-14 text-muted">
          <div className="flex flex-wrap gap-x-8 gap-y-2">
            {on('weather') && weather && weatherLabel && (
              <span>
                <span className="text-fg tabular-nums">{Math.round(weather.temperature)} °C</span>{' '}
                {t(`${weatherLabel[1].toLowerCase()} à ${weather.city}`, `${weatherLabel[2].toLowerCase()} in ${weather.city}`)}
              </span>
            )}
            {on('shield') && (
              <span>
                {shield.enabled ? (
                  <>
                    <span className="text-fg tabular-nums">{shield.blocked.toLocaleString(s.language === 'fr' ? 'fr-FR' : 'en-US')}</span>{' '}
                    {t('pubs et traqueurs bloqués', 'ads and trackers blocked')}
                  </>
                ) : (
                  t('Bouclier désactivé', 'Shield is off')
                )}
              </span>
            )}
          </div>
          <button className="btn-icon" title={t('Personnaliser la page', 'Customize page')} onClick={widgetMenu}>
            <SlidersHorizontal size={15} />
          </button>
        </div>
        {menu.node}
      </div>
    </div>
  );
}
