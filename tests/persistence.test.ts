import { describe, expect, it } from 'vitest';
import { createSongService } from '../src/application/songService';
import { DomainValidationError, createWorkspaceService } from '../src/application/workspaceService';
import { parseBracketLine } from '../src/domain/lineNotation';
import {
  CURRENT_DB_VERSION,
  PersistenceError,
  closeAllDbConnections,
  getJnPlayDb,
} from '../src/infrastructure/idb/db';
import { createIndexedDbRepositories } from '../src/infrastructure/idb/repositories';

function makeTestDbName(label: string): string {
  return `jn-play-test-${label}-${Math.random().toString(36).slice(2, 10)}`;
}

describe('Persistencia IndexedDB e Integridad del Modelo', () => {
  it('inicializa el esquema versionado con los almacenes requeridos', async () => {
    const dbName = makeTestDbName('schema');
    const db = await getJnPlayDb(dbName);

    expect(db.version).toBe(CURRENT_DB_VERSION);
    expect(Array.from(db.objectStoreNames)).toEqual(
      expect.arrayContaining([
        'teams',
        'app_state',
        'songs',
        'arrangements',
        'song_sections',
        'section_lines',
        'chord_placements',
        'tags',
        'song_tags',
        'pending_sync_operations',
      ]),
    );
  });

  it('crea, consulta, edita, archiva y persiste canciones entre sesiones', async () => {
    const dbName = makeTestDbName('song-crud');
    const repos1 = createIndexedDbRepositories(dbName);
    const workspace1 = createWorkspaceService(repos1.teamRepo, repos1.syncQueueRepo);
    const songService1 = createSongService(
      repos1.songRepo,
      repos1.arrangementRepo,
      repos1.syncQueueRepo,
    );

    const team = await workspace1.createLocalTeam('Equipo Central');
    const created = await songService1.createSong(
      {
        team_id: team.id,
        titulo: 'Sublime Gracia',
        artista: 'Himno',
        autores: 'John Newton',
        tonalidad_original_raiz: 'G',
        tonalidad_original_modo: 'mayor',
        bpm_original: 72,
      },
      ['Adoración', 'Clásica'],
    );

    expect(created.id).toBeTruthy();
    expect(created.revision).toBe(1);
    expect(created.activa).toBe(true);

    const updated = await songService1.updateSong(
      created.id,
      team.id,
      {
        titulo: 'Sublime Gracia (Revisada)',
        artista: 'Himno Tradicional',
        tonalidad_original_raiz: 'A',
        tonalidad_original_modo: 'mayor',
        bpm_original: 74,
      },
      ['Adoración'],
    );
    expect(updated.revision).toBe(2);

    const archived = await songService1.setSongArchived(created.id, team.id, true);
    expect(archived.activa).toBe(false);
    expect(archived.revision).toBe(3);

    // Simular cierre y reapertura de la aplicación
    await closeAllDbConnections();

    const repos2 = createIndexedDbRepositories(dbName);
    const songService2 = createSongService(
      repos2.songRepo,
      repos2.arrangementRepo,
      repos2.syncQueueRepo,
    );

    const activeList = await songService2.listSongs(team.id);
    expect(activeList).toHaveLength(0);

    const withArchived = await songService2.listSongs(team.id, { includeArchived: true });
    expect(withArchived).toHaveLength(1);
    expect(withArchived[0].song.titulo).toBe('Sublime Gracia (Revisada)');
    expect(withArchived[0].tags.map((t) => t.nombre)).toEqual(['Adoración']);

    const pendingOps = await songService2.listPendingOperations(team.id);
    expect(pendingOps).toHaveLength(3);
    expect(pendingOps.map((op) => op.operacion)).toEqual(['create', 'update', 'soft_delete']);
  });

  it('persiste arreglos con secciones, líneas y acordes estructurados sin duplicar la canción', async () => {
    const dbName = makeTestDbName('arrangements');
    const repos = createIndexedDbRepositories(dbName);
    const workspace = createWorkspaceService(repos.teamRepo, repos.syncQueueRepo);
    const songService = createSongService(
      repos.songRepo,
      repos.arrangementRepo,
      repos.syncQueueRepo,
    );

    const team = await workspace.createLocalTeam('Equipo Banda');
    const song = await songService.createSong({
      team_id: team.id,
      titulo: 'Cuan Grande Es Él',
      tonalidad_original_raiz: 'A',
      tonalidad_original_modo: 'mayor',
    });

    const parsedLine = parseBracketLine('[A]Señor mi [D/F#]Dios, al contemplar los [E7]cielos');
    const savedArr = await songService.saveArrangement(
      {
        song_id: song.id,
        team_id: team.id,
        nombre_arreglo: 'Banda completa',
        tonalidad_base_raiz: 'A',
        tonalidad_base_modo: 'mayor',
        preferencia_alteraciones: 'sostenidos',
        bpm_referencia: 68,
        es_predeterminado: true,
      },
      [
        {
          tipo_seccion: 'estrofa',
          etiqueta_seccion: 'Estrofa 1',
          lineas: [
            {
              tipo_linea: 'letra',
              texto_letra: parsedLine.textoLetra,
              acordes: parsedLine.chords,
            },
          ],
        },
      ],
    );

    expect(savedArr.revision).toBe(1);
    expect(savedArr.secciones).toHaveLength(1);
    expect(savedArr.secciones[0].lineas[0].acordes).toHaveLength(3);

    await closeAllDbConnections();

    const reposAfter = createIndexedDbRepositories(dbName);
    const songServiceAfter = createSongService(
      reposAfter.songRepo,
      reposAfter.arrangementRepo,
      reposAfter.syncQueueRepo,
    );
    const details = await songServiceAfter.getSongDetails(song.id, team.id);
    expect(details).toBeDefined();
    expect(details?.arreglos).toHaveLength(1);
    expect(details?.arreglos[0].secciones[0].etiqueta_seccion).toBe('Estrofa 1');
    expect(details?.arreglos[0].secciones[0].lineas[0].texto_letra).toBe(
      'Señor mi Dios, al contemplar los cielos',
    );
    expect(details?.arreglos[0].secciones[0].lineas[0].acordes[1]).toMatchObject({
      raiz: 'D',
      bajo_raiz: 'F#',
      posicion_caracter: 9,
    });
  });

  it('garantiza aislamiento estricto por equipo y validación de campos obligatorios', async () => {
    const dbName = makeTestDbName('integrity');
    const repos = createIndexedDbRepositories(dbName);
    const workspace = createWorkspaceService(repos.teamRepo, repos.syncQueueRepo);
    const songService = createSongService(
      repos.songRepo,
      repos.arrangementRepo,
      repos.syncQueueRepo,
    );

    const teamA = await workspace.createLocalTeam('Equipo A');
    const teamB = await workspace.createLocalTeam('Equipo B');

    const songA = await songService.createSong({
      team_id: teamA.id,
      titulo: 'Canción Privada A',
    });

    const listB = await songService.listSongs(teamB.id);
    expect(listB).toHaveLength(0);

    await expect(songService.getSongDetails(songA.id, teamB.id)).rejects.toBeInstanceOf(
      PersistenceError,
    );

    await expect(
      songService.createSong({
        team_id: teamA.id,
        titulo: '   ',
        bpm_original: 999,
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
  });
});
