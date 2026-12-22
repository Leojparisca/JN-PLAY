import { Assignment, Membership, Participation, PerfilMusical, RehearsalAttendance, Service, SongPracticeCheck } from './models';
import { isConfirmedAssignment } from './homeInsights';

export interface InsightData {
  services: Service[];
  assignments: Assignment[];
  participations: Participation[];
  attendance: RehearsalAttendance[];
  checks: SongPracticeCheck[];
}

export function replacementCandidates(
  members: Array<{ membership: Membership; perfiles: PerfilMusical[] }>,
  service: Service, funcion: string, data: Pick<InsightData, 'services' | 'assignments'>,
) {
  const services = new Map(data.services.filter(s => s.estado !== 'cancelado').map(s => [s.id, s]));
  return members.filter(m => m.membership.estado === 'activa' && m.membership.team_id === service.team_id)
    .map(m => {
      const assigned = data.assignments.filter(a => a.membership_id === m.membership.id &&
        a.estado !== 'rechazada' && a.estado !== 'cancelada_admin' && services.has(a.service_id));
      return {
        ...m,
        matches: m.perfiles.some(p => p.funcion?.trim().toLocaleLowerCase() === funcion.trim().toLocaleLowerCase()),
        available: !assigned.some(a => services.get(a.service_id)?.fecha === service.fecha),
        monthlyCount: new Set(assigned.filter(a => services.get(a.service_id)?.fecha.startsWith(service.fecha.slice(0, 7))).map(a => a.service_id)).size,
      };
    }).sort((a, b) => Number(b.matches) - Number(a.matches) || Number(b.available) - Number(a.available) ||
      a.monthlyCount - b.monthlyCount || a.membership.id.localeCompare(b.membership.id));
}

export function monthlyInsights(month: string, membershipId: string, data: InsightData) {
  const services = data.services.filter(s => s.fecha.startsWith(month) && s.estado !== 'cancelado')
    .sort((a, b) => (a.fecha + a.hora_inicio).localeCompare(b.fecha + b.hora_inicio));
  const byId = new Map(services.map(s => [s.id, s]));
  const assignments = data.assignments.filter(a => a.membership_id === membershipId && byId.has(a.service_id));
  const active = assignments.filter(a => a.estado !== 'rechazada' && a.estado !== 'cancelada_admin');
  const rehearsals = services.filter(s => s.tipo_evento === 'ensayo' && active.some(a => a.service_id === s.id));
  const attended = data.attendance.filter(a => a.membership_id === membershipId && byId.get(a.service_id)?.tipo_evento === 'ensayo' &&
    (a.estado === 'presente' || a.estado === 'tardanza'));
  let streak = 0;
  for (const rehearsal of rehearsals) streak = attended.some(a => a.service_id === rehearsal.id) ? streak + 1 : 0;
  let consecutive = 0, overload = false;
  for (const service of services.filter(s => s.tipo_evento === 'servicio')) {
    consecutive = active.some(a => a.service_id === service.id) ? consecutive + 1 : 0;
    if (consecutive >= 3) overload = true;
  }
  const practiced = data.checks.filter(c => c.membership_id === membershipId && c.practicada && byId.has(c.service_id));
  const replacements = active.filter(a => a.reemplaza_a_assignment_id).length;
  const ministered = new Set(data.participations.filter(p => p.membership_id === membershipId && p.es_respuesta_vigente &&
    p.respuesta === 'aceptado' && byId.get(p.service_id)?.estado === 'finalizado' &&
    byId.get(p.service_id)?.tipo_evento === 'servicio').map(p => p.service_id)).size;
  return {
    assigned: new Set(active.filter(a => byId.get(a.service_id)?.tipo_evento === 'servicio').map(a => a.service_id)).size,
    confirmed: assignments.filter(a => isConfirmedAssignment(a, byId.get(a.service_id))).length,
    ministered, attended: new Set(attended.map(a => a.service_id)).size, punctual: attended.filter(a => a.estado === 'presente').length,
    practiced: practiced.length, replacements, streak, overload,
    constancia_ensayos: rehearsals.length >= 2 && rehearsals.every(s => attended.some(a => a.service_id === s.id)),
    apoyo_equipo: replacements > 0,
    respuesta_rapida: assignments.length > 0 && assignments.every(a => a.estado === 'aceptada'),
  };
}

