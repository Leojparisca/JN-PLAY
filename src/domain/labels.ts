import { MembershipState, TeamRole } from './models';

export const TEAM_ROLE_LABELS: Record<TeamRole, string> = {
  administrador: 'Administrador',
  director_musical: 'Director musical',
  lider: 'Líder',
  cantante: 'Cantante',
  musico: 'Músico',
};

export const TEAM_ROLE_DESCRIPTIONS: Record<TeamRole, string> = {
  administrador: 'Gestiona integrantes, invitaciones, roles, respaldos y todo el equipo.',
  director_musical: 'Organiza repertorio, publica setlists oficiales, servicios y asignaciones.',
  lider: 'Apoya la coordinación del equipo, ensayos y preparación de repertorio.',
  cantante: 'Consulta canciones (letra por defecto), setlists publicados, agenda y confirma sus asignaciones.',
  musico: 'Consulta canciones (acordes por defecto), setlists publicados, agenda y confirma sus asignaciones.',
};

export function normalizeTeamRole(rol: string | null | undefined): TeamRole | null {
  if (!rol) return null;
  if (rol === 'integrante') return 'musico';
  if (
    rol === 'administrador' ||
    rol === 'director_musical' ||
    rol === 'lider' ||
    rol === 'cantante' ||
    rol === 'musico'
  ) {
    return rol;
  }
  return null;
}

export function isLeadershipRole(rol: TeamRole | string | null | undefined): boolean {
  const normalized = normalizeTeamRole(rol);
  return (
    normalized === 'administrador' ||
    normalized === 'director_musical' ||
    normalized === 'lider'
  );
}

export function getDefaultShowChordsForRole(rol: TeamRole | string | null | undefined): boolean {
  const normalized = normalizeTeamRole(rol);
  return normalized !== 'cantante';
}

export function getHumanRoleLabel(rol: TeamRole | string | null | undefined): string {
  const normalized = normalizeTeamRole(rol);
  if (!normalized) return 'Sin rol asignado';
  return TEAM_ROLE_LABELS[normalized];
}

export const MEMBERSHIP_STATE_LABELS: Record<MembershipState, string> = {
  activa: 'Activo',
  pendiente: 'Pendiente de aprobación',
  suspendida: 'Suspendido',
  revocada: 'Revocado',
  retirada: 'Retirado',
};

export function getHumanMembershipStateLabel(estado: MembershipState): string {
  return MEMBERSHIP_STATE_LABELS[estado];
}

export type AppSyncStatus =
  | 'solo_local'
  | 'al_dia'
  | 'sin_conexion'
  | 'sincronizando'
  | 'pendientes'
  | 'error';

export function getHumanSyncStatusCopy(
  status: AppSyncStatus,
  pendingCount: number,
): {
  label: string;
  caption: string;
  tone: 'success' | 'neutral' | 'warning' | 'danger';
} {
  switch (status) {
    case 'al_dia':
      return {
        label: 'Al día',
        caption: 'Los cambios de tu equipo están sincronizados.',
        tone: 'success',
      };
    case 'sincronizando':
      return {
        label: 'Actualizando…',
        caption: 'Actualizando la información con tu equipo.',
        tone: 'neutral',
      };
    case 'pendientes':
      return {
        label: pendingCount === 1 ? '1 cambio pendiente' : `${pendingCount} cambios pendientes`,
        caption: 'Se guardaron en este dispositivo y se subirán automáticamente.',
        tone: 'warning',
      };
    case 'sin_conexion':
      return {
        label: 'Sin conexión',
        caption:
          pendingCount > 0
            ? 'Trabajas sin internet; tus cambios se subirán al volver a conectarte.'
            : 'Puedes consultar canciones, setlists y agenda guardados en tu dispositivo.',
        tone: 'warning',
      };
    case 'error':
      return {
        label: 'No se pudo sincronizar',
        caption: 'Tus cambios siguen seguros en este dispositivo. Puedes reintentar al conectarte.',
        tone: 'danger',
      };
    case 'solo_local':
      return {
        label: 'En este dispositivo',
        caption: 'Inicia sesión en Mi cuenta para sincronizar con tu equipo.',
        tone: 'neutral',
      };
  }
}
