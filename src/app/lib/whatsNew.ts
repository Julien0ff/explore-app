/**
 * « Quoi de neuf » : ce qu'on montre une fois, au premier lancement après une mise à jour.
 * Les détails complets restent sur la page des nouveautés du site.
 */
export type Notes = { version: string; fr: string[]; en: string[] };

export const WHATS_NEW: Record<string, Notes> = {
  '2.4.6': {
    version: '2.4.6',
    fr: [
      'Windows : les pages remplissent bien leur cadre quand la taille du texte de Windows est agrandie, au lieu de s’ouvrir dans un coin.',
      'Téléchargements : fermer un onglet ou sa mise en veille n’interrompt plus le fichier en cours.',
      'Windows : la taille reçue et la vitesse s’affichent pendant le téléchargement.',
      'Windows : un lien vers une page de connexion s’ouvre dans un onglet, plus dans une petite fenêtre à part.',
    ],
    en: [
      'Windows: pages fill their frame when Windows text size is enlarged, instead of opening in a corner.',
      'Downloads: closing a tab or putting it to sleep no longer interrupts the file.',
      'Windows: downloaded size and speed show while a file is downloading.',
      'Windows: a link to a sign-in page opens in a tab, no longer in a small separate window.',
    ],
  },
  '2.4.5': {
    version: '2.4.5',
    fr: [
      'Lecteur PDF (ordinateur) : les PDF s’ouvrent dans Explore, avec vignettes, recherche et zoom, au lieu du lecteur brut du système.',
      'Annotez : surligner, dessiner, écrire, poser une image, et signer à la main (gardée sur cet appareil si vous voulez).',
      'Enregistrer (Ctrl+S) : une copie du PDF avec vos annotations et les formulaires remplis, lisible dans n’importe quel lecteur.',
      'Réglages › Général : « Définir par défaut » fait aussi d’Explore votre lecteur PDF (option « Lecteur PDF d’Explore »).',
    ],
    en: [
      'PDF viewer (computer): PDFs open in Explore, with thumbnails, search and zoom, instead of the bare system viewer.',
      'Annotate: highlight, draw, write, add an image, and sign by hand (kept on this device if you like).',
      'Save (Ctrl+S): a copy of the PDF with your annotations and filled-in forms, readable in any viewer.',
      'Settings › General: “Make default” also makes Explore your PDF viewer (“Explore PDF viewer” option).',
    ],
  },
  '2.4.0': {
    version: '2.4.0',
    fr: [
      'Onglets des autres appareils : avec votre compte, retrouvez ce qui est ouvert sur votre PC ou votre téléphone (Réglages › Compte).',
      'Onglets épinglés : clic droit › Épingler (menu de l’îlot sur mobile). Ils restent en tête, en icône.',
      'Mobile : appui long sur un lien (nouvel onglet, arrière-plan, privé…), rechercher dans la page et vidéo flottante.',
      'Android : raccourcis sur l’icône d’Explore (rechercher, nouvel onglet, onglet privé).',
    ],
    en: [
      'Tabs from other devices: with your account, find what’s open on your PC or phone (Settings › Account).',
      'Pinned tabs: right-click › Pin (island menu on mobile). They stay first, as icons.',
      'Mobile: long-press a link (new tab, background, private…), find in page and floating video.',
      'Android: shortcuts on Explore’s icon (search, new tab, private tab).',
    ],
  },
  '2.3.3': {
    version: '2.3.3',
    fr: [
      'Éclairage ambiant : il prend la couleur de la vidéo qui joue, ou celle du site (en-tête, couleur de marque).',
      'Le surlignage de l’onglet actif suit le bon onglet dans la barre latérale.',
      'Boutons de fenêtre façon macOS plus fidèles, et liste « Mettre en veille » aux couleurs d’Explore.',
      'Mobile : cette carte « Quoi de neuf » s’affiche enfin après une mise à jour.',
    ],
    en: [
      'Ambient lighting takes the colour of the playing video, or the site’s own colour (header, brand colour).',
      'The active-tab highlight follows the right tab in the sidebar.',
      'More faithful macOS-style window buttons, and the “Put to sleep” list matches Explore’s look.',
      'Mobile: this “What’s new” card finally shows after an update.',
    ],
  },
  '2.3.2': {
    version: '2.3.2',
    fr: [
      'Le site remplit de nouveau toute la fenêtre (la page en carte reste au choix dans Réglages › Apparence).',
      'Bouclier par site : désactivez-le sur un site qui ne marche pas, et voyez les pubs bloquées sur la page.',
      'Après une fermeture inattendue, Explore propose de rouvrir vos onglets (si leur réouverture automatique est coupée).',
      'Les miniatures des onglets sont gardées d’un lancement à l’autre.',
      'Android : les fichiers créés par les sites se téléchargent, et les messages s’affichent dans l’îlot.',
    ],
    en: [
      'Sites fill the whole window again (the card layout is still available in Settings › Appearance).',
      'Shield per site: turn it off on a site that breaks, and see the ads blocked on the page.',
      'After an unexpected shutdown, Explore offers to reopen your tabs (if reopening them automatically is off).',
      'Tab thumbnails are kept from one launch to the next.',
      'Android: files created by sites download, and messages show in the island.',
    ],
  },
};

/** Notes à montrer : seulement après une mise à jour (pas à la première installation), une fois. */
export function notesToShow(current: string, lastSeen: string | null): Notes | null {
  if (!lastSeen || lastSeen === current) return null;
  return WHATS_NEW[current] ?? null;
}

/** Ancre de la version sur la page des nouveautés : 2.3.2 → #v2-3-2. */
export const notesUrl = (version: string) => `https://explore.thefoxy.me/nouveautes.html#v${version.replace(/\./g, '-')}`;
