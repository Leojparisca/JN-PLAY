import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Root } from '../src/components/Root';

function uniqueDb(name: string): string {
  return `jn-play-ui-${name}-${Math.random().toString(36).slice(2, 10)}`;
}

describe('JN PLAY - Interfaz, Navegación y Biblioteca de Canciones', () => {
  it('renderiza onboarding de 1 decisión sin equipo y luego navegación principal de 5 pestañas', async () => {
    render(<Root dbName={uniqueDb('nav')} />);

    expect(
      await screen.findByRole('heading', { name: 'Crear mi equipo de alabanza' }),
    ).toBeDefined();
    expect(screen.getByRole('button', { name: 'Tengo una invitación o cuenta' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Setlists' })).toBeNull();

    fireEvent.change(screen.getByLabelText(/Nombre del equipo/i), {
      target: { value: 'Equipo Nav' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear equipo' }));

    expect((await screen.findAllByText(/Equipo Nav/i)).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Canciones' }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByRole('button', { name: 'Setlists' }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByRole('button', { name: 'Agenda' }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByRole('button', { name: 'Equipo' }).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getAllByRole('button', { name: 'Setlists' })[0]);
    expect(await screen.findByRole('heading', { name: 'Setlists' })).toBeDefined();

    fireEvent.click(screen.getAllByRole('button', { name: 'Agenda' })[0]);
    expect(await screen.findByRole('heading', { name: 'Agenda' })).toBeDefined();

    fireEvent.click(screen.getAllByRole('button', { name: 'Equipo' })[0]);
    expect(await screen.findByRole('heading', { name: 'Equipo' })).toBeDefined();
  });

  it('permite crear equipo local, validar formulario, crear canción, añadir arreglo, transponer y archivar', async () => {
    const dbName = uniqueDb('flow');
    render(<Root dbName={dbName} />);

    // 1. Crear contexto local de equipo en Inicio
    const teamInput = await screen.findByLabelText(/Nombre del equipo/i);
    fireEvent.change(teamInput, { target: { value: 'Alabanza Sur' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear equipo' }));

    expect((await screen.findAllByText(/Alabanza Sur/i)).length).toBeGreaterThan(0);

    // 2. Ir a Canciones y verificar estado vacío
    fireEvent.click(screen.getAllByRole('button', { name: 'Canciones' })[0]);
    expect(await screen.findByText('No hay canciones registradas')).toBeDefined();

    // 3. Abrir formulario y validar título obligatorio
    fireEvent.click(screen.getByRole('button', { name: '+ Nueva canción' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar canción' }));
    expect(await screen.findByText('El título de la canción es obligatorio.')).toBeDefined();

    // 4. Crear canción válida
    fireEvent.change(screen.getByLabelText(/Título \*/i), {
      target: { value: 'Santo Espíritu' },
    });
    fireEvent.change(screen.getByLabelText(/Artista/i), {
      target: { value: 'Coro Local' },
    });
    fireEvent.change(screen.getByLabelText(/Tonalidad original/i), {
      target: { value: 'G' },
    });
    fireEvent.change(screen.getByLabelText(/BPM/i), {
      target: { value: '70' },
    });
    fireEvent.change(screen.getByLabelText(/Etiquetas/i), {
      target: { value: 'Adoración' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar canción' }));

    expect(await screen.findByRole('heading', { name: 'Santo Espíritu' })).toBeDefined();
    expect(screen.getByText('Guardada local · pendiente sync')).toBeDefined();

    // 5. Crear arreglo con sección y acordes
    fireEvent.click(screen.getByRole('button', { name: '+ Nuevo arreglo' }));
    fireEvent.change(screen.getByLabelText(/Contenido línea 1/i), {
      target: { value: '[G]Ven Es[D/F#]píritu [Em7]Santo' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar arreglo' }));

    expect(await screen.findByText('Estrofa 1')).toBeDefined();
    const chordRowBefore = screen.getByLabelText('Acordes');
    expect(chordRowBefore.textContent).toContain('G');
    expect(chordRowBefore.textContent).toContain('D/F#');
    expect(chordRowBefore.textContent).toContain('Em7');

    // 6. Transponer en pantalla a A (+2 semitonos) sin alterar el arreglo guardado
    fireEvent.change(screen.getByLabelText(/Tonalidad vista/i), {
      target: { value: 'A' },
    });
    await waitFor(() => {
      const chordRowAfter = screen.getByLabelText('Acordes');
      expect(chordRowAfter.textContent).toContain('A');
      expect(chordRowAfter.textContent).toContain('E/G#');
      expect(chordRowAfter.textContent).toContain('F#m7');
    });

    // 7. Archivar canción y volver al listado
    fireEvent.click(screen.getByRole('button', { name: 'Archivar' }));
    expect(await screen.findByText('Archivada')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Volver a la biblioteca/i }));
    expect(await screen.findByText('No hay canciones registradas')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Filtrar canciones por carpeta o etiqueta' }));
    fireEvent.click(await screen.findByLabelText('Mostrar archivadas'));
    expect(await screen.findByText('Santo Espíritu')).toBeDefined();
  });
});
