import { useEffect, useState, type ReactNode } from 'react';
import { isTauri, native, type DefaultBrowserStatus } from '../native';
import { useLibrary } from '../store/library';
import { ACCENTS, DEFAULT_SHORTCUTS, useSettings, useT, type Accent, type ActionId, type TabPosition } from '../store/settings';
import { useUpdate, type UpdatePhase } from '../store/update';
import { useUi } from '../store/ui';
import { useShield } from '../hooks/useShield';
import { ACTION_LABELS } from '../lib/actions';
import { comboFromEvent, prettyCombo } from '../lib/keys';
import { SEARCH_ENGINES, type SearchEngine } from '../lib/url';
import { signOut } from 'firebase/auth';
import { Select } from '../components/Select';
import { auth, cloudConfigured } from '../lib/cloud';
import { THEMES } from '../lib/theme';
import { isIOS, isMobile } from '../lib/platform';
import { Switch } from '../components/SidePanel';
import { DeviceIcon } from '../components/OtherDevices';
import { deviceId, deviceName, forgetThisDevice, useDevices, useNow } from '../store/devices';
import { ago } from '../lib/devices';
import { cloud } from '../lib/cloud';

type Section = 'general' | 'appearance' | 'shortcuts' | 'privacy' | 'account' | 'labs' | 'about';

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-8 border-b border-line py-3.5 last:border-0">
      <div className="min-w-0">
        <div className="text-fg">{label}</div>
        {hint && <div className="mt-0.5 max-w-[52ch] text-muted">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** Navigateur par défaut : état relu au retour des réglages système (la fenêtre reprend le focus). */
function DefaultBrowserRow() {
  const t = useT();
  const [status, setStatus] = useState<DefaultBrowserStatus | null>(null);

  useEffect(() => {
    let alive = true;
    const read = () => void native.defaultBrowser.status().then((s) => alive && setStatus(s));
    read();
    window.addEventListener('focus', read);
    return () => {
      alive = false;
      window.removeEventListener('focus', read);
    };
  }, []);

  const pdf = useSettings((x) => x.pdfViewer) && !isMobile;
  if (!status?.supported) return null;
  const done = status.isDefault && (!pdf || status.pdfDefault);
  // Le système demande confirmation dans sa propre fenêtre : on relit l'état jusqu'à la réponse (1 min au plus).
  const makeDefault = () =>
    native.defaultBrowser.set(pdf).then(
      () => {
        let tries = 0;
        const poll = setInterval(() => {
          void native.defaultBrowser.status().then((s) => {
            setStatus(s);
            if ((s.isDefault && (!pdf || s.pdfDefault)) || ++tries >= 60) clearInterval(poll);
          });
        }, 1000);
      },
      (e) => useUi.getState().notify(e instanceof Error ? e.message : String(e)),
    );
  return (
    <Row
      label={t('Navigateur par défaut', 'Default browser')}
      hint={
        pdf
          ? t('Les liens et les PDF ouverts depuis les autres applications s’ouvriront dans Explore.', 'Links and PDFs opened from other apps will open in Explore.')
          : t('Les liens ouverts depuis les autres applications s’ouvriront dans Explore.', 'Links opened from other apps will open in Explore.')
      }
    >
      {done ? (
        <span className="text-muted">✓ {t('Explore est par défaut', 'Explore is the default')}</span>
      ) : (
        <button className="btn" onClick={() => void makeDefault()}>
          {t('Définir par défaut', 'Make default')}
        </button>
      )}
    </Row>
  );
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="flex rounded-ctl bg-raised p-0.5">
      {options.map(([v, l]) => (
        <button key={v} aria-pressed={value === v} onClick={() => onChange(v)} className={`h-7 rounded-[5px] px-3 ${value === v ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg'}`}>
          {l}
        </button>
      ))}
    </div>
  );
}

