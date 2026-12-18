import { extractInvitationToken } from '../../domain/syncAndConflict';

const PENDING_INVITE_KEY = 'jn_play_pending_invite_token_v1';

interface StoredPendingInvite {
  token: string;
  savedAt: string;
}

const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export function savePendingInviteToken(rawTokenOrUrl: string): string {
  const token = extractInvitationToken(rawTokenOrUrl);
  if (!token || typeof window === 'undefined' || !window.localStorage) {
    return token;
  }
  try {
    const payload: StoredPendingInvite = {
      token,
      savedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(PENDING_INVITE_KEY, JSON.stringify(payload));
  } catch {
    // Almacenamiento bloqueado (modo privado estricto): no detenemos el flujo.
  }
  return token;
}

export function readPendingInviteToken(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(PENDING_INVITE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPendingInvite> | null;
    if (!parsed || typeof parsed.token !== 'string' || !parsed.token.trim()) {
      return null;
    }
    if (parsed.savedAt) {
      const age = Date.now() - Date.parse(parsed.savedAt);
      if (Number.isFinite(age) && age > INVITE_TTL_MS) {
        window.localStorage.removeItem(PENDING_INVITE_KEY);
        return null;
      }
    }
    return extractInvitationToken(parsed.token);
  } catch {
    return null;
  }
}

export function clearPendingInviteToken(): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.removeItem(PENDING_INVITE_KEY);
  } catch {
    // Ignorar error de limpieza
  }
}
