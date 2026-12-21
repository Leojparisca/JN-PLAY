import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorkspaceService } from '../src/application/workspaceService';
import { createIndexedDbRepositories } from '../src/infrastructure/idb/repositories';
import { closeAllDbConnections, getJnPlayDb } from '../src/infrastructure/idb/db';
import { TeamDeleteSection } from '../src/ui/components/TeamDeleteSection';
import { Membership } from '../src/domain/models';
import { RemoteBackendGateway } from '../src/infrastructure/remote/backendGateway';

afterEach(() => { cleanup(); closeAllDbConnections(); localStorage.clear(); });

describe('Borrado de equipo', () => {
  it('requiere el nombre exacto antes de confirmar', async () => {
    const onDelete = vi.fn().mockResolvedValue(undefined);
    render(<TeamDeleteSection teamName="Nissi" onDelete={onDelete} />);
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar equipo' }));
    const button = screen.getByRole('button', { name: 'Eliminar permanentemente' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Escribe el nombre exacto del equipo'), { target: { value: 'nissi' } });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Escribe el nombre exacto del equipo'), { target: { value: 'Nissi' } });
    fireEvent.click(button);
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith('Nissi'));
  });

  it('purga hijos y cola, conserva otro equipo y cambia el activo', async () => {
    const name = 'delete-team-' + Math.random();
    const db = await getJnPlayDb(name);
    const repos = createIndexedDbRepositories(name);
    const workspace = createWorkspaceService(repos.teamRepo, repos.syncQueueRepo, name);
    const first = await workspace.createLocalTeam('Primero');
    const second = await workspace.createLocalTeam('Segundo');
    await repos.teamRepo.setActiveTeamId(first.id);
    await db.put('songs', { id: 'song-a', team_id: first.id } as never);
    await db.put('songs', { id: 'song-b', team_id: second.id } as never);
    await db.put('arrangements', { id: 'arr-a', song_id: 'song-a', team_id: first.id } as never);
    await db.put('song_sections', { id: 'sec-a', arrangement_id: 'arr-a' } as never);
    await db.put('section_lines', { id: 'line-a', section_id: 'sec-a' } as never);
    await db.put('chord_placements', { id: 'chord-a', line_id: 'line-a' } as never);
    await db.put('memberships', { id: 'mem-a', team_id: first.id } as never);
    await db.put('pending_sync_operations', { id: 'op-a', team_id: first.id } as never);
    localStorage.setItem('jn-play:reads:mem-a', '[]');
    const membership = { id: 'mem-a', team_id: first.id, rol: 'administrador', estado: 'activa' } as Membership;
    await expect(workspace.deleteTeam(first.id, 'Primero', { membership, synced: true, online: false, gateway: null })).rejects.toThrow('conexión');
    expect(await db.get('songs', 'song-a')).toBeDefined();
    await workspace.deleteTeam(first.id, 'Primero', { membership, synced: false, online: true, gateway: null });
    expect(await db.get('songs', 'song-a')).toBeUndefined();
    expect(await db.get('songs', 'song-b')).toBeDefined();
    expect(await db.get('chord_placements', 'chord-a')).toBeUndefined();
    expect(await db.get('pending_sync_operations', 'op-a')).toBeUndefined();
    expect(localStorage.getItem('jn-play:reads:mem-a')).toBeNull();
    expect(await repos.teamRepo.getActiveTeamId()).toBe(second.id);
    await workspace.deleteTeam(second.id, 'Segundo', { membership: { ...membership, team_id: second.id }, synced: false, online: true, gateway: null });
    expect(await repos.teamRepo.getActiveTeamId()).toBeUndefined();
  });

  it('conserva los datos locales si falla el borrado remoto', async () => {
    const name = 'delete-remote-' + Math.random();
    const repos = createIndexedDbRepositories(name);
    const workspace = createWorkspaceService(repos.teamRepo, repos.syncQueueRepo, name);
    const team = await workspace.createLocalTeam('Equipo');
    const membership = { id: 'm', team_id: team.id, rol: 'administrador', estado: 'activa' } as Membership;
    const gateway = { deleteTeamPermanent: vi.fn().mockRejectedValue(new Error('Servidor no disponible')) } as unknown as RemoteBackendGateway;
    await expect(workspace.deleteTeam(team.id, 'Equipo', { membership, synced: true, online: true, gateway })).rejects.toThrow('Servidor');
    expect(await repos.teamRepo.getTeamById(team.id)).toBeDefined();
  });
});
