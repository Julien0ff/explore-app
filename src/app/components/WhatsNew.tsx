import { useEffect, useState } from 'react';
import { Sparkle } from '@phosphor-icons/react';
import { native, isTauri } from '../native';
import { useSettings, useT } from '../store/settings';
import { useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { notesToShow, notesUrl, type Notes } from '../lib/whatsNew';
import { Dialog } from './Overlays';
import { isMobile } from '../lib/platform';

/** Carte « Quoi de neuf », une fois, au premier lancement après une mise à jour. */
export function WhatsNew() {
  const t = useT();
  const lang = useSettings((s) => s.language);
  const [notes, setNotes] = useState<Notes | null>(null);

  useEffect(() => {
    if (!isTauri) return;
    void native.version().then((version) => {
      const { seenVersion, onboarded, set } = useSettings.getState();
      // Avant la 2.3.2, la version vue n'était pas notée : un utilisateur déjà installé vient d'être mis à jour.
      // Sur mobile, pas de premier lancement guidé : des onglets enregistrés trahissent une installation existante.
      const installed = onboarded || (isMobile && localStorage.getItem('explore:tabs') !== null);
      const shown = notesToShow(version, seenVersion ?? (installed ? 'avant' : null));
      if (shown) setNotes(shown);
      else if (seenVersion !== version) set({ seenVersion: version });
    });
  }, []);

  useEffect(() => {
    useUi.getState().cover('whatsnew', notes !== null);
    return () => useUi.getState().cover('whatsnew', false);
  }, [notes]);

  if (!notes) return null;
  const close = () => {
    useSettings.getState().set({ seenVersion: notes.version });
    setNotes(null);
  };
  return (
    <Dialog onClose={close} label={t('Quoi de neuf', 'What’s new')} width="w-[460px]">
      <div className="p-5">
        <div className="mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-accent">
          <Sparkle size={14} weight="fill" />
          {t('Quoi de neuf', 'What’s new')}
        </div>
        <h2 className="mb-3 text-lg font-semibold text-fg">Explore {notes.version}</h2>
        <ul className="space-y-2 text-[13px] leading-relaxed text-muted">
          {(lang === 'fr' ? notes.fr : notes.en).map((line) => (
            <li key={line} className="flex gap-2">
              <span className="mt-[7px] size-1.5 flex-none rounded-full bg-accent" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
        <div className="mt-5 flex justify-end gap-2">
          <button
            className="btn"
            onClick={() => {
              close();
              useTabs.getState().open(notesUrl(notes.version));
            }}
          >
            {t('Tous les détails', 'All the details')}
          </button>
          <button className="btn-primary" autoFocus onClick={close}>
            {t('Super', 'Great')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
