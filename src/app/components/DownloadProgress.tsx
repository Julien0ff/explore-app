import { formatSize } from '../lib/format';
import { useProgress } from '../store/progress';
import { useT } from '../store/settings';

/** Avancement d'un téléchargement : octets reçus et vitesse quand le moteur web les donne. */
export function DownloadProgress({ url }: { url: string }) {
  const t = useT();
  const progress = useProgress((s) => s.byUrl[url]);
  const locale = t('fr-FR', 'en-GB');
  const percent = progress?.total ? Math.min(100, (progress.received / progress.total) * 100) : null;
  const received = progress && formatSize(progress.received, locale);
  const details = [
    !progress
      ? t('En cours…', 'Downloading…')
      : progress.total
        ? t(`${received} sur ${formatSize(progress.total, locale)}`, `${received} of ${formatSize(progress.total, locale)}`)
        : received,
    progress?.speed != null && `${formatSize(progress.speed, locale)}/s`,
    // Les serveurs VPN sont publics et souvent lents : on dit d'où vient la lenteur.
    localStorage.getItem('explore:vpn') && t('par le VPN', 'through the VPN'),
  ].filter(Boolean);
  return (
    <>
      <div className="truncate text-xs text-faint tabular-nums">{details.join(' · ')}</div>
      <div className="mt-1.5 h-0.5 overflow-hidden rounded bg-line">
        <div
          className={`h-full bg-accent ${percent === null ? 'w-1/3 animate-pulse' : 'transition-[width] duration-500'}`}
          style={percent === null ? undefined : { width: `${percent}%` }}
        />
      </div>
    </>
  );
}
