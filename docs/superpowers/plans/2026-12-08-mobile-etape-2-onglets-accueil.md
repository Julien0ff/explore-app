# Explore mobile, étape 2 : onglets, page d'accueil, icônes — plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Explore Android devient un vrai navigateur à onglets : page d'accueil Explore au lancement, onglets multiples restaurés, vue des onglets en cartes, panneau d'adresse avec suggestions, menu, pages internes (Réglages, Favoris, Historique), icône et nom Explore.

**Architecture:** L'interface mobile réutilise les magasins du PC (`useTabs`, `useSettings`, `useLibrary`, `useThumbs`). `native.tabs` route vers le plugin Kotlin `explore-tabs` quand l'app tourne sur mobile ; un hook traduit les évènements du plugin en mises à jour du magasin. Un onglet interne (`explore://…`) est peint par la vue de l'interface en plein écran, sites masqués ; un onglet web montre sa WebView et l'interface se réduit à l'îlot ou à la pastille.

**Tech Stack:** Tauri 2 mobile, Kotlin (WebView, SwipeRefreshLayout, androidx.webkit Profile), React 19 + zustand, Vitest, JUnit.

**Spec:** `docs/superpowers/specs/2026-12-08-explore-mobile-design.md` (objectifs 1 à 4 et 10, « Plugin natif », « Interface », ordre de travail point 3).

## Global Constraints

- Identifiant `com.explore.browser`, nom affiché « Explore ».
- Au repos le site garde ≥ ~90 % de l'écran ; l'îlot et la pastille restent toujours visibles sur un site.
- Pas d'iframe : chaque onglet web est une WebView du système.
- Au plus **5** WebViews vivantes ; les autres sont libérées et rechargées depuis leur URL à l'activation.
- Onglets privés : rien sur le disque (profil WebView séparé quand le système le permet), jamais restaurés.
- Mêmes thèmes et accents que le PC ; barre d'état à la couleur de fond du thème.
- Textes en français et anglais via `useT`.

## Review Focus

1. Ouvrir un lien `target=_blank` ou une fenêtre `window.open` (connexion Google) : nouvel onglet, `window.opener` intact, `window.close()` ferme l'onglet et revient à l'ouvreur.
2. Fermer le dernier onglet, ou fermer l'onglet actif depuis la grille : on retombe toujours sur un onglet visible (jamais un écran vide sans îlot).
3. Retour Android sur la page d'accueil ou au début de l'historique d'un site : panneau ouvert → fermé ; onglet ouvert par un autre → fermé, retour à l'ouvreur ; sinon l'app passe en arrière-plan (pas de sortie brutale).
4. Rotation et clavier pendant que la grille ou une page interne est affichée : l'interface reste plein écran, les marges système respectées.
5. Plus de 5 onglets web : les plus anciens sont libérés sans perdre leur URL ni leur titre ; l'onglet privé n'est jamais libéré (il perdrait sa session).

---

### Task 1: Icônes et nom

**Files:** Create `branding/android/{background,foreground,monochrome}.svg`, `branding/android/app-icon.json`, `scripts/android-icons.sh`. Modify `.github/workflows/mobile-release.yml`, `package.json` (script `icons:android`).

- [ ] Icône adaptative : fond plein cadre (dégradé `#17295a → #0b1430` + graticule), premier plan = marque dans la zone sûre, icône monochrome (Android 13).
- [ ] `scripts/android-icons.sh` : `tauri icon branding/android/app-icon.json -o <tmp>` puis copie de `<tmp>/android/.` dans `src-tauri/gen/android/app/src/main/res/` (les icônes PC ne sont pas touchées).
- [ ] Le workflow appelle ce script après `tauri android init --ci`.
- [ ] Vérif : aperçu masqué en cercle lisible ; `res/mipmap-anydpi-v26/ic_launcher.xml` présent.

### Task 2: Plugin Kotlin complet

**Files:** Modify `TabsPlugin.kt`, `build.rs` (COMMANDS), `permissions/default.toml`, plugin `build.gradle.kts`. Create `BackRoute.kt`, `BackRouteTest.kt`.

