import { useEffect, useState } from 'react';
import { Membership } from '../../domain/models';
import { readVapidPublicKey } from '../../infrastructure/config/env';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';
import { pushAvailability, subscribeToPush } from '../../infrastructure/pwa/pushNotifications';
import { AppIcon, Button, Surface } from '../design-system';
import { requireRateLimit } from '../../domain/rateLimit';

export function PushSettings({ membership, gateway, online, compact = false }: {
  membership: Membership | null; gateway: RemoteBackendGateway | null; online: boolean; compact?: boolean;
}) {
  const key = readVapidPublicKey();
  const availability = pushAvailability(key);
  const [subscription, setSubscription] = useState<PushSubscription | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [configuring, setConfiguring] = useState(false);
  useEffect(() => {
    let active = true;
    setSubscription(null);
    if (availability === 'ready' && membership && gateway?.hasPushSubscription) {
      void navigator.serviceWorker.getRegistration().then(r => (r?.active ? r : null)).then(async reg => {
        const sub = await reg?.pushManager.getSubscription();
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
      requireRateLimit('push-test', membership?.id ?? 'device', 30000);
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification('JN PLAY', { body: 'Las notificaciones están activas.', icon: './icons/icon-192x192.png' });
    } catch (e) { setMessage(e instanceof Error ? e.message : 'No se pudo mostrar la notificación de prueba.'); }
  }
  if (compact && subscription) return <div className="push-status">
    <span>🟢 Avisos activos en este celular</span>
    <Button variant="ghost" onClick={() => void test()}>Probar</Button>
    <button type="button" className="jn-icon-bare" aria-label="Configurar" title="Configurar notificaciones" onClick={() => setConfiguring(!configuring)}><AppIcon name="settings" size={18} /></button>
    {configuring && <Button variant="secondary" disabled={busy || !online} onClick={() => void toggle()}>{busy ? 'Desactivando...' : 'Desactivar'}</Button>}
    {message && <small role="status">{message}</small>}
  </div>;
  if (compact) {
    return (
      <div className="jn-push-bento">
        <div className="jn-push-bento-main">
          <strong>Avisos en este celular</strong>
          {availability === 'unconfigured' ? (
            <p>Notificaciones push pendientes de configurar en el servidor.</p>
          ) : availability === 'install' ? (
            <p>Toca Compartir → Añadir a pantalla de inicio en tu iPhone.</p>
          ) : availability === 'unsupported' ? (
            <p>Este navegador no admite notificaciones push.</p>
          ) : (
            <p>Recibe alertas al instante de asignaciones y cambios de ensayo.</p>
          )}
          {message && <small role="status" className="jn-push-bento-msg">{message}</small>}
        </div>
        <div className="jn-push-bento-side">
          <span className="jn-push-bento-bell" aria-hidden="true">
            <AppIcon name="bell" size={20} />
          </span>
          {availability === 'ready' && (
            <button
              type="button"
              className="jn-push-bento-btn"
              aria-label="Activar avisos en este celular"
              disabled={busy || !online || !membership || !gateway?.savePushSubscription}
              onClick={() => void toggle()}
            >
              {busy ? 'Activando...' : 'Activar'}
            </button>
          )}
        </div>
      </div>
    );
  }
  return <Surface variant="subtle" className="form-stack">
    <strong>Notificaciones en este celular</strong>
    {availability === 'unconfigured' ? <p>Notificaciones push pendientes de configurar en el servidor.</p> :
      availability === 'install' ? <p>Toca Compartir → Añadir a pantalla de inicio para activar avisos en la barra de tu iPhone.</p> :
      availability === 'unsupported' ? <p>Este navegador no admite notificaciones push.</p> :
      <div className="form-actions">
        <Button disabled={busy || !online || !membership || !gateway?.savePushSubscription} onClick={() => void toggle()}>
          {busy ? (subscription ? 'Desactivando...' : 'Activando...') : (subscription ? 'Desactivar' : 'Activar avisos en este celular')}
        </Button>
        {subscription && <Button variant="secondary" onClick={() => void test()}>Probar notificación</Button>}
      </div>}
    {message && <p role="status">{message}</p>}
  </Surface>;
}
