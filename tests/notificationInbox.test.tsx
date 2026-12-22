import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useNotificationInbox } from '../src/ui/hooks/useNotificationInbox';
import { Membership, Notification } from '../src/domain/models';
import { createCommunicationsService } from '../src/application/communicationsService';
import { RemoteBackendGateway } from '../src/infrastructure/remote/backendGateway';

describe('Lecturas de notificaciones', () => {
  it('marca todas al instante y sincroniza un solo lote al reconectar', async () => {
    const member = { id: crypto.randomUUID(), team_id: 'team', estado: 'activa' } as Membership;
    const items = ['one', 'two'].map(id => ({ id, team_id: 'team', membership_id: member.id,
      created_at: '2026-12-01', titulo: id } as Notification));
    const service = { listNotifications: vi.fn().mockResolvedValue(items) } as unknown as ReturnType<typeof createCommunicationsService>;
    const batch = vi.fn().mockResolvedValue(undefined);
    const gateway = { listNotificationReads: vi.fn().mockResolvedValue([]), markNotificationsRead: batch } as unknown as RemoteBackendGateway;
    const { result, rerender } = renderHook(({ online }) => useNotificationInbox(service, member, gateway, online),
      { initialProps: { online: false } });
    await waitFor(() => expect(result.current.unread).toBe(2));
    act(() => { void result.current.markAllRead(); });
    expect(result.current.unread).toBe(0);
    expect(JSON.parse(localStorage.getItem('jn-play:reads:' + member.id)!)).toEqual(expect.arrayContaining(['one','two']));
    expect(batch).not.toHaveBeenCalled();
    rerender({ online: true });
    await waitFor(() => expect(batch).toHaveBeenCalledWith(member.id, ['one','two']));
    expect(batch).toHaveBeenCalledTimes(1);
  });
});
