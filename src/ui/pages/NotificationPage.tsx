import { registerParticipationFromUI } from '../../application/participationActions';
import { useEffect, useState } from 'react';
import { Membership, Notification } from '../../domain/models';
import { createAgendaService } from '../../application/agendaService';
import { DEFAULT_DB_NAME, getJnPlayDb } from '../../infrastructure/idb/db';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';
import { AppIcon, Button } from '../design-system';
import { PushSettings } from '../components/PushSettings';
import { canPerformPermissionAction } from '../../domain/permissions';

export function relativeTime(value: string, now = Date.now()) {
  const date = new Date(value), minutes = Math.max(0, Math.floor((now - date.getTime()) / 60000));
  if (minutes < 1) return 'Ahora';
  if (minutes < 60) return `Hace ${minutes} min`;
  if (minutes < 1440 && date.toDateString() === new Date(now).toDateString()) return `Hace ${Math.floor(minutes / 60)} h`;
  const yesterday = new Date(now); yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Ayer';
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('es', { day: 'numeric', month: 'short' });
}

export function NotificationPage({ items, reads, onRead, onMarkAllRead, onOpen, onManage, membership = null, gateway = null, online = false,
  dbName = DEFAULT_DB_NAME, agenda, onOpenService }: {
  items: Notification[]; reads: string[]; onRead: (id: string) => Promise<void>; onOpen: (notification: Notification) => void;
  onMarkAllRead?: () => Promise<void>;
  onManage?: () => void; membership?: Membership | null; gateway?: RemoteBackendGateway | null; online?: boolean;
  dbName?: string; agenda?: ReturnType<typeof createAgendaService>; onOpenService?: (id: string) => void;
}) {
  const [pending, setPending] = useState<Array<{ id: string; service_id: string; title: string; functionName: string }>>([]);
  const [links, setLinks] = useState<Array<{ serviceId: string; label: string; action: string }>>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let alive = true;
    if (!membership) return;
    const load = async () => {
      const db = await getJnPlayDb(dbName);
      const [assignments, services, teamAssignments, checks, versions] = await Promise.all([
        db.getAllFromIndex('assignments','by-membership',membership.id), db.getAllFromIndex('services','by-team',membership.team_id),
        db.getAllFromIndex('assignments','by-team',membership.team_id), db.getAllFromIndex('song_practice_checks','by-membership',membership.id),
        db.getAll('setlist_version_items')]);
      const rows = assignments.filter(a => a.estado === 'pendiente').flatMap(a => {
        const s = services.find(s => s.id === a.service_id && s.estado !== 'cancelado' && s.fecha >= new Date().toISOString().slice(0,10));
        return s ? [{ id: a.id, service_id: s.id, title: s.titulo + ' · ' + s.fecha, functionName: a.funcion_musical }] : [];
      });
      const nextLinks = services.filter(s => s.estado !== 'cancelado' && s.fecha >= new Date().toISOString().slice(0,10)).flatMap(s => {
        const mine = assignments.some(a => a.service_id === s.id && !['rechazada','cancelada_admin'].includes(a.estado));
        const hours = (Date.parse(s.fecha + 'T' + s.hora_inicio) - Date.now()) / 3600000;
        const songs = versions.filter(v => v.setlist_version_id === s.setlist_version_id);
        const result: Array<{ serviceId: string; label: string; action: string }> = [];
        if (mine && hours >= 0 && hours <= 48 && songs.some(v => !checks.some(c => c.service_id === s.id && c.song_id === v.song_id && c.practicada)))
          result.push({ serviceId: s.id, label: s.titulo, action: 'Practicar ahora' });
        if (canPerformPermissionAction('service:assign', { membership }) && teamAssignments.some(a => a.service_id === s.id && a.estado === 'rechazada' &&
          !teamAssignments.some(r => r.reemplaza_a_assignment_id === a.id && !['rechazada','cancelada_admin'].includes(r.estado))))
          result.push({ serviceId: s.id, label: s.titulo, action: 'Buscar reemplazo' });
        return result;
      });
      if (alive) { setPending(rows); setLinks(nextLinks); }
    };
    void load().catch(() => {});
    window.addEventListener('jnplay:data-updated', load);
    return () => { alive = false; window.removeEventListener('jnplay:data-updated', load); };
  }, [dbName, membership?.id, revision]);
  async function respond(a: typeof pending[number], respuesta: 'aceptado' | 'rechazado') {
    if (!membership || !agenda) return;
    try {
      await registerParticipationFromUI(agenda, { assignmentId: a.id, serviceId: a.service_id, teamId: membership.team_id,
        membershipId: membership.id, respuesta });
      setRevision(r => r + 1);
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar.'); }
  }
  const now = new Date(), weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay()+6)%7));
  const groups = ['Hoy','Esta semana','Anteriores'].map((label, i) => ({ label, rows: items.filter(n => {
    if (unreadOnly && reads.includes(n.id)) return false;
    const d = new Date(n.created_at);
    return (d.toDateString() === now.toDateString() ? 0 : d >= weekStart ? 1 : 2) === i;
  }).sort((a,b) => b.created_at.localeCompare(a.created_at)) }));
  return <div className="page-stack notification-center">
    <header className="page-header"><div><span className="mmw-field-hint">Mi actividad</span><h1>Notificaciones</h1></div></header>
    <PushSettings membership={membership} gateway={gateway} online={online} compact />
    {(pending.length > 0 || links.length > 0) && <section className="form-stack"><h2>Requiere tu acción</h2>
      {pending.map(a => <article key={a.id} className="action-notice"><AppIcon name="calendar_month" />
        <div><strong>Confirma tu asignación · {a.functionName}</strong><p>{a.title}</p>
        <div className="form-actions"><Button onClick={() => void respond(a,'aceptado')}>Confirmar</Button>
          <Button variant="secondary" onClick={() => void respond(a,'rechazado')}>No puedo</Button></div></div></article>)}
      {links.map(l => <article key={l.serviceId + l.action} className="action-notice"><AppIcon name="music_note" />
        <div><strong>{l.label}</strong><div><Button variant="secondary" onClick={() => onOpenService?.(l.serviceId)}>{l.action}</Button></div></div></article>)}
    </section>}
    {error && <p role="alert">{error}</p>}
    <section className="form-stack"><div className="panel-header"><h2>Recientes</h2>
      <Button variant="ghost" onClick={() => setUnreadOnly(!unreadOnly)}>{unreadOnly ? 'Todas' : 'Sin leer'}</Button>
      {items.some(n => !reads.includes(n.id)) && onMarkAllRead && <Button variant="ghost" onClick={() => {
        void onMarkAllRead(); setNotice('Todas las notificaciones marcadas como leídas');
      }}>Marcar todas como leídas</Button>}</div>
      {notice && <p role="status">{notice}</p>}
      {groups.map(g => g.rows.length > 0 && <div key={g.label} className="form-stack"><h3>{g.label}</h3>
        {g.rows.map(n => <div key={n.id}><button type="button" className={'inbox-row ' + (!reads.includes(n.id) ? 'unread' : '')}
          onClick={() => { void onRead(n.id); onOpen(n); }}>
          <span className="inbox-icon"><AppIcon name={n.tipo === 'asignacion' ? 'calendar_month' : n.tipo === 'anuncio' ? 'bell' : n.tipo === 'propuesta' ? 'queue_music' : 'music_note'} /></span>
          <span><strong>{n.titulo}</strong><span>{n.mensaje}</span><small>{relativeTime(n.created_at)}</small></span>
          {!reads.includes(n.id) && <i aria-label="Sin leer" />}
        </button>{!reads.includes(n.id) && <Button variant="ghost" onClick={() => void onRead(n.id)}>Marcar como leída</Button>}</div>)}</div>)}
      {!items.length && <div className="empty-hint"><AppIcon name="bell" /><h3>Estás al día</h3>
        {onOpenService && pending[0] ? <Button onClick={() => onOpenService(pending[0].service_id)}>Ver próxima actividad</Button> :
          <Button variant="secondary" onClick={() => { window.location.hash = '#/agenda'; }}>Ver agenda</Button>}</div>}
    </section>
    {onManage && <Button variant="secondary" onClick={onManage}>Gestionar avisos</Button>}
  </div>;
}
