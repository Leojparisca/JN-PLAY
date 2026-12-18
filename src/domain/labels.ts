import { MembershipState, TeamRole } from './models';

export const TEAM_ROLE_LABELS: Record<TeamRole, string> = {
  administrador: 'Administrador',
  director_musical: 'Director musical',
  lider: 'Líder',
  integrante: 'Integrante',
};

export const TEAM_ROLE_DESCRIPTIONS: Record<TeamRole, string> = {
  administrador: 'Gestiona integrantes, invitaciones, roles, respaldos y todo el equipo.',
  director_musical: 'Organiza repertorio, publica setlists oficiales, servicios y asignaciones.',
  lider: 'Apoya la coordinación del equipo, ensayos y preparación de repertorio.',
  integrante: 'Consulta canciones, setlists publicados, agenda y confirma sus asignaciones.',
};

export function getHumanRoleLabel(rol: TeamRole | null | undefined): string {
  if (!rol) return 'Sin rol asignado';
  return TEAM_ROLE_LABELS[rol];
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
        label: 'Sincronizando...',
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
