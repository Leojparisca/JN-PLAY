import {
  AuditLog,
  Membership,
  PendingSyncOperation,
  PerfilMusical,
  TeamMemberDetails,
  User,
} from '../domain/models';
import {
  MemberInput,
  PerfilMusicalInput,
  validateMemberInput,
  validatePerfilMusicalInput,
} from '../domain/teamAndServiceValidation';
import { PersistenceError, generateId } from '../infrastructure/idb/db';
import {
  AssignmentRepository,
  MemberAssignmentSummary,
  MemberRepository,
} from '../infrastructure/idb/teamAndServiceRepository';
import { DomainValidationError } from './workspaceService';

export interface InstrumentCount {
  instrumento: string;
  cantidad: number;
}

export function createTeamService(
  memberRepo: MemberRepository,
  assignmentRepo: AssignmentRepository,
) {
  function buildPendingOp(
    teamId: string,
    entidadTipo: PendingSyncOperation['entidad_tipo'],
    entidadId: string,
    operacion: PendingSyncOperation['operacion'],
    revisionBase: number,
    payload: Record<string, unknown>,
  ): PendingSyncOperation {
    return {
      id: generateId(),
      team_id: teamId,
      actor_membership_id: null,
      entidad_tipo: entidadTipo,
      entidad_id: entidadId,
      operacion,
      revision_base: revisionBase,
      payload,
      estado: 'pendiente',
      created_at_local: new Date().toISOString(),
    };
  }

  function buildAuditLog(
    teamId: string,
    accion: string,
    entidadTipo: string,
    entidadId: string,
    contexto: Record<string, unknown> = {},
  ): AuditLog {
    return {
      id: generateId(),
      team_id: teamId,
      actor_user_id: null,
      actor_membership_id: null,
      accion,
      entidad_tipo: entidadTipo,
      entidad_id: entidadId,
      contexto,
      origen_evento: 'local',
      created_at: new Date().toISOString(),
    };
  }

  return {
    async listMembers(
      teamId: string,
      filters?: { query?: string; instrumentOrFunction?: string; includeArchived?: boolean },
    ): Promise<TeamMemberDetails[]> {
      const members = await memberRepo.listByTeam(teamId, {
        includeArchived: filters?.includeArchived,
      });

      const q = filters?.query?.trim().toLowerCase() ?? '';
      const inst = filters?.instrumentOrFunction?.trim().toLowerCase() ?? '';

      return members.filter((m) => {
        if (inst) {
          const matchesProfile = m.perfiles.some(
            (p) =>
              p.instrumento.toLowerCase().includes(inst) ||
              (p.funcion ?? '').toLowerCase().includes(inst),
          );
          if (!matchesProfile) return false;
        }
        if (!q) return true;
        const haystack = [
          m.user.nombre,
          m.user.email ?? '',
          m.user.telefono ?? '',
          ...m.perfiles.map((p) => `${p.instrumento} ${p.funcion ?? ''}`),
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      });
    },

    getMemberDetails(
      membershipId: string,
      teamId: string,
    ): Promise<TeamMemberDetails | undefined> {
      return memberRepo.getMemberDetails(membershipId, teamId);
    },

    getMemberAssignments(
      membershipId: string,
      teamId: string,
    ): Promise<MemberAssignmentSummary[]> {
      return assignmentRepo.listByMembership(membershipId, teamId);
    },

    async getTeamMusicalSummary(teamId: string): Promise<{
      totalActive: number;
      instruments: InstrumentCount[];
    }> {
      const activeMembers = await memberRepo.listByTeam(teamId, { includeArchived: false });
      const counts = new Map<string, number>();
      for (const m of activeMembers) {
        const seen = new Set<string>();
        for (const p of m.perfiles) {
          const key = p.instrumento.trim();
          const norm = key.toLowerCase();
          if (!seen.has(norm)) {
            seen.add(norm);
            counts.set(key, (counts.get(key) ?? 0) + 1);
          }
        }
      }
      const instruments = Array.from(counts.entries())
        .map(([instrumento, cantidad]) => ({ instrumento, cantidad }))
        .sort((a, b) => b.cantidad - a.cantidad || a.instrumento.localeCompare(b.instrumento, 'es'));
      return { totalActive: activeMembers.length, instruments };
    },

    async createLocalMember(input: MemberInput): Promise<TeamMemberDetails> {
      const validation = validateMemberInput(input);
      if (!validation.valid) {
        throw new DomainValidationError(validation.errors);
      }

      const now = new Date().toISOString();
      const user: User = {
        id: generateId(),
        nombre: input.nombre.trim(),
        email: input.email?.trim() || undefined,
        telefono: input.telefono?.trim() || undefined,
        es_registro_local: true,
        created_at: now,
        updated_at: now,
      };

      const membership: Membership = {
        id: generateId(),
        user_id: user.id,
        team_id: input.team_id,
        rol: null,
        estado: 'pendiente',
        origen: 'registro_local',
        revision: 1,
        created_at: now,
        updated_at: now,
      };

      const auditLog = buildAuditLog(
        input.team_id,
        'miembro_creado',
        'membership',
        membership.id,
        { nombre: user.nombre, estado: membership.estado },
      );

      // Las membresías pertenecen a Categoría 3 (gestión online + rpc_link_local_member_account);
      // los registros locales no se envían como operaciones genéricas en lote.
      return memberRepo.createLocalMember(user, membership, undefined, auditLog);
    },

    async updateLocalMember(
      membershipId: string,
      teamId: string,
      input: Omit<MemberInput, 'team_id'>,
    ): Promise<TeamMemberDetails> {
      const existing = await memberRepo.getMemberDetails(membershipId, teamId);
      if (!existing) {
        throw new PersistenceError('NOT_FOUND', 'El integrante no existe en el equipo activo.');
      }

      const validation = validateMemberInput({ ...input, team_id: teamId });
      if (!validation.valid) {
        throw new DomainValidationError(validation.errors);
      }

      const now = new Date().toISOString();
      const updatedUser: User = {
        ...existing.user,
        nombre: input.nombre.trim(),
        email: input.email?.trim() || undefined,
        telefono: input.telefono?.trim() || undefined,
        updated_at: now,
      };
      const updatedMembership: Membership = {
        ...existing.membership,
        revision: existing.membership.revision + 1,
        updated_at: now,
      };

      const auditLog = buildAuditLog(
        teamId,
        'miembro_actualizado',
        'membership',
        updatedMembership.id,
        { nombre: updatedUser.nombre },
      );

      return memberRepo.updateLocalMember(updatedUser, updatedMembership, undefined, auditLog);
    },

    async setMemberArchived(
      membershipId: string,
      teamId: string,
      archived: boolean,
    ): Promise<TeamMemberDetails> {
      const existing = await memberRepo.getMemberDetails(membershipId, teamId);
      if (!existing) {
        throw new PersistenceError('NOT_FOUND', 'El integrante no existe en el equipo activo.');
      }

      const now = new Date().toISOString();
      const updatedMembership: Membership = {
        ...existing.membership,
        estado: archived ? 'retirada' : 'pendiente',
        finalizada_en: archived ? now : undefined,
        finalizada_por: null,
        revision: existing.membership.revision + 1,
        updated_at: now,
      };

      const auditLog = buildAuditLog(
        teamId,
        archived ? 'miembro_archivado' : 'miembro_reactivado_local',
        'membership',
        updatedMembership.id,
        { nombre: existing.user.nombre, estado: updatedMembership.estado },
      );

      return memberRepo.updateLocalMember(existing.user, updatedMembership, undefined, auditLog);
    },

    async saveMusicalProfile(
      teamId: string,
      input: PerfilMusicalInput,
      profileId?: string,
    ): Promise<PerfilMusical> {
      const validation = validatePerfilMusicalInput(input);
      if (!validation.valid) {
        throw new DomainValidationError(validation.errors);
      }

      const member = await memberRepo.getMemberDetails(input.membership_id, teamId);
      if (!member) {
        throw new PersistenceError('NOT_FOUND', 'El integrante no pertenece al equipo activo.');
      }

      const existing = profileId
        ? member.perfiles.find((p) => p.id === profileId)
        : undefined;
      if (profileId && !existing) {
        throw new PersistenceError('NOT_FOUND', 'El perfil musical a editar no existe.');
      }

      const now = new Date().toISOString();
      const profile: PerfilMusical = {
        id: existing ? existing.id : generateId(),
        membership_id: input.membership_id,
        instrumento: input.instrumento.trim(),
        habilidad_nivel: input.habilidad_nivel,
        funcion: input.funcion?.trim() || undefined,
        es_principal: input.es_principal ?? existing?.es_principal ?? member.perfiles.length === 0,
        notas: input.notas?.trim() || undefined,
        revision: existing ? existing.revision + 1 : 1,
        created_at: existing ? existing.created_at : now,
        updated_at: now,
      };

      const pendingOp = buildPendingOp(
        teamId,
        'perfil_musical',
        profile.id,
        existing ? 'update' : 'create',
        existing ? existing.revision : 0,
        { ...profile },
      );
      const auditLog = buildAuditLog(
        teamId,
        existing ? 'perfil_musical_actualizado' : 'perfil_musical_creado',
        'perfil_musical',
        profile.id,
        {
          membership_id: profile.membership_id,
          instrumento: profile.instrumento,
          funcion: profile.funcion,
        },
      );

      return memberRepo.saveMusicalProfile(teamId, profile, pendingOp, auditLog);
    },

    async removeMusicalProfile(
      teamId: string,
      membershipId: string,
      profileId: string,
    ): Promise<void> {
      const member = await memberRepo.getMemberDetails(membershipId, teamId);
      if (!member) {
        throw new PersistenceError('NOT_FOUND', 'El integrante no pertenece al equipo activo.');
      }
      const existing = member.perfiles.find((p) => p.id === profileId);
      if (!existing) {
        throw new PersistenceError('NOT_FOUND', 'El perfil musical no existe.');
      }

      const pendingOp = buildPendingOp(
        teamId,
        'perfil_musical',
        profileId,
        'soft_delete',
        existing.revision,
        { deleted: true },
      );
      const auditLog = buildAuditLog(
        teamId,
        'perfil_musical_eliminado',
        'perfil_musical',
        profileId,
        { membership_id: membershipId, instrumento: existing.instrumento },
      );
      await memberRepo.removeMusicalProfile(teamId, membershipId, profileId, pendingOp, auditLog);
    },
  };
}
