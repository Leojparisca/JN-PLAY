import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import { createSetlistService } from '../src/application/setlistService';
import { createSongService } from '../src/application/songService';
import { DomainValidationError, createWorkspaceService } from '../src/application/workspaceService';
import { parseBracketLine } from '../src/domain/lineNotation';
import { ChangeProposal, Setlist } from '../src/domain/models';
import { evaluateProposalReviewReadiness } from '../src/domain/setlistValidation';
import {
  CURRENT_DB_VERSION,
  PersistenceError,
  closeAllDbConnections,
  getJnPlayDb,
} from '../src/infrastructure/idb/db';
import { createIndexedDbRepositories } from '../src/infrastructure/idb/repositories';
import { createSetlistRepositories } from '../src/infrastructure/idb/setlistRepository';

function makeTestDbName(label: string): string {
  return `jn-play-setlist-${label}-${Math.random().toString(36).slice(2, 10)}`;
}

describe('Setlists, Migración v1→v2, Snapshots Inmutables e Integridad', () => {
  it('migra una base IndexedDB v1 con datos existentes a v2 sin pérdida de registros', async () => {
    const dbName = makeTestDbName('migration-v1-v2');

    // Simula una base existente de Fase 3.1 en versión 1 con registros reales
    const v1Db = await openDB(dbName, 1, {
      upgrade(db) {
        db.createObjectStore('teams', { keyPath: 'id' }).createIndex('by-nombre', 'nombre');
        db.createObjectStore('app_state', { keyPath: 'key' });
        const songs = db.createObjectStore('songs', { keyPath: 'id' });
        songs.createIndex('by-team', 'team_id');
        songs.createIndex('by-titulo', 'titulo');
        const arrs = db.createObjectStore('arrangements', { keyPath: 'id' });
        arrs.createIndex('by-song', 'song_id');
        arrs.createIndex('by-team', 'team_id');
        db.createObjectStore('song_sections', { keyPath: 'id' }).createIndex(
          'by-arrangement',
          'arrangement_id',
        );
        db.createObjectStore('section_lines', { keyPath: 'id' }).createIndex(
          'by-section',
          'section_id',
        );
        db.createObjectStore('chord_placements', { keyPath: 'id' }).createIndex(
          'by-line',
          'line_id',
        );
        db.createObjectStore('tags', { keyPath: 'id' }).createIndex('by-team', 'team_id');
        const st = db.createObjectStore('song_tags', { keyPath: 'id' });
        st.createIndex('by-song', 'song_id');
        st.createIndex('by-tag', 'tag_id');
        const sync = db.createObjectStore('pending_sync_operations', { keyPath: 'id' });
        sync.createIndex('by-team', 'team_id');
        sync.createIndex('by-estado', 'estado');
      },
    });

    await v1Db.put('teams', {
      id: 'team-v1',
      nombre: 'Equipo v1',
      created_by: null,
      created_at: '2026-12-16T00:00:00.000Z',
      updated_at: '2026-12-16T00:00:00.000Z',
    });
    await v1Db.put('songs', {
      id: 'song-v1',
      team_id: 'team-v1',
      titulo: 'Canción Preexistente v1',
      activa: true,
      revision: 1,
      created_by: null,
      created_at: '2026-12-16T00:00:00.000Z',
      updated_at: '2026-12-16T00:00:00.000Z',
    });
    v1Db.close();

    // Abre con el módulo actual (migra v1 -> v3 conservando datos v1 y stores v2/v3)
    const v2Db = await getJnPlayDb(dbName);
    expect(v2Db.version).toBe(CURRENT_DB_VERSION);
    expect(Array.from(v2Db.objectStoreNames)).toEqual(
      expect.arrayContaining([
        'teams',
        'songs',
        'setlists',
        'setlist_draft_items',
        'setlist_versions',
        'setlist_version_items',
      ]),
    );

    const preservedTeam = await v2Db.get('teams', 'team-v1');
    const preservedSong = await v2Db.get('songs', 'song-v1');
    expect(preservedTeam?.nombre).toBe('Equipo v1');
    expect(preservedSong?.titulo).toBe('Canción Preexistente v1');
  });

  it('crea, edita, reordena, permite apariciones repetidas, duplica y archiva setlists entre sesiones', async () => {
    const dbName = makeTestDbName('crud');
    const repos = createIndexedDbRepositories(dbName);
    const setlistRepos = createSetlistRepositories(dbName);
    const workspace = createWorkspaceService(repos.teamRepo, repos.syncQueueRepo);
    const songService = createSongService(
      repos.songRepo,
      repos.arrangementRepo,
      repos.syncQueueRepo,
    );
    const setlistService = createSetlistService(
      setlistRepos.setlistRepo,
      setlistRepos.setlistVersionRepo,
    );

    const team = await workspace.createLocalTeam('Alabanza Domingo');
    const songA = await songService.createSong({
      team_id: team.id,
      titulo: 'Rey de Reyes',
      tonalidad_original_raiz: 'D',
      tonalidad_original_modo: 'mayor',
      bpm_original: 72,
    });
    const arrA = await songService.saveArrangement(
      {
        song_id: songA.id,
        team_id: team.id,
        nombre_arreglo: 'Acústico',
        tonalidad_base_raiz: 'D',
        tonalidad_base_modo: 'mayor',
        preferencia_alteraciones: 'sostenidos',
      },
      [],
    );

    const songB = await songService.createSong({
      team_id: team.id,
      titulo: 'Digno',
      tonalidad_original_raiz: 'G',
      tonalidad_original_modo: 'mayor',
    });
    const arrB = await songService.saveArrangement(
      {
        song_id: songB.id,
        team_id: team.id,
        nombre_arreglo: 'Banda',
        tonalidad_base_raiz: 'G',
        tonalidad_base_modo: 'mayor',
        preferencia_alteraciones: 'sostenidos',
      },
      [],
    );

    const created = await setlistService.createSetlist({
      team_id: team.id,
      nombre: 'Domingo Mañana',
      descripcion: 'Culto 10am',
    });
    expect(created.estado).toBe('borrador');
    expect(created.revision_borrador).toBe(1);

    // Añade Song A, Song B y nuevamente Song A (reprise) con tonalidad y BPM distintos
    await setlistService.addDraftItem(created.id, team.id, {
      song_id: songA.id,
      arrangement_id: arrA.id,
      tonalidad_raiz: 'D',
      tonalidad_modo: 'mayor',
      bpm: 72,
      notas: 'Inicio suave',
    });
    const withTwo = await setlistService.addDraftItem(created.id, team.id, {
      song_id: songB.id,
      arrangement_id: arrB.id,
      tonalidad_raiz: 'A',
      tonalidad_modo: 'mayor',
      bpm: 76,
    });
    const withThree = await setlistService.addDraftItem(created.id, team.id, {
      song_id: songA.id,
      arrangement_id: arrA.id,
      tonalidad_raiz: 'E',
      tonalidad_modo: 'mayor',
      bpm: 75,
      notas: 'Reprise final',
    });
    expect(withThree.items).toHaveLength(3);
    expect(new Set(withThree.items.map((i) => i.id)).size).toBe(3);

    // Reordena el segundo elemento (Song B) hacia arriba -> posición 0
    const reordered = await setlistService.moveDraftItem(
      created.id,
      team.id,
      withTwo.items[1].id,
      -1,
    );
    expect(reordered.items.map((i) => i.song_id)).toEqual([songB.id, songA.id, songA.id]);
    expect(reordered.items.map((i) => i.posicion)).toEqual([0, 1, 2]);

    // Duplica el setlist sin compartir IDs editables ni alterar el origen
    const duplicated = await setlistService.duplicateSetlist(created.id, team.id);
    expect(duplicated.setlist.id).not.toBe(created.id);
    expect(duplicated.items).toHaveLength(3);
    expect(duplicated.items[0].id).not.toBe(reordered.items[0].id);

    // Archiva el setlist original -> pasa a solo lectura y rechaza edición y restauración local
    const archived = await setlistService.archiveSetlist(created.id, team.id);
    expect(archived.estado).toBe('archivado');

    await expect(
      setlistService.updateSetlistMetadata(created.id, team.id, { nombre: 'Cambio inválido' }),
    ).rejects.toBeInstanceOf(DomainValidationError);

    expect(() => setlistService.restoreArchivedSetlist()).toThrowError(DomainValidationError);

    // Persistencia tras cerrar conexiones
    await closeAllDbConnections();
    const setlistRepos2 = createSetlistRepositories(dbName);
    const details2 = await setlistRepos2.setlistRepo.getWithDraftItems(created.id, team.id);
    expect(details2?.setlist.estado).toBe('archivado');
    expect(details2?.items.map((i) => i.posicion)).toEqual([0, 1, 2]);
  });

  it('congela instantáneas locales inmutables inmunes a cambios futuros de canciones y arreglos', async () => {
    const dbName = makeTestDbName('snapshots');
    const repos = createIndexedDbRepositories(dbName);
    const setlistRepos = createSetlistRepositories(dbName);
    const workspace = createWorkspaceService(repos.teamRepo, repos.syncQueueRepo);
    const songService = createSongService(
      repos.songRepo,
      repos.arrangementRepo,
      repos.syncQueueRepo,
    );
    const setlistService = createSetlistService(
      setlistRepos.setlistRepo,
      setlistRepos.setlistVersionRepo,
    );

    const team = await workspace.createLocalTeam('Equipo Snapshots');
    const song = await songService.createSong({
      team_id: team.id,
      titulo: 'Título Original',
      tonalidad_original_raiz: 'G',
      tonalidad_original_modo: 'mayor',
      bpm_original: 70,
    });
    const line1 = parseBracketLine('[G]Canto [D/F#]al Rey');
    const arr = await songService.saveArrangement(
      {
        song_id: song.id,
        team_id: team.id,
        nombre_arreglo: 'Arreglo v1',
        tonalidad_base_raiz: 'G',
        tonalidad_base_modo: 'mayor',
        preferencia_alteraciones: 'sostenidos',
      },
      [
        {
          tipo_seccion: 'coro',
          etiqueta_seccion: 'Coro',
          lineas: [
            {
              tipo_linea: 'letra',
              texto_letra: line1.textoLetra,
              acordes: line1.chords,
            },
          ],
        },
      ],
    );

    const setlist = await setlistService.createSetlist({
      team_id: team.id,
      nombre: 'Servicio Especial',
    });
    await setlistService.addDraftItem(setlist.id, team.id, {
      song_id: song.id,
      arrangement_id: arr.id,
      tonalidad_raiz: 'A',
      tonalidad_modo: 'mayor',
      bpm: 74,
      notas: 'Subir un tono',
    });

    // Congela v1 local
    const snap1 = await setlistService.freezeLocalSnapshot(setlist.id, team.id, 'Ensayo 1');
    expect(snap1.version.numero_version).toBe(1);
    expect(snap1.version.version_anterior_id).toBeNull();
    expect(snap1.version.estado_publicacion).toBe('instantanea_local');
    expect(snap1.version.publicada_por).toBeNull();
    // El setlist NO cambia silenciosamente a estado 'publicado'
    const currentSetlist = await setlistService.getSetlistDetails(setlist.id, team.id);
    expect(currentSetlist?.setlist.estado).toBe('borrador');
    expect(currentSetlist?.setlist.version_vigente_id).toBeNull();

    // Edita posteriormente la canción y el arreglo en la biblioteca
    await songService.updateSong(song.id, team.id, {
      titulo: 'Título Modificado Después',
      tonalidad_original_raiz: 'C',
      tonalidad_original_modo: 'mayor',
    });
    const lineModified = parseBracketLine('[C]Letra totalmente [F]distinta');
    await songService.saveArrangement(
      {
        song_id: song.id,
        team_id: team.id,
        nombre_arreglo: 'Arreglo Modificado',
        tonalidad_base_raiz: 'C',
        tonalidad_base_modo: 'mayor',
        preferencia_alteraciones: 'auto',
      },
      [
        {
          tipo_seccion: 'estrofa',
          etiqueta_seccion: 'Estrofa Nueva',
          lineas: [
            {
              tipo_linea: 'letra',
              texto_letra: lineModified.textoLetra,
              acordes: lineModified.chords,
            },
          ],
        },
      ],
      arr.id,
    );

    // La instantánea v1 debe permanecer 100% inalterada
    const reloadedSnap1 = await setlistService.getVersionDetails(snap1.version.id, team.id);
    expect(reloadedSnap1?.items[0].snapshot_contenido_musical.song_titulo).toBe('Título Original');
    expect(
      reloadedSnap1?.items[0].snapshot_contenido_musical.secciones[0].lineas[0].texto_letra,
    ).toBe('Canto al Rey');
    expect(
      reloadedSnap1?.items[0].snapshot_contenido_musical.secciones[0].lineas[0].acordes[1],
    ).toMatchObject({ raiz: 'D', bajo_raiz: 'F#' });

    // Congela v2 y verifica encadenamiento acíclico
    const snap2 = await setlistService.freezeLocalSnapshot(setlist.id, team.id, 'Ensayo 2');
    expect(snap2.version.numero_version).toBe(2);
    expect(snap2.version.version_anterior_id).toBe(snap1.version.id);

    // Crear nuevo borrador independiente desde v1 conserva datos de v1 sin alterar v1
    const newDraft = await setlistService.createDraftFromVersion(snap1.version.id, team.id);
    expect(newDraft.setlist.id).not.toBe(setlist.id);
    expect(newDraft.setlist.estado).toBe('borrador');
    expect(newDraft.items).toHaveLength(1);
    expect(newDraft.items[0].tonalidad_raiz).toBe('A');
    expect(newDraft.items[0].bpm).toBe(74);
  });

  it('impone aislamiento entre equipos, revierte transacciones fallidas y prepara guardas de propuestas', async () => {
    const dbName = makeTestDbName('integrity');
    const repos = createIndexedDbRepositories(dbName);
    const setlistRepos = createSetlistRepositories(dbName);
    const workspace = createWorkspaceService(repos.teamRepo, repos.syncQueueRepo);
    const songService = createSongService(
      repos.songRepo,
      repos.arrangementRepo,
      repos.syncQueueRepo,
    );
    const setlistService = createSetlistService(
      setlistRepos.setlistRepo,
      setlistRepos.setlistVersionRepo,
    );

    const teamA = await workspace.createLocalTeam('Equipo A');
    const teamB = await workspace.createLocalTeam('Equipo B');

    const songB = await songService.createSong({ team_id: teamB.id, titulo: 'Canción B' });
    const arrB = await songService.saveArrangement(
      {
        song_id: songB.id,
        team_id: teamB.id,
        nombre_arreglo: 'Base B',
        tonalidad_base_raiz: 'C',
        tonalidad_base_modo: 'mayor',
        preferencia_alteraciones: 'auto',
      },
      [],
    );

    const setlistA = await setlistService.createSetlist({
      team_id: teamA.id,
      nombre: 'Setlist A',
    });

    // Equipo B no puede leer ni modificar setlistA
    await expect(setlistService.getSetlistDetails(setlistA.id, teamB.id)).rejects.toBeInstanceOf(
      PersistenceError,
    );

    // No permite congelar setlist vacío
    await expect(setlistService.freezeLocalSnapshot(setlistA.id, teamA.id)).rejects.toBeInstanceOf(
      PersistenceError,
    );

    // Transacción atómica rechaza añadir canción de otro equipo sin dejar datos parciales
    await expect(
      setlistService.addDraftItem(setlistA.id, teamA.id, {
        song_id: songB.id,
        arrangement_id: arrB.id,
        tonalidad_raiz: 'C',
        tonalidad_modo: 'mayor',
      }),
    ).rejects.toBeInstanceOf(PersistenceError);

    const afterFailed = await setlistService.getSetlistDetails(setlistA.id, teamA.id);
    expect(afterFailed?.items).toHaveLength(0);
    expect(afterFailed?.setlist.revision_borrador).toBe(1);

    // Verifica guardas de colaboración sin inventar membresías
    const fakeSetlist: Setlist = afterFailed!.setlist;
    const proposal: ChangeProposal = {
      id: 'prop-1',
      setlist_id: fakeSetlist.id,
      team_id: teamA.id,
      revision_borrador_base: 1,
      autor_membership_id: 'mem-1',
      tipo_cambio: 'cambiar_bpm',
      elemento_objetivo_tipo: 'setlist_draft_item',
      elemento_objetivo_id: 'item-1',
      valor_propuesto: { bpm: 80 },
      estado: 'pendiente',
      created_at: '2026-12-16T00:00:00.000Z',
      updated_at: '2026-12-16T00:00:00.000Z',
    };
    expect(evaluateProposalReviewReadiness(fakeSetlist, proposal, null).allowed).toBe(false);
    expect(evaluateProposalReviewReadiness(fakeSetlist, proposal, 'mem-1').allowed).toBe(false);
  });
});
