# Explore mobile, étape 1 : socle et prototype Android — plan de mise en œuvre

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** obtenir un APK Android qui affiche une vraie page web en plein écran, avec par-dessus l'îlot Explore qui devient pastille quand on fait défiler, et le panneau d'adresse quand on touche l'adresse. Ce prototype valide le point délicat de la conception avant de construire le reste.

**Architecture :**
- Le même crate `src-tauri` compile pour Android : le code propre au bureau passe derrière `cfg(desktop)`.
- Un plugin Tauri local `explore-tabs`, en Kotlin, gère :
  - les vues web des sites, empilées sous la vue de l'interface ;
  - la taille et la position de la vue de l'interface (`setUi`) ;
  - le défilement des sites, envoyé à l'interface.
- L'interface mobile (`src/app/mobile/`) est en React, pilotée par une machine d'états pure (`bar.ts`).

**Tech Stack :** Tauri 2.12 (mobile), Kotlin (Android WebView), React 19, vitest, GitHub Actions.

**Spec :** `docs/superpowers/specs/2026-12-08-explore-mobile-design.md`. Ce plan couvre les étapes 1 et 2 de son « Ordre de travail ». Les étapes suivantes (onglets complets, bloqueur, compte, iOS…) feront l'objet d'un plan séparé, écrit après le retour de Foxy sur le prototype.

## Global Constraints

- **Identifiant d'app :** `com.explore.browser`. Package Kotlin du plugin : `com.explore.tabs`.
- **Place laissée au site :**
  - au repos (îlot), au moins ~90 % de l'écran ;
  - en pastille, ~96 %.
  - Îlot : hauteur 52 px CSS, marges 10 px à gauche et à droite, 18 px au-dessus de la barre de gestes.
  - Pastille : hauteur 40 px, marge 12 px, coin en bas à droite.
- **Jamais d'iframe** pour afficher un site.
- **Les projets natifs générés** (`src-tauri/gen/`) ne sont pas commités : on les ajoute à `.gitignore`.
- **Le bureau ne doit pas régresser :** `cargo clippy -- -D warnings`, `cargo test`, `npx eslint src/app`, `npx tsc -b`, `npm test` restent verts.
- **Commits** sur `main`, au nom de Foxy, sans ligne co-auteur. Pas de PR.
- **SDK local :**
  - Android SDK dans `~/Android/Sdk` (NDK `30.0.16248370`, plateformes 34 et 37) ;
  - pas d'émulateur configuré : on teste sur le téléphone de Foxy (adb ou APK) ;
  - `export ANDROID_HOME=~/Android/Sdk NDK_HOME=~/Android/Sdk/ndk/30.0.16248370`.

## Review Focus

- **Défilement très court ou tremblant** (quelques pixels vers le haut puis vers le bas) : l'îlot ne doit pas clignoter. Kotlin n'émet qu'après 24 px cumulés dans le même sens. Le test de la tâche 3 vérifie qu'un `scroll` sans changement d'état ne change rien.
- **Retour en haut de page** par un geste rapide : l'îlot doit revenir même si le dernier sens était « bas ». `atTop` est prioritaire. Test dans la tâche 3.
- **Touche retour d'Android :**
  1. si le panneau est ouvert, elle le ferme ;
  2. sinon, si le site a un historique, elle revient en arrière ;
  3. sinon, l'app se ferme.
  Test dans la tâche 3, vérification manuelle à la tâche 5.
- **Clavier ouvert dans le panneau :** la saisie reste visible au-dessus du clavier. Vérification manuelle à la tâche 5.
- **Rotation de l'écran ou changement de taille :** l'îlot se recale. Kotlin recalcule la position à chaque `onLayoutChange` du parent. Vérification manuelle à la tâche 5.

---

### Task 1 : `src-tauri` compile pour Android

