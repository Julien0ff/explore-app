import { useEffect, useState, type ReactNode } from 'react';
import { Check, ShieldCheck } from '@phosphor-icons/react';
import { native } from '../native';
import { ACCENTS, useSettings, useT, type Accent, type TabPosition } from '../store/settings';
import { useUi } from '../store/ui';
import { SEARCH_ENGINES, type SearchEngine } from '../lib/url';
import { Compass, Graticule, Wordmark } from './Compass';
import { Switch } from './SidePanel';
import { WindowControls } from './WindowControls';

type Mode = 'dark' | 'light' | 'system';

/** Fenêtre miniature : montre où vont les onglets et à quoi ressemble le thème. */
function MiniWindow({ tabs = 'left', mode = 'dark', active = false }: { tabs?: TabPosition; mode?: 'dark' | 'light'; active?: boolean }) {
  const c =
    mode === 'dark'
      ? { base: '#0d1426', bar: '#16213b', line: '#26345a', text: '#3a4b75' }
      : { base: '#f2f4f8', bar: '#ffffff', line: '#d3dae6', text: '#c4cddc' };
  const vertical = tabs === 'left' || tabs === 'right';
  const strip = (
    <div
      className={`flex shrink-0 gap-[3px] p-[5px] ${vertical ? 'w-[30%] flex-col' : 'h-[22%] flex-row'}`}
      style={{
        background: c.bar,
        [vertical ? (tabs === 'left' ? 'borderRight' : 'borderLeft') : tabs === 'top' ? 'borderBottom' : 'borderTop']: `1px solid ${c.line}`,
      }}
    >
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={`rounded-[2px] ${vertical ? 'h-[7px] w-full' : 'h-full w-[22%]'}`}
          style={{
            background: i === 0 && active ? 'var(--accent)' : c.text,
            opacity: i === 0 && active ? 0.9 : 0.6,
          }}
        />
      ))}
    </div>
  );
  return (
    <div
      className={`flex aspect-[16/10] w-full overflow-hidden rounded-[7px] ${vertical ? 'flex-row' : 'flex-col'}`}
      style={{ background: c.base, boxShadow: `0 0 0 1px ${c.line}` }}
    >
      {(tabs === 'left' || tabs === 'top') && strip}
      <div className="flex flex-1 flex-col gap-[5px] p-[9%]">
        <span className="h-[6px] w-3/5 rounded-full" style={{ background: c.text }} />
        <span className="h-[6px] w-2/5 rounded-full" style={{ background: c.text, opacity: 0.6 }} />
      </div>
      {(tabs === 'right' || tabs === 'bottom') && strip}
    </div>
  );
}

function Card({ selected, onClick, children, label }: { selected: boolean; onClick: () => void; children: ReactNode; label: string }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={selected}
      className={`group relative flex flex-col gap-2.5 rounded-panel border p-2.5 text-left transition-colors ${
        selected ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-line-strong'
      }`}
    >
      {children}
      <span className={`flex items-center justify-between px-0.5 ${selected ? 'text-fg' : 'text-muted group-hover:text-fg'}`}>
        {label}
        {selected && <Check size={14} className="text-accent" />}
      </span>
    </button>
  );
}

/** Premier lancement, plein écran : quatre réglages qui changent vraiment l'usage. */
export function Onboarding() {
  const onboarded = useSettings((s) => s.onboarded);
  return onboarded ? null : <OnboardingFlow />;
}

