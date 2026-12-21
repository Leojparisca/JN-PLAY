import { describe, expect, it } from 'vitest';
import { createAgendaService } from '../src/application/agendaService';
import { createSyncEngineService } from '../src/application/syncEngineService';
import { createWorkspaceService } from '../src/application/workspaceService';
import {
  buildPersonalGreeting,
  buildWeekStrip,
  computeCountdownLabel,
} from '../src/domain/homeInsights';
import {
  Assignment,
  AssignmentWithHistory,
  Service,
  TeamMemberDetails,
} from '../src/domain/models';
import { detectVestimentaColors } from '../src/domain/vestimentaColors';
import { formatWeeklyScheduleWhatsApp } from '../src/domain/weeklyScheduleExport';
import { createCommunicationsAndAuditRepositories } from '../src/infrastructure/idb/communicationsAndAuditRepository';
import { createIndexedDbRepositories } from '../src/infrastructure/idb/repositories';
import { createSyncAndResourceRepositories } from '../src/infrastructure/idb/syncAndResourceRepository';
import { createTeamAndServiceRepositories } from '../src/infrastructure/idb/teamAndServiceRepository';
import { InMemoryRemoteProtocolServer } from './helpers/remoteProtocolHarness';

function makeService(overrides: Partial<Service> = {}): Service {
  return {
    id: overrides.id ?? 'svc-1',
    team_id: 'team-1',
    tipo_evento: 'servicio',
    titulo: overrides.titulo ?? 'Culto de Adoración',
    fecha: overrides.fecha ?? '2026-12-25',
    hora_inicio: overrides.hora_inicio ?? '19:00',
    funciones_requeridas: [],
    estado: 'planificado',
    revision: 1,
    created_at: '2026-12-21T10:00:00Z',
    updated_at: '2026-12-21T10:00:00Z',
    ...overrides,
  };
}

function makeAssign(name: string, funcion: string, estado: Assignment['estado'] = 'aceptada'): AssignmentWithHistory {
  const member: TeamMemberDetails = {
    user: {
      id: `u-${name}`,
      nombre: name,
      es_registro_local: false,
      created_at: '2026-12-21T10:00:00Z',
      updated_at: '2026-12-21T10:00:00Z',
    },
    membership: {
      id: `m-${name}`,
      user_id: `u-${name}`,
      team_id: 'team-1',
      rol: 'integrante',
      estado: 'activa',
      origen: 'creador',
      created_at: '2026-12-21T10:00:00Z',
      updated_at: '2026-12-21T10:00:00Z',
    },
    perfiles: [],
  };
  return {
    assignment: {
      id: `asg-${name}-${funcion}`,
      service_id: 'svc-1',
      team_id: 'team-1',
      membership_id: member.membership.id,
      funcion_musical: funcion,
      estado,
      revision: 1,
      created_at: '2026-12-21T10:00:00Z',
      updated_at: '2026-12-21T10:00:00Z',
    },
    member,
    participations: [],
  };
}