**Files :**
- Modify : `src-tauri/src/lib.rs`
- Modify : `src-tauri/Cargo.toml`
- Create : `src-tauri/capabilities/mobile.json`
- Modify : `src-tauri/capabilities/default.json` (`"platforms": ["linux", "macOS", "windows"]`)
- Modify : `.gitignore` (`src-tauri/gen/android`, `src-tauri/gen/apple`)

**Interfaces :**
- Produces : `pub fn run()`, annoté `#[cfg_attr(mobile, tauri::mobile_entry_point)]`.
  - Sur mobile, `run` crée une `WebviewWindow` `"main"` (`WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))`, fond `NIGHT`).
  - Sur bureau, rien ne change.

- [ ] **Step 1.1 :** dans `Cargo.toml`, déplacer sous `[target.'cfg(any(target_os = "windows", target_os = "linux", target_os = "macos"))'.dependencies]` :
  - `tauri-plugin-updater`, `tauri-plugin-single-instance`, `tauri-plugin-process`, `keyring`, `discord-rich-presence` ;
  - toute autre dépendance qui ne compile pas pour `aarch64-linux-android`.

  `tauri` garde ses features. `unstable` reste nécessaire sur bureau.

- [ ] **Step 1.2 :** dans `lib.rs`, mettre derrière `#[cfg(desktop)]` :
  - les modules `capture`, `presence`, `proxy`, `script`, `smoke`, `tabs`, `vault`, `vpn` ;
  - leurs commandes dans `generate_handler!` (deux listes `#[cfg(desktop)]` / `#[cfg(mobile)]`) ;
  - les plugins updater, single-instance et process ;
  - la création de la fenêtre et du proxy.

  `search`, `services` et `shield` (partie liste de domaines) restent communs s'ils compilent ; sinon, `cfg(desktop)` aussi pour l'instant.

- [ ] **Step 1.3 :** créer `capabilities/mobile.json` :
  - identifiant `mobile`, `"platforms": ["android", "iOS"]`, `"windows": ["main"]` ;
  - permissions `core:default`, `opener:allow-open-url`, `opener:allow-default-urls`, et `explore-tabs:default` (ajoutée à la tâche 2).

- [ ] **Step 1.4 : vérifier que le bureau n'a pas régressé**

