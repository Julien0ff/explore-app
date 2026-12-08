# Navigateur par défaut (PC) — plan de mise en œuvre

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** Explore peut devenir le navigateur par défaut sous Windows, Linux et macOS. Les liens http/https et les fichiers .html ouverts depuis le système arrivent dans un nouvel onglet.

**Architecture :**
- Un module Rust `default_browser.rs` fait trois choses :
  - il déclare Explore comme navigateur auprès du système (registre HKCU sous Windows, fichier .desktop et `xdg-settings` sous Linux, `NSWorkspace` sous macOS) ;
  - il dit si Explore est le navigateur par défaut ;
  - il extrait les liens des arguments de lancement.
- Les liens passent par le canal existant : `PENDING_LINKS` au lancement, l'événement `deep-link` quand l'app tourne déjà, puis `openLink` dans `useNativeEvents.ts`.
- Dans les Réglages, section Général, une ligne affiche l'état et un bouton « Définir par défaut ».

**Tech Stack :** Rust (Tauri 2.12), `winreg` (Windows), `objc2-app-kit` (macOS), React 19 + zustand.

**Spec :** demande de Foxy du 8/12/2026 (« navigateur par défaut, j'aimerais aussi l'intégrer sur la version PC »), cadrée dans `docs/superpowers/specs/2026-12-08-explore-mobile-design.md` (§ Navigateur par défaut) et dans la conversation : un bouton dans les réglages, par système.

## Global Constraints

- **Pas de droits administrateur :** tout s'écrit côté utilisateur (HKCU, `~/.local/share/applications`). L'installateur Windows est en `installMode: currentUser`.
- **On ne force jamais le choix.** Windows 10/11 ne permet pas de changer le navigateur par défaut par programme : on enregistre Explore, puis on ouvre la page système `ms-settings:defaultapps?registeredAppUser=Explore`. macOS affiche sa propre confirmation.
- **Le schéma `explore://` reste géré par `tauri-plugin-deep-link`.** On n'ajoute pas http/https à sa configuration : `register_all` écrirait `HKCU\Software\Classes\http` sur Windows.
- **Identifiants :**
  - ProgID Windows : `ExploreHTML` ; nom enregistré : `Explore` ;
  - fichier Linux : `explore-browser.desktop` ;
  - bundle macOS : `com.explore.browser`.
- **Textes de l'interface** en français et en anglais via `t(fr, en)`, comme le reste des Réglages.
- **Commits** sur `main`, au nom de Foxy, sans ligne co-auteur. Pas de PR.

## Review Focus

- **Lancement avec plusieurs arguments, ou des arguments qui ne sont pas des liens** (`--flag`, chemin vers un .txt) : on n'ouvre que les URL http/https et les fichiers .html/.htm existants. Le reste est ignoré sans erreur. Test dans la tâche 1.
- **Lien reçu alors qu'Explore est déjà ouvert,** fenêtre réduite : la fenêtre revient au premier plan et le lien s'ouvre dans un nouvel onglet. Couvert par la tâche 2 (callback single-instance), vérification manuelle à l'étape 2.4.
- **AppImage :** le chemin de l'exécutable change à chaque montage (`/tmp/.mount_…`). Le .desktop doit pointer vers `$APPIMAGE`, pas vers `current_exe()`. Test dans la tâche 1.
- **Chemins Windows avec espaces** (`C:\Users\Jean Dupont\…`) : la commande du registre met l'exe et `%1` entre guillemets. Test dans la tâche 1.
- **Retour des réglages système :** l'état affiché se met à jour quand la fenêtre reprend le focus, sans redémarrer. Couvert par la tâche 3.

---

### Task 1 : module `default_browser` — fonctions pures et tests

**Files :**
- Create : `src-tauri/src/default_browser.rs`
- Modify : `src-tauri/src/lib.rs` (ajout de `mod default_browser;`)

**Interfaces :**
- Produces :
  - `pub fn links_from_args<I: IntoIterator<Item = String>>(args: I) -> Vec<String>` : saute le premier argument (le binaire). Garde :
    - les URL `http`/`https` telles quelles ;
    - les chemins existants finissant par `.html`/`.htm` (casse ignorée), convertis en `file://…` avec `Url::from_file_path`.
  - `pub fn registry_entries(exe: &str) -> Vec<(String, String, String)>` : triplets (sous-clé sous HKCU, nom de valeur, `""` pour la valeur par défaut, donnée). Toutes plateformes : c'est une fonction pure.
  - `pub fn desktop_entry(exec: &str) -> String` : contenu du fichier .desktop.
  - `pub fn linux_exec() -> String` : `$APPIMAGE` s'il est défini et non vide, sinon `current_exe()`.

