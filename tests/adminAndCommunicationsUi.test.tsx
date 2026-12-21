import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createAdminAndBackupService } from '../src/application/adminAndBackupService';
import { AppShell } from '../src/ui/components/AppShell';
import { InMemoryRemoteProtocolServer } from './helpers/remoteProtocolHarness';
import { createCommunicationsAndAuditRepositories } from '../src/infrastructure/idb/communicationsAndAuditRepository';
import { createIndexedDbRepositories } from '../src/infrastructure/idb/repositories';

function uniqueDb(label: string): string {
  return `jn-play-f35-ui-${label}-${Math.random().toString(36).slice(2, 10)}`;
}

describe('Fase 3.5 - Interfaz de Comunicaciones, Administración, Auditoría y Respaldos', () => {
  it('permite gestionar anuncios, notificaciones, configuración de equipo, auditoría y validación de respaldo', async () => {
    const dbName = uniqueDb('admin-comm');
    if (!URL.createObjectURL) {
      Object.defineProperty(URL, 'createObjectURL', {
        writable: true,
        value: vi.fn(() => 'blob:mock-backup'),
      });
    }
    if (!URL.revokeObjectURL) {
      Object.defineProperty(URL, 'revokeObjectURL', {
        writable: true,
        value: vi.fn(),
      });
    }

    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Admin', 'admin@team.test', 'password123');
    const gateway = server.createDeviceGateway('admin@team.test');
    await gateway.createRemoteTeamWithAdmin({ id: crypto.randomUUID(), nombre: 'Equipo Local 3.5' });
    render(<AppShell dbName={dbName} remoteGateway={gateway} />);
    expect((await screen.findAllByText(/Equipo Local 3\.5/i)).length).toBeGreaterThan(0);

    // 2. Crear una canción para comprobar contador real en Administración
    fireEvent.click(screen.getAllByRole('button', { name: 'Canciones' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva canción' }));
    fireEvent.change(screen.getByLabelText(/Título \*/i), {
      target: { value: 'Santo por Siempre' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar canción' }));
    expect(await screen.findByRole('heading', { name: 'Santo por Siempre' })).toBeDefined();

    // 3. Abrir Administración y respaldos desde el menú del avatar
    fireEvent.click(screen.getAllByRole('button', { name: 'Mi cuenta y perfil' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Administración y respaldos' }));
    expect(
      await screen.findByRole('heading', { name: /Contadores reales del equipo: Equipo Local 3\.5/i }),
    ).toBeDefined();
    expect(screen.getByText(/Riesgo de pérdida de datos locales/i)).toBeDefined();

    // 4. Editar configuración del equipo
    fireEvent.click(screen.getByRole('tab', { name: 'Configuración del equipo' }));
    fireEvent.change(await screen.findByLabelText(/Nombre del equipo \*/i), {
      target: { value: 'Equipo Local Editado' },
    });
    fireEvent.change(screen.getByLabelText(/Dirección \/ sede/i), {
      target: { value: 'Templo Central' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    expect(
      await screen.findByText(/Configuración del equipo actualizada oficialmente/i),
    ).toBeDefined();

    // 5. Ir a Comunicaciones -> crear anuncio vigente -> verificar notificación y marcar como leída
    fireEvent.click(screen.getByRole('tab', { name: /Comunicaciones/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Nuevo anuncio' }));
    fireEvent.change(screen.getByLabelText(/Título \*/i), {
      target: { value: 'Ensayo confirmado sábado' },
    });
    fireEvent.change(screen.getByLabelText(/Contenido \*/i), {
      target: { value: 'Traer cifrados actualizados.' },
    });
    fireEvent.change(screen.getByLabelText(/Visible desde \*/i), {
      target: { value: '2026-01-01T08:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar anuncio' }));

    expect(await screen.findByRole('heading', { name: 'Ensayo confirmado sábado' })).toBeDefined();
    expect(await screen.findByText(/Anuncio local: Ensayo confirmado sábado/i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Marcar como leída' }));
    await waitFor(() => {
      expect(screen.getByText(/Bandeja de notificaciones locales \(0 sin leer\)/i)).toBeDefined();
    });

    // 6. Verificar historial de actividad (append-only)
    fireEvent.click(screen.getByRole('tab', { name: /Actividad/i }));
    expect(await screen.findByText('anuncio_creado')).toBeDefined();
    expect(server.auditEvents.some(e => e.accion === 'equipo_configuracion_actualizada_remota')).toBe(true);

    // 7. Respaldos: generar exportación y probar validación de archivo en UI
    fireEvent.click(screen.getByRole('tab', { name: 'Respaldos y restauración' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Descargar respaldo JSON' }));
    expect(await screen.findByText(/Archivo generado \(jn-play-backup-/i)).toBeDefined();

    // Preparar respaldo válido desde el servicio para probar vista previa y confirmación en UI
    const repos = createIndexedDbRepositories(dbName);
    const commRepos = createCommunicationsAndAuditRepositories(dbName);
    const adminSvc = createAdminAndBackupService(
      repos.teamRepo,
      commRepos.backupRepo,
      commRepos.auditRepo,
    );
    const snapshot = await adminSvc.generateBackup(null);

    const fileInput = screen.getByLabelText(/Seleccionar archivo JSON de respaldo/i);
    const badFile = {
      name: 'danado.json',
      text: async () => '{corrupto',
    } as unknown as File;
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(await screen.findByText(/no puede restaurarse/i)).toBeDefined();

    const goodFile = {
      name: snapshot.filename,
      text: async () => snapshot.json,
    } as unknown as File;
    fireEvent.change(fileInput, { target: { files: [goodFile] } });
    expect(await screen.findByText(new RegExp(`Respaldo válido \\(${snapshot.filename}\\)`))).toBeDefined();

    fireEvent.click(
      screen.getByRole('button', { name: '1. Descargar respaldo de seguridad actual' }),
    );
    expect(
      await screen.findByRole('button', { name: 'Respaldo de seguridad generado ✓' }),
    ).toBeDefined();
    const ackCheckbox = screen.getByRole('checkbox');
    fireEvent.click(ackCheckbox);
    fireEvent.click(screen.getByRole('button', { name: '2. Continuar con confirmación final' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar restauración definitiva' }));

    expect(await screen.findByText(/Restauración completada/i)).toBeDefined();
  });
});
