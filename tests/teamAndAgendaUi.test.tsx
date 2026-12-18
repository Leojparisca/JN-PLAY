import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AppShell } from '../src/ui/components/AppShell';
import { InMemoryRemoteProtocolServer } from './helpers/remoteProtocolHarness';

function uniqueDb(label: string): string {
  return `jn-play-f34-ui-${label}-${Math.random().toString(36).slice(2, 10)}`;
}

describe('Fase 3.4 - Interfaz Integrada de Equipo, Agenda, Servicios y Asignaciones', () => {
  it('permite registrar integrante con perfil musical, crear servicio con versión de setlist, asignar, responder y cancelar conservando historial', async () => {
    const dbName = uniqueDb('integrated');
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Admin', 'admin@team.test', 'password123');
    const gateway = server.createDeviceGateway('admin@team.test');
    await gateway.createRemoteTeamWithAdmin({ id: crypto.randomUUID(), nombre: 'Equipo Integrado 3.4' });
    render(<AppShell dbName={dbName} remoteGateway={gateway} />);
    expect(await screen.findByRole('heading', { name: 'Equipo Integrado 3.4' })).toBeDefined();

    // 2. Equipo: registrar integrante y dos perfiles musicales
    fireEvent.click(screen.getAllByRole('button', { name: 'Perfil' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Administrar equipo' }));
    fireEvent.click(await screen.findByRole('button', { name: '+ Nuevo integrante' }));
    fireEvent.change(screen.getByLabelText(/Nombre completo \*/i), {
      target: { value: 'Carlos Vega' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar integrante' }));
    expect(await screen.findByRole('heading', { name: 'Carlos Vega' })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: '+ Añadir perfil musical' }));
    fireEvent.change(screen.getByLabelText(/Instrumento \/ Voz \*/i), {
      target: { value: 'Piano' },
    });
    fireEvent.change(screen.getByLabelText(/Función musical/i), {
      target: { value: 'Tecladista' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar perfil musical' }));
    expect(await screen.findByText(/Piano · Tecladista/i)).toBeDefined();

    // 3. Crear canción, arreglo, setlist e instantánea
    fireEvent.click(screen.getAllByRole('button', { name: 'Canciones' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva canción' }));
    fireEvent.change(screen.getByLabelText(/Título \*/i), { target: { value: 'Rey Eterno' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar canción' }));
    fireEvent.click(await screen.findByRole('button', { name: '+ Nuevo arreglo' }));
    fireEvent.change(screen.getByLabelText(/Contenido línea 1/i), {
      target: { value: '[C]Rey e[G]terno' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar arreglo' }));
    expect(await screen.findByText('Estrofa 1')).toBeDefined();

    fireEvent.click(screen.getAllByRole('button', { name: 'Setlists' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: '+ Nuevo setlist' }));
    fireEvent.change(screen.getByLabelText(/Nombre del setlist \*/i), {
      target: { value: 'Domingo Especial' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear setlist' }));
    fireEvent.click(await screen.findByRole('button', { name: '+ Añadir canción' }));
    fireEvent.click(await screen.findByRole('button', { name: /Rey Eterno/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Añadir al setlist' }));
    expect(await screen.findByText(/1\. Rey Eterno/i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Congelar instantánea local' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar instantánea local' }));
    expect(await screen.findByText(/Instantánea local v1 congelada e inmutable/i)).toBeDefined();

    // 4. Agenda: crear servicio con función requerida Piano y versión concreta del setlist
    fireEvent.click(screen.getAllByRole('button', { name: 'Agenda' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: '+ Nuevo servicio' }));
    fireEvent.change(screen.getByLabelText(/Título \*/i), { target: { value: 'Culto Central' } });
    fireEvent.change(screen.getByLabelText(/Fecha \*/i), { target: { value: '2026-12-20' } });
    const setlistOption = await screen.findByRole('option', { name: 'Domingo Especial' });
    fireEvent.change(screen.getByLabelText(/Setlist asociado/i), {
      target: { value: (setlistOption as HTMLOptionElement).value },
    });
    const versionOption = await screen.findByRole('option', { name: /v1 · Instantánea local/i });
    fireEvent.change(screen.getByLabelText(/Versión concreta del setlist/i), {
      target: { value: (versionOption as HTMLOptionElement).value },
    });
    fireEvent.change(screen.getByLabelText('Nueva función requerida'), {
      target: { value: 'Piano' },
    });
    fireEvent.click(screen.getByRole('button', { name: '+ Añadir función' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar servicio' }));

    expect(await screen.findByRole('heading', { name: 'Culto Central' })).toBeDefined();
    expect(screen.getByText(/Faltan 1 por asignar/i)).toBeDefined();

    // 5. Asignar Carlos Vega a Piano y registrar respuesta Tentativa -> Aceptar
    fireEvent.click(screen.getByRole('button', { name: 'Asignar integrante' }));
    expect(await screen.findByText(/Faltan 1 por confirmar/i)).toBeDefined();

    fireEvent.click(await screen.findByRole('button', { name: 'Tentativa' }));
    expect(await screen.findByText(/Historial de respuestas \(1\)/i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Aceptar' }));
    expect(await screen.findByText(/Historial de respuestas \(2\)/i)).toBeDefined();
    expect(screen.getByText('Cubierta')).toBeDefined();

    // 6. Cancelar servicio y verificar conservación de historial y vista cronológica
    await waitFor(() => expect(server.services.size).toBeGreaterThan(0), { timeout: 10000 });
    fireEvent.click(screen.getByRole('button', { name: /Cancelar servicio/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar cancelación' }));
    expect(await screen.findByText(/Servicio cancelado. Se conservó el historial/i)).toBeDefined();
    expect(screen.getByText(/Historial de respuestas \(2\)/i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: '← Volver a la agenda' }));
    fireEvent.click(await screen.findByRole('tab', { name: /Vista cronológica/i }));
    expect(await screen.findByText('Culto Central')).toBeDefined();
  });
});
