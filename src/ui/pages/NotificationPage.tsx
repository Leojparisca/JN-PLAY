import { useState } from 'react';
import { Notification } from '../../domain/models';
import { Button } from '../design-system';
import { PushSettings } from '../components/PushSettings';
import { Membership } from '../../domain/models';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';

export function NotificationPage({ items, reads, onRead, onOpen, onManage, membership = null, gateway = null, online = false }: {
  items: Notification[]; reads: string[]; onRead: (id: string) => Promise<void>;
  onOpen: (notification: Notification) => void;
  onManage?: () => void;
  membership?: Membership | null; gateway?: RemoteBackendGateway | null; online?: boolean;
}) {
  const [pendingOnly, setPendingOnly] = useState(false);
  const visible = pendingOnly ? items.filter(n => !reads.includes(n.id)) : items;
  return <div className="page-stack">
    <header className="page-header"><div><span className="mmw-field-hint">Mi actividad</span><h1>Notificaciones</h1></div></header>
    <PushSettings membership={membership} gateway={gateway} online={online} />
    <div className="form-actions">
      {onManage && <Button variant="secondary" onClick={onManage}>Gestionar avisos</Button>}
      <Button variant={pendingOnly ? 'secondary' : 'primary'} onClick={() => setPendingOnly(false)}>Todas</Button>
      <Button variant={pendingOnly ? 'primary' : 'secondary'} onClick={() => setPendingOnly(true)}>Sin leer</Button>
      {items.some(n => !reads.includes(n.id)) && <Button variant="ghost" onClick={async () => {
        for (const n of items.filter(n => !reads.includes(n.id))) await onRead(n.id);
      }}>Marcar todas como leídas</Button>}
    </div>
    {visible.length ? <ul className="mmw-list">{visible.map(n => <li key={n.id}
      className={'mmw-list-row notification-row ' + (!reads.includes(n.id) ? 'notification-unread' : '')}>
      <span className="notification-icon" aria-hidden="true">{n.referencia_tipo?.startsWith('setlist') ? '♫' : '•'}</span>
      <div className="mmw-list-row-main"><span className="mmw-field-hint">{n.referencia_tipo?.startsWith('setlist') ? 'Setlist' : n.tipo} · {new Date(n.created_at).toLocaleString('es')}</span>
        <strong>{n.titulo}</strong><p>{n.mensaje}</p>
        <div className="form-actions">
          {n.referencia_id && <Button variant="secondary" onClick={() => { void onRead(n.id); onOpen(n); }}>Ver contenido</Button>}
          {!reads.includes(n.id) && <Button variant="ghost" onClick={() => void onRead(n.id)}>Marcar como leída</Button>}
        </div>
      </div>
    </li>)}</ul> : <p className="empty-hint">No tienes notificaciones en esta vista.</p>}
  </div>;
}