describe('UX Home Insights, Vestimenta, y Cronograma Semanal WhatsApp', () => {
  it('construye saludo personalizado según asignaciones de la semana', () => {
    expect(
      buildPersonalGreeting({
        displayName: 'Emily Gómez',
        assignments: [],
        referenceDateIso: '2026-12-21',
      }),
    ).toEqual({
      title: 'Hola Emily',
      highlight: 'Esta semana descansas.',
    });

    expect(
      buildPersonalGreeting({
        displayName: 'Emily Gómez',
        assignments: [
          {
            service: makeService({ fecha: '2026-12-25' }),
            funcion_musical: 'Coro',
          },
        ],
        referenceDateIso: '2026-12-21',
      }),
    ).toEqual({
      title: 'Hola Emily',
      highlight: 'Esta semana te toca el Viernes (Coro).',
    });

    expect(
      buildPersonalGreeting({
        displayName: 'Junior',
        assignments: [
          { service: makeService({ id: 's1', fecha: '2026-12-25' }), funcion_musical: 'Dirige' },
          { service: makeService({ id: 's2', fecha: '2026-12-27' }), funcion_musical: 'Teclado' },
        ],
        referenceDateIso: '2026-12-21',
      }),
    ).toEqual({
      title: 'Hola Junior',
      highlight: 'Esta semana sirves el Viernes y el Domingo.',
    });
  });

  it('arma la tira L-D y calcula el countdown correcto', () => {
    const strip = buildWeekStrip(
      '2026-12-21',
      [makeService({ id: 'svc-fri', fecha: '2026-12-25' })],
      [{ service: makeService({ id: 'svc-fri', fecha: '2026-12-25' }), funcion_musical: 'Coro' }],
    );
    expect(strip).toHaveLength(7);
    expect(strip[0]).toMatchObject({ letter: 'L', isToday: true, hasService: false });
    expect(strip[4]).toMatchObject({
      letter: 'V',
      dayNumber: 25,
      hasService: true,
      hasMyAssignment: true,
      firstServiceId: 'svc-fri',
    });

    expect(computeCountdownLabel('2026-12-21', '2026-12-21')).toBe('Hoy');
    expect(computeCountdownLabel('2026-12-22', '2026-12-21')).toBe('Mañana');
    expect(computeCountdownLabel('2026-12-25', '2026-12-21')).toBe('Faltan 4 días');
  });

  it('detecta colores en español priorizando azul marino sobre azul', () => {
    const colors = detectVestimentaColors('Blusa azul marino con pantalón blanco y jean');
    expect(colors.map((c) => c.label)).toEqual(['Blanco', 'Azul marino', 'Jean']);
    expect(detectVestimentaColors('')).toEqual([]);
  });

  it('formatea texto exacto para WhatsApp y omite campos vacíos', () => {
    const text = formatWeeklyScheduleWhatsApp({
      motto: 'Adorando en espíritu y verdad',
      items: [
        {
          service: makeService({
            titulo: 'Viernes de adoración',
            vestimenta: {
              mujeres: 'Azul marino + blanco',
              hombres: 'Negro + beige',
            },
          }),
          assignments: [
            makeAssign('Carlos', 'Director de Talkback'),
            makeAssign('Junior', 'Dirige'),
            makeAssign('Emily', 'Coro'),
            makeAssign('Ana', 'Coro'),
            makeAssign('Ausente', 'Coro', 'rechazada'),
          ],
          songs: ['Santo por Siempre', 'Tu Fidelidad'],
        },
        {
          service: makeService({ id: 'svc-2', titulo: 'Ensayo General', vestimenta: undefined }),
          assignments: [],
          songs: [],
        },
      ],
    });

    expect(text).toContain('*CRONOGRAMA DE LA SEMANA*\n> Adorando en espíritu y verdad');
    expect(text).toContain('*VIERNES DE ADORACIÓN*\n*Director de Talkback:* *Carlos*\n🔥 Dirige: Junior\n🎤 Coro: Emily, Ana\n🎶 | Santo por Siempre\n🎶 | Tu Fidelidad\n\n👕 UNIFORME:\n👩🏻 > Azul marino + blanco\n👨🏻 > Negro + beige');
    expect(text).not.toContain('Ausente');
    expect(text).toContain('*ENSAYO GENERAL*');
    // El segundo servicio no tiene uniforme, así que solo aparece 1 bloque UNIFORME:
    expect(text.match(/👕 UNIFORME:/g)?.length).toBe(1);
  });

  it('persiste Service.vestimenta en IndexedDB y lo sincroniza ida y vuelta con el servidor de protocolo', async () => {
    const dbA = `jn-vest-a-${Math.random().toString(36).slice(2, 8)}`;
    const dbB = `jn-vest-b-${Math.random().toString(36).slice(2, 8)}`;
    const server = new InMemoryRemoteProtocolServer();
    server.registerVerifiedAccount('Admin', 'admin@vest.test', 'clave123456');
    const gwA = server.createDeviceGateway('admin@vest.test');
    const gwB = server.createDeviceGateway('admin@vest.test');
    const createdTeam = await gwA.createRemoteTeamWithAdmin({
      id: crypto.randomUUID(),
      nombre: 'Equipo Vestimenta',
    });
    const appUser = await gwA.ensureAppUser();

    const reposA = createIndexedDbRepositories(dbA);
    const tsA = createTeamAndServiceRepositories(dbA);
    const commA = createCommunicationsAndAuditRepositories(dbA);
    const syncReposA = createSyncAndResourceRepositories(dbA);
    await syncReposA.upsertRemoteTeamMembershipCache([
      { team: createdTeam.team, membership: createdTeam.membership, appUser },
    ]);
    await createWorkspaceService(reposA.teamRepo, reposA.syncQueueRepo).selectActiveTeam(
      createdTeam.team.id,
    );

    const agendaA = createAgendaService(tsA.serviceRepo, tsA.assignmentRepo);
    const syncA = createSyncEngineService(syncReposA, commA.auditRepo);
    const svc = await agendaA.createService({
      team_id: createdTeam.team.id,
      tipo_evento: 'servicio',
      titulo: 'Domingo Mañana',
      fecha: '2026-12-27',
      hora_inicio: '10:00',
      funciones_requeridas: [],
      estado: 'planificado',
      vestimenta: {
        mujeres: 'Vino tinto + negro',
        hombres: 'Negro + blanco',
        nota: 'Sin tenis deportivos',
      },
    });
    expect(svc.vestimenta?.mujeres).toBe('Vino tinto + negro');

    const reportA = await syncA.synchronizeTeam(gwA, createdTeam.team.id, { isOnline: true });
    expect(reportA.pushedApplied).toBe(1);

    const tsB = createTeamAndServiceRepositories(dbB);
    const commB = createCommunicationsAndAuditRepositories(dbB);
    const syncReposB = createSyncAndResourceRepositories(dbB);
    await syncReposB.upsertRemoteTeamMembershipCache([
      { team: createdTeam.team, membership: createdTeam.membership, appUser },
    ]);
    const syncB = createSyncEngineService(syncReposB, commB.auditRepo);
    await syncB.synchronizeTeam(gwB, createdTeam.team.id, { isOnline: true });

    const pulled = await createAgendaService(tsB.serviceRepo, tsB.assignmentRepo).listServices(
      createdTeam.team.id,
    );
    expect(pulled).toHaveLength(1);
    expect(pulled[0].vestimenta).toEqual({
      mujeres: 'Vino tinto + negro',
      hombres: 'Negro + blanco',
      nota: 'Sin tenis deportivos',
    });
  });
});
