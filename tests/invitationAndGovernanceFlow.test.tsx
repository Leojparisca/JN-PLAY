import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createAuthAndGovernanceService } from '../src/application/authAndGovernanceService';
import { canPerformPermissionAction } from '../src/domain/permissions';
import {
  buildInvitationUrl,
  classifyInvitationError,
  extractInvitationToken,
} from '../src/domain/syncAndConflict';
import { createCommunicationsAndAuditRepositories } from '../src/infrastructure/idb/communicationsAndAuditRepository';
import { createIndexedDbRepositories } from '../src/infrastructure/idb/repositories';
import { createSetlistRepositories } from '../src/infrastructure/idb/setlistRepository';
import { createSyncAndResourceRepositories } from '../src/infrastructure/idb/syncAndResourceRepository';
import { clearPendingInviteToken } from '../src/infrastructure/preferences/pendingInvite';
import { AppShell } from '../src/ui/components/AppShell';
import { InMemoryRemoteProtocolServer } from './helpers/remoteProtocolHarness';

function uniqueDb(label: string) {
  return `jn-play-inv-${label}-${Math.random().toString(36).slice(2, 10)}`;
}

function makeServices(dbName: string) {
  const repos = createIndexedDbRepositories(dbName);
  const setlistRepos = createSetlistRepositories(dbName);
  const commAndAudit = createCommunicationsAndAuditRepositories(dbName);
  const syncAndResource = createSyncAndResourceRepositories(dbName);
  const authService = createAuthAndGovernanceService({
    teamRepo: repos.teamRepo,
    setlistRepo: setlistRepos.setlistRepo,
    setlistVersionRepo: setlistRepos.setlistVersionRepo,
    syncRepo: syncAndResource,
    backupRepo: commAndAudit.backupRepo,
    auditRepo: commAndAudit.auditRepo,
  });
  return { repos, authService, syncAndResource };
}

afterEach(() => {
  cleanup();
  clearPendingInviteToken();
  window.history.replaceState({}, '', '/');
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    value: true,
  });
});

describe('Normalización de enlaces/tokens y clasificación de errores', () => {
  it('extrae el token desde URL completa, hash query, espacios y mayúsculas hex', () => {
    const raw = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718';
    const url = buildInvitationUrl(raw, 'https://jnplay.app');
    expect(url).toBe(`https://jnplay.app/?invite=${raw}`);
    expect(extractInvitationToken(`  ${url.toUpperCase()}  `)).toBe(raw);
    expect(extractInvitationToken(`https://jnplay.app/#inicio?invite=${raw}`)).toBe(raw);
    expect(extractInvitationToken(`  ${raw.toUpperCase()}  `)).toBe(raw);
  });

  it('clasifica errores específicos sin usar "código inválido" genérico', () => {
    expect(classifyInvitationError('La invitación ha expirado.').kind).toBe('expired');
    expect(classifyInvitationError('Invitación ya consumida o revocada.').kind).toBe('used_by_other');
    expect(classifyInvitationError('Invitación restringida a otro correo.').kind).toBe('email_mismatch');
    expect(classifyInvitationError('Ya tienes una membresía activa en este equipo.').kind).toBe(
      'already_active',
    );
  });
});

