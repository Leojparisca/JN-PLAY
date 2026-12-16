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
