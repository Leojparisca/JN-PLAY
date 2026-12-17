import { FormEvent, useCallback, useEffect, useState } from 'react';
import { createAuthAndGovernanceService } from '../../application/authAndGovernanceService';
import { createSetlistService } from '../../application/setlistService';
import { createSongService } from '../../application/songService';
import { createTeamService } from '../../application/teamService';
import {
  ArrangementWithStructure,
  KEY_MODES,
  KeyMode,
  Membership,
  NOTE_ROOTS,
  NoteRoot,
  SetlistDraftItem,
  SetlistVersion,
  SetlistVersionWithItems,
  SetlistWithDraftItems,
  SongWithDetails,
  Team,
  TeamMemberDetails,
} from '../../domain/models';
import { canPerformPermissionAction } from '../../domain/permissions';
import { SetlistDraftItemInput, canEditSetlist, validateSetlistInput } from '../../domain/setlistValidation';
import { SetlistListSummary } from '../../infrastructure/idb/setlistRepository';
import { createSyncAndResourceRepositories } from '../../infrastructure/idb/syncAndResourceRepository';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';
import { ChordTextView } from '../components/ChordTextView';
import { SetlistGovernancePanel } from '../components/SetlistGovernancePanel';
import { SetlistSongPicker } from '../components/SetlistSongPicker';

type SetlistService = ReturnType<typeof createSetlistService>;
type SongService = ReturnType<typeof createSongService>;

type SetlistViewMode =
  | { mode: 'list' }
  | { mode: 'create' }
  | { mode: 'editor'; setlistId: string }
  | { mode: 'versions'; setlistId: string }
  | { mode: 'version-detail'; setlistId: string; versionId: string };

interface SetlistsPageProps {
  activeTeam: Team | null;
  setlistService: SetlistService;
  songService: SongService;
  teamService?: ReturnType<typeof createTeamService>;
  authService?: ReturnType<typeof createAuthAndGovernanceService>;
  syncRepo?: ReturnType<typeof createSyncAndResourceRepositories>;
  gateway?: RemoteBackendGateway | null;
  isOnline?: boolean;
  activeRemoteMembership?: Membership | null;
  selectedSetlistId: string | null;
  onSelectSetlistId: (id: string | null) => void;
  onPendingChange: () => Promise<void>;
  onOpenSongInLibrary: (songId: string) => void;
  onOpenStageMode: (versionId: string) => void;
  onGoHome: () => void;
}

