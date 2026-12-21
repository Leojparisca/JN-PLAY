import { useState } from 'react';
import type { Team } from '../../domain/models';
import { getFirstName } from '../../domain/homeInsights';
import { AppIcon, Button, Chip, OverlayDialog } from '../design-system';

export interface UserAvatarMenuProps {
  userName: string;
  userEmail?: string;
  avatarUrl?: string;
  activeTeam?: Team | null;
  teams: Team[];
  canAdminTeam: boolean;
  unreadNotificationsCount: number;
  syncNeedsAttention: boolean;
  syncLabel: string;
  syncTone: 'neutral' | 'accent' | 'danger' | 'success' | 'warning';
  authenticated: boolean;
  variant?: 'compact' | 'sidebar';
  onOpenProfile: () => void;
  onOpenAccountAndSync: () => void;
  onOpenNotifications: () => void;
  onOpenAdmin: () => void;
  onSelectTeam: (teamId: string) => void;
}

const initialsFromName = (value: string): string => {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'JN';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
};

export const UserAvatarMenu = ({
  userName,
  userEmail,
  avatarUrl,
  activeTeam,
  teams,
  canAdminTeam,
  unreadNotificationsCount,
  syncNeedsAttention,
  syncLabel,
  syncTone,
  authenticated,
  variant = 'compact',
  onOpenProfile,
  onOpenAccountAndSync,
  onOpenNotifications,
  onOpenAdmin,
  onSelectTeam,
}: UserAvatarMenuProps) => {
  const [open, setOpen] = useState(false);
  const initials = initialsFromName(userName);
  const shortName = getFirstName(userName) || userName;
  const hasAttentionDot = syncNeedsAttention || unreadNotificationsCount > 0;

  const closeAnd = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <>
      <button
        type="button"
        className={`jn-avatar-trigger ${variant === 'sidebar' ? 'jn-avatar-trigger--sidebar' : ''}`}
        aria-label="Mi cuenta y perfil"
        onClick={() => setOpen(true)}
      >
        <span className="jn-avatar-circle" aria-hidden="true">
          {avatarUrl ? <img src={avatarUrl} alt={userName} /> : initials}
        </span>
        {variant === 'sidebar' && (
          <span style={{ display: 'grid', minWidth: 0, flex: 1 }}>
            <strong
              style={{
                fontSize: 'var(--text-sm)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {shortName}
            </strong>
            <span
              className="empty-hint"
              style={{
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {activeTeam ? activeTeam.nombre : authenticated ? 'Cuenta conectada' : 'Sin conexión'}
            </span>
          </span>
        )}
        {hasAttentionDot && <span className="jn-avatar-dot" aria-hidden="true" />}
      </button>

      <OverlayDialog
        open={open}
        title="Mi perfil y cuenta"
        onClose={() => setOpen(false)}
        variant="sheet"
      >
        <div className="stack-md">
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
            <span className="jn-avatar-circle jn-avatar-circle--lg" aria-hidden="true">
              {avatarUrl ? <img src={avatarUrl} alt={userName} /> : initials}
            </span>
            <div style={{ display: 'grid', gap: '2px', minWidth: 0 }}>
              <strong>{userName}</strong>
              {userEmail && <span className="empty-hint">{userEmail}</span>}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', marginTop: '4px' }}>
                {activeTeam && <Chip tone="accent">{activeTeam.nombre}</Chip>}
                {(syncNeedsAttention || !authenticated) && (
                  <Chip tone={syncTone}>{syncLabel}</Chip>
                )}
              </div>
            </div>
          </div>

          <div className="jn-avatar-menu-list">
            <button
              type="button"
              className="jn-avatar-menu-item"
              onClick={() => closeAnd(onOpenProfile)}
            >
              <span className="jn-avatar-menu-item-left">
                <AppIcon name="person" size={18} />
                <span>Mi perfil musical</span>
              </span>
              <AppIcon name="chevron_right" size={16} />
            </button>

            <button
              type="button"
              className="jn-avatar-menu-item"
              onClick={() => closeAnd(onOpenAccountAndSync)}
            >
              <span className="jn-avatar-menu-item-left">
                <AppIcon name="sync" size={18} />
                <span>Mi cuenta</span>
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                {syncNeedsAttention && <Chip tone={syncTone}>{syncLabel}</Chip>}
                <AppIcon name="chevron_right" size={16} />
              </span>
            </button>

            <button
              type="button"
              className="jn-avatar-menu-item"
              onClick={() => closeAnd(onOpenNotifications)}
            >
              <span className="jn-avatar-menu-item-left">
                <AppIcon name="bell" size={18} />
                <span>Notificaciones</span>
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                {unreadNotificationsCount > 0 && (
                  <span className="notif-badge">{unreadNotificationsCount}</span>
                )}
                <AppIcon name="chevron_right" size={16} />
              </span>
            </button>

            {canAdminTeam && (
              <button
                type="button"
                className="jn-avatar-menu-item"
                onClick={() => closeAnd(onOpenAdmin)}
              >
                <span className="jn-avatar-menu-item-left">
                  <AppIcon name="settings" size={18} />
                  <span>Administración y respaldos</span>
                </span>
                <AppIcon name="chevron_right" size={16} />
              </button>
            )}
          </div>

          {teams.length > 1 && (
            <div className="stack-xs">
              <strong style={{ fontSize: 'var(--text-sm)' }}>Cambiar de equipo</strong>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
                {teams.map((item) => (
                  <Button
                    key={item.id}
                    variant={item.id === activeTeam?.id ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => closeAnd(() => onSelectTeam(item.id))}
                  >
                    {item.nombre}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </div>
      </OverlayDialog>
    </>
  );
};
