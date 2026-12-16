import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Root } from '../src/components/Root';

function uniqueDb(name: string): string {
  return `jn-play-setlist-ui-${name}-${Math.random().toString(36).slice(2, 10)}`;
}

describe('JN PLAY - Interfaz de Setlists y Planificación Musical', () => {
  it('permite crear setlist, añadir canciones desde IndexedDB, reordenar, configurar tono, congelar instantánea y consultar historial', async () => {
    const dbName = uniqueDb('full-flow');
    render(<Root dbName={dbName} />);

    // 1. Crear equipo local
    const teamInput = await screen.findByLabelText(/Nombre del equipo local/i);
    fireEvent.change(teamInput, { target: { value: 'Equipo Setlists UI' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear equipo local' }));
    expect(await screen.findByRole('heading', { name: 'Equipo Setlists UI' })).toBeDefined();

    // 2. Crear una canción con arreglo en Canciones
    fireEvent.click(screen.getAllByRole('button', { name: 'Canciones' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva canción' }));
    fireEvent.change(screen.getByLabelText(/Título \*/i), { target: { value: 'Tu Fidelidad' } });
    fireEvent.change(screen.getByLabelText(/Tonalidad original/i), { target: { value: 'D' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar canción' }));

    fireEvent.click(await screen.findByRole('button', { name: '+ Nuevo arreglo' }));
    fireEvent.change(screen.getByLabelText(/Contenido línea 1/i), {
      target: { value: '[D]Tu fide[Bm7]lidad es [G]grande' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar arreglo' }));
    expect(await screen.findByText('Estrofa 1')).toBeDefined();

    // 3. Ir a Setlists, verificar estado vacío y crear un setlist
    fireEvent.click(screen.getAllByRole('button', { name: 'Setlists' })[0]);
    expect(await screen.findByText('No hay setlists registrados')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: '+ Nuevo setlist' }));
    fireEvent.change(screen.getByLabelText(/Nombre del setlist \*/i), {
      target: { value: 'Domingo Noche' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear setlist' }));

    expect(await screen.findByRole('heading', { name: 'Domingo Noche' })).toBeDefined();

    // 4. Añadir canción desde el selector real de IndexedDB en tonalidad E
    fireEvent.click(screen.getByRole('button', { name: '+ Añadir canción' }));
    const songBtn = await screen.findByRole('button', { name: /Tu Fidelidad/i });
    fireEvent.click(songBtn);

    const keySelect = await screen.findByLabelText(/Tonalidad setlist/i);
    fireEvent.change(keySelect, { target: { value: 'E' } });
    fireEvent.change(screen.getByLabelText(/BPM/i), { target: { value: '68' } });
    fireEvent.change(screen.getByLabelText(/Notas e indicaciones/i), {
      target: { value: 'Solo piano al inicio' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Añadir al setlist' }));

    expect(await screen.findByText(/1\. Tu Fidelidad/i)).toBeDefined();
    expect(screen.getByText(/Solo piano al inicio/i)).toBeDefined();

    // 5. Vista transpuesta del ítem muestra E en vez de D
    fireEvent.click(screen.getByRole('button', { name: 'Vista transpuesta' }));
    await waitFor(() => {
      const chordsRow = screen.getByLabelText('Acordes');
      expect(chordsRow.textContent).toContain('E');
      expect(chordsRow.textContent).toContain('C#m7');
      expect(chordsRow.textContent).toContain('A');
    });

    // 6. Congelar instantánea local e inspeccionarla en historial
    fireEvent.click(screen.getByRole('button', { name: 'Congelar instantánea local' }));
    fireEvent.change(await screen.findByLabelText(/Notas de la instantánea/i), {
      target: { value: 'Versión ensayo' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar instantánea local' }));

    expect(await screen.findByText(/Instantánea local v1 congelada e inmutable/i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Historial \(1\)/i }));
    expect(await screen.findByText(/Versión v1 · Domingo Noche/i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Abrir instantánea' }));
    expect(await screen.findByText('Contenido musical congelado')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Ver cifrado congelado' }));
    await waitFor(() => {
      const chordsRow = screen.getByLabelText('Acordes');
      expect(chordsRow.textContent).toContain('C#m7');
    });
  });
});
