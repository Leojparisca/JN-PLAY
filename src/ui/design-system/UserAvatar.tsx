import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';
import { useProfilePhoto } from '../hooks/useProfilePhoto';

export type UserAvatarSize = 'sm' | 'md' | 'lg' | 'xl';

export interface UserAvatarProps {
  name: string;
  avatarUrl?: string | null;
  gateway?: RemoteBackendGateway | null;
  online?: boolean;
  size?: UserAvatarSize;
  className?: string;
  alt?: string;
  decorative?: boolean;
}

export function getAvatarInitials(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'JN';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export const UserAvatar = ({
  name,
  avatarUrl,
  gateway = null,
  online = true,
  size = 'md',
  className = '',
  alt,
  decorative = true,
}: UserAvatarProps) => {
  const resolvedUrl = useProfilePhoto(avatarUrl, gateway, online);
  const sizeClass =
    size === 'sm'
      ? 'jn-avatar-circle--sm'
      : size === 'lg'
        ? 'jn-avatar-circle--lg'
        : size === 'xl'
          ? 'jn-avatar-circle--xl'
          : '';

  return (
    <span
      className={`jn-avatar-circle ${sizeClass} ${className}`.trim()}
      aria-hidden={decorative ? 'true' : undefined}
    >
      {resolvedUrl ? (
        <img src={resolvedUrl} alt={alt ?? name} />
      ) : (
        getAvatarInitials(name)
      )}
    </span>
  );
};
