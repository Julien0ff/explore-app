import { useEffect, useMemo, useState } from 'react';
import { ArrowsClockwise, Copy, Eye, EyeSlash, Key, MagnifyingGlass, PencilSimple, Plus, Trash } from '@phosphor-icons/react';
import { native } from '../native';
import { useT } from '../store/settings';
import { useUi } from '../store/ui';
import { hostOf, uid } from '../lib/url';
import { Favicon } from '../components/Favicon';
import { generatePassword } from '../lib/password';
import { Dialog } from '../components/Overlays';
import { Empty, PageShell } from './PageShell';

type Entry = { id: string; site: string; username: string; password: string; note?: string; updatedAt: number };

function strength(pw: string): 0 | 1 | 2 | 3 {
  let score = 0;
  if (pw.length >= 12) score++;
  if (pw.length >= 16) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw) && /\d/.test(pw) && /[^a-zA-Z\d]/.test(pw)) score++;
  return Math.min(3, score) as 0 | 1 | 2 | 3;
}

export default function PasswordsPage() {
  const t = useT();
  const { notify, ask } = useUi();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Entry | null>(null);

  useEffect(() => {
    native.vault
      .load<Entry>()
      .then(setEntries)
      .catch((e) => setError(String(e)));
  }, []);

  const persist = async (next: Entry[]) => {
    setEntries(next);
    try {
      await native.vault.save(next);
    } catch (e) {
      notify(t(`Enregistrement impossible : ${e}`, `Could not save: ${e}`));
    }
  };

  const shown = useMemo(() => {
    const q = query.toLowerCase();
    return (entries ?? []).filter((e) => !q || e.site.toLowerCase().includes(q) || e.username.toLowerCase().includes(q)).sort((a, b) => a.site.localeCompare(b.site));
  }, [entries, query]);

  const copy = async (text: string, what: string) => {
    await navigator.clipboard.writeText(text);
    notify(t(`${what} copié`, `${what} copied`));
  };

  if (error)
    return (
      <PageShell title={t('Mots de passe', 'Passwords')}>
        <Empty>
          {t('Le coffre ne peut pas être ouvert :', 'The vault cannot be opened:')} {error}
        </Empty>
      </PageShell>
    );

  return (
    <PageShell
      title={t('Mots de passe', 'Passwords')}
      actions={
        <button className="btn-primary" onClick={() => setEditing({ id: '', site: '', username: '', password: generatePassword(), updatedAt: 0 })}>
          <Plus size={14} /> {t('Ajouter', 'Add')}
        </button>
      }
    >
      <p className="mb-5 max-w-[60ch] text-muted">
        {t(
          'Chiffrés sur cet ordinateur. La clé est gardée par le trousseau du système, pas par Explore.',
          'Encrypted on this computer. The key is kept by your system keychain, not by Explore.',
        )}
      </p>
      <label className="mb-5 flex h-9 items-center gap-2 rounded-ctl border border-line bg-surface px-3 focus-within:border-accent">
        <MagnifyingGlass size={14} className="text-faint" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Rechercher un site ou un identifiant', 'Search site or username')} className="flex-1 bg-transparent outline-none placeholder:text-faint" />
      </label>

      {entries === null ? null : shown.length === 0 ? (
        <Empty>
          <Key size={20} className="mx-auto mb-3 text-faint" />
          {query ? t('Aucun résultat.', 'No results.') : t('Ajoutez un premier identifiant pour le retrouver ici.', 'Add a first login to find it here.')}
        </Empty>
      ) : (
        <ul className="divide-y divide-line rounded-panel border border-line">
          {shown.map((e) => {
            const visible = revealed.has(e.id);
            const url = /^https?:/.test(e.site) ? e.site : `https://${e.site}`;
            return (
              <li key={e.id} className="group flex items-center gap-3 px-3 py-2.5">
                <Favicon url={url} size={16} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-fg">{hostOf(url) || e.site}</div>
                  <div className="truncate text-muted">{e.username}</div>
                </div>
                <code className="w-44 truncate font-sans text-muted tabular-nums">{visible ? e.password : '•'.repeat(12)}</code>
                <div className="flex gap-0.5">
                  <button className="btn-icon" title={visible ? t('Masquer', 'Hide') : t('Afficher', 'Show')} onClick={() => setRevealed((s) => { const n = new Set(s); if (visible) n.delete(e.id); else n.add(e.id); return n; })}>
                    {visible ? <EyeSlash size={14} /> : <Eye size={14} />}
                  </button>
                  <button className="btn-icon" title={t("Copier l'identifiant", 'Copy username')} onClick={() => copy(e.username, t('Identifiant', 'Username'))}>
                    <Copy size={14} />
                  </button>
                  <button className="btn-icon" title={t('Copier le mot de passe', 'Copy password')} onClick={() => copy(e.password, t('Mot de passe', 'Password'))}>
                    <Key size={14} />
                  </button>
                  <button className="btn-icon" title={t('Modifier', 'Edit')} onClick={() => setEditing(e)}>
                    <PencilSimple size={14} />
                  </button>
                  <button
                    className="btn-icon hover:text-danger"
                    title={t('Supprimer', 'Delete')}
                    onClick={() =>
                      ask({
                        title: t(`Supprimer l'identifiant de ${e.site} ?`, `Delete the login for ${e.site}?`),
                        confirm: t('Supprimer', 'Delete'),
                        danger: true,
                        onConfirm: () => persist((entries ?? []).filter((x) => x.id !== e.id)),
                      })
                    }
                  >
                    <Trash size={14} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {editing && (
        <EntryDialog
          entry={editing}
          onClose={() => setEditing(null)}
          onSave={(entry) => {
            const list = entries ?? [];
            void persist(entry.id ? list.map((x) => (x.id === entry.id ? entry : x)) : [...list, { ...entry, id: uid() }]);
            setEditing(null);
          }}
        />
      )}
    </PageShell>
  );
}

function EntryDialog({ entry, onClose, onSave }: { entry: Entry; onClose: () => void; onSave: (e: Entry) => void }) {
  const t = useT();
  const [draft, setDraft] = useState(entry);
  const [show, setShow] = useState(!entry.id);
  const level = strength(draft.password);
  const levels = [t('Faible', 'Weak'), t('Moyen', 'Fair'), t('Bon', 'Good'), t('Solide', 'Strong')];

  return (
    <Dialog onClose={onClose} label={entry.id ? t('Modifier', 'Edit') : t('Ajouter', 'Add')}>
      <form
        className="flex flex-col gap-3 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.site.trim() && draft.password) onSave({ ...draft, site: draft.site.trim(), updatedAt: Date.now() });
        }}
      >
        <h2 className="text-[15px] font-medium">{entry.id ? t("Modifier l'identifiant", 'Edit login') : t('Nouvel identifiant', 'New login')}</h2>
        <input className="field" autoFocus required placeholder={t('Site (exemple.com)', 'Site (example.com)')} value={draft.site} onChange={(e) => setDraft({ ...draft, site: e.target.value })} />
        <input className="field" placeholder={t('Identifiant ou e-mail', 'Username or email')} value={draft.username} onChange={(e) => setDraft({ ...draft, username: e.target.value })} />
        <div className="flex gap-2">
          <input className="field" required type={show ? 'text' : 'password'} placeholder={t('Mot de passe', 'Password')} value={draft.password} onChange={(e) => setDraft({ ...draft, password: e.target.value })} />
          <button type="button" className="btn-icon size-8" title={show ? t('Masquer', 'Hide') : t('Afficher', 'Show')} onClick={() => setShow(!show)}>
            {show ? <EyeSlash size={14} /> : <Eye size={14} />}
          </button>
          <button type="button" className="btn-icon size-8" title={t('Générer', 'Generate')} onClick={() => setDraft({ ...draft, password: generatePassword() })}>
            <ArrowsClockwise size={14} />
          </button>
        </div>
        <div className="flex items-center gap-2 text-muted">
          <div className="flex flex-1 gap-1">
            {[0, 1, 2].map((i) => (
              <span key={i} className={`h-1 flex-1 rounded-full ${i < level ? (level >= 3 ? 'bg-ok' : 'bg-accent') : 'bg-line'}`} />
            ))}
          </div>
          <span className="w-14 text-right">{levels[level]}</span>
        </div>
        <div className="mt-2 flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>
            {t('Annuler', 'Cancel')}
          </button>
          <button className="btn-primary">{t('Enregistrer', 'Save')}</button>
        </div>
      </form>
    </Dialog>
  );
}
