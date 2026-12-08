# Explore mobile (Android et iPhone) — conception

Date : 8 décembre 2026. Statut : en attente de validation.

## Pourquoi

Sur les navigateurs mobiles actuels (Chrome en tête), les barres du haut et du bas sont trop grandes : le site n'a qu'environ 74 % de l'écran. Explore mobile met le site au premier plan. Le navigateur se fait petit, sans pour autant disparaître.

L'ancienne base mobile (Capacitor, `android/`, `ios/`, `src/legacy`) est abandonnée. Elle affichait les sites dans une iframe, avec un contournement des en-têtes X-Frame : beaucoup de sites refusaient, et les connexions Google cassaient. On repart sur une base propre.

**Réussite :** Foxy remplace Chrome par Explore comme navigateur principal sur son téléphone. Explore mobile a la même tête et les mêmes thèmes que la version PC, et retrouve son compte, ses favoris et son historique.

## Objectifs (première version)

1. **La barre « îlot → pastille »** (choix de Foxy, maquettes B + A) :
   - **Au repos :** un îlot compact flotte en bas, au niveau du pouce. Il contient retour, adresse (domaine et cadenas), compteur d'onglets et menu.
   - **Quand on fait défiler la page vers le bas :** l'îlot se rétracte en pastille dans un coin. Elle porte un point de couleur, le domaine et le compteur.
   - **Pastille :** toucher la pastille fait revenir l'îlot ; la glisser à gauche ou à droite change d'onglet. Remonter un peu dans la page fait aussi revenir l'îlot.
   - **Panneau :** toucher l'adresse ouvre un panneau qui monte du bas, avec la saisie et les suggestions, les onglets récents et les actions.
