import { useEffect, useState } from 'react';
import { DownloadSimple, FolderOpen, Shield, ShieldSlash, Warning, X } from '@phosphor-icons/react';
import { native } from '../native';
import { useLibrary } from '../store/library';
import { useSettings, useT } from '../store/settings';
import { shieldOffFor, siteKey, toggleSite } from '../lib/shieldSites';
import { useActiveTab, useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { useShield } from '../hooks/useShield';

import { downloadedPdfViewer, hostOf, isInternal } from '../lib/url';

/** Les PDF s'ouvrent dans le lecteur d'Explore, le reste avec l'application du système. */
function openDownload(path: string, filename: string) {
  const viewer = useSettings.getState().pdfViewer ? downloadedPdfViewer(path, filename) : null;
  if (viewer) useTabs.getState().open(viewer);
  else void native.openPath(path);
}

/** Panneaux latéraux : ils réduisent la zone web au lieu de la recouvrir. */
export function SidePanel() {
  const panel = useUi((s) => s.panel);
  const setPanel = useUi((s) => s.setPanel);
  const t = useT();
  if (panel !== 'downloads' && panel !== 'shield') return null;
  return (
    <aside className="panel-in flex w-80 shrink-0 flex-col border-l border-line bg-surface" aria-label={panel}>
      <header className="flex h-11 shrink-0 items-center justify-between pr-2 pl-4">
        <h2 className="font-medium">{panel === 'downloads' ? t('Téléchargements', 'Downloads') : t('Bouclier', 'Shield')}</h2>
        <button className="btn-icon" onClick={() => setPanel(null)} title={t('Fermer', 'Close')}>
          <X size={15} />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">{panel === 'downloads' ? <DownloadsList /> : <ShieldPanel />}</div>
    </aside>
  );
}

export function DownloadsList({ limit }: { limit?: number }) {
  const t = useT();
  const downloads = useLibrary((s) => s.downloads);
  const clear = useLibrary((s) => s.clearDownloads);
  const shown = limit ? downloads.slice(0, limit) : downloads;

  if (!downloads.length)
    return (
      <div className="px-4 py-10 text-center text-muted">
        <DownloadSimple size={20} className="mx-auto mb-3 text-faint" />
        {t('Les fichiers que vous téléchargez apparaîtront ici.', 'Files you download will show up here.')}
      </div>
    );

  return (
    <div className="flex flex-col px-2 pb-3">
      {shown.map((d) => (
        <div key={`${d.url}-${d.startedAt}`} className="group flex items-center gap-3 rounded-ctl px-2 py-2 hover:bg-hover">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-ctl bg-raised text-muted">
            {d.state === 'failed' ? <Warning size={15} className="text-danger" /> : <DownloadSimple size={15} />}
          </div>
          <button className="min-w-0 flex-1 text-left" disabled={d.state !== 'completed' || !d.path} onClick={() => d.path && openDownload(d.path, d.filename)}>
            <div className="truncate text-fg">{d.filename || hostOf(d.url)}</div>
            <div className="text-xs text-faint">
              {d.state === 'progressing'
                ? t('En cours…', 'Downloading…')
                : d.state === 'failed'
                  ? t('Échec du téléchargement', 'Download failed')
                  : `${hostOf(d.url)} · ${new Date(d.startedAt).toLocaleDateString()}`}
            </div>
            {d.state === 'progressing' && (
              <div className="mt-1.5 h-0.5 overflow-hidden rounded bg-line">
                <div className="h-full w-1/3 animate-pulse bg-accent" />
              </div>
            )}
          </button>
          {d.state === 'completed' && d.path && (
            <button className="btn-icon opacity-0 group-hover:opacity-100" title={t('Afficher dans le dossier', 'Show in folder')} onClick={() => native.reveal(d.path!)}>
              <FolderOpen size={14} />
            </button>
          )}
        </div>
      ))}
      <div className="mt-2 flex gap-2 px-2">
        <button className="btn" onClick={clear}>
          {t('Effacer la liste', 'Clear list')}
        </button>
        {limit && downloads.length > limit && (
          <button className="btn" onClick={() => useTabs.getState().open('explore://downloads')}>
            {t('Tout afficher', 'Show all')}
          </button>
        )}
      </div>
    </div>
  );
}

function ShieldPanel() {
  const t = useT();
  const shield = useShield();
  const tab = useActiveTab();
  const notify = useUi((s) => s.notify);
  const [domain, setDomain] = useState('');
  const host = isInternal(tab.url) ? '' : hostOf(tab.url);
  const site = siteKey(tab.url);
  const offHere = useSettings((s) => shieldOffFor(s.shieldOff, tab.url));
  const [pageBlocked, setPageBlocked] = useState(0);
  useEffect(() => {
    if (!site) return;
    const read = () => void native.shield.pageBlocked().then(setPageBlocked);
    read();
    const timer = setInterval(read, 1500);
    return () => clearInterval(timer);
  }, [site]);
  const toggleHere = () => {
    useSettings.getState().set({ shieldOff: toggleSite(useSettings.getState().shieldOff, tab.url) });
    // La page se recharge pour que le changement s'applique à tout ce qu'elle charge.
    if (tab.native) window.setTimeout(() => void native.tabs.action(tab.id, { type: 'reload' }), 150);
  };

  const block = async (value: string) => {
    if (!value.trim()) return;
    try {
      await native.shield.block(value);
      await shield.refresh();
      setDomain('');
      notify(t('Domaine bloqué', 'Domain blocked'));
    } catch (e) {
      notify(String(e));
    }
  };

  return (
    <div className="flex flex-col gap-5 px-4 pb-6">
      <div className="flex items-start gap-3">
        <div className={`mt-0.5 ${shield.enabled ? 'text-accent' : 'text-faint'}`}>{shield.enabled ? <Shield size={20} /> : <ShieldSlash size={20} />}</div>
        <div className="flex-1">
          <div className="text-fg">{shield.enabled ? t('Publicités et traqueurs bloqués', 'Ads and trackers blocked') : t('Bouclier désactivé', 'Shield is off')}</div>
          <div className="text-muted">
            {shield.enabled
              ? t(`${shield.blocked.toLocaleString('fr-FR')} requêtes bloquées depuis le lancement.`, `${shield.blocked.toLocaleString('en-US')} requests blocked since launch.`)
              : t('Toutes les requêtes passent.', 'All requests go through.')}
          </div>
        </div>
        <Switch checked={shield.enabled} onChange={(v) => void shield.setEnabled(v)} label={t('Activer le bouclier', 'Enable shield')} />
      </div>

      {site && shield.enabled && (
        <div className="flex items-start gap-3 rounded-ctl bg-raised px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="truncate text-fg">{t(`Sur ${site}`, `On ${site}`)}</div>
            <div className="text-muted">
              {offHere
                ? t('Bouclier coupé pour ce site.', 'Shield off for this site.')
                : t(`${pageBlocked.toLocaleString('fr-FR')} bloquées depuis l’ouverture de la page.`, `${pageBlocked.toLocaleString('en-US')} blocked since the page opened.`)}
            </div>
          </div>
          <Switch checked={!offHere} onChange={toggleHere} label={t('Bouclier sur ce site', 'Shield on this site')} />
        </div>
      )}

      <p className="text-muted">
        {t(
          `Explore bloque ${shield.list_size.toLocaleString('fr-FR')} domaines connus de publicité et de pistage, pour tous les onglets. Le blocage se fait par domaine : les publicités servies par le site lui-même restent visibles.`,
          `Explore blocks ${shield.list_size.toLocaleString('en-US')} known ad and tracking domains in every tab. Blocking works per domain: ads served by the site itself stay visible.`,
        )}
      </p>

      {host && (
        <button className="btn justify-center" onClick={() => block(host)}>
          {t(`Bloquer ${host}`, `Block ${host}`)}
        </button>
      )}

      <div>
        <h3 className="mb-2 text-muted">{t('Domaines bloqués par vous', 'Domains you blocked')}</h3>
        <form
          className="mb-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void block(domain);
          }}
        >
          <input className="field" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="ads.exemple.com" />
          <button className="btn" type="submit">
            {t('Bloquer', 'Block')}
          </button>
        </form>
        {shield.user_domains.length === 0 ? (
          <p className="text-faint">{t('Aucun pour l’instant.', 'None yet.')}</p>
        ) : (
          <ul>
            {shield.user_domains.map((d) => (
              <li key={d} className="group flex h-8 items-center justify-between rounded-ctl px-2 hover:bg-hover">
                <span className="truncate">{d}</span>
                <button
                  className="btn-icon size-6 opacity-0 group-hover:opacity-100"
                  title={t('Débloquer', 'Unblock')}
                  onClick={async () => {
                    await native.shield.unblock(d);
                    await shield.refresh();
                  }}
                >
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150 ${checked ? 'bg-accent' : 'bg-line-strong'}`}
    >
      <span className={`absolute top-0.5 size-4 rounded-full bg-white transition-[left] duration-150 ${checked ? 'left-[18px]' : 'left-0.5'}`} />
    </button>
  );
}
