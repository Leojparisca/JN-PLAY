import {
  AuditLog,
  LocalResourceBlob,
  PendingSyncOperation,
  SongResource,
  SongResourceType,
} from '../domain/models';
import { sha256HexClient } from '../domain/syncAndConflict';
import { PersistenceError, generateId } from '../infrastructure/idb/db';
import { getBrowserStorageInfo } from '../infrastructure/idb/repositories';
import { createSyncAndResourceRepositories } from '../infrastructure/idb/syncAndResourceRepository';
import { RemoteBackendGateway } from '../infrastructure/remote/backendGateway';

export const MAX_RESOURCE_BYTES = 50 * 1024 * 1024; // 50 MB (límite de plan gratuito Supabase Storage)

export function createSongResourceService(
  resourceRepo: ReturnType<typeof createSyncAndResourceRepositories>,
) {
  return {
    listBySong(songId: string, teamId: string): Promise<SongResource[]> {
      return resourceRepo.listSongResources(songId, teamId);
    },

    getOfflineBlob(resourceId: string): Promise<LocalResourceBlob | undefined> {
      return resourceRepo.getLocalResourceBlob(resourceId);
    },

    removeOfflineCopy(resourceId: string, teamId: string): Promise<void> {
      return resourceRepo.removeLocalResourceBlob(resourceId, teamId);
    },

    async addResource(input: {
      teamId: string;
      songId: string;
      arrangementId?: string | null;
      tipo: SongResourceType;
      filename: string;
      mimeType: string;
      bytes: ArrayBuffer;
      actorMembershipId: string | null;
      gateway: RemoteBackendGateway | null;
      isOnline: boolean;
      keepOfflineCopy: boolean;
    }): Promise<SongResource> {
      if (input.bytes.byteLength <= 0) {
        throw new PersistenceError('INTEGRITY_ERROR', 'El archivo adjunto está vacío.');
      }
      if (input.bytes.byteLength > MAX_RESOURCE_BYTES) {
        throw new PersistenceError(
          'QUOTA_EXCEEDED',
          'El archivo supera el límite máximo permitido de 50 MB.',
        );
      }

      if (input.keepOfflineCopy || !input.isOnline || !input.gateway) {
        const storage = await getBrowserStorageInfo();
        if (
          storage.supported &&
          storage.quotaBytes !== undefined &&
          storage.usageBytes !== undefined &&
          storage.usageBytes + input.bytes.byteLength > storage.quotaBytes
        ) {
          throw new PersistenceError(
            'QUOTA_EXCEEDED',
            'Espacio local insuficiente en IndexedDB para conservar este recurso sin conexión.',
          );
        }
      }

      let checksumSha256: string | undefined;
      try {
        const bytesText = new TextDecoder().decode(new Uint8Array(input.bytes.slice(0, 1024)));
        checksumSha256 = await sha256HexClient(
          `${input.filename}:${input.bytes.byteLength}:${bytesText}`,
        );
      } catch {
        checksumSha256 = undefined;
      }

      const id = generateId();
      const safeName = input.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
      const now = new Date().toISOString();
      const storagePath = `${input.teamId}/${input.songId}/${id}-${safeName}`;

      const baseResource: SongResource = {
        id,
        song_id: input.songId,
        arrangement_id: input.arrangementId ?? null,
        team_id: input.teamId,
        tipo: input.tipo,
        nombre_archivo: input.filename,
        mime_type: input.mimeType || 'application/octet-stream',
        tamano_bytes: input.bytes.byteLength,
        storage_path: storagePath,
        checksum_sha256: checksumSha256,
        descargado_offline: input.keepOfflineCopy || !input.isOnline || !input.gateway,
        estado_subida: 'pendiente_subida',
        revision: 1,
        subido_por: input.actorMembershipId,
        activo: true,
        created_at: now,
        updated_at: now,
      };

      let savedResource = baseResource;
      let queued = true;

      if (input.gateway && input.isOnline) {
        const session = await input.gateway.getSession();
        if (session) {
          savedResource = await input.gateway.uploadSongResource({
            resource: baseResource,
            bytes: input.bytes,
          });
          savedResource = {
            ...savedResource,
            descargado_offline: input.keepOfflineCopy,
            estado_subida: 'subido',
          };
          queued = false;
        }
      }

      const blobRecord: LocalResourceBlob | null =
        savedResource.descargado_offline || queued
          ? {
              resource_id: savedResource.id,
              team_id: input.teamId,
              nombre_archivo: savedResource.nombre_archivo,
              mime_type: savedResource.mime_type,
              tamano_bytes: savedResource.tamano_bytes,
              bytes: input.bytes,
              saved_at: now,
            }
          : null;

      const pendingOp: PendingSyncOperation | undefined = queued
        ? {
            id: generateId(),
            team_id: input.teamId,
            actor_membership_id: input.actorMembershipId,
            entidad_tipo: 'song_resource',
            entidad_id: savedResource.id,
            operacion: 'create',
            revision_base: 0,
            payload: { ...savedResource },
            estado: 'pendiente',
            clave_idempotencia: `resource:upload:${savedResource.id}`,
            intentos: 0,
            created_at_local: now,
          }
        : undefined;

      const auditLog: AuditLog = {
        id: generateId(),
        team_id: input.teamId,
        actor_user_id: null,
        actor_membership_id: input.actorMembershipId,
        origen_evento: queued ? 'local' : 'remoto',
        accion: queued ? 'recurso_encolado_local' : 'recurso_subido_remoto',
        entidad_tipo: 'song_resource',
        entidad_id: savedResource.id,
        contexto: {
          song_id: input.songId,
          nombre_archivo: savedResource.nombre_archivo,
          tamano_bytes: savedResource.tamano_bytes,
        },
        created_at: now,
      };

      return resourceRepo.saveSongResourceAndBlob(savedResource, blobRecord, pendingOp, auditLog);
    },

    async downloadRemoteForOffline(
      resource: SongResource,
      gateway: RemoteBackendGateway,
    ): Promise<LocalResourceBlob> {
      const bytes = await gateway.downloadSongResource(resource.storage_path);
      const blob: LocalResourceBlob = {
        resource_id: resource.id,
        team_id: resource.team_id,
        nombre_archivo: resource.nombre_archivo,
        mime_type: resource.mime_type,
        tamano_bytes: bytes.byteLength,
        bytes,
        saved_at: new Date().toISOString(),
      };
      await resourceRepo.saveSongResourceAndBlob(
        {
          ...resource,
          descargado_offline: true,
          updated_at: new Date().toISOString(),
        },
        blob,
      );
      return blob;
    },
  };
}
