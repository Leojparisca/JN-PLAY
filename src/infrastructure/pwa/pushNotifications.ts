export function vapidKeyBytes(key: string): Uint8Array<ArrayBuffer> {
  const normalized = key.trim().replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.finally(() => {
      if (timer !== undefined) clearTimeout(timer);
    }),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    }),
  ]);
}

async function ensureRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = (await navigator.serviceWorker.getRegistration('/'))
    ?? (await navigator.serviceWorker.getRegistration());
  if (existing) return existing;
  try {
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch (firstErr) {
    try {
      return await navigator.serviceWorker.register('/sw.js', { scope: '/', type: 'module' });
    } catch {
      const detail = firstErr instanceof Error ? firstErr.message : String(firstErr);
      throw new Error(`No se pudo registrar el Service Worker (${detail}).`);
    }
  }
}

async function getReadyServiceWorker(): Promise<ServiceWorkerRegistration> {
  const reg = await ensureRegistration();
  if (reg.active) return reg;
  const state = reg.installing?.state ?? reg.waiting?.state ?? 'sin activar';
  const bootErr = typeof window !== 'undefined'
    ? (window as Window & { __jnSwRegisterError?: string | null }).__jnSwRegisterError ?? null
    : null;
  const detail = bootErr ? ` (${bootErr})` : ` (estado: ${state})`;
  return withTimeout(
    navigator.serviceWorker.ready,
    8000,
    `El Service Worker no se activó a tiempo${detail}. Cierra JN PLAY por completo, ábrela de nuevo e intenta otra vez.`,
  );
}

export function isIosStandaloneRequired(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios && !(window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone);
}

export function pushAvailability(key: string | null): 'unconfigured' | 'unsupported' | 'install' | 'ready' {
  if (!key) return 'unconfigured';
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) ||
      !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  return isIosStandaloneRequired() ? 'install' : 'ready';
}

export async function subscribeToPush(key: string): Promise<PushSubscription> {
  const keyBytes = vapidKeyBytes(key);
  if (keyBytes.length !== 65) {
    throw new Error('La clave pública de notificaciones (VITE_VAPID_PUBLIC_KEY) no es válida.');
  }
  const permission = Notification.permission === 'granted'
    ? 'granted'
    : await withTimeout(
        Notification.requestPermission(),
        15000,
        'No se recibió respuesta del permiso de notificaciones.',
      );
  if (permission !== 'granted') throw new Error('No se concedió permiso para notificaciones.');
  const registration = await getReadyServiceWorker();
  const existing = await registration.pushManager.getSubscription();
  if (existing) return existing;
  return withTimeout(
    registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes }),
    15000,
    'El navegador tardó demasiado en activar las notificaciones. Revisa tu conexión e intenta de nuevo.',
  );
}

export async function unsubscribeFromPush(): Promise<void> {
  const registration = await getReadyServiceWorker();
  await (await registration.pushManager.getSubscription())?.unsubscribe();
}