/** Miniature de la fenêtre pour chaque position des onglets. */
function LayoutPicker({ value, onChange, labels, label }: { value: TabPosition; onChange: (v: TabPosition) => void; labels: Record<TabPosition, string>; label: string }) {
  const tabs = (n: number, vertical: boolean) =>
    Array.from({ length: n }, (_, i) => (
      <span key={i} className={`rounded-[2px] ${i === 0 ? 'bg-accent/80' : 'bg-fg/20'} ${vertical ? 'h-1.5 w-full' : 'h-full w-5'}`} />
    ));
  return (
    <div className="grid grid-cols-4 gap-3" role="radiogroup" aria-label={label}>
      {(['left', 'top', 'right', 'bottom'] as TabPosition[]).map((pos) => {
        const vertical = pos === 'left' || pos === 'right';
        const selected = value === pos;
        return (
          <button
            key={pos}
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(pos)}
            className={`group flex flex-col items-center gap-2 rounded-ctl p-1.5 transition-colors ${selected ? 'text-fg' : 'text-muted hover:text-fg'}`}
          >
            <span
              className={`flex aspect-[16/10] w-full overflow-hidden rounded-[7px] border-2 bg-base transition-[border-color,transform] duration-200 group-active:scale-[0.97] ${
                selected ? 'border-accent' : 'border-line group-hover:border-line-strong'
              } ${pos === 'right' ? 'flex-row-reverse' : pos === 'bottom' ? 'flex-col-reverse' : vertical ? 'flex-row' : 'flex-col'}`}
            >
              <span
                className={`flex shrink-0 gap-1 bg-surface p-1 ${vertical ? 'w-[28%] flex-col' : 'h-[18%] flex-row'} ${
                  pos === 'left' ? 'border-r' : pos === 'right' ? 'border-l' : pos === 'top' ? 'border-b' : 'border-t'
                } border-line`}
              >
                {tabs(vertical ? 4 : 3, vertical)}
              </span>
              <span className="flex flex-1 flex-col">
                <span className="m-1 h-1.5 rounded-full bg-fg/15" />
                <span className="mx-1 flex-1 rounded-[3px] bg-surface/60" />
              </span>
            </span>
            <span className="text-[12.5px]">{labels[pos]}</span>
          </button>
        );
      })}
    </div>
  );
}

function ShortcutInput({ id }: { id: ActionId }) {
  const t = useT();
  const { shortcuts, language, set } = useSettings();
  const [recording, setRecording] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <button
        onClick={() => setRecording(true)}
        onBlur={() => setRecording(false)}
        onKeyDown={(e) => {
          if (!recording) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.key === 'Escape') return setRecording(false);
          const combo = comboFromEvent(e.nativeEvent);
          if (combo && combo.includes('mod')) {
            set({ shortcuts: { ...shortcuts, [id]: combo } });
            setRecording(false);
          }
        }}
        className={`h-8 w-44 truncate rounded-ctl border px-2.5 text-left whitespace-nowrap transition-colors ${recording ? 'border-accent text-muted' : 'border-line text-fg hover:border-line-strong'}`}
      >
        {recording ? (
          <span className="flex items-center gap-2">
            <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-accent" />
            {t('Ctrl + touche…', 'Ctrl + key…')}
          </span>
        ) : (
          prettyCombo(shortcuts[id], language)
        )}
      </button>
    </div>
  );
}

