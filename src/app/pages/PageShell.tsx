import type { ReactNode } from 'react';

/** Mise en page commune des pages internes : titre, actions, contenu. */
export function PageShell({ title, actions, children, width = 'max-w-3xl' }: { title: string; actions?: ReactNode; children: ReactNode; width?: string }) {
  return (
    <div className={`mx-auto ${width} px-8 pt-10 pb-16`}>
      <header className="mb-6 flex items-center justify-between gap-4">
        <h1 className="text-[22px] font-semibold tracking-[-0.01em]">{title}</h1>
        <div className="flex items-center gap-2">{actions}</div>
      </header>
      {children}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-panel border border-dashed border-line px-6 py-12 text-center text-muted">{children}</div>;
}
