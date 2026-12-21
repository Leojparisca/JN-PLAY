import {
  Arrangement,
  ArrangementWithStructure,
  AuditLog,
  ChordPlacement,
  PendingSyncOperation,
  SectionLine,
  SectionLineWithChords,
  SectionType,
  Song,
  SongSectionWithLines,
  SongWithDetails,
  Tag,
} from '../domain/models';
import {
  ArrangementInput,
  SongInput,
  validateArrangementInput,
  validateSectionInput,
  validateSongInput,
} from '../domain/songValidation';
import { PersistenceError, generateId } from '../infrastructure/idb/db';
import {
  ArrangementRepository,
  SongRepository,
  SyncQueueRepository,
} from '../infrastructure/idb/repositories';
import { DomainValidationError } from './workspaceService';

export interface SongListItem {
  song: Song;
  tags: Tag[];
}

export interface LineDraftInput {
  id?: string;
  tipo_linea: SectionLine['tipo_linea'];
  texto_letra?: string;
  compases_texto?: string;
  acordes: Omit<ChordPlacement, 'id' | 'line_id' | 'created_at'>[];
}

export interface SectionDraftInput {
  id?: string;
  tipo_seccion: SectionType;
  etiqueta_seccion: string;
  indicaciones_seccion?: string;
  lineas: LineDraftInput[];
}

