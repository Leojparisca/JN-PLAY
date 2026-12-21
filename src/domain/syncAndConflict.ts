import { PendingSyncOperation, SyncConflict } from './models';

export const MAX_AUTO_SYNC_RETRIES = 4;

export interface ConflictFieldDiff {
  field: string;
  baseValue: unknown;
  localValue: unknown;
  remoteValue: unknown;
}

/**
 * Ordena operaciones pendientes respetando dependencias declaradas (orden topológico)
 * sin permitir que un ciclo u operación fallida bloquee otras cadenas independientes.
 */
export function sortPendingOperationsTopologically(
  operations: ReadonlyArray<PendingSyncOperation>,
): PendingSyncOperation[] {
  const opOrder: Record<PendingSyncOperation['operacion'], number> = {
    create: 0,
    update: 1,
    soft_delete: 2,
    permanent_delete: 3,
  };
  const entityOrder: Record<string, number> = {
    team: 0,
    user: 1,
    membership: 2,
    perfil_musical: 3,
    tag: 4,
    song: 5,
    arrangement: 6,
    song_resource: 7,
    setlist: 8,
    change_proposal: 9,
    service: 10,
    assignment: 11,
    participation: 12,
    announcement: 13,
  };

  const ready = operations
    .filter(
      (op) =>
        op.estado === 'pendiente' ||
        op.estado === 'error_recuperable',
    )
    .slice()
    .sort((a, b) => {
      const timeCmp = a.created_at_local.localeCompare(b.created_at_local);
      if (timeCmp !== 0) return timeCmp;
      if (a.revision_base !== b.revision_base) {
        return a.revision_base - b.revision_base;
      }
      const entCmp = (entityOrder[a.entidad_tipo] ?? 50) - (entityOrder[b.entidad_tipo] ?? 50);
      if (entCmp !== 0) return entCmp;
      const rankCmp = (opOrder[a.operacion] ?? 9) - (opOrder[b.operacion] ?? 9);
      if (rankCmp !== 0) return rankCmp;
      return a.id.localeCompare(b.id);
    });

  const byId = new Map(ready.map((op) => [op.id, op]));
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: PendingSyncOperation[] = [];

  function visit(op: PendingSyncOperation) {
    if (visited.has(op.id) || visiting.has(op.id)) return;
    visiting.add(op.id);
    for (const depId of op.dependencias ?? []) {
      const dep = byId.get(depId);
      if (dep) visit(dep);
    }
    visiting.delete(op.id);
    visited.add(op.id);
    ordered.push(op);
  }

  for (const op of ready) {
    visit(op);
  }

  return ordered;
}

export function isOperationBlockedByDependency(
  op: PendingSyncOperation,
  allTeamOps: ReadonlyArray<PendingSyncOperation>,
): boolean {
  const deps = op.dependencias ?? [];
  if (deps.length === 0) return false;
  const statusById = new Map(allTeamOps.map((item) => [item.id, item.estado]));

  return deps.some((depId) => {
    const depState = statusById.get(depId);
    return depState !== undefined && depState !== 'sincronizada';
  });
}

export function computeRetryBackoffMs(attemptCount: number): number {
  const clamped = Math.max(1, Math.min(attemptCount, 6));
  return 1000 * Math.pow(2, clamped - 1);
}

export function isRecoverableNetworkError(error: unknown): boolean {
  if (!(error instanceof Error)) return true;
  const msg = error.message.toLowerCase();
  return (
    msg.includes('network') ||
    msg.includes('fetch') ||
    msg.includes('timeout') ||
    msg.includes('offline') ||
    msg.includes('failed to fetch') ||
    msg.includes('503') ||
    msg.includes('502')
  );
}

export function computeSyncConflictFieldDiffs(
  conflict: Pick<SyncConflict, 'datos_base' | 'datos_locales' | 'datos_remotos'>,
): ConflictFieldDiff[] {
  const ignored = new Set(['updated_at', 'created_at', 'sync_cursor']);
  const keys = new Set<string>([
    ...Object.keys(conflict.datos_base ?? {}),
    ...Object.keys(conflict.datos_locales),
    ...Object.keys(conflict.datos_remotos),
  ]);

  const diffs: ConflictFieldDiff[] = [];
  for (const key of Array.from(keys).sort()) {
    if (ignored.has(key)) continue;
    const baseVal = conflict.datos_base?.[key];
    const localVal = conflict.datos_locales[key];
    const remoteVal = conflict.datos_remotos[key];
    if (JSON.stringify(localVal) !== JSON.stringify(remoteVal)) {
      diffs.push({
        field: key,
        baseValue: baseVal,
        localValue: localVal,
        remoteValue: remoteVal,
      });
    }
  }

  return diffs;
}