export default function SettingsPage({ section: initial }: { section: string | null }) {
  const t = useT();
  const s = useSettings();
  const [section, setSection] = useState<Section>((initial as Section) || 'general');

  const sections: [Section, string][] = [
    ['general', t('Général', 'General')],
    ['appearance', t('Apparence', 'Appearance')],
    ...(isMobile ? [] : [['shortcuts', t('Raccourcis', 'Shortcuts')] as [Section, string]]),
    ['privacy', t('Confidentialité', 'Privacy')],
    ...(cloudConfigured ? [['account', t('Compte et synchro', 'Account and sync')] as [Section, string]] : []),
    ...(isMobile ? [] : [['labs', t('Expérimental', 'Experimental')] as [Section, string]]),
    ['about', t('À propos', 'About')],
  ];

  return (
    <div className="settings-page mx-auto flex max-w-4xl gap-10 px-8 pt-10 pb-16">
      <nav className="settings-nav w-44 shrink-0" aria-label={t('Sections', 'Sections')}>
        <h1 className="mb-5 px-2.5 text-[22px] font-semibold tracking-[-0.01em]">{t('Réglages', 'Settings')}</h1>
        {sections.map(([id, label]) => (
          <button key={id} onClick={() => setSection(id)} aria-current={section === id} className={`menu-item ${section === id ? 'bg-raised text-fg' : 'text-muted'}`}>
            {label}
          </button>
        ))}
      </nav>
      <section key={section} className="settings-body rise min-w-0 flex-1 pt-[52px]">
        {section === 'general' && (
          <>
            <Row label={t('Langue', 'Language')}>
              <Segmented value={s.language} onChange={(language) => s.set({ language })} options={[['fr', 'Français'], ['en', 'English']]} />
            </Row>
            <Row label={t('Moteur de recherche', 'Search engine')} hint={t('Utilisé par la barre d’adresse et la page Nouvel onglet.', 'Used by the address bar and the new tab page.')}>
              <Select
                label={t('Moteur de recherche', 'Search engine')}
                value={s.searchEngine}
                onChange={(searchEngine) => s.set({ searchEngine })}
                options={(Object.keys(SEARCH_ENGINES) as SearchEngine[]).map((e) => [e, SEARCH_ENGINES[e].name])}
              />
            </Row>
            {!isMobile && (
              <Row
                label={t('Lecteur PDF d’Explore', 'Explore PDF viewer')}
                hint={t('Lire, annoter, signer et enregistrer les PDF dans Explore. Coupé, ils s’ouvrent avec le moteur web ou se téléchargent.', 'Read, annotate, sign and save PDFs in Explore. Off, they open with the web engine or download.')}
              >
                <Switch checked={s.pdfViewer} onChange={(pdfViewer) => s.set({ pdfViewer })} label={t('Lecteur PDF d’Explore', 'Explore PDF viewer')} />
              </Row>
            )}
            <DefaultBrowserRow />
            <Row label={t('Rouvrir les onglets au démarrage', 'Reopen tabs on startup')} hint={t('Les onglets privés ne sont jamais conservés.', 'Private tabs are never kept.')}>
              <Switch checked={s.restoreTabs} onChange={(restoreTabs) => s.set({ restoreTabs })} label={t('Rouvrir les onglets', 'Reopen tabs')} />
            </Row>
            {/* Sur mobile, les pages au-delà de cinq sont libérées d'office : pas de réglage. */}
            {!isMobile && (
            <Row
              label={t('Mettre en veille les onglets inactifs', 'Put idle tabs to sleep')}
              hint={t('Libère la mémoire des onglets inutilisés ; ils se rechargent quand vous y revenez. Jamais ceux qui jouent du son.', 'Frees the memory of unused tabs; they reload when you come back. Never tabs playing sound.')}
            >
              <Select
                className="w-32"
                label={t('Mettre en veille les onglets inactifs', 'Put idle tabs to sleep')}
                value={String(s.sleepAfter)}
                onChange={(v) => s.set({ sleepAfter: Number(v) })}
                options={[0, 10, 30, 60, 240].map((m) => [String(m), m === 0 ? t('Jamais', 'Never') : m < 60 ? `${m} min` : `${m / 60} h`] as [string, string])}
              />
            </Row>
            )}
            {!isMobile && (
            <Row label={t('Mode lecture sombre', 'Dark reader view')}>
              <Switch checked={s.readerDark} onChange={(readerDark) => s.set({ readerDark })} label={t('Mode lecture sombre', 'Dark reader view')} />
            </Row>
            )}
          </>
        )}

        {section === 'appearance' && (
          <>
            <Row label={t('Thème', 'Theme')}>
              <Segmented
                value={s.themeId ? 'custom' : s.mode}
                onChange={(mode) => mode !== 'custom' && s.set({ mode, themeId: null })}
                options={[
                  ['dark', t('Sombre', 'Dark')],
                  ['light', t('Clair', 'Light')],
                  ['system', t('Système', 'System')],
                  ...(s.themeId ? [['custom', t('Personnalisé', 'Custom')] as ['custom', string]] : []),
                ]}
              />
            </Row>
            <div className="border-b border-line py-3.5">
              <div className="mb-3 text-fg">{t('Palettes', 'Palettes')}</div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
                {THEMES.map((theme) => (
                  <button
                    key={theme.id}
                    aria-pressed={s.themeId === theme.id}
                    onClick={() => s.set({ themeId: s.themeId === theme.id ? null : theme.id })}
                    className={`overflow-hidden rounded-panel border text-left ${s.themeId === theme.id ? 'border-accent' : 'border-line hover:border-line-strong'}`}
                  >
                    <div className="flex h-12" style={{ background: theme.vars.base }}>
                      <div className="w-1/3" style={{ background: theme.vars.surface, borderRight: `1px solid ${theme.vars.line}` }} />
                      <div className="flex flex-1 flex-col justify-center gap-1 px-2">
                        <div className="h-1.5 w-3/4 rounded-full" style={{ background: theme.vars.fg, opacity: 0.8 }} />
                        <div className="h-1.5 w-1/2 rounded-full" style={{ background: theme.vars.muted, opacity: 0.6 }} />
                      </div>
                    </div>
                    <div className="px-2.5 py-1.5">{theme.name[s.language]}</div>
                  </button>
                ))}
              </div>
            </div>
            <Row label={t("Couleur d'accent", 'Accent colour')}>
              <div className="flex gap-2">
                {(Object.keys(ACCENTS) as Accent[]).map((a) => (
                  <button
                    key={a}
                    title={ACCENTS[a][s.language]}
                    aria-pressed={s.accent === a}
                    onClick={() => s.set({ accent: a })}
                    className={`size-6 rounded-full ring-offset-2 ring-offset-base ${s.accent === a ? 'ring-2 ring-fg' : ''}`}
                    style={{ background: ACCENTS[a].dark }}
                  />
                ))}
              </div>
            </Row>
            {/* Mise en page et fenêtre du PC : sans objet sur mobile. */}
            {!isMobile && (
            <>
            <Row label={t('Éclairage ambiant', 'Ambient lighting')} hint={t('Teinte la fenêtre de la couleur du site affiché (et du halo des vidéos YouTube).', 'Tints the window with the colour of the site you are viewing (and the glow of YouTube videos).')}>
              <Switch checked={s.ambient} onChange={(ambient) => s.set({ ambient })} label={t('Éclairage ambiant', 'Ambient lighting')} />
            </Row>
            <Row label={t('Page en carte', 'Page as a card')} hint={t('Détache la page du cadre de la fenêtre, avec une marge où l’éclairage ambiant s’étale.', 'Lifts the page off the window frame, with a margin where the ambient light spreads.')}>
              <Switch checked={s.cardLayout} onChange={(cardLayout) => s.set({ cardLayout })} label={t('Page en carte', 'Page as a card')} />
            </Row>
            <Row label={t('Adresse compacte', 'Compact address')} hint={t('N’affiche que le domaine, centré ; l’adresse complète au survol et au clic.', 'Shows only the domain, centred; the full address on hover and click.')}>
              <Switch checked={s.compactAddress} onChange={(compactAddress) => s.set({ compactAddress })} label={t('Adresse compacte', 'Compact address')} />
            </Row>
            <div className="border-b border-line py-3.5">
              <div className="mb-3 text-fg">{t('Position des onglets', 'Tab position')}</div>
              <LayoutPicker
                value={s.tabPosition}
                onChange={(tabPosition) => s.set({ tabPosition })}
                label={t('Position des onglets', 'Tab position')}
                labels={{ left: t('Gauche', 'Left'), top: t('Haut', 'Top'), right: t('Droite', 'Right'), bottom: t('Bas', 'Bottom') }}
              />
            </div>
            <Row label={t('Boutons de fenêtre', 'Window buttons')}>
              <Segmented value={s.windowStyle} onChange={(windowStyle) => s.set({ windowStyle })} options={[['mac', 'macOS'], ['windows', 'Windows']]} />
            </Row>
            <Row label={t('Barre de favoris', 'Bookmarks bar')}>
              <Switch checked={s.showBookmarksBar} onChange={(showBookmarksBar) => s.set({ showBookmarksBar })} label={t('Barre de favoris', 'Bookmarks bar')} />
            </Row>
            </>
            )}
            <Row label={t("Taille du texte de l'interface", 'Interface text size')}>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={12}
                  max={16}
                  step={0.5}
                  value={s.fontSize}
                  onChange={(e) => s.set({ fontSize: Number(e.target.value) })}
                  aria-label={t("Taille du texte de l'interface", 'Interface text size')}
                  className="range w-36"
                  style={{ '--fill': `${((s.fontSize - 12) / 4) * 100}%` } as React.CSSProperties}
                />
                <span className="w-10 text-muted tabular-nums">{s.fontSize}px</span>
              </div>
            </Row>
          </>
        )}

        {section === 'shortcuts' && (
          <>
            {(Object.keys(DEFAULT_SHORTCUTS) as ActionId[]).map((id) => (
              <Row key={id} label={ACTION_LABELS[id][s.language === 'fr' ? 0 : 1]}>
                <ShortcutInput id={id} />
              </Row>
            ))}
            <div className="pt-4">
              <button className="btn" onClick={() => s.set({ shortcuts: DEFAULT_SHORTCUTS })}>
                {t('Rétablir les raccourcis par défaut', 'Restore default shortcuts')}
              </button>
            </div>
          </>
        )}

        {section === 'privacy' && <Privacy />}
        {section === 'account' && <Account />}

        {section === 'labs' && (
          <>
            <p className="mb-2 text-muted">{t('Fonctions en cours de finition. Elles peuvent changer ou disparaître.', 'Features still being finished. They may change or go away.')}</p>
            <Row label={t('Écran partagé', 'Split view')} hint={t('Afficher deux onglets côte à côte (clic droit sur un onglet).', 'Show two tabs side by side (right-click a tab).')}>
              <Switch checked={s.labs.splitView} onChange={(splitView) => s.set({ labs: { ...s.labs, splitView } })} label={t('Écran partagé', 'Split view')} />
            </Row>
          </>
        )}

        {section === 'about' && <About />}
      </section>
    </div>
  );
}

