import { ArrowLeft, DotsThreeVertical, EyeSlash, LockSimple, MagnifyingGlass, X } from '@phosphor-icons/react';
import { useT } from '../store/settings';
import { splitForDisplay } from '../lib/url';
import { usePageLabel } from './pageLabel';
import { PillContent } from './Pill';
import { useSwipe } from './useSwipe';
import { useToast } from '../hooks/useToast';

type Props = {
  url: string;
  count: number;
  isPrivate: boolean;
  loading: boolean;
  shrinking: boolean;
  growing: boolean;
  /** Au-dessus d'une page interne : l'îlot est placé par la page elle-même (vue plein écran). */
  docked: boolean;
  pillWidth: number;
  /** Rien derrière (l'accueil) : le bouton retour est grisé. */
  backIdle?: boolean;
  onBack: () => void;
  onAddress: () => void;
  onTabs: () => void;
  onMenu: () => void;
  onSwipe: (step: 1 | -1) => void;
};

/** Îlot du bas : retour, adresse, compteur d'onglets, menu. Il remplit sa vue (taillée par le plugin). */
export function Island(p: Props) {
  const t = useT();
  const label = usePageLabel()(p.url);
  const { host, secure } = splitForDisplay(p.url);
  const internal = p.url.startsWith('explore://');
  const swipe = useSwipe(p.onSwipe);
  // Sur un site, la vue de l'interface n'est que l'îlot : les notifications s'y affichent, par-dessus l'adresse.
  const { toast, close } = useToast();
  const message = !p.docked ? toast : null;
  const cls = ['m-island', 'm-glass', p.docked && 'is-docked', p.loading && 'is-loading', p.shrinking ? 'is-shrinking' : p.growing ? 'is-growing' : '']
    .filter(Boolean)
    .join(' ');
  return (
    <div className={cls} style={{ ['--pill-w' as string]: `${p.pillWidth}px` }} {...swipe.handlers}>
      <button className="m-icon-btn" disabled={p.backIdle} onClick={() => !swipe.consumed() && p.onBack()} aria-label={t('Retour', 'Back')}>
        <ArrowLeft size={20} />
      </button>
      <button className="m-address" onClick={() => !swipe.consumed() && p.onAddress()} aria-label={t('Adresse', 'Address')}>
        {p.isPrivate && <EyeSlash size={14} className="flex-none text-muted" />}
        {internal && !label ? (
          <>
            <MagnifyingGlass size={14} className="flex-none text-faint" />
            <span className="truncate text-faint">{t('Recherche ou adresse', 'Search or address')}</span>
          </>
        ) : (
          <>
            {secure && !internal && <LockSimple size={14} className="flex-none text-muted" />}
            <span className="truncate">{label ?? host}</span>
          </>
        )}
      </button>
      <button className="m-icon-btn" onClick={() => !swipe.consumed() && p.onTabs()} aria-label={t(`${p.count} onglets`, `${p.count} tabs`)}>
        <span className="m-count">{p.count}</span>
      </button>
      <button className="m-icon-btn" onClick={() => !swipe.consumed() && p.onMenu()} aria-label={t('Menu', 'Menu')}>
        <DotsThreeVertical size={20} />
      </button>
      {message && (
        <div key={message.key} role="status" className="m-island-toast">
          <span className="min-w-0 flex-1 truncate">{message.text}</span>
          {message.action && (
            <button
              className="btn-primary h-8 flex-none px-3 text-xs"
              onClick={() => {
                message.action!.run();
                close();
              }}
            >
              {message.action.label}
            </button>
          )}
          <button className="m-icon-btn flex-none" aria-label={t('Fermer', 'Close')} onClick={close}>
            <X size={16} />
          </button>
        </div>
      )}
      {/* Mesure de la pastille : sa largeur fixe la taille de la vue une fois rétractée. */}
      <span
        aria-hidden
        className="m-pill-measure m-pill-row"
        style={{
          position: 'absolute',
          visibility: 'hidden',
          pointerEvents: 'none',
        }}
      >
        <PillContent host={label ?? host} count={p.count} isPrivate={p.isPrivate} />
      </span>
    </div>
  );
}
