import { useEffect, useState } from 'react';
import { isLeadershipRole } from '../../domain/labels';
import { Announcement, Membership } from '../../domain/models';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';
import { AppIcon, Button } from '../design-system';

export function AnnouncementCard({ announcement: a, member, gateway, author = 'Equipo', compact = false, total = 0 }: {
  announcement: Announcement; member: Membership | null; gateway?: RemoteBackendGateway | null;
  author?: string; compact?: boolean; total?: number;
}) {
  const key = 'jnplay:announcement:' + member?.id + ':' + a.id + ':' + a.revision;
  const [seen, setSeen] = useState(() => typeof localStorage !== 'undefined' && localStorage.getItem(key) !== null);
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!member || !gateway) return;
    let alive = true;
    const refresh = async () => {
      try {
        if (localStorage.getItem(key) === 'pending' && gateway.acknowledgeAnnouncement) {
          await gateway.acknowledgeAnnouncement(member.team_id, a.id, a.revision); localStorage.setItem(key, 'synced');
        }
        const reads = await gateway.listAnnouncementReads?.(member.team_id);
        if (!reads || !alive) return;
        const matching = reads.filter(r => r.announcement_id === a.id && r.revision === a.revision);
        setCount(matching.length);
        if (matching.some(r => r.membership_id === member.id)) { setSeen(true); localStorage.setItem(key, 'synced'); }
      } catch { /* Retry on reconnect. */ }
    };
    void refresh(); window.addEventListener('online', refresh);
    return () => { alive = false; window.removeEventListener('online', refresh); };
  }, [key, member?.id, gateway]);
  async function acknowledge() {
    if (!member) return;
    localStorage.setItem(key, 'pending'); setSeen(true);
    try {
      if (gateway?.acknowledgeAnnouncement) {
        await gateway.acknowledgeAnnouncement(member.team_id, a.id, a.revision); localStorage.setItem(key, 'synced');
      }
    } catch { setError('Guardado en este dispositivo. Se enviará al conectar.'); }
  }
  const category = a.categoria ?? (a.prioridad === 'urgente' ? 'urgente' : 'general');
  if (compact && seen) return null;
  return <article className={'announcement-banner announcement-' + category}>
    <div className="announcement-meta"><AppIcon name={category === 'uniforme' ? 'shirt' : category === 'urgente' ? 'bell' : 'music_note'} />
      <span className="category-pill">{category}</span><span>{author} · {new Date(a.created_at).toLocaleDateString('es')}</span></div>
    <h3>{a.titulo}</h3><p>{a.contenido}</p>
    {member && <div className="form-actions"><Button variant="secondary" disabled={seen} onClick={() => void acknowledge()}>{seen ? 'Entendido ✓' : 'Entendido'}</Button>
      {!compact && isLeadershipRole(member.rol) && count !== null && <small>Visto por {count} de {total}</small>}</div>}
    {error && <small role="status">{error}</small>}
  </article>;
}
