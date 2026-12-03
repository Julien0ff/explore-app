import { Folder } from '@phosphor-icons/react';
import { useLibrary, type Bookmark } from '../store/library';
import { useT } from '../store/settings';
import { useActiveTab, useTabs } from '../store/tabs';
import { Favicon } from './Favicon';
import { useMenu } from '../hooks/useMenu';

export function BookmarksBar() {
  const t = useT();
  const bookmarks = useLibrary((s) => s.bookmarks);
  const remove = useLibrary((s) => s.removeBookmark);
  const tab = useActiveTab();
  const { load, open } = useTabs();
  const menu = useMenu();
  const top = bookmarks.filter((b) => b.parentId === null);

  const openFolder = (e: React.MouseEvent, folder: Bookmark) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const children = bookmarks.filter((b) => b.parentId === folder.id && !b.folder);
    menu.open(
      r.left,
      r.bottom + 4,
      children.length
        ? children.map((b) => ({ label: b.title, icon: <Favicon url={b.url} size={14} />, onSelect: () => load(tab.id, b.url) }))
        : [{ label: t('Dossier vide', 'Empty folder'), disabled: true, onSelect: () => {} }],
    );
  };

  return (
    <div className="flex h-8 shrink-0 items-center gap-0.5 overflow-hidden px-2">
      {top.length === 0 && <span className="px-2 text-faint">{t('Ajoutez des favoris avec l’étoile de la barre d’adresse.', 'Add bookmarks with the star in the address bar.')}</span>}
      {top.map((b) => (
        <button
          key={b.id}
          title={b.folder ? b.title : b.url}
          onClick={(e) => (b.folder ? openFolder(e, b) : load(tab.id, b.url))}
          onAuxClick={(e) => e.button === 1 && !b.folder && open(b.url, { focus: false })}
          onContextMenu={(e) => {
            e.preventDefault();
            menu.open(e.clientX, e.clientY, [
              ...(!b.folder ? [{ label: t('Ouvrir dans un nouvel onglet', 'Open in new tab'), onSelect: () => open(b.url) }] : []),
              { label: t('Supprimer', 'Delete'), danger: true, onSelect: () => remove(b.id) },
            ]);
          }}
          className="flex h-6 max-w-44 shrink-0 items-center gap-1.5 rounded-ctl px-2 text-muted hover:bg-hover hover:text-fg"
        >
          {b.folder ? <Folder size={13} /> : <Favicon url={b.url} size={13} />}
          <span className="truncate">{b.title}</span>
        </button>
      ))}
      {menu.node}
    </div>
  );
}