Run : `cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings && cargo test --manifest-path src-tauri/Cargo.toml`
Attendu : PASS, 19 tests au moins (plus ceux du plan « navigateur par défaut » s'il est déjà fait).

- [ ] **Step 1.5 : générer et compiler le projet Android**

Run : `export ANDROID_HOME=~/Android/Sdk NDK_HOME=~/Android/Sdk/ndk/30.0.16248370 && npx tauri android init --ci && npx tauri android build --apk --debug --target aarch64`
Attendu : un `.apk` dans `src-tauri/gen/android/app/build/outputs/apk/`. Si la toolchain Rust de la cible manque : `rustup target add aarch64-linux-android` (déjà installée).

- [ ] **Step 1.6 : commit** — `git commit -m "Mobile : le cœur Rust compile pour Android"`

### Task 2 : plugin `explore-tabs` (Kotlin) — vues des sites et disposition

**Files :**
- Create (via `npx tauri plugin new explore-tabs --android --no-example --directory src-tauri/plugins/explore-tabs`, puis adapté) :
  - `src-tauri/plugins/explore-tabs/Cargo.toml`, `build.rs`, `src/lib.rs`, `src/mobile.rs`, `src/desktop.rs` (vide), `permissions/default.toml` ;
  - `src-tauri/plugins/explore-tabs/android/src/main/java/com/explore/tabs/TabsPlugin.kt`.
- Modify : `src-tauri/Cargo.toml` (dépendance `tauri-plugin-explore-tabs = { path = "plugins/explore-tabs" }`, mobile seulement)
- Modify : `src-tauri/src/lib.rs` (`.plugin(tauri_plugin_explore_tabs::init())` sous `#[cfg(mobile)]`)

**Interfaces :**
- Produces (commandes appelées par `invoke('plugin:explore-tabs|<cmd>', args)`) :
  - `open({ id: string, url: string })` : crée la vue du site et l'affiche ;
  - `navigate({ id, url })` ;
  - `show({ id })` ;
  - `close({ id })` ;
  - `setUi(args: UiLayout)`, avec :
    ```ts
    type UiLayout =
      | { mode: 'full' }
      | { mode: 'overlay'; anchor: 'bottom' | 'bottom-right'; width: number | null; height: number; margin: number; bottom: number };
    ```
    - `width: null` veut dire toute la largeur, moins `margin` de chaque côté.
    - Les valeurs sont en px CSS. Kotlin les multiplie par `displayMetrics.density`.
    - En `overlay`, `margin` est la marge latérale. `bottom` est la distance au-dessus de l'encart bas des barres système.
- Produces (événements, à écouter avec `addPluginListener('explore-tabs', name, cb)`) :
  - `loading { id, url }`, `loaded { id, url }`, `title { id, title }` ;
  - `scroll { id, direction: 'up' | 'down', atTop: boolean }` ;
  - `back {}` : touche retour quand le site n'a pas d'historique à remonter et que l'interface est en `full`.

- [ ] **Step 2.1 : générer le squelette du plugin** avec la commande ci-dessus. Le Rust `init()` enregistre `register_android_plugin("com.explore.tabs", "TabsPlugin")`.
  - Liste `COMMANDS` dans `build.rs` : `open`, `navigate`, `show`, `close`, `set_ui`.
  - Côté Kotlin, la méthode s'appelle `setUi`. Tauri convertit le nom : vérifier qu'`invoke('plugin:explore-tabs|set_ui')` aboutit bien à `@Command fun setUi`.
  - `permissions/default.toml` autorise les cinq commandes.

- [ ] **Step 2.2 : disposition dans `TabsPlugin.load(webView)`**
  - Parent : le parent de la vue Tauri (`webView.parent as ViewGroup`, le `FrameLayout` du contenu ; sinon, envelopper la vue Tauri dans un `FrameLayout`).
  - Créer un `FrameLayout` `sites` et l'insérer **à l'index 0** du parent, en `MATCH_PARENT`.
  - Vue Tauri : `setBackgroundColor(Color.TRANSPARENT)`.
  - Activité en plein écran bord à bord : `WindowCompat.setDecorFitsSystemWindows(window, false)`, barre d'état à la couleur `#0d1426`.
  - Lire les encarts système avec `ViewCompat.setOnApplyWindowInsetsListener`. La vue `sites` prend une marge haute égale à la barre d'état. Le bas passe sous la barre de gestes. Pastille : 12 px au-dessus de la barre de gestes.

- [ ] **Step 2.3 : écrire `setUi`**
  - `full` : `LayoutParams(MATCH_PARENT, MATCH_PARENT)`.
  - `overlay` : `LayoutParams(w, h, Gravity.BOTTOM or (CENTER_HORIZONTAL | END))`, avec `bottomMargin = bottom + encart bas` et `rightMargin`/`leftMargin = margin`.
  - Garder la dernière disposition. La réappliquer à chaque changement d'encarts ou de taille du parent (`addOnLayoutChangeListener`).
  - Toujours sur le thread UI (`activity.runOnUiThread`).

- [ ] **Step 2.4 : écrire les vues des sites** (`open`/`navigate`/`show`/`close`)
  - Une `WebView` par `id`, dans une `Map`. Seule celle de l'onglet actif est `VISIBLE`.
  - Réglages : `javaScriptEnabled`, `domStorageEnabled`, `CookieManager.setAcceptThirdPartyCookies(view, true)`.
  - `WebViewClient.onPageStarted` envoie `loading` ; `onPageFinished` envoie `loaded`. `WebChromeClient.onReceivedTitle` envoie `title`.

- [ ] **Step 2.5 : défilement**
  - `setOnScrollChangeListener` sur chaque vue de site.
  - Cumuler `dy` (en px CSS) tant que le sens ne change pas.
  - Émettre `scroll { direction, atTop }` quand le cumul atteint **24 px**, ou quand `atTop` change (`scrollY == 0`). Remettre le cumul à zéro à chaque émission et à chaque changement de sens.

- [ ] **Step 2.6 : touche retour**
  - `OnBackPressedCallback` enregistré sur l'activité.
  - Si l'interface est en `full`, émettre `back` (l'interface ferme son panneau).
  - Sinon, si la vue active `canGoBack()`, appeler `goBack()`.
  - Sinon, désactiver le callback et rappeler `onBackPressedDispatcher.onBackPressed()` pour laisser Android fermer l'app.