export type InsightKind = 'practice' | 'confirm' | 'ready' | 'vacancy' | 'overload' | 'rotation' | 'consistency' | 'support' | 'quick_response';
export interface SmartAlert { key: string; text: string; kind: InsightKind; subject: string }

export function smartAlerts(now: Date, member: Membership, data: InsightData,
  proposals: Array<{ mes_iso: string; estado: string }>, songIdsByService: Record<string, string[]>, members: Membership[] = []) {
  const alerts: SmartAlert[] = [];
  const add = (kind: InsightKind, subject: string, text: string) => alerts.push({
    key: `${member.team_id}:${member.id}:${kind}:${subject}`, kind, subject, text,
  });
  const services = data.services.filter(s => s.team_id === member.team_id && s.estado !== 'cancelado');
  for (const service of services) {
    const mine = data.assignments.filter(a => a.service_id === service.id && a.membership_id === member.id);
    if (!mine.some(a => a.estado !== 'rechazada' && a.estado !== 'cancelada_admin')) continue;
    const hours = (new Date(`${service.fecha}T${service.hora_inicio}`).getTime() - now.getTime()) / 3600000;
    const songs = songIdsByService[service.id] ?? [];
    const done = songs.filter(id => data.checks.some(c => c.service_id === service.id &&
      c.membership_id === member.id && c.song_id === id && c.practicada)).length;
    if (hours >= 0 && hours <= 48 && done < songs.length) add('practice', service.id, 'Tu próximo servicio tiene canciones por practicar.');
    if (songs.length && done === songs.length && hours >= 0) add('ready', service.id, 'Repertorio listo. ¡Gracias por prepararte!');
    if (mine.some(a => a.estado === 'pendiente') && proposals.some(p => p.estado === 'publicada' && p.mes_iso === service.fecha.slice(0, 7)))
      add('confirm', service.id, 'Tienes una fecha pendiente de confirmar.');
  }
  if (['administrador','lider','director_musical'].includes(member.rol ?? '')) {
    for (const service of services) {
      const days = (new Date(`${service.fecha}T${service.hora_inicio}`).getTime() - now.getTime()) / 86400000;
      if (days >= 0 && days <= 7 && data.assignments.some(a => a.service_id === service.id && a.estado === 'rechazada' &&
        !data.assignments.some(r => r.reemplaza_a_assignment_id === a.id && r.estado !== 'cancelada_admin' && r.estado !== 'rechazada')))
        add('vacancy', service.id, `Hay vacantes por cubrir en ${service.titulo}.`);
    }
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const teamServices = services.filter(s => s.fecha.startsWith(month) && s.tipo_evento === 'servicio');
    if (teamServices.length) for (const other of members.filter(m => m.team_id === member.team_id && m.estado === 'activa')) {
      const stats = monthlyInsights(month, other.id, data);
      if (stats.overload) add('overload', `${month}:${other.id}`, 'Conviene considerar descanso o rotación para un integrante.');
      if (!data.assignments.some(a => a.membership_id === other.id && teamServices.some(s => s.id === a.service_id) &&
        a.estado !== 'rechazada' && a.estado !== 'cancelada_admin')) add('rotation', `${month}:${other.id}`, 'Un integrante aún no tiene servicios asignados este mes.');
    }
  }
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const stats = monthlyInsights(month, member.id, data);
  if (stats.constancia_ensayos) add('consistency', month, 'Gracias por tu constancia en los ensayos este mes.');
  if (stats.apoyo_equipo) add('support', month, 'Gracias por apoyar al equipo con un reemplazo.');
  if (stats.respuesta_rapida) add('quick_response', month, 'Gracias por confirmar tus asignaciones del mes.');
  return alerts;
}
