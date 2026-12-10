import { useMemo, useState } from 'react';
import {
  ArrowClockwise,
  Copy,
  DownloadSimple,
  File,
  FileArchive,
  FileAudio,
  FileImage,
  FilePdf,
  FileText,
  FileVideo,
  FolderOpen,
  MagnifyingGlass,
  Warning,
  X,
} from '@phosphor-icons/react';
import { native } from '../native';
import { useLibrary, type Download } from '../store/library';
import { useSettings, useT } from '../store/settings';
import { useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { downloadedPdfViewer, hostOf } from '../lib/url';
import { Empty, PageShell } from './PageShell';

const KINDS: [RegExp, typeof File][] = [
  [/\.(zip|rar|7z|tar|gz|bz2|xz|dmg|iso)$/i, FileArchive],
  [/\.(png|jpe?g|gif|webp|avif|svg|bmp|heic)$/i, FileImage],
  [/\.(mp4|mkv|webm|mov|avi)$/i, FileVideo],
  [/\.(mp3|flac|wav|ogg|m4a|opus)$/i, FileAudio],
  [/\.pdf$/i, FilePdf],
  [/\.(txt|md|csv|json|docx?|odt|rtf)$/i, FileText],
];

function iconFor(name: string) {
  return KINDS.find(([re]) => re.test(name))?.[1] ?? File;
}

function formatSize(bytes: number, locale: string) {
  const units = ['o', 'Ko', 'Mo', 'Go'];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toLocaleString(locale, { maximumFractionDigits: i ? 1 : 0 })} ${units[i]}`;
}

export default function DownloadsPage() {
  const t = useT();
  const lang = useSettings((s) => s.language);
  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB';
  const downloads = useLibrary((s) => s.downloads);
  const { clearDownloads, removeDownload } = useLibrary();
  const open = useTabs((s) => s.open);
  const notify = useUi((s) => s.notify);
  const [query, setQuery] = useState('');
  const [now] = useState(() => Date.now());

  const groups = useMemo(() => {
    const q = query.toLowerCase();
    const list = q ? downloads.filter((d) => d.filename.toLowerCase().includes(q) || d.url.toLowerCase().includes(q)) : downloads;
    const today = new Date(now).toDateString();
    const yesterday = new Date(now - 864e5).toDateString();
    const out = new Map<string, Download[]>();
    for (const d of list) {
      const day = new Date(d.startedAt);
      const key =
        day.toDateString() === today
          ? t("Aujourd'hui", 'Today')
          : day.toDateString() === yesterday
            ? t('Hier', 'Yesterday')
            : day.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
      if (!out.has(key)) out.set(key, []);
      out.get(key)!.push(d);
    }
    return [...out.entries()];
  }, [downloads, query, locale, t, now]);

  const openFile = (d: Download) => {
    if (!d.path) return;
    const viewer = useSettings.getState().pdfViewer ? downloadedPdfViewer(d.path, d.filename) : null;
    if (viewer) return void open(viewer);
    return native.openPath(d.path).catch(() => notify(t('Fichier introuvable : il a peut-être été déplacé ou supprimé.', 'File not found: it may have been moved or deleted.')));
  };

  return (
    <PageShell
      title={t('Téléchargements', 'Downloads')}
      actions={
        downloads.some((d) => d.state !== 'progressing') && (
          <button className="btn" onClick={clearDownloads}>
            {t('Effacer la liste', 'Clear list')}
          </button>
        )
      }
    >
      {downloads.length > 0 && (
        <label className="mb-6 flex h-9 items-center gap-2 rounded-ctl border border-line bg-surface px-3 focus-within:border-accent">
          <MagnifyingGlass size={14} className="text-faint" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Rechercher un fichier', 'Search files')} className="flex-1 bg-transparent outline-none placeholder:text-faint" />
        </label>
      )}
      {groups.length === 0 ? (
        <Empty>{query ? t('Aucun fichier ne correspond.', 'No matching files.') : t('Les fichiers que vous téléchargez apparaîtront ici.', 'Files you download will show up here.')}</Empty>
      ) : (
        groups.map(([day, items]) => (
          <section key={day} className="mb-6">
            <h2 className="mb-1 px-2 text-muted first-letter:uppercase">{day}</h2>
            {items.map((d) => {
              const Icon = d.state === 'failed' ? Warning : d.state === 'progressing' ? DownloadSimple : iconFor(d.filename);
              const details = [
                hostOf(d.url),
                d.state === 'progressing' ? t('en cours…', 'downloading…') : d.state === 'failed' ? t('échec', 'failed') : d.size != null && formatSize(d.size, locale),
                new Date(d.startedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
              ].filter(Boolean);
              return (
                <div key={`${d.url}-${d.startedAt}`} className="group flex items-center gap-3 rounded-ctl px-2 py-2 hover:bg-hover">
                  <div className={`flex size-9 shrink-0 items-center justify-center rounded-ctl bg-raised ${d.state === 'failed' ? 'text-danger' : 'text-muted'}`}>
                    <Icon size={17} />
                  </div>
                  <button className="min-w-0 flex-1 text-left disabled:cursor-default" disabled={d.state !== 'completed' || !d.path} onClick={() => openFile(d)}>
                    <div className={`truncate ${d.state === 'failed' ? 'text-muted line-through' : 'text-fg'}`}>{d.filename || hostOf(d.url)}</div>
                    <div className="truncate text-xs text-faint">{details.join(' · ')}</div>
                    {d.state === 'progressing' && (
                      <div className="mt-1.5 h-0.5 overflow-hidden rounded bg-line">
                        <div className="h-full w-1/3 animate-pulse bg-accent" />
                      </div>
                    )}
                  </button>
                  <div className="flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                    {/* Android : le fichier est dans Téléchargements, pas de dossier à montrer. */}
                    {d.state === 'completed' && d.path && !d.path.startsWith('download:') && !d.path.startsWith('content:') && (
                      <button className="btn-icon" title={t('Afficher dans le dossier', 'Show in folder')} onClick={() => void native.reveal(d.path!)}>
                        <FolderOpen size={14} />
                      </button>
                    )}
                    {d.state === 'failed' && (
                      <button className="btn-icon" title={t('Réessayer', 'Retry')} onClick={() => open(d.url)}>
                        <ArrowClockwise size={14} />
                      </button>
                    )}
                    <button
                      className="btn-icon"
                      title={t('Copier le lien', 'Copy link')}
                      onClick={() => void navigator.clipboard.writeText(d.url).then(() => notify(t('Lien copié', 'Link copied')))}
                    >
                      <Copy size={14} />
                    </button>
                    {d.state !== 'progressing' && (
                      <button className="btn-icon" title={t('Retirer de la liste', 'Remove from list')} onClick={() => removeDownload(d.startedAt, d.url)}>
                        <X size={14} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </section>
        ))
      )}
    </PageShell>
  );
}
