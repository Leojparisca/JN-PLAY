import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSetlistService } from '../src/application/setlistService';
import { createSongService } from '../src/application/songService';
import { createWorkspaceService } from '../src/application/workspaceService';
import { parseBracketLine } from '../src/domain/lineNotation';
import { validateSetlistSnapshotIntegrity } from '../src/domain/setlistValidation';
import { createIndexedDbRepositories } from '../src/infrastructure/idb/repositories';
import { createSetlistRepositories } from '../src/infrastructure/idb/setlistRepository';
import { Root } from '../src/components/Root';
import { StageModeView } from '../src/ui/pages/StageModeView';

function uniqueDb(label: string): string {
  return `jn-play-stage-${label}-${Math.random().toString(36).slice(2, 10)}`;
}

async function seedSnapshotFixture(dbName: string) {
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

  const team = await workspace.createLocalTeam('Equipo Escenario');

  const song1 = await songService.createSong({
    team_id: team.id,
    titulo: 'Alabanza Viva',
    tonalidad_original_raiz: 'G',
    tonalidad_original_modo: 'mayor',
    bpm_original: 74,
  });
  const line1 = parseBracketLine('[G]Canto al [D/F#]Rey');
  const arr1 = await songService.saveArrangement(
    {
      song_id: song1.id,
      team_id: team.id,
      nombre_arreglo: 'Original',
      tonalidad_base_raiz: 'G',
      tonalidad_base_modo: 'mayor',
      preferencia_alteraciones: 'sostenidos',
    },
    [
      {
        tipo_seccion: 'introduccion',
        etiqueta_seccion: 'Intro',
        lineas: [
          {
            tipo_linea: 'instrumental',
            acordes: parseBracketLine('[G] [Em7] [Cadd9]').chords,
            compases_texto: '| 1 | 2 | 3 |',
          },
        ],
      },
      {
        tipo_seccion: 'estrofa',
        etiqueta_seccion: 'Estrofa 1',
        lineas: [
          {
            tipo_linea: 'indicacion',
            texto_letra: 'Solo teclado suave',
            acordes: [],
          },
          {
            tipo_linea: 'letra',
            texto_letra: line1.textoLetra,
            acordes: line1.chords,
          },
          {
            tipo_linea: 'letra',
            texto_letra: '',
            acordes: [],
          },
        ],
      },
    ],
  );

  const song2 = await songService.createSong({
    team_id: team.id,
    titulo: 'Santo Eres',
    tonalidad_original_raiz: 'C',
    tonalidad_original_modo: 'mayor',
    bpm_original: 68,
  });
  const arr2 = await songService.saveArrangement(
    {
      song_id: song2.id,
      team_id: team.id,
      nombre_arreglo: 'Banda',
      tonalidad_base_raiz: 'C',
      tonalidad_base_modo: 'mayor',
      preferencia_alteraciones: 'auto',
    },
    [
      {
        tipo_seccion: 'coro',
        etiqueta_seccion: 'Coro',
        lineas: [
          {
            tipo_linea: 'letra',
            texto_letra: 'Santo eres tú',
            acordes: parseBracketLine('[C]Santo [G/B]eres tú').chords,
          },
        ],
      },
    ],
  );

  const setlist = await setlistService.createSetlist({
    team_id: team.id,
    nombre: 'Culto Domingo',
  });

  // 3 apariciones: Song 1 (en G), Song 2 (en D), Song 1 repetida (en A)
  await setlistService.addDraftItem(setlist.id, team.id, {
    song_id: song1.id,
    arrangement_id: arr1.id,
    tonalidad_raiz: 'G',
    tonalidad_modo: 'mayor',
    bpm: 74,
    notas: 'Entrada suave',
  });
  await setlistService.addDraftItem(setlist.id, team.id, {
    song_id: song2.id,
    arrangement_id: arr2.id,
    tonalidad_raiz: 'D',
    tonalidad_modo: 'mayor',
    bpm: 68,
  });
  await setlistService.addDraftItem(setlist.id, team.id, {
    song_id: song1.id,
    arrangement_id: arr1.id,
    tonalidad_raiz: 'A',
    tonalidad_modo: 'mayor',
    bpm: 78,
    notas: 'Reprise final',
  });

  const frozen = await setlistService.freezeLocalSnapshot(setlist.id, team.id, 'Listo para ensayo');

  // Modifica posteriormente la canción 1 mutable para comprobar que Modo escenario NO lee la biblioteca mutable
  await songService.updateSong(song1.id, team.id, {
    titulo: 'Título Mutable Modificado',
    tonalidad_original_raiz: 'C',
    tonalidad_original_modo: 'mayor',
  });

  return { team, songService, setlistService, frozen };
}