- [ ] **Step 2.7 : vérifier**

Run : `npx tauri android build --apk --debug --target aarch64`
Attendu : la compilation passe (Kotlin et Rust).

- [ ] **Step 2.8 : commit** — `git commit -m "Mobile : plugin explore-tabs (vues des sites, disposition, défilement)"`

### Task 3 : machine d'états de la barre (pure, testée)

**Files :**
- Create : `src/app/mobile/bar.ts`
- Test : `src/app/mobile/bar.test.ts`

**Interfaces :**
- Produces :
  ```ts
  export type BarState = 'island' | 'pill' | 'sheet';
  export type BarEvent =
    | { type: 'scroll'; direction: 'up' | 'down'; atTop: boolean }
    | { type: 'tapPill' } | { type: 'tapAddress' } | { type: 'close' } | { type: 'loaded' } | { type: 'back' };
  export function nextBar(state: BarState, event: BarEvent): BarState;
  export function layoutFor(state: BarState, pillWidth: number): UiLayout; // UiLayout : voir tâche 2
  ```
- `layoutFor` :
  - `island` → `{ mode: 'overlay', anchor: 'bottom', width: null, height: 52, margin: 10, bottom: 18 }`.
  - `pill` → `{ mode: 'overlay', anchor: 'bottom-right', width: pillWidth, height: 40, margin: 12, bottom: 12 }`.
  - `sheet` → `{ mode: 'full' }`.

- [ ] **Step 3.1 : écrire les tests qui échouent**

```ts
import { describe, expect, it } from 'vitest';
import { nextBar, layoutFor } from './bar';

describe('nextBar', () => {
  it('se rétracte en pastille quand on descend', () => expect(nextBar('island', { type: 'scroll', direction: 'down', atTop: false })).toBe('pill'));
  it('revient en îlot quand on remonte', () => expect(nextBar('pill', { type: 'scroll', direction: 'up', atTop: false })).toBe('island'));
  it('revient en îlot en haut de page, quel que soit le sens', () => expect(nextBar('pill', { type: 'scroll', direction: 'down', atTop: true })).toBe('island'));
  it('reste en îlot si on remonte déjà en îlot', () => expect(nextBar('island', { type: 'scroll', direction: 'up', atTop: false })).toBe('island'));
  it('ignore le défilement quand le panneau est ouvert', () => expect(nextBar('sheet', { type: 'scroll', direction: 'down', atTop: false })).toBe('sheet'));
  it('toucher la pastille rouvre l’îlot', () => expect(nextBar('pill', { type: 'tapPill' })).toBe('island'));
  it('toucher l’adresse ouvre le panneau', () => expect(nextBar('island', { type: 'tapAddress' })).toBe('sheet'));
  it('retour ferme le panneau', () => expect(nextBar('sheet', { type: 'back' })).toBe('island'));
  it('une page chargée remet l’îlot', () => expect(nextBar('pill', { type: 'loaded' })).toBe('island'));
  it('une page chargée ne ferme pas le panneau', () => expect(nextBar('sheet', { type: 'loaded' })).toBe('sheet'));
});

describe('layoutFor', () => {
  it('îlot pleine largeur en bas', () => expect(layoutFor('island', 0)).toEqual({ mode: 'overlay', anchor: 'bottom', width: null, height: 52, margin: 10, bottom: 18 }));
  it('pastille dans le coin', () => expect(layoutFor('pill', 140)).toEqual({ mode: 'overlay', anchor: 'bottom-right', width: 140, height: 40, margin: 12, bottom: 12 }));
  it('panneau plein écran', () => expect(layoutFor('sheet', 0)).toEqual({ mode: 'full' }));
});
```