2. **Vue des onglets** (inspirée d'Opera et Brave, validée en maquette) :
   - On l'ouvre en touchant le compteur.
   - Grille de cartes sur deux colonnes, avec aperçu, icône et titre.
   - Toucher une carte y mène ; glisser une carte sur le côté la ferme.
   - Bouton « + », « Tout fermer », « Terminé ».
   - En haut, un menu déroulant : « Onglets » / « Privé » en v1, puis les espaces.
3. **Navigation :**
   - onglets restaurés au redémarrage ;
   - retour système d'Android ;
   - tirer pour recharger ;
   - nouvel onglet avec la page d'accueil Explore.
4. **Recherche :** suggestions, moteur choisi dans les réglages (Explore Recherche par défaut, comme sur PC).
5. **Bloqueur de pubs :** même liste de domaines que sur PC (liste embarquée, liste distante, domaines ajoutés par l'utilisateur), interrupteur, compteur.
6. **Compte Explore et synchronisation** des favoris et de l'historique, avec le même projet Firebase que sur PC (`src/app/lib/cloud.ts`).
7. **Connexions sur les sites** (Google, Discord…) dans une vraie vue web, avec les fenêtres OAuth autorisées comme sur PC (`is_auth_popup`).
8. **Téléchargements :** enregistrer un fichier, l'ouvrir depuis Explore. **Partage :** « Partager vers Explore » depuis les autres apps ouvre le lien dans un onglet.
9. **Navigateur par défaut :** Explore se déclare navigateur (Android : filtres d'intention http/https et catégorie BROWSABLE ; iOS : l'autorisation « navigateur par défaut » d'Apple n'est pas disponible pour une app non signée par l'App Store, voir Contraintes).
10. **Apparence :** les mêmes thèmes et accents qu'en version PC (`src/app/lib/theme.ts`), mode clair, sombre ou système.

## Plus tard (non inclus en v1)

- espaces avec leurs couleurs ;
- éclairage d'ambiance (îlot et pastille teintés par le site) ;
- mots de passe ;
- mise en veille des onglets.

## Hors sujet sur mobile

- aperçu au survol ;
- palette Ctrl+K (le panneau la remplace) ;
- mise en page « carte » du PC ;
- VPN ;
- Discord Rich Presence ;
- mise à jour automatique : sur Android, l'APK suivant s'installe par-dessus ; sur iPhone, AltStore ou SideStore s'en chargent.

## Anti-objectifs (échec même si ça « marche »)

- **Des barres aussi grosses que celles de Chrome :** au repos, le site doit garder au moins ~90 % de l'écran, et ~96 % en défilement.
- **Revenir à des iframes,** ou à tout ce qui empêche un site de s'afficher ou de se connecter normalement.
- **Une interface mobile qui ne ressemble pas à Explore :** pas une app générique, c'est la même identité bleu nuit et les mêmes thèmes.
- **Des gestes qu'on ne trouve pas :** la pastille et l'îlot restent toujours visibles. Pas de navigateur caché derrière un geste secret.

## Contraintes

- **Un seul développeur :** une seule interface pour PC et mobile.
- **Pas de Mac ni de compte Apple payant :**
  - L'iPhone se construit sur GitHub Actions (`macos-latest`) en IPA **non signé**, installé avec AltStore ou SideStore. C'est la méthode déjà utilisée par SAKURA (`/home/foxy/Projets/SAKURA/.github/workflows/mobile-release.yml`).
  - Sur iPhone, le moteur est forcément WebKit.
  - Le réglage « navigateur par défaut » d'iOS demande une autorisation Apple : pas possible en IPA non signé. Sur iPhone, on garde seulement « Partager vers Explore ».
- **Android :** APK universel signé avec une clé du projet (secrets GitHub, comme SAKURA).
- **Sur Android, Tauri (wry) ne sait pas afficher plusieurs vues web dans une fenêtre :** `build_as_child` n'existe que sur macOS, Windows et Linux X11. On ne peut donc pas réutiliser tel quel `tabs.rs`, qui crée un webview enfant par onglet.
- **Dépendances réservées au bureau :** une partie de `src-tauri` ne compile pas pour mobile (`keyring`, `discord-rich-presence`, `webkit2gtk`, proxy local, updater, single-instance). Il faut les isoler derrière `cfg(desktop)`.

## Approches envisagées

1. **Tauri mobile, avec un module natif pour les onglets (retenue).** L'interface est en React dans la vue web de Tauri : îlot, pastille, panneau, vue des onglets, réglages, thèmes, stores, synchro. Les pages des sites sont de vraies vues web natives, gérées par un plugin Tauri écrit en Kotlin (Android `WebView`) et en Swift (iOS `WKWebView`).
   - **Pour :** une seule interface, la reprise du code PC, et la chaîne de build de SAKURA.
   - **Contre :** la superposition entre l'interface et la page est délicate.
2. **Deux apps natives (Kotlin/Compose et SwiftUI).** Écartée : deux bases de code, et thèmes, synchro et réglages refaits deux fois. Trop lourd pour une seule personne.
3. **Android sur GeckoView (moteur Firefox).** Écartée :
   - Android seulement (Apple impose WebKit), donc deux moteurs à gérer ;
   - APK d'environ 80 Mo.
   - Elle apportait un meilleur bloqueur et des extensions, ce qui n'est pas prioritaire.
4. **Capacitor.** Écartée : c'est l'ancienne base, et elle n'apporte rien de plus que Tauri pour ce besoin.

Foxy a choisi l'approche 1.

## Architecture

### Disposition des vues (le point délicat)

**Décision.** La vue web d'Explore (l'interface) et la vue du site sont deux vues natives empilées. Sur Android, une vue web transparente ne laisse pas passer les touchers à travers ses zones vides. On ne compte donc pas sur la transparence pour les touchers : à chaque état, le plugin **redimensionne et repositionne** la vue de l'interface pour qu'elle couvre uniquement ce qui est affiché.

- **Îlot ou pastille :**
  - La vue du site occupe tout l'écran, sous les barres système, avec des marges de sécurité.
  - La vue de l'interface ne couvre que le rectangle de l'îlot ou de la pastille, avec un fond transparent pour les coins arrondis.
  - Le flou « verre » derrière l'îlot n'est pas obligatoire en v1 : un fond opaque à 86 % suffit.
- **Panneau, vue des onglets, réglages et pages internes** (favoris, historique, téléchargements) : la vue de l'interface passe en plein écran au-dessus du site.
- **Nouvel onglet** (page d'accueil Explore) : affiché par l'interface en plein écran, sans vue de site, comme sur PC.

**À prouver en premier.** Le prototype Android doit démontrer trois choses :

1. le redimensionnement sans clignotement ;
2. le défilement du site sous la pastille ;
3. la détection du sens de défilement du site, pour passer de l'îlot à la pastille.

**Détection du défilement :**

- Android : `View.OnScrollChangeListener` de la vue du site.
- iOS : `UIScrollViewDelegate` de `WKWebView.scrollView`.

Le plugin envoie à l'interface des événements `scroll` (sens, position en haut de page ou non). C'est l'interface qui décide de l'état.

### Plugin natif « tabs mobile »

Il reprend le contrat de `native.tabs` (`src/app/native.ts`). L'interface ne voit pas la différence entre PC et mobile, à part `layout`, qui sur mobile passe un état (`island` | `pill` | `full` | `hidden`) et le rectangle de l'interface plutôt que des rectangles d'onglets.

**Commandes :**

- `open`, `navigate`, `close` ;
- `url` ;
- `action` : back, forward, reload, stop ;
- `clearData` ;
- `capture` : aperçu JPEG pour les cartes, réutilise le store `thumbs.ts`.

**Événements remontés,** les mêmes que sur PC :

- `tab:url`, `tab:title`, `tab:favicon`, `tab:loading` ;
- `tab:new-window` : `target=_blank`, ouvert dans un nouvel onglet, sauf pour les fenêtres OAuth, autorisées en popup ;
- `tab:download` ;
- plus `scroll`, propre au mobile.

**Une vue par onglet**, avec au plus N vues vivantes. Les autres sont détruites et rechargées depuis leur URL quand on y revient. N est laissé au constructeur, voir plus bas. Les onglets privés n'écrivent rien sur le disque :

- Android : pas de cache, cookies effacés à la fermeture du dernier onglet privé ;
- iOS : `WKWebsiteDataStore.nonPersistent()`.

**Fichiers :** côté Rust, le plugin vit dans `src-tauri/plugins/tabs-mobile/`, ou en module interne si c'est plus simple (au choix du constructeur). Kotlin dans `android/`, Swift dans `ios/`, à l'intérieur du plugin.

### Bloqueur de pubs

- **Même source de domaines** que `shield.rs` : liste embarquée, liste distante rafraîchie chaque semaine, domaines utilisateur. Cette logique (chargement, cache, correspondance d'hôte) est sortie de la partie proxy pour être partagée avec le mobile.
- **Android :** `WebViewClient.shouldInterceptRequest`. On répond vide quand l'hôte ou un domaine parent est dans la liste. Le plugin reçoit la liste depuis Rust.
- **iOS :**
  - On compile la liste en `WKContentRuleList` (règles `url-filter` par domaine), qu'on recompile quand elle change.
  - Le compteur de blocages n'est pas disponible avec cette API : sur iPhone, on affiche « Actif » sans nombre.

### Interface

- **Où :**
  - Même dossier `src/app` ; `src/main.tsx` monte l'interface mobile quand la plateforme est Android ou iOS (au lieu de `legacy`).
  - Composants mobiles dans `src/app/mobile/` : `Island`, `Pill`, `Sheet`, `TabGrid`, `MobileApp`.
- **Partagé avec le PC :** stores (`tabs`, `settings`, `library`, `thumbs`, `ui`), `lib/` (url, cloud, theme, bookmarks, ddg), pages Réglages, Favoris, Historique, Téléchargements et NewTab, adaptées à la largeur mobile.
- **Réglages mobiles :** on cache les sections sans objet sur mobile (VPN, raccourcis clavier, mise en page carte, aperçu au survol, mise à jour).
- **Barres système :**
  - Barre d'état visible, à la couleur du thème.
  - Barre de navigation par gestes transparente.
  - Le site passe dessous, avec les marges `safe-area`.

### Compte et connexion

- **Firebase, comme sur PC.** La connexion Google passe par `explore.thefoxy.me/auth`, qui renvoie vers l'app par lien profond `explore://`, comme sur PC.
- **Le lien profond** est déclaré dans le manifeste Android et l'`Info.plist` (comme SAKURA pour `sakura://`).
- **Lien de connexion par e-mail :** il doit lui aussi rouvrir l'app.

### Partage, navigateur par défaut, téléchargements

- **Android :**
  - filtres d'intention `ACTION_VIEW` http/https (catégories BROWSABLE et DEFAULT) ;
  - `ACTION_SEND` text/plain pour « Partager vers Explore » ;
  - téléchargements via `DownloadManager`, vers le dossier Téléchargements.
- **iOS :**
  - extension de partage « Ouvrir dans Explore », si elle tient dans l'IPA non signé ; sinon le lien profond `explore://open?url=…` ;
  - téléchargements vers le dossier de l'app, visibles dans Fichiers.

### Build et distribution

- **Nouveau workflow `.github/workflows/mobile-release.yml`,** sur le modèle de SAKURA. Déclenché à la publication d'une release :
  - Android : `tauri android init --ci`, icônes, `tauri android build --apk`, signature `apksigner`, puis `Explore_<version>_android.apk` attaché à la release ;
  - iOS : `tauri ios init --ci`, `xcodegen`, build non signé, IPA attaché.
- **Les projets natifs générés** (`src-tauri/gen/`) ne sont pas commités.
- **Nettoyage de l'ancien mobile :**
  - On supprime `build-android.yml`, `build-ios.yml`, `capacitor.config.ts`, `android/`, `ios/`, `src/legacy` et les dépendances `@capacitor/*` et `capacitor-plugin-xframe`.
  - On garde `firebase/` et ce qui sert au PC.
- **Secrets à créer par Foxy :** `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `ANDROID_STORE_PASSWORD`. Le constructeur génère le keystore et explique comment le mettre en secret.
- **Identifiant d'app :** `com.explore.browser`, celui de `tauri.conf.json`, que Tauri reprend pour Android et iOS. Choix de Claude.
- **Version :** la même que le PC. Une release publie toutes les plateformes. Choix de Claude.
- **Site :** la page de téléchargement propose l'APK et l'IPA, avec quelques mots sur AltStore.

## Ordre de travail

1. Prototype Android : une vraie page, l'îlot et la pastille par-dessus, redimensionnement, détection du défilement. C'est le point de décision sur la faisabilité de la disposition.
2. `src-tauri` compilable pour mobile (`cfg(desktop)`) et workflow de build Android.
3. Plugin d'onglets Android complet, et interface mobile (îlot, pastille, panneau, vue des onglets).
4. Bloqueur de pubs, compte et synchro, téléchargements, partage, navigateur par défaut.
5. Portage iOS du plugin (Swift) et build IPA.
6. Nettoyage de l'ancienne base Capacitor, page de téléchargement du site, release.

## Laissé au constructeur

- nombre maximal de vues de site gardées en mémoire (proposition : 5) ;
- seuils de défilement pour passer de l'îlot à la pastille, et durée des animations ;
- coin par défaut de la pastille (proposition : en bas à droite, déplaçable vers la gauche) ;
- forme du plugin (crate séparé ou module interne) ;
- détails de mise en page du panneau.
