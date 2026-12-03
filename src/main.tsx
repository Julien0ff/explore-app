const root = document.getElementById('root')!;
const capacitor = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
const splash = window as { __hideSplash?: () => void };

if (capacitor?.isNativePlatform?.()) {
  // Sur mobile, Capacitor a déjà son propre écran de lancement.
  document.getElementById('splash')?.remove();
  import('./legacy/entry').then((m) => m.mount(root));
} else {
  import('./app/entry').then((m) => {
    m.mount(root);
    requestAnimationFrame(() => splash.__hideSplash?.());
  });
}
