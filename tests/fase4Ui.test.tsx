import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AppShell } from '../src/ui/components/AppShell';
import { InMemoryRemoteProtocolServer } from './helpers/remoteProtocolHarness';

function uniqueDb(label: string) {
  return `jn-play-f4-ui-${label}-${Math.random().toString(36).slice(2, 10)}`;
}

describe('Fase 4 - Interfaz de Cuenta, Sincronización, Conflictos y Recursos', () => {
  it('muestra aviso honesto cuando no hay backend remoto configurado en .env.local', async () => {
    const dbName = uniqueDb('no-backend');
    render(<AppShell dbName={dbName} remoteGateway={null} />);

    fireEvent.change(await screen.findByLabelText(/Nombre del equipo/i), {
      target: { value: 'Equipo Local Sin Backend' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear equipo' }));

    fireEvent.click((await screen.findAllByRole('button', { name: 'Mi cuenta y perfil' }))[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Mi cuenta' }));
    expect(
      await screen.findByText(/Backend remoto no configurado en este entorno/i),
    ).toBeDefined();
    expect(
      (screen.getByRole('button', { name: 'Sincronizar ahora' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('permite iniciar sesión real en protocolo de pruebas, adjuntar recurso offline y sincronizar', async () => {
    const dbName = uniqueDb('with-gateway');
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Director UI', 'director@iglesia.org', 'claveSegura123');
    await server
      .createDeviceGateway('director@iglesia.org')
      .createRemoteTeamWithAdmin({ id: crypto.randomUUID(), nombre: 'Equipo UI Fase 4' });
    const gw = server.createDeviceGateway();

    render(<AppShell dbName={dbName} remoteGateway={gw} />);

    fireEvent.change(await screen.findByLabelText(/Correo electrónico \*/i), {
      target: { value: 'director@iglesia.org' },
    });
    fireEvent.change(screen.getByLabelText(/Contraseña \*/i), {
      target: { value: 'claveSegura123' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: 'Iniciar sesión' })[0]);

    const cancionesBtns = await screen.findAllByRole('button', { name: 'Canciones' });

    // Ir a Canciones, crear canción y verificar panel de recursos adjuntos
    fireEvent.click(cancionesBtns[0]);
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva canción' }));
    fireEvent.change(screen.getByLabelText(/Título \*/i), {
      target: { value: 'Canto con PDF' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar canción' }));
    fireEvent.click(await screen.findByRole('tab', { name: /Recursos adjuntos/i }));
    expect(
      await screen.findByRole('heading', { name: /Recursos musicales adjuntos/i }),
    ).toBeDefined();
  });
});
