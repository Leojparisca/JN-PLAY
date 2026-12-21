import {
  Arrangement,
  ArrangementWithStructure,
  AuditLog,
  ChordPlacement,
  PendingSyncOperation,
  SectionLine,
  SectionLineWithChords,
  Song,
  SongSection,
  SongSectionWithLines,
  SongTag,
  SongWithDetails,
  Tag,
  Team,
} from '../../domain/models';
import {
  DEFAULT_DB_NAME,
  PersistenceError,
  generateId,
  getJnPlayDb,
  mapStorageError,
} from './db';

const ACTIVE_TEAM_STATE_KEY = 'active_team_id';

export interface StorageEstimateInfo {
  supported: boolean;
  usageBytes?: number;
  quotaBytes?: number;
  persisted?: boolean;
}

export async function getBrowserStorageInfo(): Promise<StorageEstimateInfo> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return { supported: false };
  }
  try {
    const estimate = navigator.storage.estimate ? await navigator.storage.estimate() : undefined;
    const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : undefined;
    return {
      supported: true,
      usageBytes: estimate?.usage,
      quotaBytes: estimate?.quota,
      persisted,
    };
  } catch {
    return { supported: false };
  }
}

export interface TeamRepository {
  listTeams(): Promise<Team[]>;
  getTeamById(teamId: string): Promise<Team | undefined>;
  saveTeam(team: Team): Promise<Team>;
  getActiveTeamId(): Promise<string | undefined>;
  setActiveTeamId(teamId: string): Promise<void>;
}

export interface SongRepository {
  listByTeam(teamId: string, options?: { includeArchived?: boolean }): Promise<Song[]>;
  getById(songId: string, teamId: string): Promise<Song | undefined>;
  getWithDetails(songId: string, teamId: string): Promise<SongWithDetails | undefined>;
  saveSong(song: Song, pendingOp: PendingSyncOperation, tagIds?: string[]): Promise<Song>;
  countDraftReferences(songId: string, teamId: string): Promise<number>;
  deleteSongPermanently(
    songId: string,
    teamId: string,
    pendingOp: PendingSyncOperation,
    auditLog: AuditLog,
  ): Promise<{ removedFromDraftSetlists: number }>;
  listTagsByTeam(teamId: string): Promise<Tag[]>;
  listSongTagsMap(teamId: string): Promise<Record<string, Tag[]>>;
  ensureTag(teamId: string, nombre: string, tipo: Tag['tipo']): Promise<Tag>;
}

export interface ArrangementRepository {
  listBySong(songId: string, teamId: string): Promise<Arrangement[]>;
  getWithStructure(
    arrangementId: string,
    teamId: string,
  ): Promise<ArrangementWithStructure | undefined>;
  saveWithStructure(
    arrangement: Arrangement,
    sections: SongSectionWithLines[],
    pendingOp: PendingSyncOperation,
  ): Promise<ArrangementWithStructure>;
}

export interface SyncQueueRepository {
  listPendingByTeam(teamId: string): Promise<PendingSyncOperation[]>;
  countPendingByTeam(teamId: string): Promise<number>;
}

