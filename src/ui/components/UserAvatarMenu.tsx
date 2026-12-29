import { useState } from 'react';
import type { Team } from '../../domain/models';
import { getFirstName } from '../../domain/homeInsights';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';
import type { ThemePreference } from '../../infrastructure/preferences/themePreferences';
import { AppIcon, Button, Chip, OverlayDialog, UserAvatar } from '../design-system';
import { useThemePreference } from '../hooks/useThemePreference';

export interface UserAvatarMenuProps {
  userName: string;
  userEmail?: string;
  avatarUrl?: string;
  gateway?: RemoteBackendGateway | null;
  online?: boolean;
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

export const UserAvatarMenu = ({
  userName,
  userEmail,
  avatarUrl,
  gateway = null,
  online = true,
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
  const { preference: themePreference, setPreference: setThemePreference } = useThemePreference();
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
        <UserAvatar
          name={userName}
          avatarUrl={avatarUrl}
          gateway={gateway}
          online={online}
          size="md"
        />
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
        title="Ajustes"
        onClose={() => setOpen(false)}
        variant="sheet"
      >
        <div className="stack-md">
          <div className="onstage-settings-profile-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
              <UserAvatar
                name={userName}
                avatarUrl={avatarUrl}
                gateway={gateway}
                online={online}
                size="lg"
              />
              <div style={{ display: 'grid', gap: '3px', minWidth: 0 }}>
                <strong style={{ fontSize: '1.05rem' }}>{userName}</strong>
                {userEmail && <span className="empty-hint">{userEmail}</span>}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', marginTop: '4px' }}>
                  {activeTeam && <Chip tone="accent">{activeTeam.nombre}</Chip>}
                  {(syncNeedsAttention || !authenticated) && (
                    <Chip tone={syncTone}>{syncLabel}</Chip>
                  )}
                </div>
              </div>
            </div>
            <Button variant="secondary" onClick={() => closeAnd(onOpenProfile)}>
              Mi perfil musical
            </Button>
          </div>

          {teams.length > 1 && (
            <div className="stack-xs">
              <span className="onstage-settings-label">Equipos</span>
              <div className="onstage-settings-card">
                <div className="onstage-team-pill-row">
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
            </div>
          )}

          <div className="stack-xs">
            <span className="onstage-settings-label">Apariencia</span>
            <div
              className="jn-theme-switcher"
              role="radiogroup"
              aria-label="Tema de la aplicación"
            >
              <span
                className={`jn-theme-slider is-${themePreference}`}
                aria-hidden="true"
                style={{
                  transform: `translateX(${
                    (themePreference === 'dark' ? 1 : themePreference === 'system' ? 2 : 0) * 100
                  }%)`,
                }}
              />
              {(
                [
                  { id: 'light', label: 'Claro', icon: 'sun' },
                  { id: 'dark', label: 'Oscuro', icon: 'moon' },
                  { id: 'system', label: 'Auto', icon: 'monitor' },
                ] as Array<{ id: ThemePreference; label: string; icon: 'sun' | 'moon' | 'monitor' }>
              ).map((opt) => {
                const active = themePreference === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`jn-theme-option ${active ? 'is-active' : ''}`}
                    onClick={() => setThemePreference(opt.id)}
                  >
                    <AppIcon name={opt.icon} size={15} />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="stack-xs">
            <span className="onstage-settings-label">General</span>
            <div className="onstage-settings-card">
              <div className="jn-avatar-menu-list">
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
            </div>
          </div>
        </div>
      </OverlayDialog>
    </>
  );
};