- [ ] **Step 3.2 : lancer les tests et vérifier qu'ils échouent**

Run : `npx vitest run src/app/mobile/bar.test.ts`
Attendu : FAIL (module introuvable).

- [ ] **Step 3.3 : écrire `nextBar` et `layoutFor`** dans `bar.ts`. `UiLayout` est exporté depuis `src/app/mobile/bridge.ts` (tâche 4). Le définir ici d'abord et le réexporter si besoin.

- [ ] **Step 3.4 : relancer les tests et vérifier qu'ils passent**

Run : `npx vitest run src/app/mobile/bar.test.ts`
Attendu : 13 tests PASS.

- [ ] **Step 3.5 : commit** — `git commit -m "Mobile : états de la barre (îlot, pastille, panneau)"`

### Task 4 : interface mobile du prototype

**Files :**
- Create : `src/app/mobile/bridge.ts`, `src/app/mobile/MobileApp.tsx`, `src/app/mobile/Island.tsx`, `src/app/mobile/Pill.tsx`, `src/app/mobile/Sheet.tsx`, `src/app/mobile/entry.tsx`, `src/app/mobile/mobile.css`
- Modify : `src/main.tsx` (Tauri mobile → `./app/mobile/entry` ; Capacitor → `legacy` comme avant ; sinon bureau)

**Interfaces :**
- Consumes : commandes et événements du plugin (tâche 2), `nextBar` et `layoutFor` (tâche 3), `resolveInput` et `splitForDisplay` (`src/app/lib/url.ts`), `useSettings` et `applyTheme`/`watchTheme` (`src/app/lib/theme.ts`).
- Produces :
  - `export const isMobileTauri: boolean` (dans `bridge.ts`) = `isTauri && /Android|iPhone|iPad/.test(navigator.userAgent)` ;
  - `export const tabsMobile = { open, navigate, show, close, setUi, on(event, cb): Promise<() => void> }`, qui enveloppe `invoke('plugin:explore-tabs|…')` et `addPluginListener('explore-tabs', …)`.

- [ ] **Step 4.1 : écrire `bridge.ts`** avec les signatures ci-dessus. Hors Tauri, toutes les fonctions ne font rien.

- [ ] **Step 4.2 : écrire `MobileApp`**
  - État : un seul onglet `m1` (`url`, `title`, `loading`) et `bar: BarState`.
  - Au montage :
    - `tabsMobile.open('m1', 'https://explore.thefoxy.me')` ;
    - s'abonner à `loading`, `loaded`, `title`, `scroll` et `back`, qui alimentent `nextBar`.
  - À chaque changement de `bar`, appeler `tabsMobile.setUi(layoutFor(bar, largeurPastille))`.
  - Transitions :
    - îlot → pastille : animer d'abord la pastille dans le cadre de l'îlot (220 ms), puis appeler `setUi`.
    - pastille → îlot : appeler `setUi` d'abord, puis animer.
    - L'interface ne doit jamais être coupée.
  - `html` et `body` transparents en mode mobile ; seuls l'îlot, la pastille et le panneau sont peints.

- [ ] **Step 4.3 : écrire `Island`**
  - Occupe toute sa vue (`100vw × 100vh`), coins de 14 px, fond `color-mix(in oklab, var(--base) 86%, transparent)`.
  - Contenu : retour (`history` du site via `tabsMobile`, désactivé en v1 si non disponible) ; au centre, cadenas et domaine (`splitForDisplay(url).host`) ; compteur `1` ; menu (sans action dans le prototype).
  - Toucher le domaine envoie `tapAddress`.

