import { Membership, MonthlyScheduleProposal, RehearsalAttendance, SongPracticeCheck } from '../domain/models';
import { canPerformPermissionAction } from '../domain/permissions';
import { generateId, getJnPlayDb } from '../infrastructure/idb/db';

type Activity = RehearsalAttendance | SongPracticeCheck | MonthlyScheduleProposal;
type Store = 'rehearsal_attendance' | 'song_practice_checks' | 'monthly_schedule_proposals';

// Save the row and its operation in one transaction so an offline change cannot be lost.
export function createTeamActivityService(dbName: string) {
  async function save(store: Store, row: Activity, type: 'rehearsal_attendance' | 'song_practice_check' | 'monthly_schedule_proposal') {
    const db = await getJnPlayDb(dbName);
    const tx = db.transaction([store, 'pending_sync_operations'], 'readwrite');
    const previous = await tx.objectStore(store).get(row.id);
    const base = previous?.revision ?? 0;
    const updated = { ...row, revision: base + 1, updated_at: new Date().toISOString() };
    const pending = (await tx.objectStore('pending_sync_operations').getAll())
      .filter(op => op.entidad_tipo === type && op.entidad_id === row.id && op.estado !== 'sincronizada')
      .sort((a, b) => b.revision_base - a.revision_base)[0];
    const actor = 'registrado_por' in row ? row.registrado_por : 'membership_id' in row ? row.membership_id : row.publicada_por;
    await tx.objectStore(store).put(updated as never);
    await tx.objectStore('pending_sync_operations').put({
      id: generateId(), team_id: row.team_id, actor_membership_id: actor,
      entidad_tipo: type, entidad_id: row.id, operacion: base ? 'update' : 'create',
      revision_base: base, payload: { ...updated }, estado: 'pendiente', created_at_local: updated.updated_at,
      dependencias: pending ? [pending.id] : undefined,
    });
    await tx.done;
    return updated;
  }
  return {
    async attendance(member: Membership, serviceId: string, target: string, estado: RehearsalAttendance['estado'], nota?: string) {
      if (!canPerformPermissionAction('attendance:manage', { membership: member })) throw new Error('Sin permiso de asistencia.');
      const db = await getJnPlayDb(dbName);
      const service = await db.get('services', serviceId);
      const targetMember = await db.get('memberships', target);
      if (service?.team_id !== member.team_id || service.tipo_evento !== 'ensayo' ||
          targetMember?.team_id !== member.team_id || targetMember.estado !== 'activa') throw new Error('Ensayo o integrante inválido.');
      const old = (await db.getAllFromIndex('rehearsal_attendance', 'by-service', serviceId)).find(r => r.membership_id === target);
      return save('rehearsal_attendance', {
        id: old?.id ?? generateId(), team_id: member.team_id, service_id: serviceId, membership_id: target,
        estado, nota, registrado_por: member.id, registrado_en: new Date().toISOString(),
        revision: old?.revision ?? 0, updated_at: '',
      }, 'rehearsal_attendance');
    },
    async practice(member: Membership, serviceId: string, songId: string, practicada: boolean) {
      if (!canPerformPermissionAction('profile:edit_own', { membership: member })) throw new Error('Sin permiso.');
      const db = await getJnPlayDb(dbName);
      const service = await db.get('services', serviceId);
      const song = await db.get('songs', songId);
      const assignments = await db.getAllFromIndex('assignments', 'by-service', serviceId);
      const items = service?.setlist_version_id ? await db.getAllFromIndex('setlist_version_items', 'by-version', service.setlist_version_id) : [];
      if (service?.team_id !== member.team_id || song?.team_id !== member.team_id ||
          !items.some(i => i.song_id === songId) ||
          !assignments.some(a => a.membership_id === member.id && a.estado !== 'cancelada_admin' && a.estado !== 'rechazada')) throw new Error('Servicio no asignado.');
      const old = (await db.getAllFromIndex('song_practice_checks', 'by-service', serviceId))
        .find(r => r.membership_id === member.id && r.song_id === songId);
      return save('song_practice_checks', { id: old?.id ?? generateId(), team_id: member.team_id,
        service_id: serviceId, song_id: songId, membership_id: member.id, practicada,
        practicada_en: practicada ? new Date().toISOString() : null, revision: old?.revision ?? 0, updated_at: '',
      }, 'song_practice_check');
    },
    async publishMonth(member: Membership, month: string) {
      if (!canPerformPermissionAction('service:write', { membership: member }) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
        throw new Error('Mes o permisos inválidos.');
      const db = await getJnPlayDb(dbName);
      const old = (await db.getAllFromIndex('monthly_schedule_proposals', 'by-team', member.team_id)).find(r => r.mes_iso === month);
      return save('monthly_schedule_proposals', { id: old?.id ?? generateId(), team_id: member.team_id,
        mes_iso: month, estado: 'publicada', publicada_en: new Date().toISOString(), publicada_por: member.id,
        revision: old?.revision ?? 0, created_at: old?.created_at ?? new Date().toISOString(), updated_at: '',
      }, 'monthly_schedule_proposal');
    },
  };
}
