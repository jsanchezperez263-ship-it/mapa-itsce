/**
 * Registra el Service Worker de la PWA en entornos de producción con actualización automática.
 * En modo desarrollo (`vite`) se omite para no interferir con HMR.
 */
export function registerPwaServiceWorker(): void {
  if (!import.meta.env.PROD || typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  let reloading = false;
  const hadController = navigator.serviceWorker.controller !== null;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((registration) => {
        void registration.update();
        document.addEventListener('visibilitychange', () => {
          if (!document.hidden) void registration.update();
        });
      })
      .catch(() => {
        // Fallo silencioso (ej. protocolo no seguro en pruebas locales sin HTTPS)
      });
  });
}
