// @ts-nocheck — ancienne interface (mobile), voir src/legacy/entry.tsx
import { clsx } from 'clsx';

interface LogoProps {
  className?: string;
}

/** Marque Explore (même dessin que branding/mark.svg). */
export function Logo({ className }: LogoProps) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={clsx('shrink-0', className || 'w-8 h-8')}>
      <path d="M51.94 22.70A22 22 0 1 1 41.30 12.06" fill="none" stroke="#c9d6ee" strokeWidth="4.2" strokeLinecap="round"/>
          <path d="M51.8 12.2 32 32 28.89 28.89Z" fill="#7aaaff"/>
          <path d="M51.8 12.2 35.11 35.11 32 32Z" fill="#3f7ff5"/>
          <path d="M22.1 41.9 28.89 28.89 32 32Z" fill="#7486a8"/>
          <path d="M22.1 41.9 32 32 35.11 35.11Z" fill="#5d6f92"/>
          <circle cx="32" cy="32" r="1.9" fill="#0d1630"/>
    </svg>
  );
}
