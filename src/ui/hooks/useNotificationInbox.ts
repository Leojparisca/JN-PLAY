import { useCallback, useEffect, useRef, useState } from 'react';
import { createCommunicationsService } from '../../application/communicationsService';
import { Membership, Notification } from '../../domain/models';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';

export function visibleNotifications(items: Notification[], membership: Membership): Notification[] {
  const seen = new Set<string>();
  return items.filter(n => n.team_id === membership.team_id &&
    (n.membership_id === null || n.membership_id === membership.id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .filter(n => {
      const id = n.clave_idempotencia ?? n.id;
      if (seen.has(id)) return false;
      seen.add(id); return true;
    });
}

export function useNotificationInbox(service: ReturnType<typeof createCommunicationsService>,
  membership: Membership | null, gateway: RemoteBackendGateway | null, online: boolean) {
  const [items, setItems] = useState<Notification[]>([]);
  const [reads, setReads] = useState<string[]>([]);
  const key = membership?.estado === 'activa' ? 'jn-play:reads:' + membership.id : null;
  const currentKey = useRef(key);
  currentKey.current = key;
  const refresh = useCallback(async () => {
    if (!membership || !key) { setItems([]); setReads([]); return; }
    const local = visibleNotifications(await service.listNotifications(membership.team_id), membership);
    let saved: string[] = [];
    try { saved = JSON.parse(localStorage.getItem(key) ?? '[]') as string[]; } catch { /* cache unavailable */ }
    for (const n of local) {
      if (n.clave_idempotencia && saved.includes('event:' + n.clave_idempotencia)) saved.push(n.id);
    }
    if (online && gateway?.listNotificationReads) {
      try {
        const remote = await gateway.listNotificationReads(membership.id);
        let latest: string[] = [];
        try { latest = JSON.parse(localStorage.getItem(key) ?? '[]') as string[]; } catch { /* cache unavailable */ }
        saved = [...new Set([...saved, ...latest, ...remote])];
        localStorage.setItem(key, JSON.stringify(saved));
        const pending = saved.filter(id => !remote.includes(id) && local.some(n => n.id === id));
        if (gateway.markNotificationsRead) await gateway.markNotificationsRead(membership.id, pending);
      } catch { /* Keep the local inbox while offline or before migration. */ }
    }
    if (currentKey.current === key) {
      try { saved = [...new Set([...saved, ...JSON.parse(localStorage.getItem(key) ?? '[]') as string[]])]; } catch { /* cache unavailable */ }
      setItems(local); setReads(saved);
    }
  }, [service, membership, key, gateway, online]);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  const markRead = useCallback(async (id: string) => {
    if (!key || !items.some(n => n.id === id)) return;
    let stored: string[] = [];
    try { stored = JSON.parse(localStorage.getItem(key) ?? '[]') as string[]; } catch { /* empty cache */ }
    const item = items.find(n => n.id === id);
    const next = [...new Set([...stored, id, ...(item?.clave_idempotencia ? ['event:' + item.clave_idempotencia] : [])])];
    localStorage.setItem(key, JSON.stringify(next)); setReads(next);
    if (online && membership && gateway?.markNotificationRead) {
      try { await gateway.markNotificationRead(membership.id, id); } catch { /* retry on refresh */ }
    }
  }, [key, items, online, membership, gateway]);
  const markAllRead = useCallback(async () => {
    if (!key) return;
    let stored: string[] = [];
    try { stored = JSON.parse(localStorage.getItem(key) ?? '[]') as string[]; } catch { /* empty cache */ }
    const next = [...new Set([...stored, ...items.flatMap(n => [n.id, ...(n.clave_idempotencia ? ['event:' + n.clave_idempotencia] : [])])])];
    localStorage.setItem(key, JSON.stringify(next));
    setReads(next);
    if (online && membership && gateway?.markNotificationsRead) {
      try { await gateway.markNotificationsRead(membership.id, items.map(n => n.id)); } catch { /* retry on refresh */ }
    }
  }, [key, items, online, membership, gateway]);
  return { items, reads, markRead, markAllRead, refresh, unread: items.filter(n => !reads.includes(n.id)).length };
}
