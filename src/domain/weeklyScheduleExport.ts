import { AssignmentWithHistory, Service } from './models';
import { getSundayOfWeekIso } from './homeInsights';

export interface WeeklyScheduleExportItem {
  service: Service;
  assignments: AssignmentWithHistory[];
  songs: string[];
}

export function getServicesInWeek(
  services: ReadonlyArray<Service>,
  mondayIso: string,
): Service[] {
  const sundayIso = getSundayOfWeekIso(mondayIso);
  return services
    .filter((s) => s.estado !== 'cancelado' && s.fecha >= mondayIso && s.fecha <= sundayIso)
    .sort((a, b) => `${a.fecha} ${a.hora_inicio}`.localeCompare(`${b.fecha} ${b.hora_inicio}`));
}

function normalizeRoleBucket(funcion: string): 'talkback' | 'dirige' | 'coro' | 'other' {
  const lower = funcion.trim().toLowerCase();
  if (lower.includes('talkback')) return 'talkback';
  if (lower === 'dirige' || lower.startsWith('dirige ') || lower.includes('director de alabanza')) {
    return 'dirige';
  }
  if (lower.includes('coro') || lower.includes('voces')) return 'coro';
  return 'other';
}

export function formatWeeklyScheduleWhatsApp(input: {
  motto?: string;
  items: ReadonlyArray<WeeklyScheduleExportItem>;
}): string {
  const lines: string[] = ['*CRONOGRAMA DE LA SEMANA*'];
  const motto = input.motto?.trim();
  if (motto) {
    lines.push(`> ${motto}`);
  }

  for (const item of input.items) {
    const activeAssignments = item.assignments.filter(
      (a) => a.assignment.estado !== 'cancelada_admin' && a.assignment.estado !== 'rechazada',
    );
    const talkbackNames: string[] = [];
    const dirigeNames: string[] = [];
    const coroNames: string[] = [];
    const otherRoles: Array<{ role: string; name: string }> = [];

    for (const a of activeAssignments) {
      const name = a.member.user.nombre;
      const bucket = normalizeRoleBucket(a.assignment.funcion_musical);
      if (bucket === 'talkback') talkbackNames.push(name);
      else if (bucket === 'dirige') dirigeNames.push(name);
      else if (bucket === 'coro') coroNames.push(name);
      else otherRoles.push({ role: a.assignment.funcion_musical, name });
    }

    lines.push('');
    lines.push(`*${item.service.titulo.trim().toUpperCase()}*`);

    if (talkbackNames.length > 0) {
      lines.push(`*Director de Talkback:* *${talkbackNames.join(', ')}*`);
    }
    if (dirigeNames.length > 0) {
      lines.push(`🔥 Dirige: ${dirigeNames.join(', ')}`);
    }
    if (coroNames.length > 0) {
      lines.push(`🎤 Coro: ${coroNames.join(', ')}`);
    }
    for (const extra of otherRoles) {
      lines.push(`🎵 ${extra.role}: ${extra.name}`);
    }

    for (const songTitle of item.songs) {
      const cleanSong = songTitle.trim();
      if (cleanSong) {
        lines.push(`🎶 | ${cleanSong}`);
      }
    }

    const vest = item.service.vestimenta;
    const mujeres = vest?.mujeres?.trim();
    const hombres = vest?.hombres?.trim();
    if (mujeres || hombres) {
      lines.push('');
      lines.push('👕 UNIFORME:');
      if (mujeres) lines.push(`👩🏻 > ${mujeres}`);
      if (hombres) lines.push(`👨🏻 > ${hombres}`);
    }
  }

  return lines.join('\n').trim();
}
