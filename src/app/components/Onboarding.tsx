import { useState } from 'react';
import { ACCENTS, useSettings, useT, type Accent, type TabPosition } from '../store/settings';
import { SEARCH_ENGINES, type SearchEngine } from '../lib/url';
import { Compass } from './Compass';
import { Dialog } from './Overlays';

function Choice<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          aria-pressed={value === o.id}
          className={`h-8 rounded-ctl border px-3 ${value === o.id ? 'border-accent bg-accent-soft text-fg' : 'border-line text-muted hover:border-line-strong hover:text-fg'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Premier lancement : trois réglages qui changent vraiment l'usage, puis on navigue. */
export function Onboarding() {
  const s = useSettings();
  const t = useT();
  const [step, setStep] = useState(0);
  if (s.onboarded) return null;
  const finish = () => s.set({ onboarded: true });

  const steps = [
    <>
      <h3 className="text-muted">{t('Langue', 'Language')}</h3>
      <Choice value={s.language} onChange={(language) => s.set({ language })} options={[{ id: 'fr', label: 'Français' }, { id: 'en', label: 'English' }]} />
      <h3 className="text-muted">{t('Apparence', 'Appearance')}</h3>
      <Choice
        value={s.mode}
        onChange={(mode) => s.set({ mode, themeId: null })}
        options={[
          { id: 'dark', label: t('Sombre', 'Dark') },
          { id: 'light', label: t('Clair', 'Light') },
          { id: 'system', label: t('Comme le système', 'Match system') },
        ]}
      />
      <h3 className="text-muted">{t("Couleur d'accent", 'Accent colour')}</h3>
      <div className="flex gap-2">
        {(Object.keys(ACCENTS) as Accent[]).map((a) => (
          <button
            key={a}
            title={ACCENTS[a][s.language]}
            aria-pressed={s.accent === a}
            onClick={() => s.set({ accent: a })}
            className={`size-7 rounded-full ring-offset-2 ring-offset-surface ${s.accent === a ? 'ring-2 ring-fg' : ''}`}
            style={{ background: ACCENTS[a].dark }}
          />
        ))}
      </div>
    </>,
    <>
      <h3 className="text-muted">{t('Position des onglets', 'Tab position')}</h3>
      <Choice<TabPosition>
        value={s.tabPosition}
        onChange={(tabPosition) => s.set({ tabPosition })}
        options={[
          { id: 'left', label: t('À gauche', 'Left') },
          { id: 'top', label: t('En haut', 'Top') },
          { id: 'right', label: t('À droite', 'Right') },
          { id: 'bottom', label: t('En bas', 'Bottom') },
        ]}
      />
      <h3 className="text-muted">{t('Moteur de recherche', 'Search engine')}</h3>
      <Choice<SearchEngine>
        value={s.searchEngine}
        onChange={(searchEngine) => s.set({ searchEngine })}
        options={(Object.keys(SEARCH_ENGINES) as SearchEngine[]).filter((e) => e !== 'explore').map((id) => ({ id, label: SEARCH_ENGINES[id].name }))}
      />
    </>,
  ];

  return (
    <Dialog onClose={finish} label="Explore" width="w-[480px]">
      <div className="flex flex-col gap-3 p-6">
        <div className="mb-2 flex items-center gap-3">
          <Compass size={28} className="text-muted" />
          <div>
            <h2 className="text-[17px] font-semibold">{t('Bienvenue dans Explore', 'Welcome to Explore')}</h2>
            <p className="text-muted">{t('Réglez l’essentiel, le reste est dans les réglages.', 'Set the basics; everything else is in Settings.')}</p>
          </div>
        </div>
        {steps[step]}
        <div className="mt-4 flex items-center justify-between">
          <span className="text-faint tabular-nums">
            {step + 1} / {steps.length}
          </span>
          <div className="flex gap-2">
            {step > 0 && (
              <button className="btn" onClick={() => setStep(step - 1)}>
                {t('Retour', 'Back')}
              </button>
            )}
            <button className="btn-primary" onClick={() => (step < steps.length - 1 ? setStep(step + 1) : finish())}>
              {step < steps.length - 1 ? t('Continuer', 'Continue') : t('Commencer à naviguer', 'Start browsing')}
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