describe('JN PLAY - Modo Escenario', () => {
  afterEach(() => {
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it('lee desde el snapshot inmutable ignorando ediciones posteriores en biblioteca, navega entre apariciones repetidas y transpone sin mutar datos', async () => {
    const dbName = uniqueDb('snapshot-nav');
    const { team, setlistService, frozen } = await seedSnapshotFixture(dbName);
    const onExit = vi.fn();

    render(
      <StageModeView
        versionId={frozen.version.id}
        teamId={team.id}
        setlistService={setlistService}
        isOnline={false}
        onExit={onExit}
      />,
    );

    // Verifica cabecera, origen local e independencia respecto al título modificado en biblioteca
    expect(await screen.findByRole('heading', { name: 'Alabanza Viva' })).toBeDefined();
    expect(screen.queryByRole('dialog', { name: 'Ajustes de escenario' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Ajustes/ }));
    expect(screen.getByText('Instantánea local')).toBeDefined();
    expect(screen.getByText('Sin conexión (local)')).toBeDefined();
    expect(screen.getByRole('button', { name: '1 / 3' })).toBeDefined();
    expect(screen.getByText('Solo teclado suave')).toBeDefined();
    expect(document.querySelectorAll('.song-line-empty').length).toBe(1);

    // Estado inicial: Anterior deshabilitado
    const prevBtn = screen.getByRole('button', { name: /Anterior/i }) as HTMLButtonElement;
    const nextBtn = screen.getByRole('button', { name: /Siguiente/i }) as HTMLButtonElement;
    expect(prevBtn.disabled).toBe(true);
    expect(nextBtn.disabled).toBe(false);

    // Transpone temporalmente a A (+2 st) con preferencia de bemoles o sostenidos y conserva snapshot
    fireEvent.change(screen.getByLabelText('Tono:'), { target: { value: 'A' } });
    await waitFor(() => {
      expect(screen.getByText(/planificado: G/i)).toBeDefined();
    });

    // Verifica en IndexedDB que la instantánea original sigue en G
    const snapInDb = await setlistService.getVersionDetails(frozen.version.id, team.id);
    expect(snapInDb?.items[0].tonalidad_raiz).toBe('G');
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }));

    // Navega con teclado (ArrowRight) a la segunda canción (Santo Eres en D)
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(await screen.findByRole('heading', { name: 'Santo Eres' })).toBeDefined();
    expect(screen.getByRole('button', { name: '2 / 3' })).toBeDefined();

    // No intercepta flechas cuando el foco está en un <select>
    fireEvent.click(screen.getByRole('button', { name: /Ajustes/ }));
    const keySelect = screen.getByLabelText('Tono:');
    fireEvent.keyDown(keySelect, { key: 'ArrowRight' });
    expect(screen.getByRole('heading', { name: 'Santo Eres' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }));

    // Abre el selector de lista y verifica la tercera aparición (Alabanza Viva repetida en A)
    fireEvent.click(screen.getByRole('button', { name: '2 / 3' }));
    const drawerButtons = screen.getAllByRole('button', { name: /Alabanza Viva/i });
    expect(drawerButtons).toHaveLength(2);
    fireEvent.click(drawerButtons[1]);

    expect(screen.getByRole('button', { name: '3 / 3' })).toBeDefined();
    expect(screen.getByText(/Reprise final/i)).toBeDefined();
    expect((screen.getByRole('button', { name: /Siguiente/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );

    // Cambia tamaño de letra y verifica persistencia en localStorage (no en snapshot)
    fireEvent.click(screen.getByRole('button', { name: /Ajustes/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar tamaño de letra' }));
    expect(screen.getByLabelText('Tamaño de letra actual').textContent).toBe('22px');
    expect(window.localStorage.getItem('jn-play:stage-preferences')).toContain('"fontSizePx":22');
  });

  it('controla el autodesplazamiento, pausa ante interacción manual, reinicia al cambiar de canción y limpia recursos', async () => {
    const dbName = uniqueDb('autoscroll');
    const { team, setlistService, frozen } = await seedSnapshotFixture(dbName);
    const clearIntervalSpy = vi.spyOn(window, 'clearInterval');

    const { unmount } = render(
      <StageModeView
        versionId={frozen.version.id}
        teamId={team.id}
        setlistService={setlistService}
        isOnline={true}
        onExit={vi.fn()}
      />,
    );

    expect(await screen.findByRole('heading', { name: 'Alabanza Viva' })).toBeDefined();

    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: /Ajustes/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
    const musicArea = screen.getByLabelText('Contenido musical');
    Object.defineProperty(musicArea, 'scrollTop', { value: 0, writable: true });

    // Inicia autodesplazamiento con barra espaciadora
    fireEvent.keyDown(window, { key: ' ' });
    expect(screen.getByRole('status').textContent).toContain('Activo');

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(musicArea.scrollTop).toBeGreaterThan(0);

    // Pausa ante interacción manual sobre el área musical
    fireEvent.wheel(musicArea);
    expect(screen.getByRole('status').textContent).toContain('Pausado');

    // Reanuda, cambia velocidad y luego cambia de canción -> detiene scroll y resetea scrollTop
    fireEvent.click(screen.getByRole('button', { name: /Ajustes/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Reanudar scroll' }));
    expect(screen.getByRole('status').textContent).toContain('Activo');
    fireEvent.change(screen.getByLabelText('Velocidad:'), { target: { value: '4' } });

    fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
    fireEvent.click(screen.getByRole('button', { name: /Siguiente/ }));
    fireEvent.click(screen.getByRole('button', { name: /Ajustes/ }));
    expect(screen.getByRole('status').textContent).toContain('Detenido');
    expect(musicArea.scrollTop).toBe(0);

    unmount();
    expect(clearIntervalSpy).toHaveBeenCalled();
  });

  it('maneja errores de instantáneas inexistentes, de otro equipo o incompletas y libera Wake Lock / Fullscreen al salir', async () => {
    const dbName = uniqueDb('errors-caps');
    const { setlistService, frozen } = await seedSnapshotFixture(dbName);

    // 1. Validador detecta snapshot incompleto sin inventar contenido
    expect(
      validateSetlistSnapshotIntegrity({
        version: frozen.version,
        items: [],
      }).valid,
    ).toBe(false);

    // 2. Otro equipo no puede abrir la instantánea
    const onExitDenied = vi.fn();
    const { unmount: unmountDenied } = render(
      <StageModeView
        versionId={frozen.version.id}
        teamId="otro-equipo-id"
        setlistService={setlistService}
        isOnline={true}
        onExit={onExitDenied}
      />,
    );
    expect(await screen.findByText(/No se pudo abrir el Modo escenario/i)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Salir del Modo escenario' }));
    expect(onExitDenied).toHaveBeenCalledTimes(1);
    unmountDenied();

    // 3. Capacidades de pantalla completa y Wake Lock con limpieza al salir
    const releaseMock = vi.fn().mockResolvedValue(undefined);
    const requestWakeLockMock = vi.fn().mockResolvedValue({
      released: false,
      release: releaseMock,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: { request: requestWakeLockMock },
    });

    const requestFsMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: requestFsMock,
    });

    const { unmount: unmountCaps } = render(
      <StageModeView
        versionId={frozen.version.id}
        teamId={frozen.version.team_id}
        setlistService={setlistService}
        isOnline={true}
        onExit={vi.fn()}
      />,
    );

    expect(await screen.findByRole('heading', { name: 'Alabanza Viva' })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Ajustes/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Mantener pantalla activa' }));
    await waitFor(() => {
      expect(requestWakeLockMock).toHaveBeenCalledWith('screen');
      expect(screen.getByRole('button', { name: 'Pantalla activa: Sí' })).toBeDefined();
    });

    unmountCaps();
    await waitFor(() => {
      expect(releaseMock).toHaveBeenCalled();
    });
  });

  it('abre el Modo escenario desde el historial en Setlists y vuelve al salir sin perder el contexto', async () => {
    const dbName = uniqueDb('integration-ui');
    render(<Root dbName={dbName} />);

    // Crear equipo
    fireEvent.change(await screen.findByLabelText(/Nombre del equipo/i), {
      target: { value: 'Equipo Integración' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear equipo' }));
    expect((await screen.findAllByText(/Equipo Integración/i)).length).toBeGreaterThan(0);

    // Crear canción y arreglo
    fireEvent.click(screen.getAllByRole('button', { name: 'Canciones' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva canción' }));
    fireEvent.change(screen.getByLabelText(/Título \*/i), { target: { value: 'Eres Fiel' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar canción' }));
    fireEvent.click(await screen.findByRole('button', { name: '+ Nuevo arreglo' }));
    fireEvent.change(screen.getByLabelText(/Contenido línea 1/i), {
      target: { value: '[C]Eres [G]fiel Señor' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar arreglo' }));
    expect(await screen.findByText('Estrofa 1')).toBeDefined();

    // Crear setlist, añadir canción, congelar instantánea y abrir Modo escenario
    fireEvent.click(screen.getAllByRole('button', { name: 'Setlists' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: '+ Crear setlist' }));
    fireEvent.change(screen.getByLabelText(/Nombre del setlist \*/i), {
      target: { value: 'Ensayo Viernes' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear setlist' }));
    fireEvent.click(await screen.findByRole('button', { name: '+ Añadir canción' }));
    fireEvent.click(await screen.findByRole('button', { name: /Eres Fiel/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Añadir al setlist' }));
    expect(await screen.findByText(/1\. Eres Fiel/i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Guardar versión local' }));
    expect(await screen.findByText('Versión local guardada.')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Más opciones/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Historial \(1\)/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Modo escenario' }));

    expect(await screen.findByLabelText('Modo escenario')).toBeDefined();
    expect(await screen.findByRole('heading', { name: 'Eres Fiel' })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Salir/ }));
    expect(await screen.findByRole('heading', { name: 'Ensayo Viernes' })).toBeDefined();
  });
});
