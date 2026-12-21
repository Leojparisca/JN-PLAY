import { useEffect, useState } from 'react';
import { Membership } from '../../domain/models';
import { readVapidPublicKey } from '../../infrastructure/config/env';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';
import { pushAvailability, subscribeToPush } from '../../infrastructure/pwa/pushNotifications';
import { Button, Surface } from '../design-system';

export function PushSettings({ membership, gateway, online }: {
  membership: Membership | null; gateway: RemoteBackendGateway | null; online: boolean;
}) {
  const key = readVapidPublicKey();
  const availability = pushAvailability(key);
  const [subscription, setSubscription] = useState<PushSubscription | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setSubscription(null);
    if (availability === 'ready' && membership && gateway?.hasPushSubscription) {
      void navigator.serviceWorker.ready.then(r => r.pushManager.getSubscription()).then(async sub => {
        if (sub && await gateway.hasPushSubscription!(membership.id, sub.endpoint) && active) setSubscription(sub);
      }).catch(() => {});
    }
    return () => { active = false; };
  }, [availability, membership?.id, gateway]);
  async function toggle() {
    if (!membership || !gateway?.savePushSubscription || !key) return;
    setBusy(true); setMessage('');
    try {
      if (subscription) {
        await gateway.deletePushSubscription?.(subscription.endpoint);
        await subscription.unsubscribe(); setSubscription(null);
      } else {
        const next = await subscribeToPush(key);
        await gateway.savePushSubscription(membership, next); setSubscription(next);
      }
    } catch (e) { setMessage(e instanceof Error ? e.message : 'No se pudo actualizar la suscripción.'); }
    finally { setBusy(false); }
  }
  async function test() {
    try {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification('JN PLAY', { body: 'Las notificaciones están activas.', icon: './icons/icon-192x192.png' });
    } catch { setMessage('No se pudo mostrar la notificación de prueba.'); }
  }
  return <Surface variant="subtle" className="form-stack">
    <strong>Notificaciones en este celular</strong>
    {availability === 'unconfigured' ? <p>Notificaciones push pendientes de configurar en el servidor.</p> :
      availability === 'install' ? <p>Toca Compartir → Añadir a pantalla de inicio para activar avisos en la barra de tu iPhone.</p> :
      availability === 'unsupported' ? <p>Este navegador no admite notificaciones push.</p> :
      <div className="form-actions">
        <Button disabled={busy || !online || !membership || !gateway?.savePushSubscription} onClick={() => void toggle()}>
          {subscription ? 'Desactivar' : 'Activar notificaciones'}
        </Button>
        {subscription && <Button variant="secondary" onClick={() => void test()}>Probar notificación</Button>}
      </div>}
    {message && <p role="status">{message}</p>}
  </Surface>;
}
