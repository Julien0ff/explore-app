/** Logo d'Explore : une aiguille de boussole. Elle tourne pendant les chargements. */
export function Compass({ size = 16, spinning = false, className = '' }: { size?: number; spinning?: boolean; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className={className}>
      <circle cx="12" cy="12" r="10.25" fill="none" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1.5" />
      <g className={spinning ? 'needle-spin' : undefined} style={{ transformOrigin: '12px 12px' }}>
        <path d="M12 3.6 14.6 12H9.4Z" fill="var(--accent)" />
        <path d="M12 20.4 9.4 12h5.2Z" fill="currentColor" fillOpacity="0.5" />
      </g>
      <circle cx="12" cy="12" r="1.3" fill="var(--base)" />
    </svg>
  );
}
