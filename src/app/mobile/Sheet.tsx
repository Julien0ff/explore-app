import { useEffect, useState } from 'react';
import { useSettings, useT } from '../store/settings';
import { resolveInput } from '../lib/url';

/** Panneau d'adresse, plein écran au-dessus du site ; reste au-dessus du clavier. */
export function Sheet({ url, onGo, onClose }: { url: string; onGo: (url: string) => void; onClose: () => void }) {
  const t = useT();
  const engine = useSettings((s) => s.searchEngine);
  const [text, setText] = useState(url);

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

  return (
    <>
      <div className="m-backdrop" onClick={onClose} />
      <form
        className="m-sheet m-glass"
        onSubmit={(e) => {
          e.preventDefault();
          const target = resolveInput(text, engine);
          if (/^https?:/.test(target)) onGo(target);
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
          placeholder={t('Rechercher ou saisir une adresse', 'Search or enter an address')}
          aria-label={t('Adresse', 'Address')}
        />
      </form>
    </>
  );
}
