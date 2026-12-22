import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Membership, Notification, Team, User } from '../src/domain/models';
import { createTeamService } from '../src/application/teamService';
import { RemoteBackendGateway } from '../src/infrastructure/remote/backendGateway';
import { ProfilePage } from '../src/ui/pages/ProfilePage';
import { NotificationPage } from '../src/ui/pages/NotificationPage';
import { visibleNotifications } from '../src/ui/hooks/useNotificationInbox';
import { canPerformPermissionAction } from '../src/domain/permissions';

const user: User = { id: 'u', nombre: 'Ana', email: 'ana@example.test', es_registro_local: false,
  created_at: '', updated_at: '' };
const team: Team = { id: 't', nombre: 'Coro', created_by: 'u', created_at: '', updated_at: '' };
const member: Membership = { id: 'm', user_id: 'u', team_id: 't', rol: 'musico',
  estado: 'activa', origen: 'invitacion', revision: 1, created_at: '', updated_at: '' };
const notification: Notification = { id: 'n', team_id: 't', membership_id: 'm', alcance: 'membresia',
  tipo: 'asignacion', titulo: 'Nueva asignación', mensaje: 'Piano', leida: false, created_at: '2026-01-01' };

describe('Perfil y bandeja personal', () => {
  it.each(['administrador', 'director_musical', 'lider', 'cantante', 'musico'] as const)(
    'restringe invitaciones y membresías para %s', rol => {
      for (const action of ['team:invite', 'team:manage_members', 'team:review_join_requests'] as const) {
        expect(canPerformPermissionAction(action, { membership: { ...member, rol } })).toBe(rol === 'administrador');
      }
    });

  it('filtra por equipo y membresía y elimina duplicados de actividad', () => {
    expect(visibleNotifications([notification, { ...notification, id: 'other', membership_id: 'other' },
      { ...notification, id: 'team', team_id: 'other' }, notification], member)).toEqual([notification]);
  });

  it('muestra datos reales y guarda la edición personal', async () => {
    const updated = { ...user, nombre: 'Ana María' };
    const gateway = { updateOwnProfile: vi.fn().mockResolvedValue(updated) } as unknown as RemoteBackendGateway;
    const service = { getMemberDetails: vi.fn().mockResolvedValue({ user, membership: member,
      perfiles: [{ id: 'p', instrumento: 'Piano' }] }),
      getMemberAssignments: vi.fn().mockResolvedValue([]) } as unknown as ReturnType<typeof createTeamService>;
    const onUpdated = vi.fn();
    render(<ProfilePage team={team} membership={member} user={user} teams={[]} service={service}
      gateway={gateway} online onSelectTeam={vi.fn()} onUpdated={onUpdated} onAdmin={vi.fn()}
      onAccount={vi.fn()} onDataChanged={vi.fn()} />);
    expect(await screen.findByText('Piano')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Administrar equipo' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Editar perfil' }));
    fireEvent.change(screen.getByLabelText(/Nombre/), { target: { value: 'Ana María' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(onUpdated).toHaveBeenCalledWith(updated));
  });

  it('permite abrir y marcar notificaciones pendientes', () => {
    const onRead = vi.fn().mockResolvedValue(undefined);
    render(<NotificationPage items={[notification]} reads={[]} onRead={onRead} onOpen={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sin leer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como leída' }));
    expect(onRead).toHaveBeenCalledWith('n');
  });
});