describe('Escenarios 1–8: Cuentas, Invitaciones, Solicitudes, Roles, Aislamiento y Sync Automática', () => {
  it('Escenario 1 y 3: usuario nuevo abre ?invite=, se registra preservando redirección, reabre el enlace (sin error falso) y Admin aprueba con nombre real', async () => {
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Pastor Admin', 'admin@iglesia.org', 'claveSegura123');
    const adminGw = server.createDeviceGateway('admin@iglesia.org');

    const adminDb = uniqueDb('admin1');
    const adminView = render(<AppShell dbName={adminDb} remoteGateway={adminGw} />);

    // Admin crea su equipo remoto desde Onboarding o Mi cuenta
    fireEvent.click(await screen.findByRole('button', { name: 'Tengo una invitación o cuenta' }));
    fireEvent.change(await screen.findByLabelText(/Nombre del equipo/i), {
      target: { value: 'Alabanza Norte' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear equipo' }));
    expect(await screen.findByText(/Equipo "Alabanza Norte" creado/i)).toBeDefined();

    // Admin va a Equipo e invita con enlace
    fireEvent.click(screen.getAllByRole('button', { name: 'Equipo' })[0]);
    fireEvent.click(await screen.findByRole('tab', { name: /Invitar y solicitudes/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Invitar integrante' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Generar enlace de invitación' }));

    const linkInput = (await screen.findByLabelText(/Enlace de invitación/i)) as HTMLInputElement;
    expect(linkInput.value).toContain('?invite=');
    const inviteToken = extractInvitationToken(linkInput.value);
    expect(inviteToken.length).toBe(48);

    adminView.unmount();

    // --- Usuario nuevo abre la app directamente desde la URL con ?invite= ---
    window.history.replaceState({}, '', `/?invite=${inviteToken}`);
    const guestGw = server.createDeviceGateway();
    const guestDb = uniqueDb('guest1');
    const guestView = render(<AppShell dbName={guestDb} remoteGateway={guestGw} />);

    // Se muestra preview claro del equipo antes de registrarse
    expect(await screen.findByText(/Te invitaron a unirte a "Alabanza Norte"/i)).toBeDefined();

    // Se registra como nueva cuenta (con verificación de correo requerida)
    fireEvent.click(screen.getByRole('radio', { name: 'Crear cuenta' }));
    fireEvent.change(await screen.findByLabelText(/Tu nombre completo \*/i), {
      target: { value: 'Sofía Músico' },
    });
    fireEvent.change(screen.getByLabelText(/Correo electrónico \*/i), {
      target: { value: 'sofia@iglesia.org' },
    });
    fireEvent.change(screen.getByLabelText(/Contraseña \*/i), {
      target: { value: 'claveSofia123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    expect(
      await screen.findByText(/el enlace de invitación seguirá guardado para completar tu ingreso/i),
    ).toBeDefined();

    // Confirmamos que el correo de verificación apuntó a ?invite=<token>
    const storedSofia = server.accountsByEmail.get('sofia@iglesia.org');
    expect(storedSofia?.lastEmailRedirectTo).toContain(`invite=${inviteToken}`);

    // Simula confirmación de correo y recarga volviendo con la sesión iniciada
    server.verifyRegisteredAccount('sofia@iglesia.org');
    guestView.unmount();

    const guestViewAfterConfirm = render(<AppShell dbName={guestDb} remoteGateway={guestGw} />);
    fireEvent.change(await screen.findByLabelText(/Correo electrónico \*/i), {
      target: { value: 'sofia@iglesia.org' },
    });
    fireEvent.change(screen.getByLabelText(/Contraseña \*/i), {
      target: { value: 'claveSofia123' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: 'Iniciar sesión' })[0]);
    expect(await screen.findByText('Sesión iniciada correctamente.')).toBeDefined();

    // Envía solicitud de ingreso desde el banner de invitación conservada
    fireEvent.click(await screen.findByRole('button', { name: 'Enviar mi solicitud de ingreso' }));
    expect(await screen.findByText(/¡Solicitud enviada!/i)).toBeDefined();
    expect((await screen.findAllByText('Pendiente de aprobación')).length).toBeGreaterThan(0);

    // ESCENARIO 3 (Reproducción exacta del bug reportado): Sofía vuelve a abrir el MISMO enlace con ?invite=
    guestViewAfterConfirm.unmount();
    window.history.replaceState({}, '', `/?invite=${inviteToken}`);
    const guestRetryView = render(<AppShell dbName={guestDb} remoteGateway={guestGw} />);
    expect(
      await screen.findByText(/Tu solicitud para "Alabanza Norte" ya fue enviada/i),
    ).toBeDefined();
    expect(screen.queryByText(/código inválido/i)).toBeNull();
    guestRetryView.unmount();

    // --- Admin abre Equipo y ve Solicitudes pendientes con el nombre real ("Sofía Músico") ---
    window.history.replaceState({}, '', '/');
    const adminReviewView = render(<AppShell dbName={adminDb} remoteGateway={adminGw} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Equipo' }))[0]);
    fireEvent.click(await screen.findByRole('tab', { name: /Invitar y solicitudes/i }));
    expect((await screen.findAllByText('Sofía Músico')).length).toBeGreaterThan(0);

    const roleSelect = (await screen.findByLabelText('Rol al aprobar')) as HTMLSelectElement;
    fireEvent.change(roleSelect, { target: { value: 'director_musical' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar' }));

    expect(
      await screen.findByText(/Sofía Músico ahora forma parte del equipo como Director musical/i),
    ).toBeDefined();
    adminReviewView.unmount();

    // --- Sofía recarga la app y ya entra al equipo con acceso real ---
    const guestFinalView = render(<AppShell dbName={guestDb} remoteGateway={guestGw} />);
    await waitFor(async () => {
      expect((await screen.findAllByText(/Alabanza Norte/i)).length).toBeGreaterThan(0);
      expect((await screen.findAllByText(/Director musical/i)).length).toBeGreaterThan(0);
    });
    guestFinalView.unmount();
  });

  it('Escenarios 2, 4 y 5: usuario existente normaliza código con mayúsculas/espacios, distingue expirada, revocada, usada por otro, inexistente y miembro ya activo', async () => {
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Admin Base', 'admin2@iglesia.org', 'claveSegura123');
    server.registerVerifiedAccount('Pedro Existente', 'pedro@iglesia.org', 'clavePedro123');
    server.registerVerifiedAccount('Otro Usuario', 'otro@iglesia.org', 'claveOtro123');

    const adminGw = server.createDeviceGateway('admin2@iglesia.org');
    const pedroGw = server.createDeviceGateway('pedro@iglesia.org');
    const otroGw = server.createDeviceGateway('otro@iglesia.org');

    const adminSvc = makeServices(uniqueDb('s2-admin'));
    const pedroSvc = makeServices(uniqueDb('s2-pedro'));
    const otroSvc = makeServices(uniqueDb('s2-otro'));

    const created = await adminSvc.authService.createRemoteTeamAndSelect(adminGw, true, {
      nombre: 'Equipo Central',
    });

    // Invitación válida usada por Pedro con espacios y mayúsculas dentro de una URL completa
    const validInv = await adminSvc.authService.createInvitationWithOneTimeToken(adminGw, true, {
      teamId: created.team.id,
      rolSugerido: 'integrante',
      expiresInHours: 48,
      actorMembership: created.membership,
    });
    const dirtyUrl = `   https://jnplay.app/?invite=${validInv.rawToken.toUpperCase()}   `;
    const pedroJoin = await pedroSvc.authService.joinWithInvitationToken(pedroGw, true, dirtyUrl);
    expect(pedroJoin.outcome).toBe('request_created');

    // Escenario 4a: Otro usuario intenta la invitación ya aceptada por Pedro -> 'used_by_other'
    const otroTry = await otroSvc.authService.joinWithInvitationToken(otroGw, true, validInv.rawToken);
    expect(otroTry.outcome).toBe('used_by_other');

    // Admin aprueba a Pedro -> Escenario 5: Pedro abre otro enlace del mismo equipo -> 'already_active'
    await adminSvc.authService.reviewJoinRequest(adminGw, true, {
      request: pedroJoin.result!.join_request,
      approve: true,
      rolAsignado: 'integrante',
      actorMembership: created.membership,
    });
    const secondInv = await adminSvc.authService.createInvitationWithOneTimeToken(adminGw, true, {
      teamId: created.team.id,
      rolSugerido: 'integrante',
      expiresInHours: 48,
      actorMembership: created.membership,
    });
    const pedroAlreadyActive = await pedroSvc.authService.joinWithInvitationToken(
      pedroGw,
      true,
      secondInv.rawToken,
    );
    expect(pedroAlreadyActive.outcome).toBe('already_active');

    // Escenario 4b: Revocada -> 'revoked'
    await adminSvc.authService.revokeInvitation(adminGw, true, secondInv.invitation, created.membership);
    const revPreview = await otroSvc.authService.joinWithInvitationToken(otroGw, true, secondInv.rawToken);
    expect(revPreview.outcome).toBe('revoked');

    // Escenario 4c: Expirada -> 'expired'
    const expInv = await adminSvc.authService.createInvitationWithOneTimeToken(adminGw, true, {
      teamId: created.team.id,
      rolSugerido: 'integrante',
      expiresInHours: 1,
      actorMembership: created.membership,
    });
    server.invitations.get(expInv.invitation.id)!.expira_en = new Date(Date.now() - 60_000).toISOString();
    const expTry = await otroSvc.authService.joinWithInvitationToken(otroGw, true, expInv.rawToken);
    expect(expTry.outcome).toBe('expired');

    // Escenario 4d: Inexistente -> 'not_found'
    const missingTry = await otroSvc.authService.joinWithInvitationToken(otroGw, true, 'deadbeef'.repeat(6));
    expect(missingTry.outcome).toBe('not_found');
  });

  it('Escenario 6 y 7: verifica permisos de los 4 roles, impide autoaprobación/autoescalación y aísla Equipos A y B', async () => {
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Admin A', 'adminA@iglesia.org', 'claveSegura123');
    server.registerVerifiedAccount('Integrante A', 'intA@iglesia.org', 'claveSegura123');
    server.registerVerifiedAccount('Admin B', 'adminB@iglesia.org', 'claveSegura123');

    const gwAdminA = server.createDeviceGateway('adminA@iglesia.org');
    const gwIntA = server.createDeviceGateway('intA@iglesia.org');
    const gwAdminB = server.createDeviceGateway('adminB@iglesia.org');

    const svcAdminA = makeServices(uniqueDb('r-adminA'));
    const svcIntA = makeServices(uniqueDb('r-intA'));
    const svcAdminB = makeServices(uniqueDb('r-adminB'));

    const teamA = await svcAdminA.authService.createRemoteTeamAndSelect(gwAdminA, true, {
      nombre: 'Equipo A',
    });
    const teamB = await svcAdminB.authService.createRemoteTeamAndSelect(gwAdminB, true, {
      nombre: 'Equipo B',
    });

    const invA = await svcAdminA.authService.createInvitationWithOneTimeToken(gwAdminA, true, {
      teamId: teamA.team.id,
      rolSugerido: 'integrante',
      expiresInHours: 48,
      actorMembership: teamA.membership,
    });
    const intJoin = await svcIntA.authService.joinWithInvitationToken(gwIntA, true, invA.rawToken);

    // Integrante NO puede autoaprobarse ni consultar gobernanza de Equipo A o B
    await expect(
      gwIntA.reviewJoinRequest({
        join_request_id: intJoin.result!.join_request.id,
        approve: true,
        rol_asignado: 'administrador',
      }),
    ).rejects.toThrow(/RLS|Administrador/i);

    await expect(gwIntA.listTeamGovernance(teamA.team.id)).rejects.toThrow(/RLS|Administrador/i);

    // Admin A aprueba como Integrante
    const approved = await svcAdminA.authService.reviewJoinRequest(gwAdminA, true, {
      request: intJoin.result!.join_request,
      approve: true,
      rolAsignado: 'integrante',
      actorMembership: teamA.membership,
    });

    // Verifica permisos positivos/negativos por rol
    const intMem = approved.membership!;
    expect(canPerformPermissionAction('song:read', { membership: intMem })).toBe(true);
    expect(canPerformPermissionAction('song:write', { membership: intMem })).toBe(false);
    expect(canPerformPermissionAction('team:invite', { membership: intMem })).toBe(false);

    const dirMem = { ...intMem, rol: 'director_musical' as const };
    expect(canPerformPermissionAction('setlist:publish_official', { membership: dirMem })).toBe(true);
    expect(canPerformPermissionAction('team:manage_members', { membership: dirMem })).toBe(false);

    const lidMem = { ...intMem, rol: 'lider' as const };
    expect(canPerformPermissionAction('song:read', { membership: lidMem })).toBe(true);
    expect(canPerformPermissionAction('song:write', { membership: lidMem })).toBe(false);
    expect(canPerformPermissionAction('team:invite', { membership: lidMem })).toBe(false);

    // Integrante no puede autoescalarse a Administrador
    await expect(
      gwIntA.updateMembershipAccess({
        membership_id: intMem.id,
        new_rol: 'administrador',
        new_estado: 'activa',
      }),
    ).rejects.toThrow(/RLS|Administrador/i);

    // Escenario 7: Admin A no puede ver gobernanza ni solicitudes de Equipo B
    await expect(gwAdminA.listTeamGovernance(teamB.team.id)).rejects.toThrow(/RLS/i);
  });

  it('Escenario 8: modo offline guarda cambio pendiente y al volver la conexión sincroniza automáticamente hasta "Al día"', async () => {
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Líder Sync', 'lider@iglesia.org', 'claveSegura123');
    const gw = server.createDeviceGateway('lider@iglesia.org');
    await gw.createRemoteTeamWithAdmin({ id: crypto.randomUUID(), nombre: 'Equipo Sync Auto' });

    const dbName = uniqueDb('esc8-sync');
    render(<AppShell dbName={dbName} remoteGateway={gw} />);

    // Espera estado inicial conectado (sincronización silenciosa en Inicio)
    await waitFor(async () => {
      expect((await screen.findAllByText(/Equipo Sync Auto/i)).length).toBeGreaterThan(0);
      expect(screen.queryByText('Sin conexión')).toBeNull();
    });

    // Simula pérdida de conexión
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    await waitFor(async () => {
      expect(await screen.findAllByText('Sin conexión')).toBeTruthy();
    });

    // Crea canción sin conexión -> queda guardada localmente en cola pendiente
    fireEvent.click(screen.getAllByRole('button', { name: 'Canciones' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva canción' }));
    fireEvent.change(await screen.findByLabelText(/^Título/i), {
      target: { value: 'Canto Creado Offline' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar canción' }));
    expect((await screen.findAllByText('Canto Creado Offline')).length).toBeGreaterThan(0);
    expect(server.songs.size).toBe(0);

    // Vuelve la conexión -> sincronización automática sin pulsar botones técnicos
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(
      () => {
        expect(server.songs.size).toBe(1);
        expect(screen.queryByText('Sin conexión')).toBeNull();
        expect(screen.queryByText(/pendiente/i)).toBeNull();
      },
      { timeout: 3000 },
    );
  });
});