export function createSongService(
  songRepo: SongRepository,
  arrangementRepo: ArrangementRepository,
  syncQueueRepo: SyncQueueRepository,
) {
  async function resolveTagIds(teamId: string, tagNames?: string[]): Promise<string[] | undefined> {
    if (tagNames === undefined) {
      return undefined;
    }
    const cleanNames = Array.from(
      new Set(tagNames.map((n) => n.trim()).filter((n) => n.length > 0)),
    );
    const ids: string[] = [];
    for (const name of cleanNames) {
      const tag = await songRepo.ensureTag(teamId, name, 'etiqueta');
      ids.push(tag.id);
    }
    return ids;
  }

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

  return {
    async listSongs(
      teamId: string,
      filters?: { query?: string; tagId?: string; includeArchived?: boolean },
    ): Promise<SongListItem[]> {
      const [songs, tagsMap] = await Promise.all([
        songRepo.listByTeam(teamId, { includeArchived: filters?.includeArchived }),
        songRepo.listSongTagsMap(teamId),
      ]);

      const query = filters?.query?.trim().toLowerCase() ?? '';
      const tagId = filters?.tagId ?? '';

      return songs
        .map((song) => ({ song, tags: tagsMap[song.id] ?? [] }))
        .filter(({ song, tags }) => {
          if (tagId && !tags.some((t) => t.id === tagId)) {
            return false;
          }
          if (!query) {
            return true;
          }
          const haystack = [
            song.titulo,
            song.artista ?? '',
            song.autores ?? '',
            ...tags.map((t) => t.nombre),
          ]
            .join(' ')
            .toLowerCase();
          return haystack.includes(query);
        });
    },

    listTeamTags(teamId: string): Promise<Tag[]> {
      return songRepo.listTagsByTeam(teamId);
    },

    listPendingOperations(teamId: string): Promise<PendingSyncOperation[]> {
      return syncQueueRepo.listPendingByTeam(teamId);
    },

    getSongDetails(songId: string, teamId: string): Promise<SongWithDetails | undefined> {
      return songRepo.getWithDetails(songId, teamId);
    },

    async createSong(input: SongInput, tagNames?: string[]): Promise<Song> {
      const validation = validateSongInput(input);
      if (!validation.valid) {
        throw new DomainValidationError(validation.errors);
      }

      const now = new Date().toISOString();
      const song: Song = {
        id: generateId(),
        team_id: input.team_id,
        titulo: input.titulo.trim(),
        artista: input.artista?.trim() || undefined,
        autores: input.autores?.trim() || undefined,
        tonalidad_original_raiz: input.tonalidad_original_raiz,
        tonalidad_original_modo: input.tonalidad_original_modo,
        bpm_original: input.bpm_original,
        compas_original: input.compas_original?.trim() || undefined,
        notas_generales: input.notas_generales?.trim() || undefined,
        activa: true,
        revision: 1,
        created_by: null,
        created_at: now,
        updated_at: now,
      };

      const tagIds = await resolveTagIds(input.team_id, tagNames);
      const pendingOp = buildPendingOp(song.team_id, 'song', song.id, 'create', 0, {
        ...song,
        tag_ids: tagIds ?? [],
      });
      return songRepo.saveSong(song, pendingOp, tagIds);
    },

    async updateSong(
      songId: string,
      teamId: string,
      input: Omit<SongInput, 'team_id'>,
      tagNames?: string[],
    ): Promise<Song> {
      const existing = await songRepo.getById(songId, teamId);
      if (!existing) {
        throw new PersistenceError('NOT_FOUND', 'La canción no existe en el equipo activo.');
      }

      const validation = validateSongInput({ ...input, team_id: teamId });
      if (!validation.valid) {
        throw new DomainValidationError(validation.errors);
      }

      const updated: Song = {
        ...existing,
        titulo: input.titulo.trim(),
        artista: input.artista?.trim() || undefined,
        autores: input.autores?.trim() || undefined,
        tonalidad_original_raiz: input.tonalidad_original_raiz,
        tonalidad_original_modo: input.tonalidad_original_modo,
        bpm_original: input.bpm_original,
        compas_original: input.compas_original?.trim() || undefined,
        notas_generales: input.notas_generales?.trim() || undefined,
        revision: existing.revision + 1,
        updated_at: new Date().toISOString(),
      };

      const tagIds = await resolveTagIds(teamId, tagNames);
      const pendingOp = buildPendingOp(
        teamId,
        'song',
        updated.id,
        'update',
        existing.revision,
        { ...updated, tag_ids: tagIds },
      );
      return songRepo.saveSong(updated, pendingOp, tagIds);
    },

    async setSongArchived(songId: string, teamId: string, archived: boolean): Promise<Song> {
      const existing = await songRepo.getById(songId, teamId);
      if (!existing) {
        throw new PersistenceError('NOT_FOUND', 'La canción no existe en el equipo activo.');
      }

      const updated: Song = {
        ...existing,
        activa: !archived,
        revision: existing.revision + 1,
        updated_at: new Date().toISOString(),
      };

      const pendingOp = buildPendingOp(
        teamId,
        'song',
        updated.id,
        archived ? 'soft_delete' : 'update',
        existing.revision,
        { activa: updated.activa, revision: updated.revision },
      );
      return songRepo.saveSong(updated, pendingOp);
    },

    countSongDraftReferences(songId: string, teamId: string): Promise<number> {
      return songRepo.countDraftReferences(songId, teamId);
    },

    async deleteSong(
      songId: string,
      teamId: string,
    ): Promise<{ removedFromDraftSetlists: number }> {
      const existing = await songRepo.getById(songId, teamId);
      if (!existing) {
        throw new PersistenceError('NOT_FOUND', 'La canción no existe en el equipo activo.');
      }

      const now = new Date().toISOString();
      const pendingOp = buildPendingOp(
        teamId,
        'song',
        songId,
        'permanent_delete',
        existing.revision,
        { id: songId, titulo: existing.titulo, revision: existing.revision },
      );
      const auditLog: AuditLog = {
        id: generateId(),
        team_id: teamId,
        actor_user_id: null,
        actor_membership_id: null,
        accion: 'song_eliminada_permanente',
        entidad_tipo: 'song',
        entidad_id: songId,
        contexto: { titulo: existing.titulo },
        origen_evento: 'local',
        created_at: now,
      };
      return songRepo.deleteSongPermanently(songId, teamId, pendingOp, auditLog);
    },

    async saveArrangement(
      input: ArrangementInput,
      sectionsInput: SectionDraftInput[],
      arrangementId?: string,
    ): Promise<ArrangementWithStructure> {
      const validation = validateArrangementInput(input);
      if (!validation.valid) {
        throw new DomainValidationError(validation.errors);
      }

      const sectionErrors: string[] = [];
      for (const sec of sectionsInput) {
        const secVal = validateSectionInput(sec.tipo_seccion, sec.etiqueta_seccion);
        if (!secVal.valid) {
          sectionErrors.push(...secVal.errors);
        }
      }
      if (sectionErrors.length > 0) {
        throw new DomainValidationError(sectionErrors);
      }

      const existing = arrangementId
        ? await arrangementRepo.getWithStructure(arrangementId, input.team_id)
        : undefined;

      if (arrangementId && !existing) {
        throw new PersistenceError('NOT_FOUND', 'El arreglo a editar no existe en el equipo.');
      }

      const now = new Date().toISOString();
      const arrangement: Arrangement = {
        id: existing ? existing.id : generateId(),
        song_id: input.song_id,
        team_id: input.team_id,
        nombre_arreglo: input.nombre_arreglo.trim(),
        descripcion: input.descripcion?.trim() || undefined,
        tonalidad_base_raiz: input.tonalidad_base_raiz,
        tonalidad_base_modo: input.tonalidad_base_modo,
        preferencia_alteraciones: input.preferencia_alteraciones,
        bpm_referencia: input.bpm_referencia,
        compas: input.compas?.trim() || undefined,
        notas_musicales: input.notas_musicales?.trim() || undefined,
        es_predeterminado: input.es_predeterminado ?? existing?.es_predeterminado ?? false,
        revision: existing ? existing.revision + 1 : 1,
        created_by: existing ? existing.created_by : null,
        created_at: existing ? existing.created_at : now,
        updated_at: now,
      };

      const sections: SongSectionWithLines[] = sectionsInput.map((sec, sIdx) => {
        const sectionId = sec.id || generateId();
        const lineas: SectionLineWithChords[] = sec.lineas.map((line, lIdx) => {
          const lineId = line.id || generateId();
          const acordes: ChordPlacement[] = line.acordes.map((chord, cIdx) => ({
            id: generateId(),
            line_id: lineId,
            posicion_caracter: Math.max(0, chord.posicion_caracter),
            orden_en_linea: cIdx,
            beat_posicion: chord.beat_posicion,
            raiz: chord.raiz,
            calidad: chord.calidad,
            extensiones: chord.extensiones,
            alteraciones: chord.alteraciones,
            bajo_raiz: chord.bajo_raiz,
            simbolo_display_override: chord.simbolo_display_override,
            notas_acorde: chord.notas_acorde,
            created_at: now,
          }));

          return {
            id: lineId,
            section_id: sectionId,
            orden: lIdx,
            tipo_linea: line.tipo_linea,
            texto_letra: line.texto_letra,
            compases_texto: line.compases_texto,
            created_at: now,
            acordes,
          };
        });

        return {
          id: sectionId,
          arrangement_id: arrangement.id,
          tipo_seccion: sec.tipo_seccion,
          etiqueta_seccion: sec.etiqueta_seccion.trim(),
          orden: sIdx,
          indicaciones_seccion: sec.indicaciones_seccion?.trim() || undefined,
          created_at: now,
          updated_at: now,
          lineas,
        };
      });

      const pendingOp = buildPendingOp(
        arrangement.team_id,
        'arrangement',
        arrangement.id,
        existing ? 'update' : 'create',
        existing ? existing.revision : 0,
        {
          arrangement,
          sections,
          sections_count: sections.length,
        },
      );

      return arrangementRepo.saveWithStructure(arrangement, sections, pendingOp);
    },
  };
}
