import { describe, expect, it } from 'vitest';
import { fileOnlyTab, incoming } from './links';

describe('incoming', () => {
  it('passe les retours de connexion au compte', () => {
    expect(incoming('explore://auth?state=x&id_token=y')).toEqual({ kind: 'auth', href: 'explore://auth?state=x&id_token=y' });
  });
  it('reconnaît les raccourcis de l’icône', () => {
    expect(incoming('explore://new-tab')).toEqual({ kind: 'shortcut', action: 'new-tab' });
    expect(incoming('explore://private-tab')).toEqual({ kind: 'shortcut', action: 'private-tab' });
    expect(incoming('explore://search/')).toEqual({ kind: 'shortcut', action: 'search' });
    expect(incoming('explore://search-evil')).toBeNull();
  });
  it('ouvre les adresses web dans un onglet', () => {
    expect(incoming('https://fr.wikipedia.org/wiki/Boussole')).toEqual({ kind: 'open', url: 'https://fr.wikipedia.org/wiki/Boussole' });
    expect(incoming('http://exemple.fr')).toEqual({ kind: 'open', url: 'http://exemple.fr' });
  });
  it('tape un texte partagé dans la barre d’adresse (recherche ou site)', () => {
    expect(incoming('recette crêpes')).toEqual({ kind: 'go', text: 'recette crêpes' });
    expect(incoming('wikipedia.org')).toEqual({ kind: 'go', text: 'wikipedia.org' });
  });
  it('ne fait que chercher un texte à schéma inconnu (jamais de fichier ni de script)', () => {
    expect(incoming('file:///data/data/x')).toEqual({ kind: 'search', text: 'file:///data/data/x' });
    expect(incoming('javascript:alert(1)')).toEqual({ kind: 'search', text: 'javascript:alert(1)' });
  });
  it('ouvre explore://open?url=… (lien d’une autre app sur iPhone), adresses web seulement', () => {
    expect(incoming('explore://open?url=https%3A%2F%2Fa.fr%2Fx%3Fq%3D1')).toEqual({ kind: 'open', url: 'https://a.fr/x?q=1' });
    expect(incoming('explore://open?url=javascript%3Aalert(1)')).toBeNull();
    expect(incoming('explore://open')).toBeNull();
  });
  it('ignore les autres liens explore:// et le vide', () => {
    expect(incoming('explore://settings')).toBeNull();
    expect(incoming('   ')).toBeNull();
  });
});

describe('fileOnlyTab', () => {
  const tab = { url: 'https://a.fr/doc.pdf', title: '', loading: true };
  it('ferme l’onglet ouvert seulement pour le fichier', () => {
    expect(fileOnlyTab(tab, 'https://a.fr/doc.pdf')).toBe(true);
    expect(fileOnlyTab({ ...tab, url: 'https://a.fr/redirect?id=1' }, 'https://cdn.a.fr/doc.pdf')).toBe(true);
  });
  it('garde une page affichée qui propose le fichier', () => {
    expect(fileOnlyTab({ url: 'https://a.fr/page', title: 'Page', loading: false }, 'https://a.fr/doc.pdf')).toBe(false);
  });
});
