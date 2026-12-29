import {
  AuditLog,
  ChordPlacement,
  PendingSyncOperation,
  SectionLine,
  SectionLineWithChords,
  Setlist,
  SetlistDraftItem,
  SetlistVersion,
  SetlistVersionItem,
  SetlistVersionWithItems,
  SetlistWithDraftItems,
  SongInterpretationSnapshot,
  SongSection,
  SongSectionWithLines,
} from '../../domain/models';
import { validateContiguousPositions } from '../../domain/setlistValidation';
import {
  DEFAULT_DB_NAME,
  PersistenceError,
  generateId,
  getJnPlayDb,
  mapStorageError,
} from './db';

export interface SetlistListSummary {
  setlist: Setlist;
  itemsCount: number;
  versionsCount: number;
  publishedVersion?: SetlistVersion;
  hasUnpublishedChanges?: boolean;
}

export interface SetlistRepository {
  listByTeam(teamId: string, options?: { includeArchived?: boolean }): Promise<SetlistListSummary[]>;
  getWithDraftItems(setlistId: string, teamId: string): Promise<SetlistWithDraftItems | undefined>;
  saveSetlist(setlist: Setlist, pendingOp: PendingSyncOperation): Promise<Setlist>;
  replaceDraftItems(
    setlist: Setlist,
    items: SetlistDraftItem[],
    pendingOp: PendingSyncOperation,
  ): Promise<SetlistWithDraftItems>;
  duplicateSetlist(
    sourceSetlistId: string,
    teamId: string,
    newSetlist: Setlist,
    pendingOp: PendingSyncOperation,
  ): Promise<SetlistWithDraftItems>;
  createDraftFromVersion(
    versionId: string,
    teamId: string,
    newSetlist: Setlist,
    pendingOp: PendingSyncOperation,
  ): Promise<SetlistWithDraftItems>;
  countLinkedServices(setlistId: string, teamId: string): Promise<number>;
  deleteSetlistPermanently(
    setlistId: string,
    teamId: string,
    pendingOp: PendingSyncOperation,
    auditLog: AuditLog,
  ): Promise<{ unlinkedServicesCount: number }>;
}

/**
 * Repositorio de versiones inmutables: solo permite crear instantáneas y leerlas.
 * No expone métodos de actualización ni borrado para garantizar inmutabilidad.
 */
export interface SetlistVersionRepository {
  listBySetlist(setlistId: string, teamId: string): Promise<SetlistVersion[]>;
  getWithItems(versionId: string, teamId: string): Promise<SetlistVersionWithItems | undefined>;
  getWithLiveArrangements(
    versionId: string,
    teamId: string,
  ): Promise<SetlistVersionWithItems | undefined>;
  freezeLocalSnapshot(
    setlistId: string,
    teamId: string,
    notasPublicacion?: string,
  ): Promise<SetlistVersionWithItems>;
}