function formatDateShort(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('es-ES', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const SetlistsPage = ({
  activeTeam,
  setlistService,
  songService,
  teamService,
  authService,
  syncRepo,
  gateway = null,
  isOnline = true,
  activeRemoteMembership = null,
  selectedSetlistId,
  onSelectSetlistId,
  onPendingChange,
  onOpenSongInLibrary,
  onOpenStageMode,
  onGoHome,
}: SetlistsPageProps) => {
  const [view, setView] = useState<SetlistViewMode>(() =>
    selectedSetlistId ? { mode: 'editor', setlistId: selectedSetlistId } : { mode: 'list' },
  );
  const [summaries, setSummaries] = useState<SetlistListSummary[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMemberDetails[]>([]);
  const [query, setQuery] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Create form state
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');

  // Active editor state
  const [activeDetails, setActiveDetails] = useState<SetlistWithDraftItems | null>(null);
  const [songDetailsMap, setSongDetailsMap] = useState<Record<string, SongWithDetails>>({});
  const [showSongPicker, setShowSongPicker] = useState(false);
  const [editingMeta, setEditingMeta] = useState(false);
  const [metaName, setMetaName] = useState('');
  const [metaDesc, setMetaDesc] = useState('');
  const [confirmArchive, setConfirmArchive] = useState(false);

  // Snapshot freeze form
  const [showFreezeForm, setShowFreezeForm] = useState(false);
  const [freezeNotes, setFreezeNotes] = useState('');

  // Editing individual item state
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemArrId, setItemArrId] = useState('');
  const [itemKeyRoot, setItemKeyRoot] = useState<NoteRoot>('C');
  const [itemKeyMode, setItemKeyMode] = useState<KeyMode>('mayor');
  const [itemBpmText, setItemBpmText] = useState('');
  const [itemNotes, setItemNotes] = useState('');
  const [previewItemId, setPreviewItemId] = useState<string | null>(null);

  // Versions state
  const [versions, setVersions] = useState<SetlistVersion[]>([]);
  const [activeVersion, setActiveVersion] = useState<SetlistVersionWithItems | null>(null);
  const [expandedSnapshotItemId, setExpandedSnapshotItemId] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    if (!activeTeam) {
      setSummaries([]);
      return;
    }
    try {
      setLoading(true);
      setError(null);
      const data = await setlistService.listSetlists(activeTeam.id, {
        query,
        includeArchived,
      });
      setSummaries(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar los setlists.');
    } finally {
      setLoading(false);
    }
  }, [activeTeam, includeArchived, query, setlistService]);

  const loadEditor = useCallback(
    async (setlistId: string) => {
      if (!activeTeam) return;
      try {
        setLoading(true);
        setError(null);
        const [loaded, vers, roster] = await Promise.all([
          setlistService.getSetlistDetails(setlistId, activeTeam.id),
          setlistService.listVersions(setlistId, activeTeam.id),
          teamService ? teamService.listMembers(activeTeam.id) : Promise.resolve([]),
        ]);
        if (!loaded) {
          setActiveDetails(null);
          onSelectSetlistId(null);
          setView({ mode: 'list' });
          return;
        }
        setActiveDetails(loaded);
        setVersions(vers);
        setTeamMembers(roster);
        setMetaName(loaded.setlist.nombre);
        setMetaDesc(loaded.setlist.descripcion ?? '');

        const uniqueSongIds = Array.from(new Set(loaded.items.map((i) => i.song_id)));
        const nextMap: Record<string, SongWithDetails> = {};
        for (const sId of uniqueSongIds) {
          try {
            const sDetails = await songService.getSongDetails(sId, activeTeam.id);
            if (sDetails) nextMap[sId] = sDetails;
          } catch {
            // Ignora canción inaccesible individualmente sin romper el setlist
          }
        }
        setSongDetailsMap(nextMap);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al abrir el setlist.');
      } finally {
        setLoading(false);
      }
    },
    [activeTeam, onSelectSetlistId, setlistService, songService, teamService],
  );

  const loadVersions = useCallback(
    async (setlistId: string) => {
      if (!activeTeam) return;
      try {
        setLoading(true);
        setError(null);
        const list = await setlistService.listVersions(setlistId, activeTeam.id);
        setVersions(list);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al cargar el historial de versiones.');
      } finally {
        setLoading(false);
      }
    },
    [activeTeam, setlistService],
  );

  useEffect(() => {
    if (!activeTeam) {
      setView({ mode: 'list' });
      setActiveDetails(null);
      return;
    }
    if (selectedSetlistId && view.mode === 'editor' && view.setlistId === selectedSetlistId) {
      void loadEditor(selectedSetlistId);
    } else if (view.mode === 'list') {
      void loadList();
    }
  }, [activeTeam, loadEditor, loadList, selectedSetlistId, view.mode]);

  useEffect(() => {
    if (view.mode === 'editor') {
      void loadEditor(view.setlistId);
    } else if (view.mode === 'versions') {
      void loadVersions(view.setlistId);
    }
  }, [loadEditor, loadVersions, view]);

  if (!activeTeam) {
    return (
      <div className="page-stack">
        <header className="page-header">
          <h1>Setlists</h1>
        </header>
        <section className="panel-card">
          <p className="empty-hint">
            Selecciona o crea un equipo local en Inicio para organizar sus setlists.
          </p>
          <button type="button" className="btn-primario" onClick={onGoHome}>
            Ir a Inicio
          </button>
        </section>
      </div>
    );
  }

  const openEditor = (setlistId: string) => {
    setStatusMessage(null);
    setError(null);
    setShowSongPicker(false);
    setEditingMeta(false);
    setConfirmArchive(false);
    setShowFreezeForm(false);
    setEditingItemId(null);
    setPreviewItemId(null);
    onSelectSetlistId(setlistId);
    setView({ mode: 'editor', setlistId });
  };

  const openVersions = async (setlistId: string) => {
    setStatusMessage(null);
    setError(null);
    onSelectSetlistId(setlistId);
    await loadEditor(setlistId);
    await loadVersions(setlistId);
    setView({ mode: 'versions', setlistId });
  };

  const handleCreateSetlist = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const validation = validateSetlistInput({
      team_id: activeTeam.id,
      nombre: newName,
      descripcion: newDesc,
    });
    if (!validation.valid) {
      setError(validation.errors[0]);
      return;
    }
    try {
      const created = await setlistService.createSetlist({
        team_id: activeTeam.id,
        nombre: newName,
        descripcion: newDesc,
      });
      setNewName('');
      setNewDesc('');
      await Promise.all([loadList(), onPendingChange()]);
      await loadEditor(created.id);
    openEditor(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el setlist.');
    }
  };

  const handleSaveMeta = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeDetails) return;
    setError(null);
    try {
      await setlistService.updateSetlistMetadata(activeDetails.setlist.id, activeTeam.id, {
        nombre: metaName,
        descripcion: metaDesc,
      });
      await Promise.all([loadEditor(activeDetails.setlist.id), loadList(), onPendingChange()]);
      setEditingMeta(false);
      setStatusMessage('Metadatos del borrador guardados en IndexedDB.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al actualizar el setlist.');
    }
  };

  const handleAddItem = async (input: SetlistDraftItemInput) => {
    if (!activeDetails) return;
    await setlistService.addDraftItem(activeDetails.setlist.id, activeTeam.id, input);
    await Promise.all([loadEditor(activeDetails.setlist.id), loadList(), onPendingChange()]);
    setShowSongPicker(false);
    setStatusMessage('Canción añadida al borrador en IndexedDB.');
  };

  const beginEditItem = (item: SetlistDraftItem) => {
    setEditingItemId(item.id);
    setItemArrId(item.arrangement_id);
    setItemKeyRoot(item.tonalidad_raiz);
    setItemKeyMode(item.tonalidad_modo);
    setItemBpmText(item.bpm !== undefined ? String(item.bpm) : '');
    setItemNotes(item.notas ?? '');
  };

  const handleSaveItem = async (e: FormEvent, item: SetlistDraftItem) => {
    e.preventDefault();
    if (!activeDetails) return;
    setError(null);

    let bpm: number | undefined;
    if (itemBpmText.trim() !== '') {
      const parsed = Number(itemBpmText.trim());
      if (!Number.isInteger(parsed)) {
        setError('El BPM debe ser un número entero.');
        return;
      }
      bpm = parsed;
    }

    try {
      await setlistService.updateDraftItem(activeDetails.setlist.id, activeTeam.id, item.id, {
        song_id: item.song_id,
        arrangement_id: itemArrId,
        tonalidad_raiz: itemKeyRoot,
        tonalidad_modo: itemKeyMode,
        bpm,
        notas: itemNotes || undefined,
      });
      await Promise.all([loadEditor(activeDetails.setlist.id), onPendingChange()]);
      setEditingItemId(null);
      setStatusMessage('Configuración del elemento guardada en IndexedDB.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al actualizar el elemento.');
    }
  };

  const handleMoveItem = async (itemId: string, direction: -1 | 1) => {
    if (!activeDetails) return;
    setError(null);
    try {
      await setlistService.moveDraftItem(
        activeDetails.setlist.id,
        activeTeam.id,
        itemId,
        direction,
      );
      await Promise.all([loadEditor(activeDetails.setlist.id), onPendingChange()]);
      setStatusMessage('Orden actualizado en IndexedDB.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo reordenar.');
    }
  };

  const handleRemoveItem = async (itemId: string) => {
    if (!activeDetails) return;
    setError(null);
    try {
      await setlistService.removeDraftItem(activeDetails.setlist.id, activeTeam.id, itemId);
      await Promise.all([loadEditor(activeDetails.setlist.id), loadList(), onPendingChange()]);
      setStatusMessage('Elemento eliminado del borrador.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo quitar el elemento.');
    }
  };

  const handleDuplicate = async (sourceId: string) => {
    setError(null);
    try {
      const duplicated = await setlistService.duplicateSetlist(sourceId, activeTeam.id);
      setStatusMessage(`Setlist duplicado como "${duplicated.setlist.nombre}".`);
      await Promise.all([loadList(), onPendingChange()]);
      openEditor(duplicated.setlist.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo duplicar el setlist.');
    }
  };

  const handleArchive = async () => {
    if (!activeDetails) return;
    setError(null);
    try {
      await setlistService.archiveSetlist(activeDetails.setlist.id, activeTeam.id);
      await Promise.all([loadEditor(activeDetails.setlist.id), loadList(), onPendingChange()]);
      setConfirmArchive(false);
      setStatusMessage('Setlist archivado en modo solo lectura.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo archivar el setlist.');
    }
  };

  const handleFreezeSnapshot = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeDetails) return;
    setError(null);
    try {
      const created = await setlistService.freezeLocalSnapshot(
        activeDetails.setlist.id,
        activeTeam.id,
        freezeNotes,
      );
      await Promise.all([
        loadEditor(activeDetails.setlist.id),
        loadVersions(activeDetails.setlist.id),
        loadList(),
      ]);
      setShowFreezeForm(false);
      setFreezeNotes('');
      setStatusMessage(
        `Instantánea local v${created.version.numero_version} congelada e inmutable (pendiente de publicación oficial en Fase 4).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo congelar la instantánea local.');
    }
  };

  const handleCreateDraftFromVersion = async (versionId: string) => {
    setError(null);
    try {
      const created = await setlistService.createDraftFromVersion(versionId, activeTeam.id);
      setStatusMessage(`Nuevo borrador "${created.setlist.nombre}" creado desde la instantánea.`);
      await Promise.all([loadList(), onPendingChange()]);
      openEditor(created.setlist.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el borrador desde la versión.');
    }
  };

  if (view.mode === 'create') {
    return (
      <div className="page-stack">
        <form className="panel-card form-stack" onSubmit={handleCreateSetlist} noValidate>
          <div className="panel-header">
            <h2>Nuevo setlist</h2>
          </div>

          {error && (
            <div className="alert-rojo form-alert" role="alert">
              {error}
            </div>
          )}

          <div className="form-field">
            <label htmlFor="setlist-name">Nombre del setlist *</label>
            <input
              id="setlist-name"
              type="text"
              className="input-control"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Ej. Domingo 20 - Diciembre"
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor="setlist-desc">Descripción</label>
            <textarea
              id="setlist-desc"
              className="input-control"
              rows={3}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Notas o enfoque del servicio..."
            />
          </div>

          <div className="form-actions">
            <button type="submit" className="btn-primario">
              Crear setlist
            </button>
            <button
              type="button"
              className="btn-secundario"
              onClick={() => {
                setError(null);
                setView({ mode: 'list' });
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (view.mode === 'version-detail' && activeVersion) {
    return (
      <div className="page-stack">
        <div className="detail-topbar">
          <button
            type="button"
            className="btn-secundario btn-compact"
            onClick={() => setView({ mode: 'versions', setlistId: view.setlistId })}
          >
            ← Volver al historial
          </button>
          <div className="detail-actions">
            <button
              type="button"
              className="btn-primario btn-compact"
              onClick={() => onOpenStageMode(activeVersion.version.id)}
            >
              Modo escenario
            </button>
            <button
              type="button"
              className="btn-secundario btn-compact"
              onClick={() => void handleCreateDraftFromVersion(activeVersion.version.id)}
            >
              Crear nuevo borrador desde esta versión
            </button>
          </div>
        </div>

        {error && (
          <div className="alert-rojo form-alert" role="alert">
            {error}
          </div>
        )}

        <section className="panel-card">
          <div className="panel-header">
            <div>
              <h1>
                {activeVersion.version.snapshot_completo.nombre} (v
                {activeVersion.version.numero_version})
              </h1>
              <p className="page-subtitle">Instantánea local inmutable de solo lectura</p>
            </div>
            <span className="badge-local">Pendiente de publicación oficial</span>
          </div>

          {activeVersion.version.snapshot_completo.descripcion && (
            <p className="page-subtitle">{activeVersion.version.snapshot_completo.descripcion}</p>
          )}

          <dl className="meta-strip">
            <div>
              <dt>Congelada el</dt>
              <dd>{formatDateShort(activeVersion.version.created_at)}</dd>
            </div>
            <div>
              <dt>Revisión de borrador origen</dt>
              <dd>r{activeVersion.version.snapshot_completo.revision_borrador_origen}</dd>
            </div>
            <div>
              <dt>Canciones congeladas</dt>
              <dd>{activeVersion.items.length}</dd>
            </div>
          </dl>

          {activeVersion.version.notas_publicacion && (
            <p className="arrangement-notes">{activeVersion.version.notas_publicacion}</p>
          )}
        </section>

        <section className="panel-card">
          <h2>Contenido musical congelado</h2>
          <ol className="song-list" aria-label="Canciones de la instantánea">
            {activeVersion.items.map((item, idx) => {
              const snap = item.snapshot_contenido_musical;
              const isExpanded = expandedSnapshotItemId === item.id;
              const frozenArrangement: ArrangementWithStructure = {
                id: snap.arrangement_id,
                song_id: snap.song_id,
                team_id: activeVersion.version.team_id,
                nombre_arreglo: snap.arrangement_nombre,
                tonalidad_base_raiz: snap.arrangement_tonalidad_base_raiz,
                tonalidad_base_modo: snap.arrangement_tonalidad_base_modo,
                preferencia_alteraciones: snap.arrangement_preferencia_alteraciones,
                bpm_referencia: snap.arrangement_bpm_referencia,
                compas: snap.arrangement_compas,
                notas_musicales: snap.arrangement_notas_musicales,
                es_predeterminado: true,
                revision: snap.arrangement_revision_al_congelar,
                created_by: null,
                created_at: activeVersion.version.created_at,
                updated_at: activeVersion.version.created_at,
                secciones: snap.secciones,
              };

              return (
                <li key={item.id} className="surface-well">
                  <div className="panel-header">
                    <div>
                      <strong>
                        {idx + 1}. {snap.song_titulo}
                      </strong>
                      {snap.song_artista && <p className="song-artist">{snap.song_artista}</p>}
                      <p className="field-help">
                        Arreglo: {snap.arrangement_nombre} · Tonalidad:{' '}
                        <strong>
                          {item.tonalidad_raiz} {item.tonalidad_modo}
                        </strong>
                        {item.bpm !== undefined ? ` · ${item.bpm} BPM` : ''}
                      </p>
                      {item.notas_interpretacion && (
                        <p className="arrangement-notes">{item.notas_interpretacion}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn-secundario btn-compact"
                      onClick={() => setExpandedSnapshotItemId(isExpanded ? null : item.id)}
                    >
                      {isExpanded ? 'Ocultar cifrado' : 'Ver cifrado congelado'}
                    </button>
                  </div>

                  {isExpanded && (
                    <ChordTextView
                      key={`${item.id}-${item.tonalidad_raiz}`}
                      arrangement={frozenArrangement}
                      initialTargetRoot={item.tonalidad_raiz}
                    />
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    );
  }

  if (view.mode === 'versions') {
    return (
      <div className="page-stack">
        <div className="detail-topbar">
          <button
            type="button"
            className="btn-secundario btn-compact"
            onClick={() => openEditor(view.setlistId)}
          >
            ← Volver al setlist
          </button>
        </div>

        <section className="panel-card">
          <div className="panel-header">
            <div>
              <h1>
                Instantáneas locales{' '}
                {activeDetails ? `de ${activeDetails.setlist.nombre}` : ''}
              </h1>
              <p className="page-subtitle">Historial inmutable de versiones guardadas</p>
            </div>
          </div>

          <p className="field-help">
            Las instantáneas locales conservan una copia completa e inmutable de canciones,
            arreglos, letras y acordes. La publicación oficial compartida estará disponible cuando
            exista backend y autorización (Fase 4).
          </p>

          {error && (
            <div className="alert-rojo form-alert" role="alert">
              {error}
            </div>
          )}

          {versions.length === 0 ? (
            <p className="empty-hint">
              Este setlist aún no tiene instantáneas congeladas.
            </p>
          ) : (
            <ul className="song-list" aria-label="Historial de versiones">
              {versions.map((ver) => (
                <li key={ver.id} className="surface-well">
                  <div className="panel-header">
                    <div>
                      <strong>
                        Versión v{ver.numero_version} · {ver.snapshot_completo.nombre}
                      </strong>
                      <p className="field-help">
                        {formatDateShort(ver.created_at)} · {ver.snapshot_completo.items_count}{' '}
                        canciones · Borrador r{ver.snapshot_completo.revision_borrador_origen}
                      </p>
                      {ver.notas_publicacion && (
                        <p className="arrangement-notes">{ver.notas_publicacion}</p>
                      )}
                    </div>
                    <div className="detail-actions">
                      <span className="badge-local">
                        {ver.estado_publicacion === 'instantanea_local'
                          ? 'Instantánea local'
                          : 'Publicada oficialmente'}
                      </span>
                      <button
                        type="button"
                        className="btn-primario btn-compact"
                        onClick={() => onOpenStageMode(ver.id)}
                      >
                        Modo escenario
                      </button>
                      <button
                        type="button"
                        className="btn-secundario btn-compact"
                        onClick={async () => {
                          const loaded = await setlistService.getVersionDetails(
                            ver.id,
                            activeTeam.id,
                          );
                          if (loaded) {
                            setActiveVersion(loaded);
                            setExpandedSnapshotItemId(null);
                            setView({
                              mode: 'version-detail',
                              setlistId: view.setlistId,
                              versionId: ver.id,
                            });
                          }
                        }}
                      >
                        Abrir instantánea
                      </button>
                      <button
                        type="button"
                        className="btn-secundario btn-compact"
                        onClick={() => void handleCreateDraftFromVersion(ver.id)}
                      >
                        Nuevo borrador
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  }

  if (view.mode === 'editor') {
    if (!activeDetails || activeDetails.setlist.id !== view.setlistId) {
      return (
        <div className="page-stack">
          <div className="panel-card" role="status">
            Cargando editor del setlist…
          </div>
        </div>
      );
    }
    const isEditable = canEditSetlist(activeDetails.setlist.estado);

    return (
      <div className="page-stack">
        <div className="detail-topbar">
          <button
            type="button"
            className="btn-secundario btn-compact"
            onClick={() => {
              onSelectSetlistId(null);
              setView({ mode: 'list' });
            }}
          >
            ← Volver a setlists
          </button>

          <div className="detail-actions">
            <button
              type="button"
              className="btn-secundario btn-compact"
              onClick={() => void openVersions(activeDetails.setlist.id)}
            >
              Historial ({activeDetails.versionsCount})
            </button>
            <button
              type="button"
              className="btn-secundario btn-compact"
              onClick={() => void handleDuplicate(activeDetails.setlist.id)}
            >
              Duplicar
            </button>
            {isEditable && (
              <button
                type="button"
                className="btn-peligro btn-compact"
                onClick={() => setConfirmArchive(true)}
              >
                Archivar
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="alert-rojo form-alert" role="alert">
            {error}
          </div>
        )}

        {statusMessage && (
          <div className="alert-azul form-alert" role="status">
            {statusMessage}
          </div>
        )}

        {!isEditable && (
          <div className="alert-rojo form-alert" role="status">
            <strong>Setlist archivado (solo lectura)</strong>
            <p>
              No puede modificarse sin conexión. Puedes consultar su historial o duplicarlo para
              crear un nuevo borrador.
            </p>
            {authService &&
              gateway &&
              activeRemoteMembership &&
              canPerformPermissionAction('setlist:restore_archived', {
                membership: activeRemoteMembership,
              }) && (
                <div className="form-actions">
                  <button
                    type="button"
                    className="btn-secundario btn-compact"
                    disabled={!isOnline}
                    onClick={async () => {
                      setError(null);
                      try {
                        await authService.restoreSetlistOfficial(gateway, isOnline, {
                          setlistId: activeDetails.setlist.id,
                          actorMembership: activeRemoteMembership,
                        });
                        await Promise.all([
                          loadEditor(activeDetails.setlist.id),
                          loadList(),
                          onPendingChange(),
                        ]);
                        setStatusMessage('Setlist restaurado oficialmente en línea.');
                      } catch (err) {
                        setError(
                          err instanceof Error
                            ? err.message
                            : 'No se pudo restaurar el setlist.',
                        );
                      }
                    }}
                  >
                    Restaurar setlist (requiere conexión)
                  </button>
                </div>
              )}
          </div>
        )}

        {confirmArchive && (
          <div className="panel-card" role="dialog" aria-label="Confirmar archivado">
            <p>
              <strong>¿Archivar "{activeDetails.setlist.nombre}"?</strong> Pasará a modo solo
              lectura conservando sus elementos e instantáneas.
            </p>
            <div className="form-actions">
              <button type="button" className="btn-peligro" onClick={() => void handleArchive()}>
                Confirmar archivado
              </button>
              <button
                type="button"
                className="btn-secundario"
                onClick={() => setConfirmArchive(false)}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        <section className="panel-card">
          {!editingMeta ? (
            <>
              <div className="panel-header">
                <div>
                  <h1>{activeDetails.setlist.nombre}</h1>
                  <p className="page-subtitle">
                    {activeDetails.setlist.estado === 'borrador' ? 'Borrador local' : 'Archivado'} (revisión r{activeDetails.setlist.revision_borrador})
                  </p>
                  {activeDetails.setlist.descripcion && (
                    <p className="label-muted">{activeDetails.setlist.descripcion}</p>
                  )}
                </div>
                {isEditable && (
                  <button
                    type="button"
                    className="btn-secundario btn-compact"
                    onClick={() => setEditingMeta(true)}
                  >
                    Editar nombre
                  </button>
                )}
              </div>

            <div className="badge-row">
              <span className="badge-local">Guardado en IndexedDB</span>
              <span className="meta-pill">
                {activeRemoteMembership
                  ? `Equipo conectado · Rol: ${activeRemoteMembership.rol ?? 'sin rol'}`
                  : 'Espacio local en dispositivo'}
              </span>
            </div>
            </>
          ) : (
            <form className="form-stack" onSubmit={handleSaveMeta} noValidate>
              <div className="form-field">
                <label htmlFor="edit-setlist-name">Nombre del setlist *</label>
                <input
                  id="edit-setlist-name"
                  type="text"
                  className="input-control"
                  value={metaName}
                  onChange={(e) => setMetaName(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label htmlFor="edit-setlist-desc">Descripción</label>
                <textarea
                  id="edit-setlist-desc"
                  className="input-control"
                  rows={2}
                  value={metaDesc}
                  onChange={(e) => setMetaDesc(e.target.value)}
                />
              </div>
              <div className="form-actions">
                <button type="submit" className="btn-primario btn-compact">
                  Guardar metadatos
                </button>
                <button
                  type="button"
                  className="btn-secundario btn-compact"
                  onClick={() => setEditingMeta(false)}
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}
        </section>

        {isEditable && (
          <section className="panel-card">
            <div className="panel-header">
              <h2>Planificación ({activeDetails.items.length} canciones)</h2>
              <div className="detail-actions">
                <button
                  type="button"
                  className="btn-primario btn-compact"
                  onClick={() => setShowSongPicker((v) => !v)}
                >
                  + Añadir canción
                </button>
                <button
                  type="button"
                  className="btn-secundario btn-compact"
                  disabled={activeDetails.items.length === 0}
                  onClick={() => setShowFreezeForm((v) => !v)}
                >
                  Congelar instantánea local
                </button>
              </div>
            </div>

            {showFreezeForm && (
              <form className="form-stack sub-form" onSubmit={handleFreezeSnapshot}>
                <p className="field-help">
                  Crea una instantánea local inmutable con todas las canciones, arreglos, letras y
                  acordes actuales. No equivale a publicación oficial compartida.
                </p>
                <div className="form-field">
                  <label htmlFor="freeze-notes">Notas de la instantánea (opcional)</label>
                  <input
                    id="freeze-notes"
                    type="text"
                    className="input-control"
                    value={freezeNotes}
                    onChange={(e) => setFreezeNotes(e.target.value)}
                    placeholder="Ej. Ensayo jueves · tonos confirmados"
                  />
                </div>
                <div className="form-actions">
                  <button type="submit" className="btn-primario btn-compact">
                    Confirmar instantánea local
                  </button>
                  <button
                    type="button"
                    className="btn-secundario btn-compact"
                    onClick={() => setShowFreezeForm(false)}
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}
          </section>
        )}

        {isEditable && showSongPicker && (
          <SetlistSongPicker
            teamId={activeTeam.id}
            songService={songService}
            onAdd={handleAddItem}
            onOpenSongInLibrary={onOpenSongInLibrary}
            onClose={() => setShowSongPicker(false)}
          />
        )}

        <section className="page-stack" aria-label="Canciones del setlist">
          {activeDetails.items.length === 0 ? (
            <div className="panel-card empty-state">
              <h3>Sin canciones en este setlist</h3>
              <p className="empty-hint">
                Añade canciones de la biblioteca del equipo para definir orden, arreglo, tonalidad y
                BPM.
              </p>
            </div>
          ) : (
            activeDetails.items.map((item, idx) => {
              const sDetails = songDetailsMap[item.song_id];
              const selectedArr = sDetails?.arreglos.find((a) => a.id === item.arrangement_id);
              const isEditingThis = editingItemId === item.id;
              const isPreviewingThis = previewItemId === item.id;

              return (
                <article key={item.id} className="panel-card">
                  <div className="panel-header">
                    <div>
                      <h3>
                        {idx + 1}. {sDetails?.song.titulo ?? 'Canción no disponible'}
                      </h3>
                      {sDetails?.song.artista && (
                        <p className="song-artist">{sDetails.song.artista}</p>
                      )}
                      <p className="field-help">
                        Arreglo: <strong>{selectedArr?.nombre_arreglo ?? 'No encontrado'}</strong> ·
                        Tonalidad:{' '}
                        <strong>
                          {item.tonalidad_raiz} {item.tonalidad_modo}
                        </strong>
                        {item.bpm !== undefined ? ` · ${item.bpm} BPM` : ''}
                      </p>
                      {sDetails && !sDetails.song.activa && (
                        <span className="badge-rojo">Canción archivada en biblioteca</span>
                      )}
                      {item.notas && <p className="arrangement-notes">{item.notas}</p>}
                    </div>

                    <div className="detail-actions">
                      {selectedArr && (
                        <button
                          type="button"
                          className="btn-secundario btn-compact"
                          onClick={() => setPreviewItemId(isPreviewingThis ? null : item.id)}
                        >
                          {isPreviewingThis ? 'Ocultar vista' : 'Vista transpuesta'}
                        </button>
                      )}
                      {isEditable && (
                        <>
                          <button
                            type="button"
                            className="btn-secundario btn-compact"
                            disabled={idx === 0}
                            onClick={() => void handleMoveItem(item.id, -1)}
                            aria-label={`Subir ${sDetails?.song.titulo ?? 'canción'}`}
                          >
                            Subir
                          </button>
                          <button
                            type="button"
                            className="btn-secundario btn-compact"
                            disabled={idx === activeDetails.items.length - 1}
                            onClick={() => void handleMoveItem(item.id, 1)}
                            aria-label={`Bajar ${sDetails?.song.titulo ?? 'canción'}`}
                          >
                            Bajar
                          </button>
                          <button
                            type="button"
                            className="btn-secundario btn-compact"
                            onClick={() =>
                              isEditingThis ? setEditingItemId(null) : beginEditItem(item)
                            }
                          >
                            {isEditingThis ? 'Cerrar' : 'Configurar'}
                          </button>
                          <button
                            type="button"
                            className="btn-peligro btn-compact"
                            onClick={() => void handleRemoveItem(item.id)}
                          >
                            Quitar
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {isEditingThis && sDetails && (
                    <form
                      className="form-stack sub-form"
                      onSubmit={(e) => void handleSaveItem(e, item)}
                    >
                      <div className="form-field">
                        <label htmlFor={`item-arr-${item.id}`}>Arreglo</label>
                        <select
                          id={`item-arr-${item.id}`}
                          className="input-control"
                          value={itemArrId}
                          onChange={(e) => setItemArrId(e.target.value)}
                        >
                          {sDetails.arreglos.map((arr) => (
                            <option key={arr.id} value={arr.id}>
                              {arr.nombre_arreglo} (Base: {arr.tonalidad_base_raiz})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="form-grid-3">
                        <div className="form-field">
                          <label htmlFor={`item-key-${item.id}`}>Tonalidad</label>
                          <select
                            id={`item-key-${item.id}`}
                            className="input-control"
                            value={itemKeyRoot}
                            onChange={(e) => setItemKeyRoot(e.target.value as NoteRoot)}
                          >
                            {NOTE_ROOTS.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="form-field">
                          <label htmlFor={`item-mode-${item.id}`}>Modo</label>
                          <select
                            id={`item-mode-${item.id}`}
                            className="input-control"
                            value={itemKeyMode}
                            onChange={(e) => setItemKeyMode(e.target.value as KeyMode)}
                          >
                            {KEY_MODES.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="form-field">
                          <label htmlFor={`item-bpm-${item.id}`}>BPM</label>
                          <input
                            id={`item-bpm-${item.id}`}
                            type="number"
                            min={20}
                            max={350}
                            className="input-control"
                            value={itemBpmText}
                            onChange={(e) => setItemBpmText(e.target.value)}
                          />
                        </div>
                      </div>

                      <div className="form-field">
                        <label htmlFor={`item-notes-${item.id}`}>Notas e indicaciones</label>
                        <input
                          id={`item-notes-${item.id}`}
                          type="text"
                          className="input-control"
                          value={itemNotes}
                          onChange={(e) => setItemNotes(e.target.value)}
                        />
                      </div>

                      <div className="form-actions">
                        <button type="submit" className="btn-primario btn-compact">
                          Guardar cambios
                        </button>
                      </div>
                    </form>
                  )}

                  {isPreviewingThis && selectedArr && (
                    <div className="sub-form">
                      <ChordTextView
                        key={`${selectedArr.id}-${item.tonalidad_raiz}-${item.id}`}
                        arrangement={selectedArr}
                        initialTargetRoot={item.tonalidad_raiz}
                      />
                    </div>
                  )}
                </article>
              );
            })
          )}
        </section>

        {authService && syncRepo && activeRemoteMembership && (
          <SetlistGovernancePanel
            teamId={activeTeam.id}
            setlist={activeDetails.setlist}
            versions={versions}
            members={teamMembers}
            activeMembership={activeRemoteMembership}
            gateway={gateway}
            isOnline={isOnline}
            authService={authService}
            syncRepo={syncRepo}
            onUpdated={async () => {
              const vers = await setlistService.listVersions(activeDetails.setlist.id, activeTeam.id);
              setVersions(vers);
              await loadEditor(activeDetails.setlist.id);
              await loadList();
              await onPendingChange();
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <h1>Setlists</h1>
          <p className="page-subtitle">Planificación de {activeTeam.nombre}</p>
        </div>
        <button
          type="button"
          className="btn-primario"
          onClick={() => {
            setError(null);
            setStatusMessage(null);
            setView({ mode: 'create' });
          }}
        >
          + Nuevo setlist
        </button>
      </header>

      <section className="panel-card search-bar-card">
        <div className="search-controls">
          <div className="form-field search-input-wrap">
            <label htmlFor="setlist-search">Buscar setlist por nombre</label>
            <input
              id="setlist-search"
              type="search"
              className="input-control"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar setlist..."
            />
          </div>

          <label className="checkbox-inline">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
            />
            Mostrar archivados
          </label>
        </div>
      </section>

      {error && (
        <div className="alert-rojo form-alert" role="alert">
          {error}
        </div>
      )}

      {statusMessage && (
        <div className="alert-azul form-alert" role="status">
          {statusMessage}
        </div>
      )}

      {loading ? (
        <div className="panel-card" role="status">
          Cargando setlists desde IndexedDB…
        </div>
      ) : summaries.length === 0 ? (
        <div className="panel-card empty-state">
          <h2>No hay setlists registrados</h2>
          <p className="empty-hint">
            {query
              ? 'No se encontraron setlists con ese nombre.'
              : 'Crea el primer setlist del equipo para ordenar canciones, arreglos y tonalidades.'}
          </p>
        </div>
      ) : (
        <ul className="song-list" aria-label="Listado de setlists">
          {summaries.map(({ setlist, itemsCount, versionsCount }) => (
            <li key={setlist.id} className="panel-card">
              <div className="panel-header">
                <div>
                  <h3>{setlist.nombre}</h3>
                  {setlist.descripcion && <p className="song-artist">{setlist.descripcion}</p>}
                  <p className="field-help">
                    {itemsCount} {itemsCount === 1 ? 'canción' : 'canciones'} · Actualizado{' '}
                    {formatDateShort(setlist.updated_at)}
                  </p>
                </div>

                <div className="detail-actions">
                  <span className={setlist.estado === 'archivado' ? 'badge-rojo' : 'badge-local'}>
                    {setlist.estado === 'archivado' ? 'Archivado' : 'Borrador'}
                  </span>
                  {versionsCount > 0 && (
                    <button
                      type="button"
                      className="btn-secundario btn-compact"
                      onClick={() => void openVersions(setlist.id)}
                    >
                      Historial ({versionsCount})
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-secundario btn-compact"
                    onClick={() => void handleDuplicate(setlist.id)}
                  >
                    Duplicar
                  </button>
                  <button
                    type="button"
                    className="btn-primario btn-compact"
                    onClick={() => openEditor(setlist.id)}
                  >
                    Abrir
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
