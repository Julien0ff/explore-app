import { PencilSimple, Plus, Trash } from '@phosphor-icons/react';
import { SPACE_COLORS, useTabs, type Space } from '../store/tabs';
import { useT } from '../store/settings';
import { useUi } from '../store/ui';
import { useMenu } from '../hooks/useMenu';
import { Compass } from './Compass';

/**
 * Espaces : des groupes d'onglets (Perso, Cours, Projets…), chacun avec sa couleur d'accent.
 * Un clic change d'espace, un clic droit renomme, recolore ou supprime.
 */
export function SpaceSwitcher({ vertical = false, bare = false }: { vertical?: boolean; /** Sans libellé (bande d'onglets horizontale). */ bare?: boolean }) {
  const t = useT();
  const { spaces, space, setSpace, addSpace, updateSpace, removeSpace } = useTabs();
  const ask = useUi((s) => s.ask);
  const menu = useMenu();
  const current = spaces.find((x) => x.id === space);

  const create = () =>
    ask({
      title: t('Nouvel espace', 'New space'),
      body: t('Un groupe d’onglets à part, avec sa propre couleur.', 'A separate group of tabs, with its own colour.'),
      confirm: t('Créer', 'Create'),
      input: { placeholder: t('Cours, Projets, Travail…', 'School, Projects, Work…'), value: '' },
      onConfirm: (name) => addSpace(name ?? '', SPACE_COLORS[spaces.length % SPACE_COLORS.length]),
    });

  const options = (e: React.MouseEvent, sp: Space) => {
    e.preventDefault();
    menu.open(e.clientX, e.clientY, [
      {
        label: t('Renommer', 'Rename'),
        icon: <PencilSimple size={14} />,
        onSelect: () =>
          ask({
            title: t('Renommer l’espace', 'Rename space'),
            confirm: t('Renommer', 'Rename'),
            input: { placeholder: sp.name, value: sp.name },
            onConfirm: (name) => name?.trim() && updateSpace(sp.id, { name: name.trim() }),
          }),
      },
      'separator',
      ...SPACE_COLORS.map((color) => ({
        label: color === sp.color ? t('Couleur actuelle', 'Current colour') : t('Couleur', 'Colour'),
        icon: <span className="block size-3 rounded-full" style={{ background: color }} />,
        onSelect: () => updateSpace(sp.id, { color }),
      })),
      { label: t('Couleur du thème', 'Theme colour'), icon: <span className="block size-3 rounded-full bg-accent" />, onSelect: () => updateSpace(sp.id, { color: null }) },
      'separator',
      {
        label: t('Supprimer l’espace', 'Delete space'),
        icon: <Trash size={14} />,
        danger: true,
        disabled: spaces.length <= 1,
        onSelect: () =>
          ask({
            title: t(`Supprimer « ${sp.name} » ?`, `Delete “${sp.name}”?`),
            body: t('Ses onglets rejoignent le premier espace.', 'Its tabs move to the first space.'),
            confirm: t('Supprimer', 'Delete'),
            danger: true,
            onConfirm: () => removeSpace(sp.id),
          }),
      },
    ]);
  };

  return (
    <div className={`flex min-w-0 items-center gap-1.5 ${vertical ? 'flex-col' : bare ? 'shrink-0 px-1.5' : 'flex-1 px-1'}`}>
      {/* Un seul espace : la marque, et de quoi en créer un deuxième. */}
      {!vertical && !bare && spaces.length === 1 && (
        <span className="flex min-w-0 flex-1 items-center gap-2 text-faint">
          <Compass size={14} />
          Explore
        </span>
      )}
      {!vertical && !bare && spaces.length > 1 && <span className="mr-1 min-w-0 flex-1 truncate text-muted">{current?.name}</span>}
      {spaces.length > 1 && spaces.map((sp) => (
        <button
          key={sp.id}
          title={sp.name}
          aria-label={sp.name}
          aria-pressed={sp.id === space}
          onClick={() => setSpace(sp.id)}
          onContextMenu={(e) => options(e, sp)}
          className="grid size-5 shrink-0 place-items-center rounded-full hover:bg-hover"
        >
          <span
            className={`block rounded-full transition-all duration-200 ${sp.id === space ? 'size-2.5' : 'size-1.5 opacity-50'}`}
            style={{ background: sp.color ?? 'var(--accent)' }}
          />
        </button>
      ))}
      <button title={t('Nouvel espace', 'New space')} aria-label={t('Nouvel espace', 'New space')} onClick={create} className="grid size-5 shrink-0 place-items-center rounded-full text-faint hover:bg-hover hover:text-fg">
        <Plus size={11} />
      </button>
      {menu.node}
    </div>
  );
}