function Privacy() {
  const t = useT();
  const s = useSettings();
  const shield = useShield();
  const { ask, notify } = useUi();
  const clearHistory = useLibrary((x) => x.clearHistory);
  return (
    <>
      <Row label={t('Bouclier anti-pub', 'Ad shield')} hint={t(`${shield.list_size.toLocaleString()} domaines de publicité et de pistage bloqués dans tous les onglets.`, `${shield.list_size.toLocaleString()} ad and tracking domains blocked in every tab.`)}>
        <Switch checked={shield.enabled} onChange={(v) => void shield.setEnabled(v)} label={t('Bouclier', 'Shield')} />
      </Row>
      {/* Discord, mots de passe et données des sites : pas encore sur mobile. */}
      {!isMobile && (
      <>
      <Row label={t('Statut Discord', 'Discord status')} hint={t('Affiche « En train de naviguer sur Explore » sur votre profil Discord.', 'Shows “Browsing with Explore” on your Discord profile.')}>
        <Switch checked={s.discordPresence} onChange={(discordPresence) => s.set({ discordPresence })} label={t('Statut Discord', 'Discord status')} />
      </Row>
      <Row label={t('Mots de passe', 'Passwords')} hint={t('Propose d’enregistrer les identifiants après une connexion et les remplit quand vous cliquez dans le formulaire du même site.', 'Offers to save sign-ins after you log in and fills them when you click into the same site’s form.')}>
        <Switch checked={s.savePasswords} onChange={(savePasswords) => s.set({ savePasswords })} label={t('Mots de passe', 'Passwords')} />
      </Row>
      <Row label={t('Données des sites', 'Site data')} hint={t('Cookies, cache et stockage des sites. Vous serez déconnecté des sites.', 'Cookies, cache and site storage. You will be signed out of websites.')}>
        <button
          className="btn"
          onClick={() =>
            ask({
              title: t('Effacer les données des sites ?', 'Clear site data?'),
              body: t('Vous serez déconnecté de tous les sites. Vos favoris, mots de passe et réglages sont conservés.', 'You will be signed out of all websites. Bookmarks, passwords and settings are kept.'),
              confirm: t('Effacer les données', 'Clear data'),
              danger: true,
              onConfirm: async () => {
                await native.tabs.clearData();
                notify(t('Données des sites effacées', 'Site data cleared'));
              },
            })
          }
        >
          {t('Effacer…', 'Clear…')}
        </button>
      </Row>
      </>
      )}
      <Row label={t('Historique', 'History')}>
        <button
          className="btn"
          onClick={() =>
            ask({
              title: t("Effacer tout l'historique ?", 'Clear all history?'),
              confirm: t("Effacer l'historique", 'Clear history'),
              danger: true,
              onConfirm: () => {
                clearHistory();
                notify(t('Historique effacé', 'History cleared'));
              },
            })
          }
        >
          {t('Effacer…', 'Clear…')}
        </button>
      </Row>
    </>
  );
}