export async function sha256HexClient(text: string): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Web Crypto SHA-256 no está disponible en este entorno.');
  }
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function generateSecureInvitationToken(): Promise<{
  rawToken: string;
  tokenHash: string;
}> {
  const rawBytes = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(rawBytes);
  } else {
    for (let i = 0; i < rawBytes.length; i += 1) {
      rawBytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const rawToken = Array.from(rawBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const tokenHash = await sha256HexClient(rawToken);
  return { rawToken, tokenHash };
}

/**
 * Extrae y normaliza un token de invitación desde un código pegado o una URL completa (?invite=... o #...?invite=).
 */
export function extractInvitationToken(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';

  let candidate = trimmed;

  // 1. Si el usuario pegó una URL completa o parcial con parámetro invite
  const inviteMatch = trimmed.match(/[?&#]invite=([^&#\s]+)/i) ?? trimmed.match(/^invite=([^&#\s]+)/i);
  if (inviteMatch?.[1]) {
    try {
      candidate = decodeURIComponent(inviteMatch[1]);
    } catch {
      candidate = inviteMatch[1];
    }
  } else if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const fromQuery = parsed.searchParams.get('invite');
      if (fromQuery) {
        candidate = fromQuery;
      } else if (parsed.hash) {
        const hashQueryIndex = parsed.hash.indexOf('?');
        if (hashQueryIndex >= 0) {
          const fromHash = new URLSearchParams(parsed.hash.slice(hashQueryIndex + 1)).get('invite');
          if (fromHash) candidate = fromHash;
        }
      }
    } catch {
      // Si no es una URL válida, continuamos con el candidato recortado.
    }
  }

  const cleaned = candidate.replace(/\s+/g, '').trim();
  // Los tokens generados por JN PLAY son hexadecimales de 48 caracteres; normalizamos a minúsculas solo si son hex.
  if (/^[0-9a-f]{16,128}$/i.test(cleaned)) {
    return cleaned.toLowerCase();
  }
  return cleaned;
}

export function buildInvitationUrl(rawToken: string, origin?: string): string {
  const normalized = extractInvitationToken(rawToken);
  const resolvedOrigin =
    origin ?? (typeof window !== 'undefined' && window.location ? window.location.origin : '');
  const basePath =
    typeof window !== 'undefined' && window.location
      ? window.location.pathname || '/'
      : '/';
  if (!resolvedOrigin) {
    return `?invite=${encodeURIComponent(normalized)}`;
  }
  const url = new URL(basePath, resolvedOrigin);
  url.searchParams.set('invite', normalized);
  return url.toString();
}

export type FriendlyInvitationIssueKind =
  | 'used_by_me'
  | 'used_by_other'
  | 'expired'
  | 'revoked'
  | 'already_active'
  | 'restricted_state'
  | 'email_mismatch'
  | 'not_found'
  | 'network'
  | 'unknown';

export interface FriendlyInvitationMessage {
  kind: FriendlyInvitationIssueKind;
  title: string;
  detail: string;
}

export function classifyInvitationError(rawMessage: string): FriendlyInvitationMessage {
  const msg = rawMessage.trim();
  const lower = msg.toLowerCase();

  if (lower.includes('consumida') || lower.includes('ya fue aceptada')) {
    return {
      kind: 'used_by_other',
      title: 'Esta invitación ya se usó',
      detail: 'Este enlace ya fue utilizado anteriormente. Pide al administrador del equipo un enlace nuevo si aún necesitas entrar.',
    };
  }
  if (lower.includes('expir') || lower.includes('caduc')) {
    return {
      kind: 'expired',
      title: 'Esta invitación venció',
      detail: 'El enlace superó su fecha límite. Solicita al administrador del equipo que genere una invitación nueva.',
    };
  }
  if (lower.includes('revoc')) {
    return {
      kind: 'revoked',
      title: 'Invitación cancelada',
      detail: 'El administrador canceló este enlace antes de que se usara. Pídele una invitación nueva si necesitas ingresar.',
    };
  }
  if (lower.includes('ya cuentas con una membres') || lower.includes('ya pertenece') || lower.includes('activa')) {
    return {
      kind: 'already_active',
      title: 'Ya formas parte de este equipo',
      detail: 'Tu cuenta ya tiene acceso activo a este equipo. Entra directamente desde la lista de tus equipos.',
    };
  }
  if (lower.includes('otro correo') || lower.includes('no coincide') || lower.includes('verific')) {
    return {
      kind: 'email_mismatch',
      title: 'Usa el correo al que enviaron la invitación',
      detail: msg || 'Esta invitación está reservada para otro correo electrónico o requiere verificar tu correo primero.',
    };
  }
  if (lower.includes('suspend') || lower.includes('restring') || lower.includes('retir')) {
    return {
      kind: 'restricted_state',
      title: 'Acceso restringido en este equipo',
      detail: 'Tu historial en este equipo requiere revisión directa del administrador antes de volver a ingresar.',
    };
  }
  if (lower.includes('no encontrada') || lower.includes('inválido') || lower.includes('invalido')) {
    return {
      kind: 'not_found',
      title: 'No encontramos esa invitación',
      detail: 'Revisa que copiaste el enlace o código completo, o pide al administrador que te comparta uno nuevo.',
    };
  }
  if (lower.includes('failed to fetch') || lower.includes('network') || lower.includes('conexión')) {
    return {
      kind: 'network',
      title: 'Sin conexión en este momento',
      detail: 'Necesitas conexión a internet para verificar la invitación. Guardamos tu enlace para reintentar apenas vuelvas a estar en línea.',
    };
  }
  return {
    kind: 'unknown',
    title: 'No se pudo completar la invitación',
    detail: msg || 'Ocurrió un inconveniente al revisar la invitación. Intenta de nuevo en unos segundos.',
  };
}

