import {
  AuditLog,
  PendingSyncOperation,
  Setlist,
  SetlistDraftItem,
  SetlistVersion,
  SetlistVersionWithItems,
  SetlistWithDraftItems,
} from '../domain/models';
import {
  SetlistDraftItemInput,
  SetlistInput,
  canEditSetlist,
  validateSetlistDraftItemInput,
  validateSetlistInput,
} from '../domain/setlistValidation';
import { PersistenceError, generateId } from '../infrastructure/idb/db';
import {
  SetlistListSummary,
  SetlistRepository,
  SetlistVersionRepository,
} from '../infrastructure/idb/setlistRepository';
import { DomainValidationError } from './workspaceService';

export function createSetlistService(
  setlistRepo: SetlistRepository,
  setlistVersionRepo: SetlistVersionRepository,
) {
  function buildPendingOp(
    teamId: string,
    setlistId: string,
    operacion: PendingSyncOperation['operacion'],
    revisionBase: number,
    payload: Record<string, unknown>,
  ): PendingSyncOperation {
    return {
      id: generateId(),
      team_id: teamId,
      actor_membership_id: null,
      entidad_tipo: 'setlist',
      entidad_id: setlistId,
      operacion,
      revision_base: revisionBase,
      payload,
      estado: 'pendiente',
      created_at_local: new Date().toISOString(),
    };
  }

  async function requireEditableSetlist(
    setlistId: string,
    teamId: string,
  ): Promise<SetlistWithDraftItems> {
    const details = await setlistRepo.getWithDraftItems(setlistId, teamId);
    if (!details) {
      throw new PersistenceError('NOT_FOUND', 'El setlist no existe en el equipo activo.');
    }
    if (!canEditSetlist(details.setlist.estado)) {
      throw new DomainValidationError([
        'Este setlist no es editable en su estado actual. Un setlist archivado es de solo lectura.',
      ]);
    }
    return details;
  }

  return {
    async listSetlists(
      teamId: string,
      filters?: { query?: string; includeArchived?: boolean },
    ): Promise<SetlistListSummary[]> {
      const list = await setlistRepo.listByTeam(teamId, {
        includeArchived: filters?.includeArchived,
      });
      const query = filters?.query?.trim().toLowerCase() ?? '';
      if (!query) {
        return list;
      }
      return list.filter(({ setlist }) => {
        const text = `${setlist.nombre} ${setlist.descripcion ?? ''}`.toLowerCase();
        return text.includes(query);
      });
    },

    getSetlistDetails(
      setlistId: string,
      teamId: string,
    ): Promise<SetlistWithDraftItems | undefined> {
      return setlistRepo.getWithDraftItems(setlistId, teamId);
    },

    async createSetlist(input: SetlistInput): Promise<Setlist> {
      const validation = validateSetlistInput(input);
      if (!validation.valid) {
        throw new DomainValidationError(validation.errors);
      }

      const now = new Date().toISOString();
      const setlist: Setlist = {
        id: generateId(),
        team_id: input.team_id,
        nombre: input.nombre.trim(),
        descripcion: input.descripcion?.trim() || undefined,
        estado: 'borrador',
        version_vigente_id: null,
        revision_borrador: 1,
        created_by: null,
        created_at: now,
        updated_at: now,
      };

      const pendingOp = buildPendingOp(setlist.team_id, setlist.id, 'create', 0, { ...setlist });
      return setlistRepo.saveSetlist(setlist, pendingOp);
    },

    async updateSetlistMetadata(
      setlistId: string,
      teamId: string,
      patch: { nombre: string; descripcion?: string },
    ): Promise<Setlist> {
      const { setlist } = await requireEditableSetlist(setlistId, teamId);
      const validation = validateSetlistInput({
        team_id: teamId,
        nombre: patch.nombre,
        descripcion: patch.descripcion,
      });
      if (!validation.valid) {
        throw new DomainValidationError(validation.errors);
      }

      const updated: Setlist = {
        ...setlist,
        nombre: patch.nombre.trim(),
        descripcion: patch.descripcion?.trim() || undefined,
        revision_borrador: setlist.revision_borrador + 1,
        updated_at: new Date().toISOString(),
      };

      const pendingOp = buildPendingOp(
        teamId,
        updated.id,
        'update',
        setlist.revision_borrador,
        { nombre: updated.nombre, descripcion: updated.descripcion },
      );
      return setlistRepo.saveSetlist(updated, pendingOp);
    },

    async archiveSetlist(setlistId: string, teamId: string): Promise<Setlist> {
      const { setlist } = await requireEditableSetlist(setlistId, teamId);
      const now = new Date().toISOString();
      const archived: Setlist = {
        ...setlist,
        estado: 'archivado',
        archived_by: null,
        archived_at: now,
        revision_borrador: setlist.revision_borrador + 1,
        updated_at: now,
      };

      const pendingOp = buildPendingOp(
        teamId,
        archived.id,
        'soft_delete',
        setlist.revision_borrador,
        { estado: 'archivado', archived_at: now },
      );
      return setlistRepo.saveSetlist(archived, pendingOp);
    },

    countLinkedServices(setlistId: string, teamId: string): Promise<number> {
      return setlistRepo.countLinkedServices(setlistId, teamId);
    },

    async deleteSetlist(
      setlistId: string,
      teamId: string,
    ): Promise<{ unlinkedServicesCount: number }> {
      const details = await setlistRepo.getWithDraftItems(setlistId, teamId);
      if (!details) {
        throw new PersistenceError('NOT_FOUND', 'El setlist no existe en el equipo activo.');
      }

      const now = new Date().toISOString();
      const pendingOp = buildPendingOp(
        teamId,
        setlistId,
        'permanent_delete',
        details.setlist.revision_borrador,
        {
          id: setlistId,
          nombre: details.setlist.nombre,
          revision_borrador: details.setlist.revision_borrador,
        },
      );
      const auditLog: AuditLog = {
        id: generateId(),
        team_id: teamId,
        actor_user_id: null,
        actor_membership_id: null,
        accion: 'setlist_eliminado_permanente',
        entidad_tipo: 'setlist',
        entidad_id: setlistId,
        contexto: { nombre: details.setlist.nombre },
        origen_evento: 'local',
        created_at: now,
      };
      return setlistRepo.deleteSetlistPermanently(setlistId, teamId, pendingOp, auditLog);
    },

    restoreArchivedSetlist(): never {
      throw new DomainValidationError([
        'La restauración de un setlist archivado exige conexión y autorización oficial (disponible en Fase 4).',
      ]);
    },

    async addDraftItem(
      setlistId: string,
      teamId: string,
      input: SetlistDraftItemInput,
    ): Promise<SetlistWithDraftItems> {
      const validation = validateSetlistDraftItemInput(input);
      if (!validation.valid) {
        throw new DomainValidationError(validation.errors);
      }

      const { setlist, items } = await requireEditableSetlist(setlistId, teamId);
      const now = new Date().toISOString();

      const nextItem: SetlistDraftItem = {
        id: generateId(),
        setlist_id: setlist.id,
        song_id: input.song_id,
        arrangement_id: input.arrangement_id,
        posicion: items.length,
        tonalidad_raiz: input.tonalidad_raiz,
        tonalidad_modo: input.tonalidad_modo,
        bpm: input.bpm,
        notas: input.notas?.trim() || undefined,
        updated_by: null,
        updated_at: now,
      };

      const nextItems = [...items, nextItem];
      const nextSetlist: Setlist = {
        ...setlist,
        revision_borrador: setlist.revision_borrador + 1,
        updated_at: now,
      };

      const pendingOp = buildPendingOp(
        teamId,
        setlist.id,
        'update',
        setlist.revision_borrador,
        {
          action: 'add_item',
          item_id: nextItem.id,
          item: nextItem,
          items_count: nextItems.length,
        },
      );
      return setlistRepo.replaceDraftItems(nextSetlist, nextItems, pendingOp);
    },

    async updateDraftItem(
      setlistId: string,
      teamId: string,
      itemId: string,
      patch: SetlistDraftItemInput,
    ): Promise<SetlistWithDraftItems> {
      const validation = validateSetlistDraftItemInput(patch);
      if (!validation.valid) {
        throw new DomainValidationError(validation.errors);
      }

      const { setlist, items } = await requireEditableSetlist(setlistId, teamId);
      const idx = items.findIndex((i) => i.id === itemId);
      if (idx === -1) {
        throw new PersistenceError('NOT_FOUND', 'El elemento del borrador no existe.');
      }

      const now = new Date().toISOString();
      const nextItems = items.map((item, i) =>
        i === idx
          ? {
              ...item,
              song_id: patch.song_id,
              arrangement_id: patch.arrangement_id,
              tonalidad_raiz: patch.tonalidad_raiz,
              tonalidad_modo: patch.tonalidad_modo,
              bpm: patch.bpm,
              notas: patch.notas?.trim() || undefined,
              updated_by: null,
              updated_at: now,
            }
          : item,
      );

      const nextSetlist: Setlist = {
        ...setlist,
        revision_borrador: setlist.revision_borrador + 1,
        updated_at: now,
      };

      const pendingOp = buildPendingOp(
        teamId,
        setlist.id,
        'update',
        setlist.revision_borrador,
        { action: 'update_item', item_id: itemId, item: nextItems[idx] },
      );
      return setlistRepo.replaceDraftItems(nextSetlist, nextItems, pendingOp);
    },

    async moveDraftItem(
      setlistId: string,
      teamId: string,
      itemId: string,
      direction: -1 | 1,
    ): Promise<SetlistWithDraftItems> {
      const { setlist, items } = await requireEditableSetlist(setlistId, teamId);
      const currentIdx = items.findIndex((i) => i.id === itemId);
      if (currentIdx === -1) {
        throw new PersistenceError('NOT_FOUND', 'El elemento a reordenar no existe.');
      }

      const targetIdx = currentIdx + direction;
      if (targetIdx < 0 || targetIdx >= items.length) {
        return { setlist, items, versionsCount: 0 };
      }

      const reordered = [...items];
      const [moved] = reordered.splice(currentIdx, 1);
      reordered.splice(targetIdx, 0, moved);

      const now = new Date().toISOString();
      const normalized = reordered.map((item, pos) => ({
        ...item,
        posicion: pos,
        updated_by: null,
        updated_at: now,
      }));

      const nextSetlist: Setlist = {
        ...setlist,
        revision_borrador: setlist.revision_borrador + 1,
        updated_at: now,
      };

      const pendingOp = buildPendingOp(
        teamId,
        setlist.id,
        'update',
        setlist.revision_borrador,
        { action: 'reorder', order: normalized.map((i) => i.id) },
      );
      return setlistRepo.replaceDraftItems(nextSetlist, normalized, pendingOp);
    },

    async removeDraftItem(
      setlistId: string,
      teamId: string,
      itemId: string,
    ): Promise<SetlistWithDraftItems> {
      const { setlist, items } = await requireEditableSetlist(setlistId, teamId);
      const filtered = items.filter((i) => i.id !== itemId);
      if (filtered.length === items.length) {
        throw new PersistenceError('NOT_FOUND', 'El elemento a eliminar no existe.');
      }

      const now = new Date().toISOString();
      const normalized = filtered.map((item, pos) => ({
        ...item,
        posicion: pos,
        updated_by: null,
        updated_at: now,
      }));

      const nextSetlist: Setlist = {
        ...setlist,
        revision_borrador: setlist.revision_borrador + 1,
        updated_at: now,
      };

      const pendingOp = buildPendingOp(
        teamId,
        setlist.id,
        'update',
        setlist.revision_borrador,
        {
          action: 'remove_item',
          item_id: itemId,
          order: normalized.map((i) => i.id),
        },
      );
      return setlistRepo.replaceDraftItems(nextSetlist, normalized, pendingOp);
    },

    async duplicateSetlist(
      sourceSetlistId: string,
      teamId: string,
      newName?: string,
    ): Promise<SetlistWithDraftItems> {
      const source = await setlistRepo.getWithDraftItems(sourceSetlistId, teamId);
      if (!source) {
        throw new PersistenceError('NOT_FOUND', 'El setlist a duplicar no existe.');
      }

      const nombre = (newName?.trim() || `${source.setlist.nombre} (copia)`).slice(0, 150);
      const now = new Date().toISOString();
      const newSetlist: Setlist = {
        id: generateId(),
        team_id: teamId,
        nombre,
        descripcion: source.setlist.descripcion,
        estado: 'borrador',
        version_vigente_id: null,
        revision_borrador: 1,
        created_by: null,
        created_at: now,
        updated_at: now,
      };

      const pendingOp = buildPendingOp(teamId, newSetlist.id, 'create', 0, {
        ...newSetlist,
        items: source.items,
        duplicated_from: sourceSetlistId,
      });
      return setlistRepo.duplicateSetlist(sourceSetlistId, teamId, newSetlist, pendingOp);
    },

    freezeLocalSnapshot(
      setlistId: string,
      teamId: string,
      notasPublicacion?: string,
    ): Promise<SetlistVersionWithItems> {
      return setlistVersionRepo.freezeLocalSnapshot(setlistId, teamId, notasPublicacion);
    },

    listVersions(setlistId: string, teamId: string): Promise<SetlistVersion[]> {
      return setlistVersionRepo.listBySetlist(setlistId, teamId);
    },

    getVersionDetails(
      versionId: string,
      teamId: string,
    ): Promise<SetlistVersionWithItems | undefined> {
      return setlistVersionRepo.getWithItems(versionId, teamId);
    },

    getStageVersionDetails(
      versionId: string,
      teamId: string,
    ): Promise<SetlistVersionWithItems | undefined> {
      return setlistVersionRepo.getWithLiveArrangements(versionId, teamId);
    },

    async createDraftFromVersion(
      versionId: string,
      teamId: string,
      newName?: string,
    ): Promise<SetlistWithDraftItems> {
      const versionDetails = await setlistVersionRepo.getWithItems(versionId, teamId);
      if (!versionDetails) {
        throw new PersistenceError('NOT_FOUND', 'La versión histórica no existe.');
      }

      const baseTitle = versionDetails.version.snapshot_completo.nombre;
      const num = versionDetails.version.numero_version;
      const nombre = (newName?.trim() || `${baseTitle} (borrador v${num})`).slice(0, 150);

      const now = new Date().toISOString();
      const newSetlist: Setlist = {
        id: generateId(),
        team_id: teamId,
        nombre,
        descripcion: versionDetails.version.snapshot_completo.descripcion,
        estado: 'borrador',
        version_vigente_id: null,
        revision_borrador: 1,
        created_by: null,
        created_at: now,
        updated_at: now,
      };

      const pendingOp = buildPendingOp(teamId, newSetlist.id, 'create', 0, {
        ...newSetlist,
        items: versionDetails.items,
        created_from_version_id: versionId,
      });
      return setlistRepo.createDraftFromVersion(versionId, teamId, newSetlist, pendingOp);
    },
  };
}
