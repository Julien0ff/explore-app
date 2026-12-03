import { useMemo, useState } from 'react';
import { ArrowSquareIn, CaretRight, DotsThree, Folder, FolderPlus, MagnifyingGlass } from '@phosphor-icons/react';
import { native } from '../native';
import { useLibrary, type Bookmark } from '../store/library';
import { useSettings, useT } from '../store/settings';
import { useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { parseBookmarksHtml } from '../lib/bookmarks';
import { splitForDisplay } from '../lib/url';
import { Favicon } from '../components/Favicon';
import { useMenu } from '../hooks/useMenu';
import type { MenuEntry } from '../components/Menu';
import { Switch } from '../components/SidePanel';
import { Empty, PageShell } from './PageShell';

export default function BookmarksPage() {
  const t = useT();
  const bookmarks = useLibrary((s) => s.bookmarks);
  const lib = useLibrary();
  const open = useTabs((s) => s.open);
  const { ask, notify } = useUi();
  const settings = useSettings();
  const menu = useMenu();
  const [folder, setFolder] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const path = useMemo(() => {
    const out: Bookmark[] = [];
    let cur = bookmarks.find((b) => b.id === folder);
    while (cur) {
      out.unshift(cur);
      cur = bookmarks.find((b) => b.id === cur!.parentId);
    }
    return out;
  }, [bookmarks, folder]);

  const shown = useMemo(() => {
    const q = query.toLowerCase();
    const list = q ? bookmarks.filter((b) => !b.folder && (b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q))) : bookmarks.filter((b) => b.parentId === folder);
    return [...list].sort((a, b) => Number(b.folder) - Number(a.folder) || a.title.localeCompare(b.title));
  }, [bookmarks, folder, query]);

  const folders = bookmarks.filter((b) => b.folder);

  const newFolder = () =>
    ask({
      title: t('Nouveau dossier', 'New folder'),
      confirm: t('Créer', 'Create'),
      input: { placeholder: t('Nom du dossier', 'Folder name'), value: '' },
      onConfirm: (title) => title?.trim() && lib.addBookmark({ title: title.trim(), url: '', parentId: folder, folder: true }),
    });

  const importFile = async () => {
    const html = await native.importBookmarks();
    if (!html) return;
    const items = parseBookmarksHtml(html);
    if (!items.length) return notify(t('Aucun favori trouvé dans ce fichier.', 'No bookmarks found in that file.'));
    const rootId = crypto.randomUUID();
    lib.importBookmarks([
      { id: rootId, title: t('Importés', 'Imported'), url: '', parentId: null, folder: true },
      ...items.map((b) => ({ ...b, parentId: b.parentId ?? rootId })),
    ]);
    notify(t(`${items.filter((b) => !b.folder).length} favoris importés`, `${items.filter((b) => !b.folder).length} bookmarks imported`));
  };

  const itemMenu = (e: React.MouseEvent, b: Bookmark) => {
    e.preventDefault();
    e.stopPropagation();
    const moveTargets: MenuEntry[] = [
      ...(b.parentId ? [{ label: t('Déplacer à la racine', 'Move to top level'), onSelect: () => lib.updateBookmark(b.id, { parentId: null }) }] : []),
      ...folders
        .filter((f) => f.id !== b.id && f.id !== b.parentId)
        .slice(0, 12)
        .map((f) => ({ label: t(`Déplacer dans « ${f.title} »`, `Move to “${f.title}”`), icon: <Folder size={14} />, onSelect: () => lib.updateBookmark(b.id, { parentId: f.id }) })),
    ];
    menu.open(e.clientX, e.clientY, [
      ...(!b.folder ? [{ label: t('Ouvrir dans un nouvel onglet', 'Open in new tab'), onSelect: () => open(b.url) }] : []),
      {
        label: t('Renommer', 'Rename'),
        onSelect: () =>
          ask({
            title: t('Renommer', 'Rename'),
            confirm: t('Renommer', 'Rename'),
            input: { placeholder: b.title, value: b.title },
            onConfirm: (title) => title?.trim() && lib.updateBookmark(b.id, { title: title.trim() }),
          }),
      },
      ...(moveTargets.length ? ['separator' as const, ...moveTargets] : []),
      'separator',
      { label: t('Supprimer', 'Delete'), danger: true, onSelect: () => lib.removeBookmark(b.id) },
    ]);
  };

  return (
    <PageShell
      title={t('Favoris', 'Bookmarks')}
      actions={
        <>
          <button className="btn" onClick={importFile}>
            <ArrowSquareIn size={14} /> {t('Importer', 'Import')}
          </button>
          <button className="btn" onClick={newFolder}>
            <FolderPlus size={14} /> {t('Nouveau dossier', 'New folder')}
          </button>
        </>
      }
    >
      <div className="mb-5 flex items-center gap-4">
        <label className="flex h-9 flex-1 items-center gap-2 rounded-ctl border border-line bg-surface px-3 focus-within:border-accent">
          <MagnifyingGlass size={14} className="text-faint" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Rechercher dans les favoris', 'Search bookmarks')} className="flex-1 bg-transparent outline-none placeholder:text-faint" />
        </label>
        <label className="flex items-center gap-2 text-muted">
          <Switch checked={settings.showBookmarksBar} onChange={(v) => settings.set({ showBookmarksBar: v })} label={t('Barre de favoris', 'Bookmarks bar')} />
          {t('Barre de favoris', 'Bookmarks bar')}
        </label>
      </div>

      {!query && (
        <nav className="mb-3 flex items-center gap-1 text-muted" aria-label={t('Dossier', 'Folder')}>
          <button className="rounded-ctl px-1.5 py-0.5 hover:bg-hover hover:text-fg" onClick={() => setFolder(null)}>
            {t('Tous les favoris', 'All bookmarks')}
          </button>
          {path.map((f) => (
            <span key={f.id} className="flex items-center gap-1">
              <CaretRight size={13} className="text-faint" />
              <button className="rounded-ctl px-1.5 py-0.5 hover:bg-hover hover:text-fg" onClick={() => setFolder(f.id)}>
                {f.title}
              </button>
            </span>
          ))}
        </nav>
      )}

      {shown.length === 0 ? (
        <Empty>
          {query
            ? t('Aucun favori ne correspond.', 'No matching bookmarks.')
            : t('Cliquez sur l’étoile de la barre d’adresse pour garder une page ici, ou importez les favoris d’un autre navigateur.', 'Click the star in the address bar to keep a page here, or import bookmarks from another browser.')}
        </Empty>
      ) : (
        <ul>
          {shown.map((b) => (
            <li
              key={b.id}
              onContextMenu={(e) => itemMenu(e, b)}
              className="group flex h-9 items-center gap-3 rounded-ctl px-2 hover:bg-hover"
            >
              {b.folder ? <Folder size={15} className="text-muted" /> : <Favicon url={b.url} size={15} />}
              <button className="flex min-w-0 flex-1 items-baseline gap-3 text-left" onClick={() => (b.folder ? (setFolder(b.id), setQuery('')) : open(b.url))}>
                <span className="truncate text-fg">{b.title}</span>
                {b.folder ? (
                  <span className="text-faint tabular-nums">{bookmarks.filter((x) => x.parentId === b.id).length}</span>
                ) : (
                  <span className="truncate text-faint">{splitForDisplay(b.url).host}</span>
                )}
              </button>
              <button className="btn-icon size-6 opacity-0 group-hover:opacity-100" title={t('Options', 'Options')} onClick={(e) => itemMenu(e, b)}>
                <DotsThree size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {menu.node}
    </PageShell>
  );
}
