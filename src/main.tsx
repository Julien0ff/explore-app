const root = document.getElementById('root')!;
const capacitor = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
const splash = window as { __hideSplash?: () => void };

const tauriMobile = '__TAURI_INTERNALS__' in window && /Android|iPhone|iPad/.test(navigator.userAgent);

if (tauriMobile) {
  // Explore mobile (Tauri) : l'interface efface elle-même l'écran de lancement.
  import('./app/mobile/entry').then((m) => m.mount(root));
} else if (capacitor?.isNativePlatform?.()) {
  // Sur mobile, Capacitor a déjà son propre écran de lancement.
  document.getElementById('splash')?.remove();
  import('./legacy/entry').then((m) => m.mount(root));
} else {
  import('./app/entry').then((m) => {
    m.mount(root);
    requestAnimationFrame(() => splash.__hideSplash?.());
  });
}
