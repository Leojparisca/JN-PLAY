import { Team } from '../domain/models';
import { validateTeamName } from '../domain/songValidation';
import { generateId } from '../infrastructure/idb/db';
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
) {
  return {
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
