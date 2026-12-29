import {
  AuditLog,
  PendingSyncOperation,
  SyncConflict,
  SyncConflictStatus,
} from '../domain/models';
import {
  MAX_AUTO_SYNC_RETRIES,
  computeRetryBackoffMs,
  isOperationBlockedByDependency,
  isRecoverableNetworkError,
  sortPendingOperationsTopologically,
} from '../domain/syncAndConflict';
import { AuditRepository } from '../infrastructure/idb/communicationsAndAuditRepository';
import { PersistenceError, generateId } from '../infrastructure/idb/db';
import { createSyncAndResourceRepositories } from '../infrastructure/idb/syncAndResourceRepository';
import { RemoteBackendGateway } from '../infrastructure/remote/backendGateway';

const RATE_LIMIT_RETRY_MESSAGE = 'Demasiadas solicitudes. Tu cambio se conserva y se reintentará más tarde.';

export interface SyncCycleReport {
  pushedApplied: number;
  pushedConflicts: number;
  pushedRejectedAuth: number;
  pushedUnsupported: number;
  recoverableErrors: number;
  blockedByDependencies: number;
  pulledApplied: number;
  pulledSkippedDirty: number;
  nextCursor: number;
}

export function createSyncEngineService(
  syncRepo: ReturnType<typeof createSyncAndResourceRepositories>,
  auditRepo: AuditRepository,
) {
  return {
    listOperations(teamId: string): Promise<PendingSyncOperation[]> {
      return syncRepo.listPendingOperationsByTeam(teamId);
    },

    listConflicts(teamId: string): Promise<SyncConflict[]> {
      return syncRepo.listConflictsByTeam(teamId);
    },

    async getCursorInfo(teamId: string) {
      return syncRepo.getSyncCursor(teamId);
    },

    async retryRecoverableOperation(opId: string, teamId: string): Promise<void> {
      const ops = await syncRepo.listPendingOperationsByTeam(teamId);
      const target = ops.find((o) => o.id === opId);
      if (!target) {
        throw new PersistenceError('NOT_FOUND', 'La operación pendiente no existe.');
      }
      if (target.estado === 'sincronizada') return;
      await syncRepo.putPendingOperation({
        ...target,
        estado: 'pendiente',
        intentos: 0,
        proximo_reintento_at: undefined,
      });
    },

    async discardPendingOperation(opId: string, teamId: string): Promise<void> {
      const ops = await syncRepo.listPendingOperationsByTeam(teamId);
      const target = ops.find((o) => o.id === opId);
      if (!target) {
        throw new PersistenceError('NOT_FOUND', 'La operación pendiente no existe.');
      }
      await syncRepo.deletePendingOperation(opId, teamId);
    },

    async synchronizeTeam(
      gateway: RemoteBackendGateway | null,
      teamId: string,
      options?: { isOnline?: boolean },
    ): Promise<SyncCycleReport> {
      if (options?.isOnline === false) {
        throw new Error(
          'Dispositivo sin conexión. Tus cambios permanecen seguros en la cola local hasta reconectar.',
        );
      }
      if (!gateway) {
        throw new Error(
          'Backend remoto no configurado en .env.local. La aplicación opera únicamente en almacenamiento local.',
        );
      }

      const session = await gateway.getSession();
      if (!session) {
        throw new Error(
          'Tu sesión venció o no has iniciado sesión. Inicia sesión para sincronizar sin perder tus operaciones pendientes.',
        );
      }

      const allOps = await syncRepo.listPendingOperationsByTeam(teamId);
      for (const op of allOps) {
        if (op.estado === 'enviando' || op.estado === 'sincronizando') {
          op.estado = 'pendiente';
          op.proximo_reintento_at = undefined;
          await syncRepo.putPendingOperation(op);
        }
      }
      const readyQueue = sortPendingOperationsTopologically(allOps).filter(op =>
        op.ultimo_error !== RATE_LIMIT_RETRY_MESSAGE || !op.proximo_reintento_at ||
        Date.parse(op.proximo_reintento_at) <= Date.now());

      const resourceOps: PendingSyncOperation[] = [];
      const sendable: PendingSyncOperation[] = [];
      let blockedByDependencies = 0;

      for (const op of readyQueue) {
        if (isOperationBlockedByDependency(op, allOps)) {
          blockedByDependencies += 1;
          continue;
        }
        const enriched = {
          ...op,
          clave_idempotencia: op.clave_idempotencia ?? op.id,
        };
        if (op.entidad_tipo === 'song_resource' && op.operacion === 'create') {
          const waitingBackoff =
            op.proximo_reintento_at !== undefined &&
            Date.parse(op.proximo_reintento_at) > Date.now();
          const exhaustedAutoRetries =
            op.estado === 'error_recuperable' && (op.intentos ?? 0) >= MAX_AUTO_SYNC_RETRIES;
          if (!waitingBackoff && !exhaustedAutoRetries) {
            resourceOps.push(enriched);
          }
        } else {
          sendable.push(enriched);
        }
      }

      let pushedApplied = 0;
      let pushedConflicts = 0;
      let pushedRejectedAuth = 0;
      let pushedUnsupported = 0;
      let recoverableErrors = 0;

      for (const resOp of resourceOps) {
        const blob = await syncRepo.getLocalResourceBlob(resOp.entidad_id);
        if (!blob) {
          await syncRepo.putPendingOperation({
            ...resOp,
            estado: 'no_soportada',
            ultimo_error: 'No se encontró el archivo binario local para subir al almacenamiento remoto.',
          });
          pushedUnsupported += 1;
          continue;
        }
        await syncRepo.putPendingOperation({ ...resOp, estado: 'enviando' });
        try {
          const uploaded = await gateway.uploadSongResource({
            resource: resOp.payload as unknown as Parameters<typeof gateway.uploadSongResource>[0]['resource'],
            bytes: blob.bytes,
          });
          await syncRepo.saveSongResourceAndBlob(
            { ...uploaded, descargado_offline: true, estado_subida: 'subido' },
            null,
          );
          await syncRepo.putPendingOperation({
            ...resOp,
            estado: 'sincronizada',
            synced_at: new Date().toISOString(),
            ultimo_error: undefined,
          });
          pushedApplied += 1;
        } catch (err) {
          const recoverable = isRecoverableNetworkError(err);
          const msg = err instanceof Error ? err.message : 'Error al subir recurso remoto.';
          const nextAttempts = (resOp.intentos ?? 0) + 1;
          const retryAt = new Date(
            Date.now() + computeRetryBackoffMs(nextAttempts),
          ).toISOString();
          await syncRepo.putPendingOperation({
            ...resOp,
            estado: recoverable ? 'error_recuperable' : 'rechazada_autorizacion',
            intentos: nextAttempts,
            ultimo_error:
              recoverable && nextAttempts >= MAX_AUTO_SYNC_RETRIES
                ? `${msg} (Límite de reintentos automáticos alcanzado; archivo conservado para reintento manual)`
                : msg,
            proximo_reintento_at: recoverable ? retryAt : undefined,
          });
          if (recoverable) {
            recoverableErrors += 1;
          } else {
            pushedRejectedAuth += 1;
          }
        }
      }

      if (sendable.length > 0) {
        for (const op of sendable) {
          await syncRepo.putPendingOperation({ ...op, estado: 'enviando' });
        }

        try {
          const outcomes = await gateway.pushSyncBatch(teamId, sendable);
          const byId = new Map(outcomes.map((o) => [o.operation_id, o]));
          const now = new Date().toISOString();

          for (const op of sendable) {
            const res = byId.get(op.id);
            if (!res) {
              await syncRepo.putPendingOperation({
                ...op,
                estado: 'error_recuperable',
                ultimo_error:
                  'El servidor no devolvió confirmación para esta operación; se conserva en la cola.',
              });
              recoverableErrors += 1;
              continue;
            }

            if (res.outcome === 'rate_limited') {
              await syncRepo.putPendingOperation({
                ...op, estado: 'error_recuperable',
                ultimo_error: RATE_LIMIT_RETRY_MESSAGE,
                proximo_reintento_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
              });
              recoverableErrors += 1;
            } else if (res.outcome === 'applied') {
              if (res.persisted !== true) {
                await syncRepo.putPendingOperation({
                  ...op,
                  estado: 'error_recuperable',
                  ultimo_error: res.legacy_receipt_unverified
                    ? 'Recibo histórico sin confirmación persisted=true; requiere reconciliación explícita sin auto-confirmarse.'
                    : 'Respuesta sin confirmación explícita de persistencia (persisted !== true); operación conservada en la cola.',
                });
                recoverableErrors += 1;
                continue;
              }
              await syncRepo.putPendingOperation({
                ...op,
                estado: 'sincronizada',
                synced_at: now,
                ultimo_error: undefined,
              });
              pushedApplied += 1;
            } else if (res.outcome === 'conflict') {
              await syncRepo.putPendingOperation({
                ...op,
                estado: 'conflicto',
                ultimo_error: `Conflicto de revisión (base ${op.revision_base} != remota ${res.revision_remota ?? '?'})`,
              });
              if (res.conflict) {
                await syncRepo.putConflict(res.conflict);
              }
              pushedConflicts += 1;
            } else if (res.outcome === 'rejected_auth') {
              await syncRepo.putPendingOperation({
                ...op,
                estado: 'rechazada_autorizacion',
                ultimo_error:
                  res.error ?? 'Operación rechazada por autorización o membresía revocada.',
              });
              pushedRejectedAuth += 1;
            } else if (res.outcome === 'rejected_unsupported') {
              await syncRepo.putPendingOperation({
                ...op,
                estado: 'no_soportada',
                ultimo_error:
                  res.error ??
                  `La entidad "${op.entidad_tipo}" todavía no admite sincronización por lotes.`,
              });
              pushedUnsupported += 1;
            }
          }
        } catch (err) {
          const recoverable = isRecoverableNetworkError(err);
          const message =
            err instanceof Error ? err.message : 'Error de red durante la sincronización.';

          for (const op of sendable) {
            const nextAttempts = (op.intentos ?? 0) + 1;
            const retryAt = new Date(
              Date.now() + computeRetryBackoffMs(nextAttempts),
            ).toISOString();

            await syncRepo.putPendingOperation({
              ...op,
              estado: recoverable ? 'error_recuperable' : 'rechazada_autorizacion',
              intentos: nextAttempts,
              ultimo_error:
                nextAttempts >= MAX_AUTO_SYNC_RETRIES
                  ? `${message} (Límite de reintentos automáticos alcanzado; payload conservado para reintento manual)`
                  : message,
              proximo_reintento_at: recoverable ? retryAt : undefined,
            });
            if (recoverable) {
              recoverableErrors += 1;
            } else {
              pushedRejectedAuth += 1;
            }
          }

          if (!recoverable) {
            throw err;
          }
        }
      }

      const cursorState = await syncRepo.getSyncCursor(teamId);
      const delta = await gateway.pullSyncChanges(
        teamId,
        cursorState?.last_cursor_seq ?? 0,
      );
      const applied = await syncRepo.applyRemoteDeltaProtectingDirty(teamId, delta);

      return {
        pushedApplied,
        pushedConflicts,
        pushedRejectedAuth,
        pushedUnsupported,
        recoverableErrors,
        blockedByDependencies,
        pulledApplied: applied.appliedCount,
        pulledSkippedDirty: applied.skippedDirtyCount,
        nextCursor: delta.next_cursor,
      };
    },

    async resolveConflictExplicitly(input: {
      gateway: RemoteBackendGateway | null;
      teamId: string;
      conflictId: string;
      decision: Exclude<SyncConflictStatus, 'pendiente'>;
      mergedData?: Record<string, unknown>;
      actorMembershipId: string | null;
    }): Promise<SyncConflict> {
      if (!input.gateway) {
        throw new Error('Se requiere conexión y backend configurado para resolver conflictos.');
      }

      const conflicts = await syncRepo.listConflictsByTeam(input.teamId);
      const existing = conflicts.find((c) => c.id === input.conflictId);
      if (!existing) {
        throw new PersistenceError('NOT_FOUND', 'El conflicto indicado no existe.');
      }

      const resolved = await input.gateway.resolveSyncConflict({
        conflict_id: input.conflictId,
        decision: input.decision,
        merged_data: input.mergedData,
      });

      await syncRepo.putConflict(resolved);

      const ops = await syncRepo.listPendingOperationsByTeam(input.teamId);
      const relatedOp = ops.find((o) => o.id === existing.pending_operation_id);
      if (relatedOp) {
        await syncRepo.putPendingOperation({
          ...relatedOp,
          estado: 'sincronizada',
          synced_at: new Date().toISOString(),
          ultimo_error: undefined,
        });
        if (['rehearsal_attendance','song_practice_check','monthly_schedule_proposal'].includes(existing.entidad_tipo)) {
          await syncRepo.removeActivityAlias(existing.entidad_tipo, relatedOp.entidad_id, existing.entidad_id);
          // The cursor may already have passed the conflicting row. Reconcile it explicitly.
          await syncRepo.saveSyncCursor({ team_id: input.teamId, last_cursor_seq: 0, last_synced_at: new Date().toISOString() });
        }
      }

      const auditEntry: AuditLog = {
        id: generateId(),
        team_id: input.teamId,
        actor_user_id: null,
        actor_membership_id: input.actorMembershipId,
        origen_evento: 'remoto',
        accion: 'conflicto_resuelto_explicitamente',
        entidad_tipo: 'sync_conflict',
        entidad_id: resolved.id,
        contexto: {
          decision: input.decision,
          entidad_tipo: existing.entidad_tipo,
          entidad_id: existing.entidad_id,
          revision_base: existing.revision_base,
          revision_remota: existing.revision_remota,
        },
        created_at: new Date().toISOString(),
      };
      await auditRepo.append(auditEntry);

      return resolved;
    },
  };
}
