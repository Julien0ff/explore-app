import { ArrowLeft, DotsThreeVertical, LockSimple } from '@phosphor-icons/react';
import { forwardRef } from 'react';
import { splitForDisplay } from '../lib/url';
import { PillContent } from './Pill';

type Props = { url: string; count: number; shrinking: boolean; pillWidth: number; onBack: () => void; onAddress: () => void };

/** Îlot du bas : retour, adresse, compteur d'onglets, menu. Il remplit sa vue (taillée par le plugin). */
export const Island = forwardRef<HTMLSpanElement, Props>(function Island({ url, count, shrinking, pillWidth, onBack, onAddress }, measure) {
  const { host, secure } = splitForDisplay(url);
  return (
    <div className={`m-island m-glass ${shrinking ? 'is-shrinking' : ''}`} style={{ ['--pill-w' as string]: `${pillWidth}px` }}>
      <button className="m-icon-btn" onClick={onBack} aria-label="Retour">
        <ArrowLeft size={20} />
      </button>
      <button className="m-address" onClick={onAddress} aria-label="Adresse">
        {secure && <LockSimple size={14} className="text-muted" />}
        <span className="truncate">{host || 'Explore'}</span>
      </button>
      <span className="m-icon-btn" aria-label={`${count} onglet${count > 1 ? 's' : ''}`}>
        <span className="m-count">{count}</span>
      </span>
      <button className="m-icon-btn" aria-label="Menu">
        <DotsThreeVertical size={20} />
      </button>
      {/* Mesure de la pastille : sa largeur fixe la taille de la vue une fois rétractée. */}
      <span ref={measure} aria-hidden className="m-pill-measure" style={{ position: 'absolute', visibility: 'hidden', display: 'flex', alignItems: 'center', gap: 6, padding: '0 12px', fontSize: 13, whiteSpace: 'nowrap' }}>
        <PillContent host={host} count={count} />
      </span>
    </div>
  );
});
