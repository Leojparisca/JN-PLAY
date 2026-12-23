export interface PwaRegistrationCallbacks {
  onOfflineReady?: () => void;
  onNeedRefresh?: (applyUpdate: () => Promise<void>) => void;
}

type SwErrorWindow = Window & { __jnSwRegisterError?: string | null };

function setSwRegisterError(message: string | null): void {
  if (typeof window !== 'undefined') {
    (window as SwErrorWindow).__jnSwRegisterError = message;
  }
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
        setSwRegisterError(null);
      },
      onRegisterError(error) {
        setSwRegisterError(error instanceof Error ? error.message : String(error));
      },
      onOfflineReady() {
        callbacks?.onOfflineReady?.();
      },
      onNeedRefresh() {
        callbacks?.onNeedRefresh?.(() => updateSW(true));
      },
    });
  } catch (error) {
    setSwRegisterError(error instanceof Error ? error.message : String(error));
  }
}