**Interfaces — Produces (commandes, args en camelCase) :**
- `open {id, url?, private}` ; `navigate {id, url}` ; `close {id}` ; `show {id?}` (absent → toutes les pages de sites cachées) ; `action {id, type}` avec `type ∈ back|forward|reload|stop` ; `url {id} → {url: string|null}` ; `capture {id} → {data: string|null}` (data URL JPEG, 360 px de large) ; `setUi` (inchangé) ; `chrome {color, light}` (barres système) ; `insets {} → {top,bottom,left,right}` (px CSS) ; `minimize {}`.
- Évènements : `loading {id,url}`, `loaded {id,url}`, `url {id,url}` (changement d'URL sans rechargement), `title {id,title}`, `scroll {id,direction,atTop}`, `back {}`, `opened {id,url,opener}` (nouvelle fenêtre créée par le site, déjà rattachée), `closed {id}` (le site a appelé `window.close()`), `insets {top,bottom,left,right}`.
- `BackRoute.decide(mode: String, canGoBack: Boolean): BackRoute` → `SITE_BACK` si `mode != "full" && canGoBack`, sinon `TO_UI`.

- [ ] Test JUnit `BackRouteTest` : `("island", true) → SITE_BACK`, `("pill", true) → SITE_BACK`, `("island", false) → TO_UI`, `("full", true) → TO_UI`. Le voir échouer, puis implémenter.
- [ ] Chaque onglet = `SwipeRefreshLayout` contenant la WebView (tirer pour recharger seulement quand la page est en haut).
- [ ] `setSupportMultipleWindows(true)` + `onCreateWindow` : nouvelle WebView rattachée par `WebViewTransport`, id `w<n>`, évènement `opened`. `onCloseWindow` → `closed`.
- [ ] Privé : profil `androidx.webkit` « private » si `MULTI_PROFILE` est pris en charge, supprimé à la fermeture du dernier onglet privé ; sinon cache désactivé.
- [ ] Retour système : `BackRoute.decide` ; `SITE_BACK` → `goBack()`, `TO_UI` → évènement `back`.
- [ ] `./gradlew :tauri-plugin-explore-tabs:testDebugUnitTest` vert ; build APK OK.

### Task 3: Pont et `native.tabs` sur mobile

**Files:** Modify `src/app/mobile/bridge.ts`, `src/app/native.ts`. Test `src/app/mobile/bridge.test.ts`.

**Interfaces — Produces :** `tabsMobile` couvre toutes les commandes de la tâche 2 ; `nativeTabsMobile` implémente le type de `native.tabs` (open, navigate, close, url, layout = no-op, action : back/forward/reload/stop, le reste no-op, clearData, fill/ambient/playing neutres). `native.tabs` vaut `nativeTabsMobile` quand `isMobileTauri`.

- [ ] Test : avec `invoke` simulé, `nativeTabsMobile.open('a','https://x',true)` appelle `plugin:explore-tabs|open` avec `{id:'a',url:'https://x',private:true}` ; `action('a',{type:'reload'})` → `plugin:explore-tabs|action {id:'a',type:'reload'}` ; `action('a',{type:'zoom',level:2})` n'appelle rien ; `url('a')` renvoie la chaîne de `{url}`.

### Task 4: Session mobile (logique pure)

**Files:** Create `src/app/mobile/session.ts`, `src/app/mobile/session.test.ts`. Modify `src/app/store/tabs.ts` (méthode `adopt`). Test tabs `src/app/store/tabs.test.ts`.

**Interfaces — Produces :**
- `backAction(s: {panel: boolean; tab: {url: string}; opener: string | null; canGoBack: boolean}): 'closePanel' | 'siteBack' | 'closeTab' | 'home' | 'minimize'` — panneau → closePanel ; ouvreur connu → closeTab ; page interne autre que l'accueil → home ; sinon minimize. (`siteBack` réservé à l'îlot.)
- `toSleep(tabs: {id; native; isPrivate; url}[], recent: string[], activeId: string, max = 5): string[]` — onglets web natifs non privés au-delà des `max` plus récents, jamais l'actif.
- `swipeStep(dx: number, threshold = 56): -1 | 0 | 1` — vers la gauche = suivant (+1).
- `useTabs.adopt(id: string, url: string, opener: string): void` — insère après l'ouvreur un onglet `native: true, loading: true` déjà existant côté natif, l'active.

