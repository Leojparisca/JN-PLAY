export interface CalendarCell {
  isoDate: string;
  dayNumber: number;
  inCurrentMonth: boolean;
}

const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_REGEX.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(year, month - 1, day);
  return (
    probe.getFullYear() === year &&
    probe.getMonth() === month - 1 &&
    probe.getDate() === day
  );
}

export function isValidTime24(value: string): boolean {
  return TIME_REGEX.test(value.trim());
}

export function formatLocalIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatDisplayDate(isoDate: string): string {
  const match = ISO_DATE_REGEX.exec(isoDate);
  if (!match) return isoDate;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString('es-ES', {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

export function getMonthLabel(year: number, monthIndex0: number): string {
  const date = new Date(year, monthIndex0, 1);
  return date.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
}

/**
 * Construye una grilla mensual de lunes a domingo usando únicamente fechas locales.
 */
export function buildMonthGrid(year: number, monthIndex0: number): CalendarCell[] {
  const firstDay = new Date(year, monthIndex0, 1);
  // Lunes = 0 ... Domingo = 6
  const startWeekday = (firstDay.getDay() + 6) % 7;
  const gridStart = new Date(year, monthIndex0, 1 - startWeekday);

  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const current = new Date(
      gridStart.getFullYear(),
      gridStart.getMonth(),
      gridStart.getDate() + i,
    );
    cells.push({
      isoDate: formatLocalIsoDate(current),
      dayNumber: current.getDate(),
      inCurrentMonth:
        current.getFullYear() === year && current.getMonth() === monthIndex0,
    });
  }
  return cells;
}

export function shiftMonth(
  year: number,
  monthIndex0: number,
  delta: -1 | 1,
): { year: number; monthIndex0: number } {
  const next = new Date(year, monthIndex0 + delta, 1);
  return { year: next.getFullYear(), monthIndex0: next.getMonth() };
}