export function createIndexedDbRepositories(dbName = DEFAULT_DB_NAME): {
  teamRepo: TeamRepository;
  songRepo: SongRepository;
  arrangementRepo: ArrangementRepository;
  syncQueueRepo: SyncQueueRepository;
} {
  const teamRepo: TeamRepository = {
    async listTeams() {
      try {
        const db = await getJnPlayDb(dbName);
        const teams = await db.getAll('teams');
        return teams.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar los equipos locales.');
      }
    },

    async getTeamById(teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        return await db.get('teams', teamId);
      } catch (err) {
        throw mapStorageError(err, 'Error al leer el equipo local.');
      }
    },

    async saveTeam(team) {
      try {
        const db = await getJnPlayDb(dbName);
        await db.put('teams', team);
        return team;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo guardar el equipo local.');
      }
    },

    async getActiveTeamId() {
      try {
        const db = await getJnPlayDb(dbName);
        const entry = await db.get('app_state', ACTIVE_TEAM_STATE_KEY);
        return entry?.value;
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar el contexto de equipo activo.');
      }
    },

    async setActiveTeamId(teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(['teams', 'app_state'], 'readwrite');
        const team = await tx.objectStore('teams').get(teamId);
        if (!team) {
          throw new PersistenceError('NOT_FOUND', 'El equipo seleccionado no existe localmente.');
        }
        await tx.objectStore('app_state').put({
          key: ACTIVE_TEAM_STATE_KEY,
          value: teamId,
          updated_at: new Date().toISOString(),
        });
        await tx.done;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo actualizar el equipo activo.');
      }
    },
  };

  async function readArrangementStructure(
    arrangement: Arrangement,
  ): Promise<ArrangementWithStructure> {
    const db = await getJnPlayDb(dbName);
    const sections = (await db.getAllFromIndex('song_sections', 'by-arrangement', arrangement.id)).sort(
      (a, b) => a.orden - b.orden,
    );

    const sectionsWithLines: SongSectionWithLines[] = [];
    for (const section of sections) {
      const lines = (await db.getAllFromIndex('section_lines', 'by-section', section.id)).sort(
        (a, b) => a.orden - b.orden,
      );

      const linesWithChords: SectionLineWithChords[] = [];
      for (const line of lines) {
        const chords = (await db.getAllFromIndex('chord_placements', 'by-line', line.id)).sort(
          (a, b) => a.posicion_caracter - b.posicion_caracter || a.orden_en_linea - b.orden_en_linea,
        );
        linesWithChords.push({ ...line, acordes: chords });
      }
      sectionsWithLines.push({ ...section, lineas: linesWithChords });
    }

    return {
      ...arrangement,
      secciones: sectionsWithLines,
    };
  }

  const songRepo: SongRepository = {
    async listByTeam(teamId, options) {
      try {
        const db = await getJnPlayDb(dbName);
        const all = await db.getAllFromIndex('songs', 'by-team', teamId);
        const includeArchived = options?.includeArchived ?? false;
        return all
          .filter((song) => includeArchived || song.activa)
          .sort((a, b) => a.titulo.localeCompare(b.titulo, 'es'));
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar la biblioteca de canciones.');
      }
    },

    async getById(songId, teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const song = await db.get('songs', songId);
        if (!song) {
          return undefined;
        }
        if (song.team_id !== teamId) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'La canción solicitada no pertenece al equipo activo.',
          );
        }
        return song;
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar la canción.');
      }
    },

    async getWithDetails(songId, teamId) {
      try {
        const song = await songRepo.getById(songId, teamId);
        if (!song) {
          return undefined;
        }
        const db = await getJnPlayDb(dbName);
        const songTagLinks = await db.getAllFromIndex('song_tags', 'by-song', songId);
        const tags: Tag[] = [];
        for (const link of songTagLinks) {
          const tag = await db.get('tags', link.tag_id);
          if (tag && tag.team_id === teamId) {
            tags.push(tag);
          }
        }
        const arrangements = (await db.getAllFromIndex('arrangements', 'by-song', songId))
          .filter((arr) => arr.team_id === teamId)
          .sort((a, b) => Number(b.es_predeterminado) - Number(a.es_predeterminado));

        const arreglos: ArrangementWithStructure[] = [];
        for (const arrangement of arrangements) {
          arreglos.push(await readArrangementStructure(arrangement));
        }

        return { song, tags, arreglos };
      } catch (err) {
        throw mapStorageError(err, 'Error al cargar el detalle de la canción.');
      }
    },

    async saveSong(song, pendingOp, tagIds) {
      try {
        const db = await getJnPlayDb(dbName);
        const storeNames: (
          | 'teams'
          | 'songs'
          | 'tags'
          | 'song_tags'
          | 'pending_sync_operations'
        )[] =
          tagIds !== undefined
            ? ['teams', 'songs', 'tags', 'song_tags', 'pending_sync_operations']
            : ['teams', 'songs', 'pending_sync_operations'];

        const tx = db.transaction(storeNames, 'readwrite');
        const team = await tx.objectStore('teams').get(song.team_id);
        if (!team) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'No se puede guardar una canción sin un equipo existente.',
          );
        }

        const existing = await tx.objectStore('songs').get(song.id);
        if (existing && existing.team_id !== song.team_id) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'No se puede transferir una canción entre equipos distintos.',
          );
        }

        await tx.objectStore('songs').put(song);

        if (tagIds !== undefined) {
          const songTagsStore = tx.objectStore('song_tags');
          const tagsStore = tx.objectStore('tags');
          const existingLinks = await songTagsStore.index('by-song').getAll(song.id);
          for (const link of existingLinks) {
            await songTagsStore.delete(link.id);
          }
          const uniqueTagIds = Array.from(new Set(tagIds));
          for (const tagId of uniqueTagIds) {
            const tag = await tagsStore.get(tagId);
            if (!tag || tag.team_id !== song.team_id) {
              throw new PersistenceError(
                'INTEGRITY_ERROR',
                'Las etiquetas asignadas deben pertenecer al mismo equipo.',
              );
            }
            const link: SongTag = {
              id: generateId(),
              song_id: song.id,
              tag_id: tagId,
              created_at: song.updated_at,
            };
            await songTagsStore.put(link);
          }
        }

        await tx.objectStore('pending_sync_operations').put(pendingOp);
        await tx.done;
        return song;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo guardar la canción en IndexedDB.');
      }
    },

    async countDraftReferences(songId, teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const items = await db.getAllFromIndex('setlist_draft_items', 'by-song', songId);
        if (items.length === 0) return 0;
        const setlistIds = new Set<string>();
        for (const item of items) {
          const sl = await db.get('setlists', item.setlist_id);
          if (sl && sl.team_id === teamId) {
            setlistIds.add(sl.id);
          }
        }
        return setlistIds.size;
      } catch (err) {
        throw mapStorageError(err, 'Error al verificar referencias de la canción en setlists.');
      }
    },

    async deleteSongPermanently(songId, teamId, pendingOp, auditLog) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          [
            'songs',
            'arrangements',
            'song_sections',
            'section_lines',
            'chord_placements',
            'song_tags',
            'song_resources',
            'local_resource_blobs',
            'setlist_draft_items',
            'setlists',
            'pending_sync_operations',
            'audit_logs',
          ],
          'readwrite',
        );

        const song = await tx.objectStore('songs').get(songId);
        if (!song || song.team_id !== teamId) {
          throw new PersistenceError('NOT_FOUND', 'La canción no existe en el equipo activo.');
        }

        // 1. Limpiar arreglos, secciones, líneas y acordes (sin tocar setlist_version_items)
        const arrStore = tx.objectStore('arrangements');
        const secStore = tx.objectStore('song_sections');
        const lineStore = tx.objectStore('section_lines');
        const chordStore = tx.objectStore('chord_placements');
        const arrangements = await arrStore.index('by-song').getAll(songId);
        const deletedArrIds = new Set(arrangements.map((a) => a.id));

        for (const arr of arrangements) {
          const sections = await secStore.index('by-arrangement').getAll(arr.id);
          for (const sec of sections) {
            const lines = await lineStore.index('by-section').getAll(sec.id);
            for (const line of lines) {
              const chords = await chordStore.index('by-line').getAll(line.id);
              for (const chord of chords) {
                await chordStore.delete(chord.id);
              }
              await lineStore.delete(line.id);
            }
            await secStore.delete(sec.id);
          }
          await arrStore.delete(arr.id);
        }

        // 2. Limpiar etiquetas y recursos locales
        const songTagsStore = tx.objectStore('song_tags');
        for (const link of await songTagsStore.index('by-song').getAll(songId)) {
          await songTagsStore.delete(link.id);
        }

        const resStore = tx.objectStore('song_resources');
        const blobStore = tx.objectStore('local_resource_blobs');
        for (const res of await resStore.index('by-song').getAll(songId)) {
          await blobStore.delete(res.id);
          await resStore.delete(res.id);
        }

        // 3. Retirar de borradores activos de setlist y reordenar posiciones restantes
        const draftStore = tx.objectStore('setlist_draft_items');
        const setlistStore = tx.objectStore('setlists');
        const draftRefs = await draftStore.index('by-song').getAll(songId);
        const affectedSetlistIds = new Set<string>();
        for (const ref of draftRefs) {
          const sl = await setlistStore.get(ref.setlist_id);
          if (sl && sl.team_id === teamId) {
            affectedSetlistIds.add(sl.id);
            await draftStore.delete(ref.id);
          }
        }
        const now = new Date().toISOString();
        for (const slId of affectedSetlistIds) {
          const sl = await setlistStore.get(slId);
          if (!sl) continue;
          const remaining = (await draftStore.index('by-setlist').getAll(slId)).sort(
            (a, b) => a.posicion - b.posicion,
          );
          for (let i = 0; i < remaining.length; i += 1) {
            if (remaining[i].posicion !== i) {
              await draftStore.put({ ...remaining[i], posicion: i, updated_at: now });
            }
          }
          await setlistStore.put({
            ...sl,
            revision_borrador: sl.revision_borrador + 1,
            updated_at: now,
          });
        }

        // 4. Eliminar operaciones pendientes obsoletas de arreglos hijos sin sincronizar
        const syncStore = tx.objectStore('pending_sync_operations');
        for (const op of await syncStore.index('by-team').getAll(teamId)) {
          if (
            op.estado !== 'sincronizada' &&
            op.entidad_tipo === 'arrangement' &&
            deletedArrIds.has(op.entidad_id)
          ) {
            await syncStore.delete(op.id);
          }
        }

        await tx.objectStore('songs').delete(songId);
        await syncStore.put(pendingOp);
        await tx.objectStore('audit_logs').put(auditLog);
        await tx.done;

        return { removedFromDraftSetlists: affectedSetlistIds.size };
      } catch (err) {
        throw mapStorageError(err, 'No se pudo eliminar permanentemente la canción.');
      }
    },

    async listTagsByTeam(teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const tags = await db.getAllFromIndex('tags', 'by-team', teamId);
        return tags.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar las etiquetas del equipo.');
      }
    },

    async listSongTagsMap(teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const [songs, teamTags] = await Promise.all([
          db.getAllFromIndex('songs', 'by-team', teamId),
          db.getAllFromIndex('tags', 'by-team', teamId),
        ]);
        const tagById = new Map(teamTags.map((t) => [t.id, t]));
        const result: Record<string, Tag[]> = {};
        for (const song of songs) {
          const links = await db.getAllFromIndex('song_tags', 'by-song', song.id);
          result[song.id] = links
            .map((l) => tagById.get(l.tag_id))
            .filter((t): t is Tag => t !== undefined);
        }
        return result;
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar las etiquetas por canción.');
      }
    },

    async ensureTag(teamId, nombre, tipo) {
      try {
        const trimmed = nombre.trim();
        if (!trimmed) {
          throw new PersistenceError('INTEGRITY_ERROR', 'El nombre de la etiqueta es obligatorio.');
        }
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(['teams', 'tags'], 'readwrite');
        const team = await tx.objectStore('teams').get(teamId);
        if (!team) {
          throw new PersistenceError('NOT_FOUND', 'Equipo no encontrado al crear etiqueta.');
        }
        const existing = await tx.objectStore('tags').index('by-team').getAll(teamId);
        const matched = existing.find(
          (t) => t.tipo === tipo && t.nombre.toLowerCase() === trimmed.toLowerCase(),
        );
        if (matched) {
          await tx.done;
          return matched;
        }
        const created: Tag = {
          id: generateId(),
          team_id: teamId,
          nombre: trimmed,
          tipo,
          created_at: new Date().toISOString(),
        };
        await tx.objectStore('tags').put(created);
        await tx.done;
        return created;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo registrar la etiqueta.');
      }
    },
  };

  const arrangementRepo: ArrangementRepository = {
    async listBySong(songId, teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const list = await db.getAllFromIndex('arrangements', 'by-song', songId);
        return list
          .filter((a) => a.team_id === teamId)
          .sort((a, b) => Number(b.es_predeterminado) - Number(a.es_predeterminado));
      } catch (err) {
        throw mapStorageError(err, 'Error al listar arreglos de la canción.');
      }
    },

    async getWithStructure(arrangementId, teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const arrangement = await db.get('arrangements', arrangementId);
        if (!arrangement) {
          return undefined;
        }
        if (arrangement.team_id !== teamId) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'El arreglo solicitado no pertenece al equipo activo.',
          );
        }
        return await readArrangementStructure(arrangement);
      } catch (err) {
        throw mapStorageError(err, 'Error al cargar la estructura del arreglo.');
      }
    },

    async saveWithStructure(arrangement, sections, pendingOp) {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          [
            'songs',
            'arrangements',
            'song_sections',
            'section_lines',
            'chord_placements',
            'pending_sync_operations',
          ],
          'readwrite',
        );

        const song = await tx.objectStore('songs').get(arrangement.song_id);
        if (!song || song.team_id !== arrangement.team_id) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'El arreglo debe vincularse a una canción válida del mismo equipo.',
          );
        }

        const arrStore = tx.objectStore('arrangements');
        const sectionStore = tx.objectStore('song_sections');
        const lineStore = tx.objectStore('section_lines');
        const chordStore = tx.objectStore('chord_placements');

        // Si este arreglo se marca como predeterminado, desmarca los demás de la misma canción
        if (arrangement.es_predeterminado) {
          const siblings = await arrStore.index('by-song').getAll(arrangement.song_id);
          for (const sibling of siblings) {
            if (sibling.id !== arrangement.id && sibling.es_predeterminado) {
              await arrStore.put({ ...sibling, es_predeterminado: false });
            }
          }
        }

        await arrStore.put(arrangement);

        // Reemplaza limpiamente las secciones, líneas y acordes del arreglo dentro de la transacción
        const oldSections = await sectionStore.index('by-arrangement').getAll(arrangement.id);
        for (const oldSection of oldSections) {
          const oldLines = await lineStore.index('by-section').getAll(oldSection.id);
          for (const oldLine of oldLines) {
            const oldChords = await chordStore.index('by-line').getAll(oldLine.id);
            for (const oldChord of oldChords) {
              await chordStore.delete(oldChord.id);
            }
            await lineStore.delete(oldLine.id);
          }
          await sectionStore.delete(oldSection.id);
        }

        const savedSections: SongSectionWithLines[] = [];
        for (let sIdx = 0; sIdx < sections.length; sIdx += 1) {
          const sectionInput = sections[sIdx];
          const sectionRecord: SongSection = {
            id: sectionInput.id,
            arrangement_id: arrangement.id,
            tipo_seccion: sectionInput.tipo_seccion,
            etiqueta_seccion: sectionInput.etiqueta_seccion,
            orden: sIdx,
            indicaciones_seccion: sectionInput.indicaciones_seccion,
            created_at: sectionInput.created_at,
            updated_at: arrangement.updated_at,
          };
          await sectionStore.put(sectionRecord);

          const savedLines: SectionLineWithChords[] = [];
          for (let lIdx = 0; lIdx < sectionInput.lineas.length; lIdx += 1) {
            const lineInput = sectionInput.lineas[lIdx];
            const lineRecord: SectionLine = {
              id: lineInput.id,
              section_id: sectionRecord.id,
              orden: lIdx,
              tipo_linea: lineInput.tipo_linea,
              texto_letra: lineInput.texto_letra,
              compases_texto: lineInput.compases_texto,
              created_at: lineInput.created_at,
            };
            await lineStore.put(lineRecord);

            const savedChords: ChordPlacement[] = [];
            for (let cIdx = 0; cIdx < lineInput.acordes.length; cIdx += 1) {
              const chordInput = lineInput.acordes[cIdx];
              const chordRecord: ChordPlacement = {
                ...chordInput,
                line_id: lineRecord.id,
                orden_en_linea: cIdx,
              };
              await chordStore.put(chordRecord);
              savedChords.push(chordRecord);
            }
            savedLines.push({ ...lineRecord, acordes: savedChords });
          }
          savedSections.push({ ...sectionRecord, lineas: savedLines });
        }

        await tx.objectStore('pending_sync_operations').put(pendingOp);
        await tx.done;

        return { ...arrangement, secciones: savedSections };
      } catch (err) {
        throw mapStorageError(err, 'No se pudo guardar el arreglo en IndexedDB.');
      }
    },
  };

  const syncQueueRepo: SyncQueueRepository = {
    async listPendingByTeam(teamId) {
      try {
        const db = await getJnPlayDb(dbName);
        const all = await db.getAllFromIndex('pending_sync_operations', 'by-team', teamId);
        return all
          .filter((op) => op.estado === 'pendiente' || op.estado === 'conflicto')
          .sort((a, b) => a.created_at_local.localeCompare(b.created_at_local));
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar la cola local de sincronización.');
      }
    },

    async countPendingByTeam(teamId) {
      const ops = await syncQueueRepo.listPendingByTeam(teamId);
      return ops.length;
    },
  };

  return { teamRepo, songRepo, arrangementRepo, syncQueueRepo };
}
