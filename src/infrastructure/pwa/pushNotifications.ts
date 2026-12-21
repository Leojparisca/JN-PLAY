export function vapidKeyBytes(key: string): Uint8Array<ArrayBuffer> {
  const normalized = key.trim().replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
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
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('No se concedió permiso para notificaciones.');
  const registration = await navigator.serviceWorker.ready;
  return await registration.pushManager.getSubscription() ??
    registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKeyBytes(key) });
}

export async function unsubscribeFromPush(): Promise<void> {
  const registration = await navigator.serviceWorker.ready;
  await (await registration.pushManager.getSubscription())?.unsubscribe();
}