- [ ] **Step 4.4 : écrire `Pill`**
  - Point d'accent, domaine, compteur. Elle mesure sa largeur pour `layoutFor`.
  - Toucher envoie `tapPill`. Le glisser pour changer d'onglet viendra à l'étape 2 (un seul onglet ici).

- [ ] **Step 4.5 : écrire `Sheet`**
  - Fond assombri plein écran, panneau du bas avec champ d'adresse autofocus.
  - Valider : `resolveInput(texte, settings.searchEngine)`, puis `navigate`, puis `close`.
  - Toucher le fond envoie `close`. Le champ reste au-dessus du clavier (`env(keyboard-inset-height)` ou `visualViewport`).

- [ ] **Step 4.6 : vérifier**

Run : `npx eslint src/app && npx tsc -b && npm test && npx vite build`
Attendu : tout passe.

- [ ] **Step 4.7 : commit** — `git commit -m "Mobile : interface du prototype (îlot, pastille, panneau)"`

### Task 5 : APK de test sur GitHub Actions, et essai sur le téléphone

**Files :**
- Create : `.github/workflows/mobile-release.yml`, job `android` seulement à ce stade. Calqué sur `SAKURA/.github/workflows/mobile-release.yml` :
  - setup-java 21 ;
  - setup-android avec `ndk;27.2.12479018 platforms;android-35 build-tools;35.0.0` ;
  - cibles Rust Android ;
  - `npx tauri android init --ci`, `npx tauri icon branding/<icône 1024>.png` (prendre l'icône carrée existante dans `branding/` ou `src-tauri/icons/`) ;
  - `npx tauri android build --apk`.
- Déclencheurs :
  - `release: published` : APK signé et attaché à la release, nom `Explore_<version>_android.apk`. Le tag est `vX.Y.Z` : `VERSION="${TAG#v}"`.
  - `workflow_dispatch` : APK de debug (signé avec la clé de debug, installable tel quel) publié comme artefact du run. C'est celui du prototype.
- Signature release : étape « Sign » de SAKURA, avec les secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `ANDROID_STORE_PASSWORD`. S'ils manquent sur une release, le job échoue avec le même message que SAKURA.
- Supprimer `.github/workflows/build-android.yml` : l'ancien Capacitor échoue à chaque release. `build-ios.yml` reste jusqu'à l'étape iOS.

- [ ] **Step 5.1 : écrire le workflow.**
- [ ] **Step 5.2 : lancer le workflow**

Run : `gh workflow run mobile-release.yml && gh run watch`
Attendu : succès, et un artefact `explore-android-debug` qui contient un `.apk`.

- [ ] **Step 5.3 : générer la clé de signature** (`keytool -genkeypair -v -keystore explore.jks -alias explore -keyalg RSA -keysize 2048 -validity 10000`) hors du dépôt, dans `~/.config/explore/`. Donner à Foxy :
  - les commandes `gh secret set …` à lancer lui-même ;
  - le conseil de sauvegarder `explore.jks`, parce qu'une clé perdue empêche toute mise à jour de l'APK.
- [ ] **Step 5.4 : commit et push** — `git commit -m "Mobile : build Android sur GitHub Actions"`
- [ ] **Step 5.5 : point d'arrêt avec Foxy.** Il installe l'APK de debug (ou `adb install`) et vérifie sur son téléphone :
  1. le site occupe l'écran et l'îlot flotte en bas ;
  2. défiler vers le bas transforme l'îlot en pastille, remonter le fait revenir ;
  3. toucher l'adresse ouvre le panneau, la saisie mène au site, le clavier ne cache pas le champ ;
  4. la touche retour fait reculer dans le site puis ferme l'app ;
  5. la rotation de l'écran garde l'îlot en place.

  Ses retours servent à écrire le plan de l'étape 2.
