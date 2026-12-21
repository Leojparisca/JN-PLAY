import { Team } from '../domain/models';
import { validateTeamName } from '../domain/songValidation';
import { generateId } from '../infrastructure/idb/db';
import { DEFAULT_DB_NAME } from '../infrastructure/idb/db';
import { purgeLocalTeam } from '../infrastructure/idb/deleteTeam';
import { RemoteBackendGateway } from '../infrastructure/remote/backendGateway';
import { Membership } from '../domain/models';
import { canPerformPermissionAction } from '../domain/permissions';
import {
  StorageEstimateInfo,
  SyncQueueRepository,
  TeamRepository,
  getBrowserStorageInfo,
} from '../infrastructure/idb/repositories';

export interface WorkspaceSnapshot {
  teams: Team[];
  activeTeam: Team | null;
  pendingSyncCount: number;
  storageInfo: StorageEstimateInfo;
}

export class DomainValidationError extends Error {
  readonly errors: string[];

  constructor(errors: string[]) {
    super(errors[0] ?? 'Datos inválidos.');
    this.name = 'DomainValidationError';
    this.errors = errors;
  }
}

export function createWorkspaceService(
  teamRepo: TeamRepository,
  syncQueueRepo: SyncQueueRepository,
  dbName = DEFAULT_DB_NAME,
) {
  return {
    async deleteTeam(teamId: string, confirmName: string, options: {
      membership: Membership | null; synced: boolean; online: boolean; gateway: RemoteBackendGateway | null;
    }): Promise<void> {
      if (options.membership?.team_id !== teamId || !canPerformPermissionAction('team:delete', { membership: options.membership }))
        throw new DomainValidationError(['Solo un administrador activo puede eliminar el equipo.']);
      const team = await teamRepo.getTeamById(teamId);
      if (!team || confirmName.trim().toLocaleLowerCase() !== team.nombre.trim().toLocaleLowerCase())
        throw new DomainValidationError(['El nombre de confirmación no coincide.']);
      if (options.synced) {
        if (!options.online || !options.gateway) throw new DomainValidationError(['Necesitas conexión a internet para eliminar un equipo sincronizado.']);
        await options.gateway.deleteTeamPermanent(teamId, confirmName);
      }
      await purgeLocalTeam(teamId, dbName);
    },
    async getSnapshot(): Promise<WorkspaceSnapshot> {
      const [teams, savedActiveId, storageInfo] = await Promise.all([
        teamRepo.listTeams(),
        teamRepo.getActiveTeamId(),
        getBrowserStorageInfo(),
      ]);

      let activeTeam = teams.find((t) => t.id === savedActiveId) ?? null;
      if (!activeTeam && teams.length > 0) {
        activeTeam = teams[0];
        await teamRepo.setActiveTeamId(activeTeam.id);
      }

      const pendingSyncCount = activeTeam
        ? await syncQueueRepo.countPendingByTeam(activeTeam.id)
        : 0;

      return {
        teams,
        activeTeam,
        pendingSyncCount,
        storageInfo,
      };
    },

    async createLocalTeam(nombre: string, descripcion?: string): Promise<Team> {
      const validation = validateTeamName(nombre);
      if (!validation.valid) {
        throw new DomainValidationError(validation.errors);
      }

      const now = new Date().toISOString();
      const team: Team = {
        id: generateId(),
        nombre: nombre.trim(),
        descripcion: descripcion?.trim() || undefined,
        created_by: null,
        created_at: now,
        updated_at: now,
      };

      await teamRepo.saveTeam(team);
      await teamRepo.setActiveTeamId(team.id);
      return team;
    },

    async selectActiveTeam(teamId: string): Promise<Team> {
      const team = await teamRepo.getTeamById(teamId);
      if (!team) {
        throw new DomainValidationError(['El equipo seleccionado no existe localmente.']);
      }
      await teamRepo.setActiveTeamId(team.id);
      return team;
    },
  };
}
