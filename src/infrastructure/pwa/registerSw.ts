export interface PwaRegistrationCallbacks {
  onOfflineReady?: () => void;
  onNeedRefresh?: (applyUpdate: () => Promise<void>) => void;
}

let lastRegisterError: string | null = null;

export function getLastSwRegisterError(): string | null {
  return lastRegisterError;
}

/**
 * Registra el Service Worker generado por vite-plugin-pwa únicamente en navegador
 * fuera de entornos de prueba. El SW cachea solo activos estáticos del shell PWA.
 */
export async function registerAppServiceWorker(
  callbacks?: PwaRegistrationCallbacks,
): Promise<void> {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    import.meta.env.MODE === 'test'
  ) {
    return;
  }

  try {
    const { registerSW } = await import('virtual:pwa-register');
    const updateSW = registerSW({
      immediate: true,
      onRegisteredSW() {
        lastRegisterError = null;
      },
      onRegisterError(error) {
        lastRegisterError = error instanceof Error ? error.message : String(error);
      },
      onOfflineReady() {
        callbacks?.onOfflineReady?.();
      },
      onNeedRefresh() {
        callbacks?.onNeedRefresh?.(() => updateSW(true));
      },
    });
  } catch (error) {
    lastRegisterError = error instanceof Error ? error.message : String(error);
  }
}