- [ ] **Step 1.1 : écrire les tests qui échouent** (dans `#[cfg(test)] mod tests` du fichier)

```rust
#[test]
fn keeps_only_web_links_and_html_files() {
    let dir = std::env::temp_dir().join("explore-args-test");
    std::fs::create_dir_all(&dir).unwrap();
    let page = dir.join("Page Test.HTML");
    std::fs::write(&page, "<p>x</p>").unwrap();
    let args = vec![
        "explore".into(), "--flag".into(), "https://example.com/a?b=1".into(),
        "http://x.org".into(), "notes.txt".into(), "ftp://x".into(),
        page.to_string_lossy().into_owned(), dir.join("absent.html").to_string_lossy().into_owned(),
    ];
    let links = links_from_args(args);
    assert_eq!(links.len(), 3);
    assert_eq!(links[0], "https://example.com/a?b=1");
    assert_eq!(links[1], "http://x.org/");
    assert!(links[2].starts_with("file://") && links[2].ends_with("Page%20Test.HTML"));
}

#[test]
fn binary_name_is_never_a_link() {
    assert!(links_from_args(vec!["https://example.com".to_string()]).is_empty());
}

#[test]
fn registry_quotes_paths_with_spaces() {
    let exe = r"C:\Users\Jean Dupont\AppData\Local\Explore\explore.exe";
    let e = registry_entries(exe);
    let get = |k: &str, n: &str| e.iter().find(|(key, name, _)| key == k && name == n).map(|(_, _, v)| v.clone());
    assert_eq!(get(r"Software\Classes\ExploreHTML\shell\open\command", "").unwrap(), format!("\"{exe}\" \"%1\""));
    assert_eq!(get(r"Software\Clients\StartMenuInternet\Explore\Capabilities\URLAssociations", "https").unwrap(), "ExploreHTML");
    assert_eq!(get(r"Software\Clients\StartMenuInternet\Explore\Capabilities\FileAssociations", ".html").unwrap(), "ExploreHTML");
    assert_eq!(get(r"Software\RegisteredApplications", "Explore").unwrap(), r"Software\Clients\StartMenuInternet\Explore\Capabilities");
}

#[test]
fn desktop_entry_handles_web_links() {
    let d = desktop_entry("/home/a b/Explore.AppImage");
    assert!(d.contains("Exec=\"/home/a b/Explore.AppImage\" %u"));
    assert!(d.contains("MimeType=text/html;x-scheme-handler/http;x-scheme-handler/https;"));
    assert!(d.contains("Name=Explore"));
}
```

- [ ] **Step 1.2 : lancer les tests et vérifier qu'ils échouent**

Run : `cargo test --manifest-path src-tauri/Cargo.toml default_browser`
Attendu : erreur de compilation, fonctions non définies.

- [ ] **Step 1.3 : écrire les quatre fonctions**

Clés exactes de `registry_entries` (`{exe}` = chemin brut, `{icon}` = `"{exe}",0`) :

| Sous-clé (HKCU) | Valeur | Donnée |
|---|---|---|
| `Software\Clients\StartMenuInternet\Explore` | `""` | `Explore` |
| `…\Explore\Capabilities` | `ApplicationName` | `Explore` |
| `…\Explore\Capabilities` | `ApplicationDescription` | `Navigateur web léger` |
| `…\Explore\Capabilities` | `ApplicationIcon` | `{icon}` |
| `…\Explore\Capabilities\URLAssociations` | `http`, `https` | `ExploreHTML` |
| `…\Explore\Capabilities\FileAssociations` | `.html`, `.htm` | `ExploreHTML` |
| `…\Explore\DefaultIcon` | `""` | `{icon}` |
| `…\Explore\shell\open\command` | `""` | `"{exe}"` |
| `Software\RegisteredApplications` | `Explore` | `Software\Clients\StartMenuInternet\Explore\Capabilities` |
| `Software\Classes\ExploreHTML` | `""` | `Page web Explore` |
| `Software\Classes\ExploreHTML\DefaultIcon` | `""` | `{icon}` |
| `Software\Classes\ExploreHTML\shell\open\command` | `""` | `"{exe}" "%1"` |

