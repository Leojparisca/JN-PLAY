export type NavSection = 'inicio' | 'canciones' | 'setlists' | 'agenda' | 'equipo';

export function openAgendaMonth() {
  window.dispatchEvent(new Event('jnplay:open-agenda-month'));
}

export interface NavItem {
  id: NavSection;
  label: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { id: 'inicio', label: 'Inicio' },
  { id: 'canciones', label: 'Canciones' },
  { id: 'setlists', label: 'Setlists' },
  { id: 'agenda', label: 'Agenda' },
  { id: 'equipo', label: 'Equipo' },
];

export function readSectionFromHash(): NavSection {
  if (typeof window === 'undefined') {
    return 'inicio';
  }
  const raw = window.location.hash.replace(/^#\/?/, '').split('/')[0];
  if (NAV_ITEMS.some((item) => item.id === raw)) {
    return raw as NavSection;
  }
  return 'inicio';
}

export function writeSectionToHash(section: NavSection): void {
  if (typeof window === 'undefined') {
    return;
  }
  const target = `#/${section}`;
  if (window.location.hash !== target) {
    window.history.replaceState(null, '', target);
  }
}
