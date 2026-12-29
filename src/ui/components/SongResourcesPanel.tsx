import { ChangeEvent, useCallback, useEffect, useState } from 'react';
import { useMorphFeedback } from '../hooks/useMorphFeedback';
import { createSongResourceService } from '../../application/songResourceService';
import {
  SONG_RESOURCE_TYPES,
  SongResource,
  SongResourceType,
} from '../../domain/models';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';
import {
  Button,
  Chip,
  InlineNotice,
  ListRow,
  SectionHeader,
  SelectField,
  Surface,
  SwitchControl,
} from '../design-system';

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
  const uploadMorph = useMorphFeedback();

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
    uploadMorph.startLoading();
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
      uploadMorph.triggerSuccess(1200);
      setStatus(
        saved.estado_subida === 'subido'
          ? `Recurso "${saved.nombre_archivo}" subido al almacenamiento remoto privado.`
          : `Recurso "${saved.nombre_archivo}" guardado localmente en cola para subir cuando haya sesión y conexión.`,
      );
      await loadResources();
    } catch (err) {
      uploadMorph.triggerError(450);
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
    <Surface variant="elevated">
      <SectionHeader
        title="Recursos musicales adjuntos (PDF, audio, documentos)"
        subtitle="Límite de 50 MB por archivo (bucket privado por equipo). Sin conexión o sin sesión, se conserva en la cola local sin afirmar subida remota."
        level="h3"
      />

      {error && (
        <InlineNotice tone="danger" role="alert">
          {error}
        </InlineNotice>
      )}
      {status && (
        <InlineNotice tone="info" role="status">
          {status}
        </InlineNotice>
      )}

      <div className="form-stack">
        <SelectField
          id={`res-type-${songId}`}
          label="Tipo de recurso"
          value={tipo}
          onChange={(e) => setTipo(e.target.value as SongResourceType)}
        >
          {SONG_RESOURCE_TYPES.map((t) => (
            <option key={t} value={t}>
              {RESOURCE_TYPE_LABELS[t]}
            </option>
          ))}
        </SelectField>

        <div
          className={`mmw-field jn-upload-pill${
            uploadMorph.feedback !== 'idle' ? ` is-${uploadMorph.feedback}` : ''
          }`}
        >
          <span className="jn-upload-fill" aria-hidden="true" />
          <div className="jn-upload-pill-head">
            <label htmlFor={`res-file-${songId}`} className="mmw-label">
              Adjuntar archivo
            </label>
            {uploadMorph.feedback === 'success' && (
              <span className="jn-upload-done" role="status">
                ✓ Guardado
              </span>
            )}
          </div>
          <input
            id={`res-file-${songId}`}
            type="file"
            className="mmw-input"
            disabled={busy}
            onChange={(e) => void handleFileSelected(e)}
          />
        </div>
      </div>

      <SwitchControl
        id={`res-offline-${songId}`}
        label="Conservar copia offline en IndexedDB"
        checked={keepOffline}
        onChange={setKeepOffline}
      />

      {resources.length === 0 ? (
        <p className="empty-hint">Esta canción todavía no tiene archivos adjuntos.</p>
      ) : (
        <ul className="mmw-list">
          {resources.map((res) => (
            <ListRow
              key={res.id}
              title={res.nombre_archivo}
              subtitle={`${(res.tamano_bytes / 1024).toFixed(1)} KB · Offline: ${
                res.descargado_offline ? 'Guardado en dispositivo' : 'Solo metadatos'
              }`}
              meta={
                <div className="badge-row">
                  <Chip>{RESOURCE_TYPE_LABELS[res.tipo]}</Chip>
                  <Chip tone={res.estado_subida === 'subido' ? 'success' : 'accent'}>
                    {res.estado_subida === 'subido'
                      ? 'En servidor'
                      : 'Pendiente de subida local'}
                  </Chip>
                </div>
              }
              trailing={
                <div className="detail-actions">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() => void handleOpenOrDownload(res)}
                  >
                    {res.descargado_offline ? 'Abrir / Descargar local' : 'Descargar del servidor'}
                  </Button>
                  {res.descargado_offline && res.estado_subida === 'subido' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleEvictOffline(res.id)}
                    >
                      Liberar copia offline
                    </Button>
                  )}
                </div>
              }
            />
          ))}
        </ul>
      )}
    </Surface>
  );
}