Champs de `desktop_entry` :
- `[Desktop Entry]`, `Type=Application`, `Name=Explore`, `GenericName=Navigateur web` ;
- `Exec="{exec}" %u`, `Icon=explore`, `Terminal=false` ;
- `Categories=Network;WebBrowser;` ;
- `MimeType=text/html;x-scheme-handler/http;x-scheme-handler/https;` ;
- `StartupWMClass=explore`.

- [ ] **Step 1.4 : relancer les tests et vérifier qu'ils passent**

Run : `cargo test --manifest-path src-tauri/Cargo.toml default_browser`
Attendu : 4 tests PASS.

- [ ] **Step 1.5 : commit** — `git commit -m "Navigateur par défaut : liens de lancement et déclarations système"`

### Task 2 : déclaration au système, état, arrivée des liens

**Files :**
- Modify : `src-tauri/src/default_browser.rs`
- Modify : `src-tauri/src/lib.rs` (setup, callback single-instance, `invoke_handler`)
- Modify : `src-tauri/Cargo.toml` (`[target.'cfg(windows)'.dependencies] winreg = "0.56"` ; vérifier qu'`objc2-app-kit` expose `NSWorkspace`, sinon activer la feature)
- Create : `src-tauri/Info.plist` (macOS, fusionné par Tauri)
- Create : `src-tauri/installer/hooks.nsh`, et `bundle.windows.nsis.installerHooks` dans `tauri.conf.json`

**Interfaces :**
- Consumes : tâche 1.
- Produces :
  - `#[derive(Serialize)] #[serde(rename_all = "camelCase")] pub struct Status { pub supported: bool, pub is_default: bool }`
  - `#[tauri::command] pub fn default_browser_status() -> Status`
  - `#[tauri::command] pub fn default_browser_set() -> Result<(), String>`
  - `pub fn refresh()` : réécrit la déclaration si elle existe déjà (le chemin de l'exe a pu changer après une mise à jour). Appelée au démarrage, sans effet sinon.

- [ ] **Step 2.1 : écrire `default_browser_set` pour chaque système**
  - **Windows :**
    1. écrire `registry_entries(current_exe)` avec `winreg` sous `HKEY_CURRENT_USER` ;
    2. appeler `SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, null, null)` (feature `Win32_UI_Shell` du crate `windows` déjà présent) ;
    3. ouvrir `ms-settings:defaultapps?registeredAppUser=Explore` (`tauri_plugin_opener::open_url` ou `ShellExecuteW`).
  - **Linux :**
    1. écrire `desktop_entry(linux_exec())` dans `$XDG_DATA_HOME/applications/explore-browser.desktop` (sinon `~/.local/share/applications`) ;
    2. lancer `update-desktop-database <dossier>`, en ignorant son échec ;
    3. lancer `xdg-settings set default-web-browser explore-browser.desktop`. Si cette dernière commande échoue, renvoyer `Err` avec un message français lisible.
  - **macOS :** pour `http` et `https`, appeler `NSWorkspace::sharedWorkspace().setDefaultApplicationAtURL_toOpenURLsWithScheme_completionHandler(bundle_url, scheme, None)`, où `bundle_url` est `NSBundle::mainBundle().bundleURL()`. Le système demande confirmation.
  - **Autres systèmes :** `Err("non pris en charge")`.

- [ ] **Step 2.2 : écrire `default_browser_status`**
  - **Windows :** `is_default` = ProgId de `HKCU\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice` égal à `ExploreHTML`.
  - **Linux :** sortie de `xdg-settings get default-web-browser`, sans espaces, égale à `explore-browser.desktop`.
  - **macOS :** `URLForApplicationToOpenURL(https://example.com)` a le même `bundleIdentifier` que `NSBundle::mainBundle()`.
  - `supported` vaut `true` sur ces trois systèmes.

- [ ] **Step 2.3 : faire arriver les liens**
  - Dans `setup`, après la lecture de `deep_link().get_current()` : `PENDING_LINKS.lock().extend(default_browser::links_from_args(std::env::args()))`, puis `default_browser::refresh()`.
  - Dans le callback `tauri_plugin_single_instance::init(|app, argv, _cwd| …)`, en plus de remettre la fenêtre au premier plan : `for url in default_browser::links_from_args(argv) { let _ = app.emit("deep-link", url); }`.
  - Ajouter `default_browser::default_browser_status` et `default_browser::default_browser_set` à `generate_handler!`.
  - macOS : les URL arrivent déjà par `RunEvent::Opened` → `on_open_url` → `deep-link`. Rien à ajouter.

- [ ] **Step 2.4 : déclarations à l'installation**
  - **`src-tauri/Info.plist` :**
    - `CFBundleURLTypes`, qui reprend le schéma `explore` (la fusion remplace le tableau généré par le plugin deep-link) et ajoute une entrée `CFBundleURLName` = `Web`, `CFBundleURLSchemes` = [`http`, `https`], `CFBundleTypeRole` = `Viewer` ;
    - `CFBundleDocumentTypes` pour `public.html` (rôle `Viewer`, `LSHandlerRank` = `Alternate`).
  - **`hooks.nsh` :** dans `NSIS_HOOK_POSTUNINSTALL`, supprimer `HKCU\Software\Clients\StartMenuInternet\Explore`, `HKCU\Software\Classes\ExploreHTML` et la valeur `Explore` de `HKCU\Software\RegisteredApplications`.
  - **`tauri.conf.json` :** `"installerHooks": "installer/hooks.nsh"` dans `bundle.windows.nsis`.

- [ ] **Step 2.5 : vérifier**

Run : `cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings && cargo test --manifest-path src-tauri/Cargo.toml`
Attendu : aucun avertissement, tous les tests passent.

Vérification manuelle Linux :
1. `npm run dev`, Réglages → Définir par défaut.
2. Vérifier que `xdg-settings get default-web-browser` renvoie `explore-browser.desktop`.
3. Lancer `xdg-open https://example.com` : un nouvel onglet s'ouvre dans la fenêtre existante.

- [ ] **Step 2.6 : commit, puis pousser.** Le job CI `rust-native` doit passer sur Windows et macOS : c'est la seule vérification de compilation de ce code.

`git commit -m "Navigateur par défaut : Windows, Linux et macOS"`

### Task 3 : ligne « Navigateur par défaut » dans les Réglages

**Files :**
- Modify : `src/app/native.ts`
- Modify : `src/app/pages/Settings.tsx` (section `general`, juste après « Moteur de recherche »)
- Modify : `src/app/hooks/useNativeEvents.ts` (`openLink` accepte aussi `file:`)

**Interfaces :**
- Consumes : commandes `default_browser_status`, `default_browser_set` (tâche 2).
- Produces :
  - `export type DefaultBrowserStatus = { supported: boolean; isDefault: boolean };`
  - `native.defaultBrowser.status(): Promise<DefaultBrowserStatus>`, qui renvoie `{ supported: false, isDefault: false }` hors Tauri ;
  - `native.defaultBrowser.set(): Promise<void>`.

- [ ] **Step 3.1 : ajouter `native.defaultBrowser`** avec la valeur de repli ci-dessus.

- [ ] **Step 3.2 : ajouter la ligne dans les Réglages**
  - Masquée si `supported` est faux.
  - **Libellé :** `t('Navigateur par défaut', 'Default browser')`.
  - **Aide :** `t('Les liens ouverts depuis les autres applications s’ouvriront dans Explore.', 'Links opened from other apps will open in Explore.')`.
  - **Si Explore est le navigateur par défaut :** texte `t('Explore est votre navigateur par défaut', 'Explore is your default browser')` avec une coche.
  - **Sinon :** bouton `t('Définir par défaut', 'Make default')`, qui appelle `set()`. En cas d'erreur, afficher `useUi.getState().notify(message)`.
  - **Rafraîchissement :** l'état est relu au montage et à chaque `focus` de la fenêtre (`window.addEventListener('focus', …)`), pour se mettre à jour au retour des réglages système.
  - Suivre `react-hooks/set-state-in-effect` : le `setState` se fait dans le `.then` de la promesse, pas directement dans l'effet.

- [ ] **Step 3.3 : élargir `openLink`** à `/^(https?|file):/`, pour ouvrir les .html locaux.

- [ ] **Step 3.4 : vérifier**

Run : `npx eslint src/app && npx tsc -b && npm test && npx vite build`
Attendu : tout passe.

- [ ] **Step 3.5 : commit et push** — `git commit -m "Réglages : définir Explore comme navigateur par défaut"`

Les notes de version du site (`website/nouveautes.html`) seront mises à jour à la prochaine release, comme d'habitude.
