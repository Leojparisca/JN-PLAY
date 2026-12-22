import { formatLocalIsoDate } from './agendaDates';
import { Assignment, Service } from './models';

export function isConfirmedAssignment(assignment: Pick<Assignment, 'estado'>, service?: Service | null) {
  return assignment.estado === 'aceptada' && Boolean(service && service.estado !== 'cancelado');
}

export interface HomeWeekAssignment {
  service: Service;
  funcion_musical: string;
}

export interface WeekStripDay {
  isoDate: string;
  letter: string;
  dayNumber: number;
  isToday: boolean;
  hasService: boolean;
  hasMyAssignment: boolean;
  firstServiceId?: string;
}

const WEEKDAY_NAMES_ES = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
] as const;

const WEEKDAY_STRIP_LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'] as const;

function parseIsoParts(isoDate: string): Date {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function getMondayOfWeekIso(referenceIso: string): string {
  const date = parseIsoParts(referenceIso);
  const jsDay = date.getDay(); // 0=Dom..6=Sab
  const offsetToMonday = jsDay === 0 ? -6 : 1 - jsDay;
  date.setDate(date.getDate() + offsetToMonday);
  return formatLocalIsoDate(date);
}

export function getSundayOfWeekIso(mondayIso: string): string {
  const date = parseIsoParts(mondayIso);
  date.setDate(date.getDate() + 6);
  return formatLocalIsoDate(date);
}

export function shiftWeekIso(mondayIso: string, deltaWeeks: number): string {
  const date = parseIsoParts(mondayIso);
  date.setDate(date.getDate() + deltaWeeks * 7);
  return formatLocalIsoDate(date);
}

export function getFirstName(fullName?: string | null): string {
  const clean = (fullName ?? '').trim();
  if (!clean) return '';
  return clean.split(/\s+/)[0];
}

export function buildPersonalGreeting(input: {
  displayName?: string | null;
  teamName?: string | null;
  assignments: HomeWeekAssignment[];
  referenceDateIso?: string;
}): { title: string; highlight: string } {
  const todayIso = input.referenceDateIso ?? formatLocalIsoDate(new Date());
  const mondayIso = getMondayOfWeekIso(todayIso);
  const sundayIso = getSundayOfWeekIso(mondayIso);

  const firstName = getFirstName(input.displayName) || (input.teamName ?? '').trim();
  const title = firstName ? `Hola ${firstName}` : 'Hola';

  const activeThisWeek = input.assignments
    .filter(
      (a) =>
        a.service.estado !== 'cancelado' &&
        a.service.fecha >= mondayIso &&
        a.service.fecha <= sundayIso,
    )
    .sort((a, b) =>
      `${a.service.fecha} ${a.service.hora_inicio}`.localeCompare(
        `${b.service.fecha} ${b.service.hora_inicio}`,
      ),
    );

  if (activeThisWeek.length === 0) {
    return {
      title,
      highlight: 'Esta semana descansas.',
    };
  }

  if (activeThisWeek.length === 1) {
    const only = activeThisWeek[0];
    const dayName = WEEKDAY_NAMES_ES[parseIsoParts(only.service.fecha).getDay()];
    return {
      title,
      highlight: `Esta semana te toca el ${dayName} (${only.funcion_musical}).`,
    };
  }

  const dayNames = Array.from(
    new Set(activeThisWeek.map((a) => WEEKDAY_NAMES_ES[parseIsoParts(a.service.fecha).getDay()])),
  );
  if (dayNames.length === 1) {
    const roles = Array.from(new Set(activeThisWeek.map((a) => a.funcion_musical))).join(', ');
    return {
      title,
      highlight: `Esta semana te toca el ${dayNames[0]} (${roles}).`,
    };
  }

  const last = dayNames[dayNames.length - 1];
  const head = dayNames.slice(0, -1).join(', ');
  return {
    title,
    highlight: `Esta semana sirves el ${head} y el ${last}.`,
  };
}

export function buildWeekStrip(
  referenceDateIso: string,
  services: ReadonlyArray<Service>,
  myAssignments: ReadonlyArray<HomeWeekAssignment>,
): WeekStripDay[] {
  const mondayIso = getMondayOfWeekIso(referenceDateIso);
  const monday = parseIsoParts(mondayIso);
  const validServices = services
    .filter((s) => s.estado !== 'cancelado')
    .sort((a, b) => `${a.fecha} ${a.hora_inicio}`.localeCompare(`${b.fecha} ${b.hora_inicio}`));
  const validAssignments = myAssignments.filter((a) => a.service.estado !== 'cancelado');

  const days: WeekStripDay[] = [];
  for (let idx = 0; idx < 7; idx += 1) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + idx);
    const isoDate = formatLocalIsoDate(d);
    const dayServices = validServices.filter((s) => s.fecha === isoDate);
    const dayAssigns = validAssignments.filter((a) => a.service.fecha === isoDate);
    days.push({
      isoDate,
      letter: WEEKDAY_STRIP_LETTERS[idx],
      dayNumber: d.getDate(),
      isToday: isoDate === referenceDateIso,
      hasService: dayServices.length > 0,
      hasMyAssignment: dayAssigns.length > 0,
      firstServiceId: dayAssigns[0]?.service.id ?? dayServices[0]?.id,
    });
  }
  return days;
}

export function computeCountdownLabel(
  serviceDateIso: string,
  referenceDateIso: string = formatLocalIsoDate(new Date()),
): string {
  const target = parseIsoParts(serviceDateIso);
  const ref = parseIsoParts(referenceDateIso);
  const diffDays = Math.round((target.getTime() - ref.getTime()) / 86_400_000);
  if (diffDays <= 0) return diffDays === 0 ? 'Hoy' : 'En curso / reciente';
  if (diffDays === 1) return 'Mañana';
  return `Faltan ${diffDays} días`;
}