- [ ] Tests : chaque branche de `backAction` ; `toSleep` avec 7 onglets web (dont un privé et l'actif) → libère les 2 plus anciens non privés ; `swipeStep(-80)=1`, `swipeStep(80)=-1`, `swipeStep(20)=0` ; `adopt` place l'onglet juste après l'ouvreur, actif, même espace.

### Task 5: Coque mobile sur les magasins

**Files:** Modify `MobileApp.tsx`, `bar.ts` (+tests), `Island.tsx`, `Pill.tsx`, `mobile.css`. Create `src/app/mobile/useMobileTabs.ts`. Export `InternalPage` depuis `Viewport.tsx`.

**Interfaces:**
- `bar.ts` : `layoutFor(state, pillWidth, page = false)` → `{mode:'full'}` si `page` ; `createBar(...).setPage(page: boolean)` renvoie la disposition et ignore les défilements tant que `page`.
- `useMobileTabs()` : écoute les évènements du plugin → `patch` du magasin (`loading`, `loaded`, `url`, `title`), `opened` → `adopt`, `closed` → `close` ; montre l'onglet actif (`show(id)` ou `show()` s'il est interne) ; libère via `toSleep` ; garde `recent` ; met à jour la miniature de l'onglet quitté (`capture`) ; pousse la couleur du thème vers `chrome` ; reçoit `insets` → variables CSS `--sa-top/--sa-bottom/--sa-left/--sa-right`.
- [ ] Test `bar.test.ts` : `layoutFor('island', 0, true)` = `{mode:'full'}` ; après `setPage(true)`, un `scroll down` ne rétracte pas l'îlot ; `setPage(false)` renvoie la disposition îlot.
- [ ] Au lancement : onglets restaurés, sinon la page d'accueil `explore://newtab` (plus de site forcé).
- [ ] Page interne : `InternalPage` plein écran sous la barre d'état, îlot flottant en bas (même rendu qu'au-dessus d'un site).
- [ ] Îlot : retour (`siteBack` ou `backAction`), adresse, compteur → grille, menu. Pastille : glisser = `cycle(swipeStep)`.

### Task 6: Vue des onglets

**Files:** Create `src/app/mobile/TabGrid.tsx`. Modify `mobile.css`, `MobileApp.tsx`.

- [ ] Grille 2 colonnes de cartes : miniature (ou carte « Explore » pour une page interne), favicon, titre, croix ; toucher = activer et fermer la grille ; glisser une carte de plus de 40 % de sa largeur = fermer l'onglet.
- [ ] En haut : menu déroulant « Onglets / Privé » (compte de chaque), « Terminé ». En bas : « Tout fermer », bouton « + » (nouvel onglet normal ou privé selon la liste affichée).
- [ ] Ouvrir la grille capture d'abord l'onglet actif.

### Task 7: Panneau d'adresse et menu

**Files:** Modify `Sheet.tsx`. Create `src/app/mobile/Menu.tsx`.

- [ ] Panneau : suggestions du moteur (`native.search.suggest`, 150 ms d'attente), favoris et historique correspondants (6 max), onglets ouverts correspondants (« Aller à l'onglet »).
- [ ] Menu (bouton ⋮) : Avancer, Recharger, Nouvel onglet, Nouvel onglet privé, Ajouter aux favoris / Retirer, Partager le lien (Web Share), Favoris, Historique, Réglages.

### Task 8: Pages internes à la taille mobile

**Files:** Modify `Settings.tsx`, `NewTab.tsx`, `mobile.css`, `src/app/lib/platform.ts` (create: `isMobile`).

- [ ] Réglages : sections en liste en haut (défilement horizontal), pas de colonne latérale ; sections masquées sur mobile : Raccourcis, VPN, mise en page carte, aperçu au survol, mise à jour, Discord.
- [ ] Accueil : marges réduites, horloge plus petite, raccourcis en 4 colonnes, appui long = menu du raccourci.
- [ ] Vérif visuelle dans le navigateur à 390×844 (`npm run dev:web`, classe `mobile`).

### Task 9: Build et essai

- [ ] `npm test`, `npm run lint`, JUnit, `cargo clippy` verts.
- [ ] APK arm64 signé clé debug → `~/Téléchargements/Explore-prototype-3.apk`, envoyé à Foxy.