export function createSetlistRepositories(dbName = DEFAULT_DB_NAME): {
  setlistRepo: SetlistRepository;
  setlistVersionRepo: SetlistVersionRepository;
} {
  const setlistRepo: SetlistRepository = {
    async listByTeam(teamId, options) {
      try {
        const db = await getJnPlayDb(dbName);
        const includeArchived = options?.includeArchived ?? false;
        const all = await db.getAllFromIndex('setlists', 'by-team', teamId);
        const filtered = all
          .filter((s) => includeArchived || s.estado !== 'archivado')
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at));

        const summaries: SetlistListSummary[] = [];
        for (const setlist of filtered) {
          const [draftItems, versions] = await Promise.all([
            db.getAllFromIndex('setlist_draft_items', 'by-setlist', setlist.id),
            db.getAllFromIndex('setlist_versions', 'by-setlist', setlist.id),
          ]);
          const publishedVersion = versions.find((v) => v.id === setlist.version_vigente_id);
          summaries.push({
            setlist,
            itemsCount: publishedVersion?.snapshot_completo.items_count ?? draftItems.length,
            versionsCount: versions.length,
            publishedVersion,
            hasUnpublishedChanges: Boolean(publishedVersion &&
              setlist.revision_borrador > publishedVersion.snapshot_completo.revision_borrador_origen + 1),
          });
        }
        return summaries;
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar los setlists del equipo.');
      }
    },

    async getWithDraftItems(setlistId, teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const setlist = await db.get('setlists', setlistId);
        if (!setlist) {
          return undefined;
        }
        if (setlist.team_id !== teamId) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'El setlist solicitado no pertenece al equipo activo.',
          );
        }

        const [items, versions] = await Promise.all([
          db.getAllFromIndex('setlist_draft_items', 'by-setlist', setlistId),
          db.getAllFromIndex('setlist_versions', 'by-setlist', setlistId),
        ]);

        return {
          setlist,
          items: items.sort((a, b) => a.posicion - b.posicion),
          versionsCount: versions.length,
        };
      } catch (err) {
        throw mapStorageError(err, 'Error al cargar el setlist.');
      }
    },

    async saveSetlist(setlist, pendingOp) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(['teams', 'setlists', 'pending_sync_operations'], 'readwrite');

        const team = await tx.objectStore('teams').get(setlist.team_id);
        if (!team) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'No se puede guardar un setlist sin un equipo existente.',
          );
        }

        const existing = await tx.objectStore('setlists').get(setlist.id);
        if (existing) {
          if (existing.team_id !== setlist.team_id) {
            throw new PersistenceError(
              'INTEGRITY_ERROR',
              'No se puede cambiar el equipo propietario de un setlist.',
            );
          }
          if (existing.estado === 'archivado') {
            throw new PersistenceError(
              'INTEGRITY_ERROR',
              'Un setlist archivado es de solo lectura. La restauración requiere autorización y conexión.',
            );
          }
        }

        if (setlist.estado === 'publicado' &&
            (existing?.estado !== 'publicado' || existing.version_vigente_id !== setlist.version_vigente_id)) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'La publicación oficial requiere backend y autorización (Fase 4).',
          );
        }

        await tx.objectStore('setlists').put(setlist);
        await tx.objectStore('pending_sync_operations').put(pendingOp);
        await tx.done;
        return setlist;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo guardar el setlist en IndexedDB.');
      }
    },

    async replaceDraftItems(setlist, items, pendingOp) {
      try {
        if (!validateContiguousPositions(items)) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'Las posiciones de los elementos del setlist deben ser únicas y consecutivas.',
          );
        }

        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          [
            'setlists',
            'setlist_draft_items',
            'songs',
            'arrangements',
            'setlist_versions',
            'pending_sync_operations',
          ],
          'readwrite',
        );

        const existingSetlist = await tx.objectStore('setlists').get(setlist.id);
        if (!existingSetlist || existingSetlist.team_id !== setlist.team_id) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'El setlist indicado no pertenece al equipo activo.',
          );
        }
        if (existingSetlist.estado === 'archivado') {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'No se pueden modificar elementos de un setlist archivado.',
          );
        }

        const songsStore = tx.objectStore('songs');
        const arrStore = tx.objectStore('arrangements');
        for (const item of items) {
          if (item.setlist_id !== setlist.id) {
            throw new PersistenceError(
              'INTEGRITY_ERROR',
              'Todos los elementos deben pertenecer al setlist editado.',
            );
          }
          const song = await songsStore.get(item.song_id);
          if (!song || song.team_id !== setlist.team_id) {
            throw new PersistenceError(
              'INTEGRITY_ERROR',
              'La canción seleccionada no pertenece al equipo activo.',
            );
          }
          const arr = await arrStore.get(item.arrangement_id);
          if (!arr || arr.song_id !== item.song_id || arr.team_id !== setlist.team_id) {
            throw new PersistenceError(
              'INTEGRITY_ERROR',
              'El arreglo seleccionado no corresponde a la canción ni al equipo activo.',
            );
          }
        }

        const draftStore = tx.objectStore('setlist_draft_items');
        const oldItems = await draftStore.index('by-setlist').getAll(setlist.id);
        for (const oldItem of oldItems) {
          await draftStore.delete(oldItem.id);
        }
        for (const item of items) {
          await draftStore.put(item);
        }

        await tx.objectStore('setlists').put(setlist);
        await tx.objectStore('pending_sync_operations').put(pendingOp);
        const versions = await tx.objectStore('setlist_versions').index('by-setlist').getAll(setlist.id);
        await tx.done;

        return {
          setlist,
          items: [...items].sort((a, b) => a.posicion - b.posicion),
          versionsCount: versions.length,
        };
      } catch (err) {
        throw mapStorageError(err, 'No se pudieron guardar los elementos del borrador.');
      }
    },

    async duplicateSetlist(sourceSetlistId, teamId, newSetlist, pendingOp) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          ['setlists', 'setlist_draft_items', 'pending_sync_operations'],
          'readwrite',
        );

        const source = await tx.objectStore('setlists').get(sourceSetlistId);
        if (!source || source.team_id !== teamId) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'El setlist origen no existe o no pertenece al equipo activo.',
          );
        }

        const sourceItems = (
          await tx.objectStore('setlist_draft_items').index('by-setlist').getAll(sourceSetlistId)
        ).sort((a, b) => a.posicion - b.posicion);

        const clonedItems: SetlistDraftItem[] = sourceItems.map((item, idx) => ({
          ...item,
          id: generateId(),
          setlist_id: newSetlist.id,
          posicion: idx,
          updated_by: null,
          updated_at: newSetlist.created_at,
        }));

        await tx.objectStore('setlists').put(newSetlist);
        const draftStore = tx.objectStore('setlist_draft_items');
        for (const cloned of clonedItems) {
          await draftStore.put(cloned);
        }
        await tx.objectStore('pending_sync_operations').put(pendingOp);
        await tx.done;

        return { setlist: newSetlist, items: clonedItems, versionsCount: 0 };
      } catch (err) {
        throw mapStorageError(err, 'No se pudo duplicar el setlist.');
      }
    },

    async createDraftFromVersion(versionId, teamId, newSetlist, pendingOp) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          ['setlists', 'setlist_draft_items', 'setlist_versions', 'setlist_version_items', 'pending_sync_operations'],
          'readwrite',
        );

        const version = await tx.objectStore('setlist_versions').get(versionId);
        if (!version || version.team_id !== teamId) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'La instantánea indicada no existe o no pertenece al equipo activo.',
          );
        }

        const versionItems = (
          await tx.objectStore('setlist_version_items').index('by-version').getAll(versionId)
        ).sort((a, b) => a.posicion - b.posicion);

        const draftItems: SetlistDraftItem[] = versionItems.map((vItem, idx) => ({
          id: generateId(),
          setlist_id: newSetlist.id,
          song_id: vItem.song_id,
          arrangement_id: vItem.arrangement_id,
          posicion: idx,
          tonalidad_raiz: vItem.tonalidad_raiz,
          tonalidad_modo: vItem.tonalidad_modo,
          bpm: vItem.bpm,
          notas: vItem.notas_interpretacion,
          updated_by: null,
          updated_at: newSetlist.created_at,
        }));

        await tx.objectStore('setlists').put(newSetlist);
        const draftStore = tx.objectStore('setlist_draft_items');
        for (const item of draftItems) {
          await draftStore.put(item);
        }
        await tx.objectStore('pending_sync_operations').put(pendingOp);
        await tx.done;

        return { setlist: newSetlist, items: draftItems, versionsCount: 0 };
      } catch (err) {
        throw mapStorageError(err, 'No se pudo crear el nuevo borrador desde la versión.');
      }
    },

    async countLinkedServices(setlistId, teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const services = await db.getAllFromIndex('services', 'by-team', teamId);
        return services.filter((s) => s.setlist_id === setlistId).length;
      } catch (err) {
        throw mapStorageError(err, 'Error al verificar servicios vinculados al setlist.');
      }
    },

    async deleteSetlistPermanently(setlistId, teamId, pendingOp, auditLog) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          [
            'setlists',
            'setlist_draft_items',
            'setlist_versions',
            'setlist_version_items',
            'setlist_collaborators',
            'change_proposals',
            'proposal_decision_events',
            'services',
            'pending_sync_operations',
            'audit_logs',
          ],
          'readwrite',
        );

        const existing = await tx.objectStore('setlists').get(setlistId);
        if (!existing || existing.team_id !== teamId) {
          throw new PersistenceError('NOT_FOUND', 'El setlist no existe en el equipo activo.');
        }

        // 1. Desvincular servicios asociados sin eliminar el servicio
        const servicesStore = tx.objectStore('services');
        const teamServices = await servicesStore.index('by-team').getAll(teamId);
        const now = new Date().toISOString();
        let unlinkedServicesCount = 0;
        for (const svc of teamServices) {
          if (svc.setlist_id === setlistId) {
            await servicesStore.put({
              ...svc,
              setlist_id: null,
              setlist_version_id: null,
              updated_at: now,
            });
            unlinkedServicesCount += 1;
          }
        }

        // 2. Eliminar borradores, colaboradores, propuestas, eventos y versiones locales
        const draftStore = tx.objectStore('setlist_draft_items');
        for (const item of await draftStore.index('by-setlist').getAll(setlistId)) {
          await draftStore.delete(item.id);
        }

        const collabStore = tx.objectStore('setlist_collaborators');
        for (const col of await collabStore.index('by-setlist').getAll(setlistId)) {
          await collabStore.delete(col.id);
        }

        const propStore = tx.objectStore('change_proposals');
        const eventStore = tx.objectStore('proposal_decision_events');
        const deletedProposalIds = new Set<string>();
        for (const prop of await propStore.index('by-setlist').getAll(setlistId)) {
          deletedProposalIds.add(prop.id);
          for (const ev of await eventStore.index('by-proposal').getAll(prop.id)) {
            await eventStore.delete(ev.id);
          }
          await propStore.delete(prop.id);
        }

        const verStore = tx.objectStore('setlist_versions');
        const verItemStore = tx.objectStore('setlist_version_items');
        for (const ver of await verStore.index('by-setlist').getAll(setlistId)) {
          for (const vItem of await verItemStore.index('by-version').getAll(ver.id)) {
            await verItemStore.delete(vItem.id);
          }
          await verStore.delete(ver.id);
        }

        const syncStore = tx.objectStore('pending_sync_operations');
        for (const op of await syncStore.index('by-team').getAll(teamId)) {
          if (
            op.estado !== 'sincronizada' &&
            op.entidad_tipo === 'change_proposal' &&
            deletedProposalIds.has(op.entidad_id)
          ) {
            await syncStore.delete(op.id);
          }
        }

        await tx.objectStore('setlists').delete(setlistId);
        await syncStore.put(pendingOp);
        await tx.objectStore('audit_logs').put(auditLog);
        await tx.done;

        return { unlinkedServicesCount };
      } catch (err) {
        throw mapStorageError(err, 'No se pudo eliminar permanentemente el setlist.');
      }
    },
  };

  const setlistVersionRepo: SetlistVersionRepository = {
    async listBySetlist(setlistId, teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const setlist = await db.get('setlists', setlistId);
        if (!setlist) {
          return [];
        }
        if (setlist.team_id !== teamId) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'El historial solicitado no pertenece al equipo activo.',
          );
        }
        const versions = await db.getAllFromIndex('setlist_versions', 'by-setlist', setlistId);
        return versions
          .filter((v) => v.team_id === teamId)
          .sort((a, b) => b.numero_version - a.numero_version);
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar el historial de instantáneas.');
      }
    },

    async getWithItems(versionId, teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const version = await db.get('setlist_versions', versionId);
        if (!version) {
          return undefined;
        }
        if (version.team_id !== teamId) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'La versión solicitada no pertenece al equipo activo.',
          );
        }
        const items = (
          await db.getAllFromIndex('setlist_version_items', 'by-version', versionId)
        ).sort((a, b) => a.posicion - b.posicion);
        return { version, items };
      } catch (err) {
        throw mapStorageError(err, 'Error al leer la instantánea histórica.');
      }
    },

    async getWithLiveArrangements(versionId, teamId) {
      const base = await setlistVersionRepo.getWithItems(versionId, teamId);
      if (!base) {
        return undefined;
      }
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          ['arrangements', 'song_sections', 'section_lines', 'chord_placements'],
          'readonly',
        );
        const arrStore = tx.objectStore('arrangements');
        const sectionStore = tx.objectStore('song_sections');
        const lineStore = tx.objectStore('section_lines');
        const chordStore = tx.objectStore('chord_placements');
        const versionRefTimestamp = base.version.publicada_en ?? base.version.created_at;

        const hydratedItems = await Promise.all(
          base.items.map(async (item) => {
            const arrangement = await arrStore.get(item.arrangement_id);
            const frozenEmpty = item.snapshot_contenido_musical.secciones.length === 0;
            const arrangementNewer =
              arrangement != null && arrangement.updated_at > versionRefTimestamp;

            if (
              !arrangement ||
              arrangement.team_id !== teamId ||
              (!frozenEmpty && !arrangementNewer)
            ) {
              return item;
            }

            const liveSections = await loadArrangementSections(
              arrangement.id,
              (id) => sectionStore.index('by-arrangement').getAll(id),
              (id) => lineStore.index('by-section').getAll(id),
              (id) => chordStore.index('by-line').getAll(id),
            );
            if (liveSections.length === 0) {
              return item;
            }

            return {
              ...item,
              snapshot_contenido_musical: {
                ...item.snapshot_contenido_musical,
                arrangement_tonalidad_base_raiz: arrangement.tonalidad_base_raiz,
                arrangement_tonalidad_base_modo: arrangement.tonalidad_base_modo,
                secciones: liveSections,
              },
            };
          }),
        );
        await tx.done;
        return { version: base.version, items: hydratedItems };
      } catch (err) {
        throw mapStorageError(err, 'Error al hidratar letras actualizadas del setlist.');
      }
    },

    async freezeLocalSnapshot(setlistId, teamId, notasPublicacion) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          [
            'setlists',
            'setlist_draft_items',
            'songs',
            'arrangements',
            'song_sections',
            'section_lines',
            'chord_placements',
            'setlist_versions',
            'setlist_version_items',
          ],
          'readwrite',
        );

        const setlist = await tx.objectStore('setlists').get(setlistId);
        if (!setlist || setlist.team_id !== teamId) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'El setlist no existe o no pertenece al equipo activo.',
          );
        }
        if (setlist.estado === 'archivado') {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'No se puede congelar una instantánea desde un setlist archivado.',
          );
        }

        const draftItems = (
          await tx.objectStore('setlist_draft_items').index('by-setlist').getAll(setlistId)
        ).sort((a, b) => a.posicion - b.posicion);

        if (draftItems.length === 0) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'Agrega al menos una canción antes de generar una instantánea local.',
          );
        }

        const existingVersions = (
          await tx.objectStore('setlist_versions').index('by-setlist').getAll(setlistId)
        ).sort((a, b) => a.numero_version - b.numero_version);

        const previousVersion =
          existingVersions.length > 0 ? existingVersions[existingVersions.length - 1] : null;
        if (
          previousVersion &&
          (previousVersion.setlist_id !== setlist.id || previousVersion.team_id !== teamId)
        ) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'La versión anterior no pertenece al mismo setlist y equipo.',
          );
        }

        const versionId = generateId();
        const numeroVersion = previousVersion ? previousVersion.numero_version + 1 : 1;
        const now = new Date().toISOString();

        const songsStore = tx.objectStore('songs');
        const arrStore = tx.objectStore('arrangements');
        const sectionStore = tx.objectStore('song_sections');
        const lineStore = tx.objectStore('section_lines');
        const chordStore = tx.objectStore('chord_placements');

        const versionItems: SetlistVersionItem[] = [];

        for (let idx = 0; idx < draftItems.length; idx += 1) {
          const item = draftItems[idx];
          const song = await songsStore.get(item.song_id);
          if (!song || song.team_id !== teamId) {
            throw new PersistenceError(
              'INTEGRITY_ERROR',
              'Una canción del borrador no existe o pertenece a otro equipo.',
            );
          }

          const arrangement = await arrStore.get(item.arrangement_id);
          if (!arrangement || arrangement.song_id !== song.id || arrangement.team_id !== teamId) {
            throw new PersistenceError(
              'INTEGRITY_ERROR',
              'El arreglo de un elemento no corresponde a su canción o equipo.',
            );
          }

          const frozenSections = await loadArrangementSections(
            arrangement.id,
            (id) => sectionStore.index('by-arrangement').getAll(id),
            (id) => lineStore.index('by-section').getAll(id),
            (id) => chordStore.index('by-line').getAll(id),
          );

          const musicalSnapshot: SongInterpretationSnapshot = {
            song_id: song.id,
            song_titulo: song.titulo,
            song_artista: song.artista,
            song_autores: song.autores,
            song_tonalidad_original_raiz: song.tonalidad_original_raiz,
            song_tonalidad_original_modo: song.tonalidad_original_modo,
            song_bpm_original: song.bpm_original,
            song_compas_original: song.compas_original,
            song_revision_al_congelar: song.revision,
            arrangement_id: arrangement.id,
            arrangement_nombre: arrangement.nombre_arreglo,
            arrangement_tonalidad_base_raiz: arrangement.tonalidad_base_raiz,
            arrangement_tonalidad_base_modo: arrangement.tonalidad_base_modo,
            arrangement_preferencia_alteraciones: arrangement.preferencia_alteraciones,
            arrangement_bpm_referencia: arrangement.bpm_referencia,
            arrangement_compas: arrangement.compas,
            arrangement_notas_musicales: arrangement.notas_musicales,
            arrangement_revision_al_congelar: arrangement.revision,
            secciones: frozenSections,
          };

          versionItems.push({
            id: generateId(),
            setlist_version_id: versionId,
            song_id: song.id,
            arrangement_id: arrangement.id,
            posicion: idx,
            tonalidad_raiz: item.tonalidad_raiz,
            tonalidad_modo: item.tonalidad_modo,
            bpm: item.bpm,
            notas_interpretacion: item.notas,
            snapshot_contenido_musical: musicalSnapshot,
          });
        }

        const version: SetlistVersion = {
          id: versionId,
          setlist_id: setlist.id,
          team_id: teamId,
          numero_version: numeroVersion,
          version_anterior_id: previousVersion ? previousVersion.id : null,
          estado_publicacion: 'instantanea_local',
          publicada_por: null,
          publicada_en: null,
          notas_publicacion: notasPublicacion?.trim() || undefined,
          snapshot_completo: {
            setlist_id: setlist.id,
            team_id: teamId,
            nombre: setlist.nombre,
            descripcion: setlist.descripcion,
            numero_version: numeroVersion,
            revision_borrador_origen: setlist.revision_borrador,
            congelada_en: now,
            items_count: versionItems.length,
          },
          created_at: now,
        };

        const versionsStore = tx.objectStore('setlist_versions');
        const duplicateCheck = await versionsStore.get(version.id);
        if (duplicateCheck) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'Una versión congelada es inmutable y no puede sobrescribirse.',
          );
        }

        await versionsStore.put(version);
        const versionItemsStore = tx.objectStore('setlist_version_items');
        for (const vItem of versionItems) {
          await versionItemsStore.put(vItem);
        }

        await tx.done;
        return { version, items: versionItems };
      } catch (err) {
        throw mapStorageError(err, 'No se pudo generar la instantánea local del setlist.');
      }
    },
  };

  return { setlistRepo, setlistVersionRepo };
}

async function loadArrangementSections(
  arrangementId: string,
  getSections: (id: string) => Promise<SongSection[]>,
  getLines: (id: string) => Promise<SectionLine[]>,
  getChords: (id: string) => Promise<ChordPlacement[]>,
): Promise<SongSectionWithLines[]> {
  const sections = (await getSections(arrangementId)).sort((a, b) => a.orden - b.orden);
  const loaded: SongSectionWithLines[] = [];
  for (const section of sections) {
    const lines = (await getLines(section.id)).sort((a, b) => a.orden - b.orden);
    const loadedLines: SectionLineWithChords[] = [];
    for (const line of lines) {
      const chords = (await getChords(line.id)).sort(
        (a, b) =>
          a.posicion_caracter - b.posicion_caracter || a.orden_en_linea - b.orden_en_linea,
      );
      loadedLines.push({
        ...line,
        acordes: chords.map((c) => ({ ...c })),
      });
    }
    loaded.push({ ...section, lineas: loadedLines });
  }
  return loaded;
}
