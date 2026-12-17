import { ChangeEvent, useCallback, useEffect, useState } from 'react';
import { createSongResourceService } from '../../application/songResourceService';
import {
  SONG_RESOURCE_TYPES,
  SongResource,
  SongResourceType,
} from '../../domain/models';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';

interface SongResourcesPanelProps {
  songId: string;
  teamId: string;
  gateway: RemoteBackendGateway | null;
  isOnline: boolean;
  actorMembershipId: string | null;
  resourceService: ReturnType<typeof createSongResourceService>;
}

const RESOURCE_TYPE_LABELS: Record<SongResourceType, string> = {
  pdf: 'Partitura / Cifrado PDF',
  audio: 'Pista / Audio',
  documento: 'Documento',
  imagen: 'Imagen',
};

export function SongResourcesPanel({
  songId,
  teamId,
  gateway,
  isOnline,
  actorMembershipId,
  resourceService,
}: SongResourcesPanelProps) {
  const [resources, setResources] = useState<SongResource[]>([]);
  const [tipo, setTipo] = useState<SongResourceType>('pdf');
  const [keepOffline, setKeepOffline] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadResources = useCallback(async () => {
    const list = await resourceService.listBySong(songId, teamId);
    setResources(list);
  }, [resourceService, songId, teamId]);

  useEffect(() => {
    void loadResources();
  }, [loadResources]);

  async function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setStatus(null);
    setBusy(true);
    try {
      const bytes = await file.arrayBuffer();
      const saved = await resourceService.addResource({
        teamId,
        songId,
        tipo,
        filename: file.name,
        mimeType: file.type,
        bytes,
        actorMembershipId,
        gateway,
        isOnline,
        keepOfflineCopy: keepOffline,
      });
      setStatus(
        saved.estado_subida === 'subido'
          ? `Recurso "${saved.nombre_archivo}" subido al almacenamiento remoto privado.`
          : `Recurso "${saved.nombre_archivo}" guardado localmente en cola para subir cuando haya sesión y conexión.`,
      );
      await loadResources();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo adjuntar el recurso.');
    } finally {
      setBusy(false);
    }
  }

  async function handleEvictOffline(resId: string) {
    await resourceService.removeOfflineCopy(resId, teamId);
    setStatus('Copia offline eliminada de IndexedDB (los metadatos siguen disponibles).');
    await loadResources();
  }

  async function handleOpenOrDownload(res: SongResource) {
    setError(null);
    setStatus(null);
    setBusy(true);
    try {
      let local = await resourceService.getOfflineBlob(res.id);
      if (!local) {
        if (!gateway || !isOnline) {
          throw new Error(
            'El archivo no está guardado localmente. Conéctate e inicia sesión para descargarlo.',
          );
        }
        local = await resourceService.downloadRemoteForOffline(res, gateway);
      }
      const blob = new Blob([local.bytes], { type: res.mime_type || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = res.nombre_archivo;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(`Recurso "${res.nombre_archivo}" disponible y descargado.`);
      await loadResources();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo descargar el recurso.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel-card">
      <h3>Recursos musicales adjuntos (PDF, audio, documentos)</h3>
      <p className="label-muted">
        Límite de 50 MB por archivo (bucket privado por equipo). Sin conexión o sin sesión, se
        conserva en la cola local sin afirmar subida remota.
      </p>

      {error && (
        <div className="form-alert alert-error" role="alert">
          {error}
        </div>
      )}
      {status && (
        <div className="form-alert alert-info" role="status">
          {status}
        </div>
      )}

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor={`res-type-${songId}`}>Tipo de recurso</label>
          <select
            id={`res-type-${songId}`}
            className="input-control"
            value={tipo}
            onChange={(e) => setTipo(e.target.value as SongResourceType)}
          >
            {SONG_RESOURCE_TYPES.map((t) => (
              <option key={t} value={t}>
                {RESOURCE_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label htmlFor={`res-file-${songId}`}>Adjuntar archivo</label>
          <input
            id={`res-file-${songId}`}
            type="file"
            className="input-control"
            disabled={busy}
            onChange={(e) => void handleFileSelected(e)}
          />
        </div>
      </div>

      <label className="checkbox-inline">
        <input
          type="checkbox"
          checked={keepOffline}
          onChange={(e) => setKeepOffline(e.target.checked)}
        />
        Conservar copia offline en IndexedDB
      </label>

      {resources.length === 0 ? (
        <p className="empty-hint">Esta canción todavía no tiene archivos adjuntos.</p>
      ) : (
        <ul className="song-list">
          {resources.map((res) => (
            <li key={res.id} className="surface-well">
              <div className="panel-header">
                <strong>{res.nombre_archivo}</strong>
                <div className="badge-row">
                  <span className="meta-pill">{RESOURCE_TYPE_LABELS[res.tipo]}</span>
                  <span className={res.estado_subida === 'subido' ? 'badge-local' : 'badge-rojo'}>
                    {res.estado_subida === 'subido'
                      ? 'En servidor'
                      : 'Pendiente de subida local'}
                  </span>
                </div>
              </div>
              <p className="label-muted">
                {(res.tamano_bytes / 1024).toFixed(1)} KB · Offline:{' '}
                {res.descargado_offline ? 'Guardado en dispositivo' : 'Solo metadatos'}
              </p>
              <div className="detail-actions">
                <button
                  type="button"
                  className="btn-secundario btn-compact"
                  disabled={busy}
                  onClick={() => void handleOpenOrDownload(res)}
                >
                  {res.descargado_offline ? 'Abrir / Descargar local' : 'Descargar del servidor'}
                </button>
                {res.descargado_offline && res.estado_subida === 'subido' && (
                  <button
                    type="button"
                    className="btn-secundario btn-compact"
                    onClick={() => void handleEvictOffline(res.id)}
                  >
                    Liberar copia offline
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