/** Aperçu des deux façons de montrer les onglets des autres appareils : sous les onglets (A) ou derrière un bouton (B). */
function DevicesViewPicker() {
  const t = useT();
  const { devicesView, set } = useSettings();
  const line = (w: string, accent = false) => <span className={`block h-1.5 rounded-[2px] ${accent ? 'bg-accent/80' : 'bg-fg/20'}`} style={{ width: w }} />;
  const options: ['list' | 'button', string, string][] = isMobile
    ? [
        ['list', t('Sous les onglets', 'Below your tabs'), t('Une section sous la grille des onglets.', 'A section below the tab grid.')],
        ['button', t('Derrière un bouton', 'Behind a button'), t('Un bouton en haut de la vue des onglets.', 'A button at the top of the tab view.')],
      ]
    : [
        ['list', t('Sous les onglets', 'Below your tabs'), t('Une catégorie repliable par appareil, dans la barre latérale.', 'A collapsible group per device, in the sidebar.')],
        ['button', t('Bouton « appareils »', '“Devices” button'), t('Dans la barre d’outils, avec « Reprendre » sur le nouvel onglet.', 'In the toolbar, with “Pick up” on the new tab page.')],
      ];
  return (
    <div className="grid grid-cols-2 gap-3 py-3.5" role="radiogroup" aria-label={t('Affichage des onglets des autres appareils', 'Tabs from other devices display')}>
      {options.map(([value, label, hint]) => {
        const selected = devicesView === value;
        return (
          <button
            key={value}
            role="radio"
            aria-checked={selected}
            onClick={() => set({ devicesView: value })}
            className={`group flex flex-col gap-2 rounded-ctl p-1.5 text-left transition-colors ${selected ? 'text-fg' : 'text-muted hover:text-fg'}`}
          >
            <span
              className={`relative flex overflow-hidden rounded-[7px] border-2 bg-base transition-[border-color,transform] duration-200 group-active:scale-[0.98] ${
                isMobile ? 'mx-auto aspect-[9/14] w-24 flex-col' : 'aspect-[16/9] w-full'
              } ${selected ? 'border-accent' : 'border-line group-hover:border-line-strong'}`}
            >
              {isMobile ? (
                <>
                  <span className="flex h-[12%] items-center justify-end gap-1 px-1.5">
                    {value === 'button' && <span className="size-2 rounded-[2px] bg-accent/80" />}
                    <span className="h-1 w-3 rounded-full bg-fg/25" />
                  </span>
                  <span className="grid grid-cols-2 gap-1 px-1.5">
                    {[0, 1, 2, 3].map((i) => (
                      <span key={i} className="aspect-[3/4] rounded-[3px] bg-surface" />
                    ))}
                  </span>
                  {value === 'list' && (
                    <span className="mx-1.5 mt-1.5 flex flex-col gap-1 rounded-[3px] bg-surface p-1">
                      {line('60%', true)}
                      {line('85%')}
                      {line('70%')}
                    </span>
                  )}
                </>
              ) : (
                <>
                  <span className="flex w-[30%] shrink-0 flex-col gap-1 border-r border-line bg-surface p-1">
                    {line('100%', true)}
                    {line('100%')}
                    {line('100%')}
                    {value === 'list' && (
                      <span className="mt-auto flex flex-col gap-1 border-t border-line pt-1">
                        {line('70%', true)}
                        {line('90%')}
                        {line('80%')}
                      </span>
                    )}
                  </span>
                  <span className="flex flex-1 flex-col">
                    <span className="flex items-center gap-1 p-1">
                      <span className="h-1.5 flex-1 rounded-full bg-fg/15" />
                      {value === 'button' && <span className="size-2 rounded-[2px] bg-accent/80" />}
                    </span>
                    <span className="mx-1 flex flex-1 flex-col items-center justify-center rounded-[3px] bg-surface/60">
                      {value === 'button' && <span className="h-2.5 w-[60%] rounded-[3px] border border-accent/60 bg-surface" />}
                    </span>
                  </span>
                </>
              )}
            </span>
            <span>
              <span className="block text-[12.5px] text-fg">{label}</span>
              <span className="block text-[12px] text-muted">{hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Appareils du compte : celui-ci et les autres, avec la date de leur dernière synchro. */
function DeviceList({ uid }: { uid: string }) {
  const t = useT();
  const lang = useSettings((s) => s.language);
  const all = useDevices((s) => s.all);
  const now = useNow();
  const me = deviceId();
  if (all.length === 0) return null;
  return (
    <div className="py-3.5">
      <div className="mb-2 text-fg">{t('Appareils', 'Devices')}</div>
      <ul className="flex flex-col gap-1">
        {all.map((d) => (
          <li key={d.id} className="flex items-center gap-3 rounded-ctl bg-raised/50 px-3 py-2">
            <DeviceIcon platform={d.platform} size={16} className="text-muted" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-fg">
                {d.id === me ? deviceName() : d.name}
                {d.id === me && <span className="ml-2 text-xs text-accent">{t('cet appareil', 'this device')}</span>}
              </span>
              <span className="block text-xs text-muted">
                {t(`${d.tabs.length} onglet${d.tabs.length > 1 ? 's' : ''}`, `${d.tabs.length} tab${d.tabs.length > 1 ? 's' : ''}`)} · {ago(d.updatedAt, now, lang === 'fr')}
              </span>
            </span>
            {d.id !== me && (
              <button className="btn" title={t('Il réapparaîtra s’il se synchronise de nouveau.', 'It comes back if it syncs again.')} onClick={() => void cloud.removeDevice(uid, d.id)}>
                {t('Retirer', 'Remove')}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Account() {
  const t = useT();
  const s = useSettings();
  const account = useLibrary((x) => x.account);
  const pull = useLibrary((x) => x.pull);
  const { openDialog, notify } = useUi();
  if (!account)
    return (
      <div className="py-3.5">
        <p className="mb-4 max-w-[52ch] text-muted">{t('Connectez-vous pour retrouver votre historique et vos favoris sur tous vos appareils.', 'Sign in to get your history and bookmarks on all your devices.')}</p>
        <div className="flex gap-2">
          <button className="btn-primary" onClick={() => openDialog('auth', 'login')}>
            {t('Se connecter', 'Sign in')}
          </button>
          <button className="btn" onClick={() => openDialog('auth', 'signup')}>
            {t('Créer un compte', 'Create account')}
          </button>
        </div>
      </div>
    );
  return (
    <>
      <Row label={account.name} hint={account.email}>
        <button className="btn" onClick={() => void signOut(auth)}>
          {t('Se déconnecter', 'Sign out')}
        </button>
      </Row>
      <Row label={t('Synchroniser historique et favoris', 'Sync history and bookmarks')}>
        <Switch checked={s.cloudSync} onChange={(cloudSync) => s.set({ cloudSync })} label={t('Synchronisation', 'Sync')} />
      </Row>
      <Row
        label={t('Partager mes onglets entre mes appareils', 'Share my tabs across my devices')}
        hint={t('Les onglets ouverts ici apparaissent sur vos autres appareils, et inversement. Jamais les onglets privés.', 'Tabs open here show up on your other devices, and the other way round. Never private tabs.')}
      >
        <Switch
          checked={s.shareTabs}
          onChange={(shareTabs) => {
            if (!shareTabs) forgetThisDevice();
            s.set({ shareTabs });
          }}
          label={t('Partager les onglets', 'Share tabs')}
        />
      </Row>
      {s.shareTabs && s.cloudSync && (
        <>
          <Row label={t('Nom de cet appareil', 'This device’s name')} hint={t('Celui que vos autres appareils affichent.', 'The one your other devices show.')}>
            <input
              className="field w-48"
              value={s.deviceName}
              maxLength={60}
              placeholder={deviceName()}
              onChange={(e) => s.set({ deviceName: e.target.value })}
              aria-label={t('Nom de cet appareil', 'This device’s name')}
            />
          </Row>
          <div className="border-b border-line pt-3.5">
            <div className="text-fg">{t('Onglets des autres appareils', 'Tabs from other devices')}</div>
            <DevicesViewPicker />
          </div>
          <DeviceList uid={account.id} />
        </>
      )}
      <Row label={t('Récupérer les données du compte', 'Fetch account data')}>
        <button
          className="btn"
          disabled={!s.cloudSync}
          onClick={async () => {
            await pull();
            notify(t('Synchronisé', 'Synced'));
          }}
        >
          {t('Synchroniser', 'Sync now')}
        </button>
      </Row>
      <Row label={t('Mot de passe du compte', 'Account password')}>
        <button className="btn" onClick={() => openDialog('auth', 'reset')}>
          {t('Modifier', 'Change')}
        </button>
      </Row>
    </>
  );
}

function About() {
  const t = useT();
  const notify = useUi((x) => x.notify);
  const [version, setVersion] = useState('');
  const update = useUpdate();
  const autoUpdate = useSettings((x) => x.autoUpdate);
  const [feedback, setFeedback] = useState('');
  const [sending, setSending] = useState(false);
  useEffect(() => void native.version().then(setVersion), []);
  const check = () => void update.check();
  const install = () => void update.install();

  const status: Record<UpdatePhase, string> = {
    idle: '',
    checking: t('Recherche de mises à jour…', 'Checking for updates…'),
    none: t('Explore est à jour.', 'Explore is up to date.'),
    available: t(`Version ${update.version} disponible.`, `Version ${update.version} is available.`),
    downloading: t(`Téléchargement… ${Math.round((update.progress ?? 0) * 100)} %`, `Downloading… ${Math.round((update.progress ?? 0) * 100)}%`),
    downloaded: t(`Version ${update.version} prête : elle s’installera à la fermeture d’Explore.`, `Version ${update.version} is ready: it will install when you close Explore.`),
    ready: t('Mise à jour installée. Redémarrez pour l’appliquer.', 'Update installed. Restart to apply it.'),
    error: t(`Vérification impossible : ${update.error}`, `Could not check: ${update.error}`),
  };

  return (
    <>
      <Row label={`Explore ${version}`} hint={status[update.phase] || t('Navigateur léger, construit avec Rust et Tauri.', 'A lightweight browser built with Rust and Tauri.')}>
        {isMobile ? null : update.phase === 'available' ? (
          <button className="btn-primary" onClick={install}>
            {t('Installer', 'Install')}
          </button>
        ) : update.phase === 'ready' ? (
          <button className="btn-primary" onClick={() => void update.restart()}>
            {t('Redémarrer', 'Restart')}
          </button>
        ) : (
          <button className="btn" disabled={!isTauri || update.phase === 'checking' || update.phase === 'downloading'} onClick={check}>
            {t('Rechercher une mise à jour', 'Check for updates')}
          </button>
        )}
      </Row>
      {isIOS ? (
        <Row label={t('Mises à jour', 'Updates')} hint={t('Sur iPhone, AltStore (ou Sideloadly) installe les nouvelles versions.', 'On iPhone, AltStore (or Sideloadly) installs new versions.')}>
          {null}
        </Row>
      ) : (
        <Row
          label={t('Mises à jour automatiques', 'Automatic updates')}
          hint={
            isMobile
              ? t('Explore télécharge les nouvelles versions tout seul ; Android demande juste de confirmer l’installation.', 'Explore downloads new versions by itself; Android only asks you to confirm the installation.')
              : t('Explore télécharge et installe les nouvelles versions tout seul ; elles s’appliquent au prochain lancement.', 'Explore downloads and installs new versions by itself; they apply at next launch.')
          }
        >
          <Switch checked={autoUpdate} onChange={(v) => useSettings.getState().set({ autoUpdate: v })} label={t('Mises à jour automatiques', 'Automatic updates')} />
        </Row>
      )}
      <div className="border-b border-line py-3.5">
        <div className="mb-1 text-fg">{t('Suggérer une idée', 'Suggest an idea')}</div>
        <div className="mb-3 text-muted">{t('Envoyé à l’équipe sur Discord, sans votre nom.', 'Sent to the team on Discord, without your name.')}</div>
        <textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} rows={3} maxLength={1800} className="field h-auto resize-y py-2" placeholder={t('Ce qui manque, ce qui gêne…', 'What is missing, what gets in the way…')} />
        <button
          className="btn mt-2"
          disabled={sending || !feedback.trim()}
          onClick={async () => {
            setSending(true);
            try {
              await native.feedback(feedback);
              setFeedback('');
              notify(t('Suggestion envoyée', 'Suggestion sent'));
            } catch (e) {
              notify(String(e));
            } finally {
              setSending(false);
            }
          }}
        >
          {t('Envoyer la suggestion', 'Send suggestion')}
        </button>
      </div>
      <Row label={t('Code source', 'Source code')} hint="GPL-3.0">
        <button className="btn" onClick={() => native.openExternal('https://github.com/Julien0ff/explore-app')}>
          GitHub
        </button>
      </Row>
      <Row label={t('Communauté', 'Community')}>
        <button className="btn" onClick={() => native.openExternal('https://discord.gg/sjqwhXahtc')}>
          Discord
        </button>
      </Row>
    </>
  );
}
