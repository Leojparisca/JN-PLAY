import { describe, expect, it } from 'vitest';
import { canPerformPermissionAction } from '../src/domain/permissions';
import { vapidKeyBytes, pushAvailability } from '../src/infrastructure/pwa/pushNotifications';
import { monthlyInsights, replacementCandidates, smartAlerts } from '../src/domain/teamInsights';
import { Assignment, Membership, Service } from '../src/domain/models';
import { openDB } from 'idb';
import { getJnPlayDb } from '../src/infrastructure/idb/db';
import { createTeamActivityService } from '../src/application/teamActivityService';
import { BACKUP_STORE_NAMES, validateAndNormalizeBackup } from '../src/domain/backup';

const member = (rol: Membership['rol'], id = 'm'): Membership => ({
  id, team_id: 't', user_id: id, rol, estado: 'activa', origen: 'invitacion',
  revision: 1, created_at: '', updated_at: '',
});
describe('Actividad del equipo', () => {
  it('reserva la asistencia a administradores y líderes', () => {
    for (const role of ['administrador','lider','director_musical','integrante'] as const) {
      expect(canPerformPermissionAction('attendance:manage', { membership: member(role) }))
        .toBe(role === 'administrador' || role === 'lider');
    }
    expect(canPerformPermissionAction('attendance:read', { membership: member('integrante'), targetMembershipId: 'm' })).toBe(true);
    expect(canPerformPermissionAction('attendance:read', { membership: member('integrante'), targetMembershipId: 'other' })).toBe(false);
  });
  it('calcula carga consecutiva y ordena reemplazos disponibles', () => {
    const services = [1,2,3].map(n => ({ id: String(n), team_id: 't', tipo_evento: 'servicio',
      fecha: `2026-12-0${n}`, hora_inicio: '09:00', estado: 'confirmado' } as Service));
    const assignments = services.map(s => ({ id: s.id, service_id: s.id, team_id: 't',
      membership_id: 'm', estado: 'aceptada' } as Assignment));
    expect(monthlyInsights('2026-12', 'm', { services, assignments, participations: [], attendance: [], checks: [] }).overload).toBe(true);
    const candidates = replacementCandidates([{ membership: member('integrante'), perfiles: [] },
      { membership: member('integrante','other'), perfiles: [] }], services[0], 'Piano', { services, assignments });
    expect(candidates[0].membership.id).toBe('other');
  });
  it('cuenta confirmaciones de todos los tipos y asistencia desde el pase de lista', () => {
    const services = (['servicio','evento_especial','ensayo','ensayo'] as const).map((tipo_evento, i) => ({
      id: String(i), team_id: 't', tipo_evento, fecha: '2026-12-10', hora_inicio: '09:00',
      estado: i === 1 ? 'cancelado' : 'confirmado',
    } as Service));
    const assignments = services.slice(0, 3).map(s => ({
      id: s.id, service_id: s.id, team_id: 't', membership_id: 'm', estado: 'aceptada',
    } as Assignment));
    const attendance = ['2','3'].map(service_id => ({ service_id, membership_id: 'm', estado: 'tardanza' as const }));
    expect(monthlyInsights('2026-12', 'm', { services, assignments, attendance: attendance as never,
      checks: [], participations: [] })).toMatchObject({ confirmed: 2, attended: 2, punctual: 0 });
  });
  it('convierte VAPID y degrada sin configuración', () => {
    expect([...vapidKeyBytes('AQID-_8')]).toEqual([1,2,3,251,255]);
    expect(pushAvailability(null)).toBe('unconfigured');
    expect(pushAvailability('AQID')).toBe('unsupported');
  });
  it('calcula constancia, apoyo y respuestas sin clasificaciones competitivas', () => {
    const services = [1,2,3].map(n => ({ id: String(n), team_id: 't', tipo_evento: n < 3 ? 'ensayo' : 'servicio',
      fecha: `2026-12-0${n}`, hora_inicio: '09:00', estado: 'finalizado' } as Service));
    const assignments = services.map(s => ({ id: s.id, service_id: s.id, team_id: 't', membership_id: 'm',
      estado: 'aceptada', reemplaza_a_assignment_id: s.id === '3' ? 'original' : null } as Assignment));
    const attendance = ['1','2'].map(id => ({ id, team_id: 't', service_id: id, membership_id: 'm',
      estado: id === '1' ? 'presente' as const : 'tardanza' as const, registrado_por: 'm', registrado_en: '', revision: 1, updated_at: '' }));
    const data = { services, assignments, attendance, checks: [], participations: [{ id: 'p', assignment_id: '3',
      service_id: '3', team_id: 't', membership_id: 'm', respuesta: 'aceptado' as const, es_respuesta_vigente: true, respondida_en: '' }] };
    const stats = monthlyInsights('2026-12', 'm', data);
    expect(stats).toMatchObject({ attended: 2, punctual: 1, ministered: 1, replacements: 1,
      constancia_ensayos: true, apoyo_equipo: true, respuesta_rapida: true });
    const alerts = smartAlerts(new Date(2026, 11, 5), member('integrante'), data, [], {});
    expect(alerts.map(a => a.kind)).toEqual(expect.arrayContaining(['consistency','support','quick_response']));
  });
  it('normaliza respaldos v6 sin almacenes nuevos', async () => {
    const stores = Object.fromEntries(BACKUP_STORE_NAMES.filter(n => !['rehearsal_attendance','song_practice_checks','monthly_schedule_proposals'].includes(n)).map(n => [n, []]));
    const result = await validateAndNormalizeBackup(JSON.stringify({ format_id: 'jn-play-backup', format_version: 1,
      schema_version: 6, stores, integrity: { algorithm: 'none', digest_hex: null } }), 7);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.normalized.stores.song_practice_checks).toEqual([]);
  });
  it('actualiza v6 a v7 y conserva escrituras y cola offline', async () => {
    const name = 'activity-upgrade-' + crypto.randomUUID();
    const old = await openDB(name, 6, { upgrade(db) {
      for (const store of ['songs', 'memberships', 'services', 'pending_sync_operations']) db.createObjectStore(store, { keyPath: 'id' });
    } });
    await old.put('songs', { id: 'old', titulo: 'Conservada' });
    old.close();
    const db = await getJnPlayDb(name);
    expect((await db.get('songs', 'old'))?.titulo).toBe('Conservada');
    const admin = member('administrador');
    await db.put('memberships', admin);
    await db.put('services', { id: 'ensayo', team_id: 't', tipo_evento: 'ensayo' } as Service);
    const row = await createTeamActivityService(name).attendance(admin, 'ensayo', admin.id, 'presente');
    expect((await db.get('rehearsal_attendance', row.id))?.estado).toBe('presente');
    expect((await db.getAll('pending_sync_operations')).some(op => op.entidad_id === row.id)).toBe(true);
    db.close();
  });
  it('guarda práctica y cambios de práctica en la cola sin conexión', async () => {
    const name = 'practice-offline-' + crypto.randomUUID();
    const db = await getJnPlayDb(name);
    const m = member('integrante');
    await db.put('services', { id: 's', team_id: 't', setlist_version_id: 'v' } as Service);
    await db.put('songs', { id: 'song', team_id: 't' } as never);
    await db.put('assignments', { id: 'a', service_id: 's', team_id: 't', membership_id: 'm', estado: 'aceptada' } as Assignment);
    await db.put('setlist_version_items', { id: 'i', setlist_version_id: 'v', song_id: 'song' } as never);
    const activity = createTeamActivityService(name);
    const first = await activity.practice(m, 's', 'song', true);
    const second = await activity.practice(m, 's', 'song', false);
    expect(second.id).toBe(first.id);
    expect((await db.get('song_practice_checks', first.id))?.practicada).toBe(false);
    const ops = await db.getAll('pending_sync_operations');
    expect(ops.map(o => o.revision_base).sort()).toEqual([0, 1]);
    await expect(activity.practice(m, 's', 'other-song', true)).rejects.toThrow();
    db.close();
  });
});
