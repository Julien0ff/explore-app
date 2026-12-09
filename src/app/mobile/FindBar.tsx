import { useEffect, useRef, useState } from 'react';
import { CaretDown, CaretUp, MagnifyingGlass, X } from '@phosphor-icons/react';
import { useT } from '../store/settings';
import { tabsMobile } from './bridge';

/**
 * Rechercher dans la page (Android) : prend la place de l'îlot, au-dessus du clavier. Les résultats
 * sont surlignés par la page elle-même ; la barre montre « 2 / 15 » et passe de l'un à l'autre.
 */
export function FindBar({ tabId, onClose }: { tabId: string; onClose: () => void }) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<{ active: number; count: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let off: (() => void) | undefined;
    let alive = true;
    void tabsMobile
      .on('found', ({ id, active, count }) => {
        if (id === tabId) setResult({ active, count });
      })
      .then((fn) => (alive ? (off = fn) : fn()));
    input.current?.focus();
    return () => {
      alive = false;
      off?.();
      void tabsMobile.findClear(tabId);
    };
  }, [tabId]);

  // La recherche suit la frappe, avec un court délai.
  useEffect(() => {
    const timer = window.setTimeout(() => void tabsMobile.find(tabId, query), 150);
    return () => window.clearTimeout(timer);
  }, [tabId, query]);

  const step = (forward: boolean) => void tabsMobile.findNext(tabId, forward);
  const none = query !== '' && result?.count === 0;

  return (
    <div className="m-island m-glass m-find" role="search">
      <MagnifyingGlass size={16} className="ml-2 flex-none text-faint" />
      <input
        ref={input}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') step(!e.shiftKey);
        }}
        enterKeyHint="search"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        placeholder={t('Rechercher dans la page', 'Find in page')}
        aria-label={t('Rechercher dans la page', 'Find in page')}
        className={`m-find-input ${none ? 'is-none' : ''}`}
      />
      {query !== '' && result && (
        <span className="flex-none px-1 text-[13px] text-muted tabular-nums" aria-live="polite">
          {result.count > 0 ? `${result.active} / ${result.count}` : t('Aucun', 'None')}
        </span>
      )}
      <button className="m-icon-btn" disabled={!result?.count} onClick={() => step(false)} aria-label={t('Précédent', 'Previous')}>
        <CaretUp size={18} />
      </button>
      <button className="m-icon-btn" disabled={!result?.count} onClick={() => step(true)} aria-label={t('Suivant', 'Next')}>
        <CaretDown size={18} />
      </button>
      <button className="m-icon-btn" onClick={onClose} aria-label={t('Fermer', 'Close')}>
        <X size={18} />
      </button>
    </div>
  );
}
