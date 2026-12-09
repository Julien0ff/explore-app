import { ArrowSquareOut, Copy, DownloadSimple, EyeSlash, ImageSquare, Plus, ShareNetwork, SquaresFour } from '@phosphor-icons/react';
import { Favicon } from '../components/Favicon';
import { hostOf } from '../lib/url';
import { useT } from '../store/settings';
import { useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { tabsMobile } from './bridge';
import { openers } from './popups';

export type Pressed = { id: string; url: string | null; title: string | null; image: string | null };

/** Appui long sur un lien ou une image (Android) : ouvrir, en arrière-plan, en privé, copier, partager, télécharger. */
export function LinkSheet({ pressed, onClose }: { pressed: Pressed; onClose: () => void }) {
  const t = useT();
  const source = useTabs((s) => s.tabs.find((x) => x.id === pressed.id));
  const isPrivate = source?.isPrivate ?? false;
  const run = (fn: () => void) => () => {
    fn();
    onClose();
  };
  const openTab = (url: string, opts: { focus?: boolean; isPrivate?: boolean }) => {
    const id = useTabs.getState().open(url, { after: pressed.id, isPrivate: opts.isPrivate ?? isPrivate, focus: opts.focus ?? true });
    // Le retour Android depuis ce nouvel onglet ramène à la page d'origine.
    if (opts.focus !== false) openers.set(id, pressed.id);
    if (opts.focus === false) useUi.getState().notify(t('Ouvert en arrière-plan', 'Opened in background'));
  };
  const copy = (text: string) =>
    void navigator.clipboard?.writeText(text).then(
      () => useUi.getState().notify(t('Lien copié', 'Link copied')),
      () => undefined,
    );

  const link = pressed.url;
  const image = pressed.image;
  const items: { icon: React.ReactNode; label: string; onSelect: () => void }[] = [
    ...(link
      ? [
          { icon: <Plus size={20} />, label: t('Ouvrir dans un nouvel onglet', 'Open in new tab'), onSelect: run(() => openTab(link, {})) },
          { icon: <SquaresFour size={20} />, label: t('Ouvrir en arrière-plan', 'Open in background'), onSelect: run(() => openTab(link, { focus: false })) },
          ...(isPrivate ? [] : [{ icon: <EyeSlash size={20} />, label: t('Ouvrir dans un onglet privé', 'Open in private tab'), onSelect: run(() => openTab(link, { isPrivate: true })) }]),
          { icon: <Copy size={20} />, label: t('Copier le lien', 'Copy link'), onSelect: run(() => copy(link)) },
          { icon: <ShareNetwork size={20} />, label: t('Partager le lien', 'Share link'), onSelect: run(() => void tabsMobile.share(link, pressed.title ?? '')) },
        ]
      : []),
    ...(image
      ? [
          { icon: <ImageSquare size={20} />, label: t('Ouvrir l’image', 'Open image'), onSelect: run(() => openTab(image, {})) },
          { icon: <DownloadSimple size={20} />, label: t('Télécharger l’image', 'Download image'), onSelect: run(() => void tabsMobile.download(pressed.id, image)) },
          { icon: <ArrowSquareOut size={20} />, label: t('Copier l’adresse de l’image', 'Copy image address'), onSelect: run(() => copy(image)) },
        ]
      : []),
  ];
  const shown = link ?? image ?? '';

  return (
    <>
      <div className="m-backdrop" onClick={onClose} />
      <div className="m-sheet m-glass m-menu m-link-sheet" role="menu" aria-label={pressed.title ?? shown}>
        <div className="m-link-head">
          <Favicon url={shown} size={18} />
          <span className="min-w-0 flex-1">
            {pressed.title && <span className="block truncate font-semibold text-fg">{pressed.title}</span>}
            <span className="block truncate text-[13px] text-muted">{link ? link : hostOf(shown)}</span>
          </span>
        </div>
        {items.map((a) => (
          <button key={a.label} role="menuitem" className="m-menu-item" onClick={a.onSelect}>
            {a.icon}
            <span>{a.label}</span>
          </button>
        ))}
      </div>
    </>
  );
}