function OnboardingFlow() {
  const s = useSettings();
  const t = useT();
  const cover = useUi((u) => u.cover);
  const [step, setStep] = useState(0);
  const [shield, setShield] = useState(true);
  const systemLight = typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: light)').matches;

  // Les pages web restaurées restent masquées tant que l'accueil est affiché.
  useEffect(() => {
    cover('onboarding', true);
    return () => cover('onboarding', false);
  }, [cover]);

  const finish = () => {
    void native.shield.setEnabled(shield);
    s.set({ onboarded: true });
  };

  const steps: { title: string; body: string; content: ReactNode }[] = [
    {
      title: t('Bienvenue dans Explore', 'Welcome to Explore'),
      body: t(
        'Un navigateur léger qui bloque les publicités et garde vos mots de passe chiffrés. Quelques choix et vous y êtes.',
        'A lightweight browser that blocks ads and keeps your passwords encrypted. A few choices and you are set.'
      ),
      content: (
        <div className="grid max-w-md grid-cols-2 gap-3">
          {(['fr', 'en'] as const).map((language) => (
            <Card key={language} selected={s.language === language} onClick={() => s.set({ language })} label={language === 'fr' ? 'Français' : 'English'}>
              <span className="display px-0.5 pt-1 text-[26px] text-fg">{language === 'fr' ? 'Bonjour' : 'Hello'}</span>
            </Card>
          ))}
        </div>
      ),
    },
    {
      title: t('Choisissez votre apparence', 'Choose your look'),
      body: t(
        'Le bleu nuit est la teinte d’Explore. Tout se change ensuite dans les réglages.',
        'Night blue is Explore’s colour. You can change all of it later in Settings.'
      ),
      content: (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-3 gap-3">
            {(
              [
                ['dark', t('Sombre', 'Dark')],
                ['light', t('Clair', 'Light')],
                ['system', t('Comme le système', 'Match system')],
              ] as [Mode, string][]
            ).map(([mode, label]) => (
              <Card key={mode} selected={s.mode === mode && !s.themeId} onClick={() => s.set({ mode, themeId: null })} label={label}>
                <MiniWindow mode={mode === 'system' ? (systemLight ? 'light' : 'dark') : mode} active />
              </Card>
            ))}
          </div>
          <div className="flex items-center gap-4">
            <span className="text-muted">{t('Accent', 'Accent')}</span>
            <div className="flex gap-2.5">
              {(Object.keys(ACCENTS) as Accent[]).map((a) => (
                <button
                  key={a}
                  title={ACCENTS[a][s.language]}
                  aria-label={ACCENTS[a][s.language]}
                  aria-pressed={s.accent === a}
                  onClick={() => s.set({ accent: a })}
                  className={`size-6 rounded-full ring-offset-2 ring-offset-base transition-shadow ${
                    s.accent === a ? 'ring-2 ring-fg' : 'hover:ring-1 hover:ring-line-strong'
                  }`}
                  style={{ background: ACCENTS[a].dark }}
                />
              ))}
            </div>
          </div>
        </div>
      ),
    },
    {
      title: t('Où ranger les onglets ?', 'Where do tabs go?'),
      body: t(
        'Sur le côté, les titres restent lisibles même avec beaucoup d’onglets. En haut, c’est la disposition classique.',
        'On the side, titles stay readable even with many tabs. On top is the classic layout.'
      ),
      content: (
        <div className="grid max-w-xl grid-cols-2 gap-3 sm:grid-cols-4">
          {(
            [
              ['left', t('À gauche', 'Left')],
              ['top', t('En haut', 'Top')],
              ['right', t('À droite', 'Right')],
              ['bottom', t('En bas', 'Bottom')],
            ] as [TabPosition, string][]
          ).map(([pos, label]) => (
            <Card key={pos} selected={s.tabPosition === pos} onClick={() => s.set({ tabPosition: pos })} label={label}>
              <MiniWindow tabs={pos} mode={document.documentElement.dataset.mode === 'light' ? 'light' : 'dark'} active={s.tabPosition === pos} />
            </Card>
          ))}
        </div>
      ),
    },
    {
      title: t('Recherche et protection', 'Search and protection'),
      body: t(
        'Explore Recherche réunit plusieurs index du web et classe les résultats lui-même, sans pistage ni publicité. Le bouclier bloque les domaines publicitaires dans tous les onglets.',
        'Explore Search gathers several web indexes and ranks the results itself, without tracking or ads. The shield blocks ad domains in every tab.'
      ),
      content: (
        <div className="flex max-w-lg flex-col gap-6">
          <div className="flex flex-wrap gap-2">
            {(['explore', 'google', 'duckduckgo', 'brave', 'ecosia', 'qwant', 'bing'] as SearchEngine[]).map((id) => (
              <button
                key={id}
                onClick={() => s.set({ searchEngine: id })}
                aria-pressed={s.searchEngine === id}
                className={`inline-flex h-9 items-center gap-2 rounded-ctl border px-3.5 transition-colors ${
                  s.searchEngine === id ? 'border-accent bg-accent-soft text-fg' : 'border-line bg-surface text-muted hover:border-line-strong hover:text-fg'
                }`}
              >
                {id === 'explore' && <Compass size={15} />}
                {SEARCH_ENGINES[id].name}
              </button>
            ))}
          </div>
          <label className="flex items-start gap-3.5 rounded-panel border border-line bg-surface p-4">
            <ShieldCheck size={20} className="mt-0.5 shrink-0 text-accent" />
            <span className="flex-1">
              <span className="block text-fg">{t('Bloquer les publicités et les traqueurs', 'Block ads and trackers')}</span>
              <span className="text-muted">
                {t(
                  'Liste de domaines mise à jour chaque semaine, modifiable dans le panneau du bouclier.',
                  'Domain list updated every week, editable from the shield panel.'
                )}
              </span>
            </span>
            <Switch checked={shield} onChange={setShield} label={t('Bouclier', 'Shield')} />
          </label>
        </div>
      ),
    },
  ];

  const last = step === steps.length - 1;
  const current = steps[step];

  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-base" role="dialog" aria-modal aria-label="Explore">
      <Graticule />
      <header className="relative flex h-11 shrink-0 items-center" data-drag>
        <WindowControls side="start" />
        <div className="flex-1" data-drag />
        <WindowControls side="end" />
      </header>

      <div className="relative mx-auto grid w-full max-w-5xl flex-1 grid-cols-1 content-center gap-x-16 gap-y-10 overflow-y-auto px-10 pb-6 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex flex-col">
          <Wordmark size={20} className="mb-12 text-fg" />
          <ol className="mb-5 flex gap-1.5" aria-label={t(`Étape ${step + 1} sur ${steps.length}`, `Step ${step + 1} of ${steps.length}`)}>
            {steps.map((_, i) => (
              <li key={i} className={`h-[3px] w-7 rounded-full transition-colors ${i <= step ? 'bg-accent' : 'bg-line-strong'}`} />
            ))}
          </ol>
          <h1 key={`h${step}`} className="display rise text-[30px] text-fg">
            {current.title}
          </h1>
          <p key={`p${step}`} className="rise mt-3 max-w-[38ch] text-[14px] leading-relaxed text-muted">
            {current.body}
          </p>
        </div>
        <div key={step} className="rise">
          {current.content}
        </div>
      </div>

      <footer className="relative mx-auto flex w-full max-w-5xl items-center justify-between px-10 pt-4 pb-8">
        <button className="text-muted hover:text-fg" onClick={finish}>
          {t('Passer', 'Skip')}
        </button>
        <div className="flex gap-2">
          {step > 0 && (
            <button className="btn h-9 px-4" onClick={() => setStep(step - 1)}>
              {t('Retour', 'Back')}
            </button>
          )}
          <button autoFocus className="btn-primary h-9 px-5" onClick={() => (last ? finish() : setStep(step + 1))}>
            {last ? t('Commencer à naviguer', 'Start browsing') : t('Continuer', 'Continue')}
          </button>
        </div>
      </footer>
    </div>
  );
}
