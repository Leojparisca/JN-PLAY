import { describe, expect, it } from 'vitest';
import { Membership } from '../src/domain/models';
import { canPerformPermissionAction } from '../src/domain/permissions';

describe('Eliminar equipo', () => {
  it.each(['administrador', 'director_musical', 'lider', 'cantante', 'musico'] as const)('%s', rol => {
    const membership = { id: 'm', team_id: 't', rol, estado: 'activa' } as Membership;
    expect(canPerformPermissionAction('team:delete', { membership })).toBe(rol === 'administrador');
    expect(canPerformPermissionAction('team:delete', { membership: { ...membership, estado: 'suspendida' } })).toBe(false);
  });
});
