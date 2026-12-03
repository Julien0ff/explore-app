/**
 * Marque d'Explore : un cadran ouvert au nord-est, l'aiguille passe par l'ouverture.
 * Même dessin que branding/mark.svg. L'aiguille tourne pendant les chargements.
 */
export function Compass({
  size = 16,
  spinning = false,
  className = '',
  tone = 'ui',
}: {
  size?: number;
  spinning?: boolean;
  className?: string;
  tone?: 'ui' | 'brand';
}) {
  const brand = tone === 'brand';
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className={className}>
      <path
        d="M51.94 22.70A22 22 0 1 1 41.30 12.06"
        fill="none"
        stroke={brand ? 'var(--brand-ring)' : 'currentColor'}
        strokeOpacity={brand ? 1 : 0.55}
        strokeWidth={size < 20 ? 5.2 : 4.2}
        strokeLinecap="round"
      />
      <g className={spinning ? 'needle-spin' : undefined} style={{ transformOrigin: '32px 32px' }}>
        <path d="M51.8 12.2 32 32 28.89 28.89Z" fill={brand ? '#7aaaff' : 'var(--accent)'} />
        <path d="M51.8 12.2 35.11 35.11 32 32Z" fill={brand ? '#3f7ff5' : 'var(--accent)'} fillOpacity={brand ? 1 : 0.78} />
        <path d="M22.1 41.9 28.89 28.89 32 32Z" fill={brand ? 'var(--brand-south)' : 'currentColor'} fillOpacity={brand ? 1 : 0.5} />
        <path d="M22.1 41.9 32 32 35.11 35.11Z" fill={brand ? 'var(--brand-south)' : 'currentColor'} fillOpacity={brand ? 0.75 : 0.35} />
      </g>
      <circle cx="32" cy="32" r="2" fill="var(--base)" />
    </svg>
  );
}

/** Logo complet : la marque et le nom. */
export function Wordmark({ size = 22, className = '' }: { size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-[0.38em] ${className}`} style={{ fontSize: size }}>
      <Compass size={size * 1.18} tone="brand" />
      <span className="display font-[680] tracking-[-0.03em]">Explore</span>
    </span>
  );
}

/**
 * Graticule : méridiens et parallèles d'un globe vu de biais.
 * Fond des grandes surfaces vides (nouvel onglet, accueil, recherche).
 */
export function Graticule({ className = '' }: { className?: string }) {
  return (
    <svg className={`pointer-events-none absolute inset-0 size-full ${className}`} viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <g fill="none" stroke="var(--chart)" strokeOpacity="0.11" strokeWidth="1" vectorEffect="non-scaling-stroke">
        {[160, 330, 520, 740, 1000].map((rx) => (
          <ellipse key={rx} cx="900" cy="1180" rx={rx} ry="900" vectorEffect="non-scaling-stroke" />
        ))}
        {[420, 560, 690, 810].map((y, i) => (
          <path key={y} d={`M-50 ${y} Q600 ${y - 120 + i * 18} 1250 ${y}`} vectorEffect="non-scaling-stroke" />
        ))}
      </g>
    </svg>
  );
}
