# Explore

Navigateur web léger pour Windows, macOS et Linux. Site : [explore.thefoxy.me](https://explore.thefoxy.me). L'interface est en React, le reste en Rust avec [Tauri 2](https://tauri.app) : Explore utilise le moteur web du système au lieu d'embarquer Chromium.

| | Explore 1.x (Electron) | Explore 2 (Tauri) |
| --- | --- | --- |
| Moteur web | Chromium embarqué | WebView2 (Windows), WebKit (macOS), WebKitGTK (Linux) |
| Backend | Node.js | Rust |
| Bloqueur | `@cliqz/adblocker-electron` | Proxy local en Rust, blocage par domaine |
| Mots de passe | `localStorage` en clair | Chiffrés (ChaCha20-Poly1305), clé dans le trousseau du système |

## Fonctionnalités

- Onglets verticaux ou horizontaux (gauche, haut, droite, bas), glisser-déposer, onglets privés, réouverture du dernier onglet fermé, écran partagé (expérimental)
- Barre d'adresse avec suggestions (historique, favoris, moteur de recherche), choix du moteur
- Bouclier : blocage des domaines de publicité et de pistage dans tous les onglets, liste mise à jour chaque semaine, domaines personnels
- VPN : routage des onglets via un proxy du pays choisi, avec la latence réelle de chaque serveur
- Favoris avec dossiers, barre de favoris, import depuis Chrome, Firefox, Edge ou Safari (export HTML)
- Historique, téléchargements, gestionnaire de mots de passe, mode lecture, vidéo en incrustation, recherche dans la page, zoom
- Explore Recherche : résultats sans publicité (Brave Search par le serveur d'Explore, plusieurs index en secours), images, vidéos, actualités, fiche Wikipédia à côté des résultats
- Palette de commandes (`Ctrl+K`), raccourcis personnalisables, sessions enregistrables
- Compte optionnel (Firebase : e-mail, lien de connexion ou Google) : synchronisation de l'historique et des favoris
- Thèmes clair, sombre ou système, cinq palettes, six couleurs d'accent, interface en français et en anglais
- Statut Discord désactivable, mises à jour automatiques signées

## Développement

Prérequis : Node.js 22, Rust stable et les [dépendances système de Tauri](https://tauri.app/start/prerequisites/) (sous Linux : `libwebkit2gtk-4.1-dev`, `librsvg2-dev`, `libdbus-1-dev`).

```bash
npm install
```

```bash
npm run dev
```

`npm run dev` lance Vite et l'application Tauri avec rechargement à chaud de l'interface.

Variables facultatives, dans un fichier `.env` (voir `.env.example`, jamais commité) :

- `VITE_FIREBASE_*` : seulement pour viser un autre projet Firebase. Par défaut, comptes et synchro utilisent l'app « Explore » du projet `lunaverse-88e6c` (Firebase Auth et Firestore). Les règles Firestore sont dans `firebase/firestore.rules` (`firebase deploy --only firestore`) ; elles reprennent aussi celles du site lunaverse.
- `EXPLORE_FEEDBACK_WEBHOOK` (variable d'environnement au moment de la compilation Rust) : webhook Discord des suggestions.

### Vérifications

```bash
npm test
```

```bash
npm run test:rust
```

```bash
npx eslint src/app && npx tsc -b
```

### Compilation

```bash
npm run build
```

Les installateurs sont produits dans `src-tauri/target/release/bundle/`. Pour une version publiée, la CI (`.github/workflows/build-releases.yml`) compile Windows, Linux et macOS (Intel et Apple Silicon) et joint les fichiers à la release GitHub.

Les artefacts de mise à jour signés ne sont produits qu’en CI (`src-tauri/tauri.release.conf.json`). Avant la première release, générez la clé de signature des mises à jour, puis remplacez `pubkey` dans `src-tauri/tauri.conf.json` par la clé publique :

```bash
npm run tauri signer generate -- -w ~/.tauri/explore.key  # déjà fait : la clé publique est dans tauri.conf.json
```

Secrets GitHub attendus : `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `EXPLORE_FEEDBACK_WEBHOOK`.

## Identité visuelle

La marque est un cadran de boussole ouvert au nord-est, traversé par l'aiguille. Les sources sont dans `branding/` :

- `mark.svg` : la marque seule ; `icon.svg` : l'icône d'application (tuile bleu nuit et graticule) ; `wordmark.svg` : « Explore » en Schibsted Grotesk, vectorisé
- `installer-*.svg`, `dmg-background.svg`, `splash.svg` : installateur Windows, fenêtre du DMG macOS, écran de lancement mobile

Palette : bleu nuit `#0d1426` (fond), `#111a30` (surfaces), bleu Explore `#5b95ff` (accent, `#1f5ad6` en mode clair). Police : Schibsted Grotesk, embarquée.

Pour régénérer les images après une modification des SVG :

```bash
node branding/render.cjs
```

```bash
npx tauri icon branding/out/icon-1024.png -o src-tauri/icons
```

Les BMP de l'installateur NSIS (`src-tauri/installer/`) se refont depuis `branding/out/installer-*.png` (ImageMagick : `convert … -flatten BMP3:…`).

## Architecture

```
src/app/            Interface (React 19, Zustand, Tailwind 4)
  components/       Barre d'onglets, barre d'adresse, panneaux, dialogues
  pages/            Pages internes explore:// (nouvel onglet, réglages…)
  store/            État : onglets, réglages, bibliothèque, interface
  native.ts         Seul point de contact avec Rust
src-tauri/src/
  tabs.rs           Une webview native par onglet, placée par l'interface
  proxy.rs          Proxy HTTP local par lequel passent les onglets
  shield.rs         Listes de blocage, VPN, statistiques
  vault.rs          Coffre des mots de passe
  search.rs         Recherche Explore (serveur d'Explore, index de secours fusionnés) et suggestions
  smoke.rs          Test de fumée lancé en CI sous Windows (EXPLORE_SMOKE)
  presence.rs       Statut Discord
src/app/mobile/     Interface mobile : îlot, pastille, vue des onglets
src-tauri/plugins/explore-tabs/
                  Plugin Android (Kotlin) : une WebView par onglet, bloqueur, liens reçus, téléchargements
website/            Site explore.thefoxy.me (HTML et CSS statiques, publié sur Netlify)
```

L'interface est une webview, chaque onglet en est une autre, superposée à la zone de contenu. L'interface mesure cette zone et appelle `tabs_layout`. Quand un dialogue ou un menu recouvre la page, les onglets sont masqués le temps qu'il reste ouvert. Les pages internes (`explore://…`) sont rendues par l'interface.

Les onglets n'ont accès à aucune commande Tauri (`capabilities/default.json` ne vise que la webview `ui`). Leurs données (cookies, cache) sont dans un profil séparé : effacer les données de navigation ne touche pas aux réglages.

## Limites connues

- **Extensions Chrome** : non prises en charge. Elles reposaient sur Chromium, que Tauri n'embarque pas.
- **Bouclier** : le blocage se fait par nom de domaine, comme un bloqueur DNS. Les publicités servies par le site lui-même, et le masquage d'éléments (cosmétique), ne sont pas gérés.
- **Rendu des sites** : chaque système a son moteur. Un site peut s'afficher différemment sous Linux (WebKitGTK) et sous Windows (WebView2).
- **macOS** : macOS 14 minimum (nécessaire pour faire passer les onglets par le proxy local).
- **Données de la version Electron** : réglages, historique et mots de passe stockés par Electron ne sont pas repris automatiquement. Les favoris peuvent être réimportés depuis un export HTML.
- **Mobile** : Android seulement pour l'instant (APK à installer soi-même, Android 7 minimum). La version iPhone est à venir.

## Licence

GPL-3.0
