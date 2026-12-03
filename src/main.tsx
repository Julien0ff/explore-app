const root = document.getElementById('root')!;
const capacitor = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;

if (capacitor?.isNativePlatform?.()) {
  import('./legacy/entry').then((m) => m.mount(root));
} else {
  import('./app/entry').then((m) => m.mount(root));
}
