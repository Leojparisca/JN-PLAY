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
import {
  AppIcon,
  Button,
  Chip,
  EmptyState,
  FormField,
  InlineNotice,
  ListRow,
  LoadingState,
  MusicalKeyPicker,
  OverlayDialog,
  PageHeader,
  SearchField,
  SectionHeader,
  SegmentedControl,
  SelectField,
  StepperNumber,
  Surface,
  SwitchControl,
  TextAreaField,
  TextField,
  UnderlineTabs,
} from '../design-system';

type SetlistService = ReturnType<typeof createSetlistService>;
type SongService = ReturnType<typeof createSongService>;
type SetlistLibraryTab = 'todos' | 'con_version' | 'borradores' | 'archivados';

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
  const [libraryTab, setLibraryTab] = useState<SetlistLibraryTab>('todos');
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
        includeArchived: includeArchived || libraryTab === 'archivados',
      });
      setSummaries(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar los setlists.');
    } finally {
      setLoading(false);
    }
  }, [activeTeam, includeArchived, libraryTab, query, setlistService]);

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
        <Surface variant="elevated" className="mmw-form-surface">
          <form className="form-stack" onSubmit={handleCreateSetlist} noValidate>
            <SectionHeader
              title="Nuevo setlist"
              subtitle="Crea una planificación musical de borrador aislada para el equipo."
            />

            {error && (
              <InlineNotice tone="danger" role="alert">
                {error}
              </InlineNotice>
            )}

            <TextField
              id="setlist-name"
              label="Nombre del setlist"
              required
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Ej. Domingo 20 - Diciembre"
            />

            <TextAreaField
              id="setlist-desc"
              label="Descripción"
              rows={3}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Notas o enfoque del servicio..."
            />

            <div className="form-actions">
              <Button type="submit" variant="primary">
                Crear setlist
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setError(null);
                  setView({ mode: 'list' });
                }}
              >
                Cancelar
              </Button>
            </div>
          </form>
        </Surface>
      </div>
    );
  }

  if (view.mode === 'version-detail' && activeVersion) {
    return (
      <div className="page-stack">
        <div className="detail-topbar">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setView({ mode: 'versions', setlistId: view.setlistId })}
          >
            ← Volver al historial
          </Button>
          <div className="detail-actions">
            <Button
              variant="primary"
              size="sm"
              onClick={() => onOpenStageMode(activeVersion.version.id)}
            >
              Modo escenario
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleCreateDraftFromVersion(activeVersion.version.id)}
            >
              Crear nuevo borrador desde esta versión
            </Button>
          </div>
        </div>

        {error && (
          <InlineNotice tone="danger" role="alert">
            {error}
          </InlineNotice>
        )}

        <Surface variant="spotlight">
          <SectionHeader
            title={`${activeVersion.version.snapshot_completo.nombre} (v${activeVersion.version.numero_version})`}
            subtitle="Instantánea local inmutable de solo lectura"
            action={
              <Chip tone="accent">
                {activeVersion.version.estado_publicacion === 'publicada_oficial'
                  ? 'Publicada oficialmente'
                  : 'Pendiente de publicación oficial'}
              </Chip>
            }
          />

          {activeVersion.version.snapshot_completo.descripcion && (
            <p className="page-subtitle">{activeVersion.version.snapshot_completo.descripcion}</p>
          )}

          <dl className="meta-strip">
            <div>
              <dt>Congelada el</dt>
              <dd className="num">{formatDateShort(activeVersion.version.created_at)}</dd>
            </div>
            <div>
              <dt>Revisión de borrador origen</dt>
              <dd className="num">r{activeVersion.version.snapshot_completo.revision_borrador_origen}</dd>
            </div>
            <div>
              <dt>Canciones congeladas</dt>
              <dd className="num">{activeVersion.items.length}</dd>
            </div>
          </dl>

          {activeVersion.version.notas_publicacion && (
            <p className="arrangement-notes">{activeVersion.version.notas_publicacion}</p>
          )}
        </Surface>

        <section className="field-band">
          <SectionHeader title="Contenido musical congelado" />
          <ol className="mmw-list" aria-label="Canciones de la instantánea">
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
                <li key={item.id} className="mmw-list-row">
                  <div className="mmw-list-row-static">
                    <div className="mmw-list-row-main">
                      <div className="mmw-list-row-title num">
                        {idx + 1}. {snap.song_titulo}
                      </div>
                      {snap.song_artista && <div className="mmw-list-row-sub">{snap.song_artista}</div>}
                      <div className="mmw-list-row-meta num">
                        Arreglo: {snap.arrangement_nombre} · Tonalidad:{' '}
                        <strong>
                          {item.tonalidad_raiz} {item.tonalidad_modo}
                        </strong>
                        {item.bpm !== undefined ? ` · ${item.bpm} BPM` : ''}
                      </div>
                      {item.notas_interpretacion && (
                        <p className="arrangement-notes">{item.notas_interpretacion}</p>
                      )}
                    </div>
                    <div className="mmw-list-row-trailing">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setExpandedSnapshotItemId(isExpanded ? null : item.id)}
                      >
                        {isExpanded ? 'Ocultar cifrado' : 'Ver cifrado congelado'}
                      </Button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mmw-row-expand">
                      <ChordTextView
                        key={`${item.id}-${item.tonalidad_raiz}`}
                        arrangement={frozenArrangement}
                        initialTargetRoot={item.tonalidad_raiz}
                      />
                    </div>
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
          <Button
            variant="secondary"
            size="sm"
            onClick={() => openEditor(view.setlistId)}
          >
            ← Volver al setlist
          </Button>
        </div>

        <Surface variant="elevated" className="form-stack">
          <PageHeader
            title={`Instantáneas locales ${activeDetails ? `de ${activeDetails.setlist.nombre}` : ''}`}
            subtitle="Historial inmutable de versiones guardadas"
          />

          <p className="field-help">
            Las instantáneas locales conservan una copia completa e inmutable de canciones,
            arreglos, letras y acordes. La publicación oficial compartida requiere backend y autorización.
          </p>

          {error && (
            <InlineNotice tone="danger" role="alert">
              {error}
            </InlineNotice>
          )}

          {versions.length === 0 ? (
            <EmptyState
              title="Sin instantáneas congeladas"
              description="Este setlist aún no tiene instantáneas congeladas."
            />
          ) : (
            <ul className="mmw-list" aria-label="Historial de versiones">
              {versions.map((ver) => (
                <ListRow
                  key={ver.id}
                  title={`Versión v${ver.numero_version} · ${ver.snapshot_completo.nombre}`}
                  subtitle={`${formatDateShort(ver.created_at)} · ${ver.snapshot_completo.items_count} ${
                    ver.snapshot_completo.items_count === 1 ? 'canción' : 'canciones'
                  } · Borrador r${ver.snapshot_completo.revision_borrador_origen}`}
                  meta={
                    ver.notas_publicacion ? (
                      <p className="arrangement-notes">{ver.notas_publicacion}</p>
                    ) : undefined
                  }
                  trailing={
                    <div className="detail-actions">
                      <Chip tone={ver.estado_publicacion === 'publicada_oficial' ? 'success' : 'accent'}>
                        {ver.estado_publicacion === 'instantanea_local'
                          ? 'Instantánea local'
                          : 'Publicada oficialmente'}
                      </Chip>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => onOpenStageMode(ver.id)}
                      >
                        Modo escenario
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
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
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleCreateDraftFromVersion(ver.id)}
                      >
                        Nuevo borrador
                      </Button>
                    </div>
                  }
                />
              ))}
            </ul>
          )}
        </Surface>
      </div>
    );
  }

  if (view.mode === 'editor') {
    if (!activeDetails || activeDetails.setlist.id !== view.setlistId) {
      return (
        <div className="page-stack">
          <LoadingState label="Cargando editor del setlist…" />
        </div>
      );
    }
    const isEditable = canEditSetlist(activeDetails.setlist.estado);

    return (
      <div className="page-stack">
        <div className="st-sticky-detail-bar">
          <div className="detail-actions">
            <button
              type="button"
              className="st-back-link"
              onClick={() => {
                onSelectSetlistId(null);
                setView({ mode: 'list' });
              }}
            >
              <AppIcon name="arrow_back" size={18} />
              <span>Volver a setlists</span>
            </button>
            <Chip tone={isEditable ? 'warning' : 'danger'}>
              {isEditable ? 'Borrador local' : 'Archivado'}
            </Chip>
          </div>

          <div className="detail-actions">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void openVersions(activeDetails.setlist.id)}
            >
              Historial ({activeDetails.versionsCount})
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleDuplicate(activeDetails.setlist.id)}
            >
              Duplicar
            </Button>
            {isEditable && (
              <Button
                variant="danger"
                size="sm"
                onClick={() => setConfirmArchive(true)}
              >
                Archivar
              </Button>
            )}
          </div>
        </div>

        {error && (
          <InlineNotice tone="danger" role="alert">
            {error}
          </InlineNotice>
        )}

        {statusMessage && (
          <InlineNotice tone="info" role="status">
            {statusMessage}
          </InlineNotice>
        )}

        {!isEditable && (
          <InlineNotice tone="danger" title="Setlist archivado (solo lectura)" role="status">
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
                  <Button
                    variant="secondary"
                    size="sm"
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
                  </Button>
                </div>
              )}
          </InlineNotice>
        )}

        <OverlayDialog
          open={confirmArchive}
          title="Confirmar archivado"
          onClose={() => setConfirmArchive(false)}
        >
          <div className="form-stack">
            <p>
              <strong>¿Archivar "{activeDetails.setlist.nombre}"?</strong> Pasará a modo solo
              lectura conservando sus elementos e instantáneas.
            </p>
            <div className="form-actions">
              <Button variant="danger" onClick={() => void handleArchive()}>
                Confirmar archivado
              </Button>
              <Button variant="secondary" onClick={() => setConfirmArchive(false)}>
                Cancelar
              </Button>
            </div>
          </div>
        </OverlayDialog>

        <Surface variant="spotlight">
          {!editingMeta ? (
            <>
              <SectionHeader
                title={activeDetails.setlist.nombre}
                subtitle={`${
                  activeDetails.setlist.estado === 'borrador' ? 'Borrador local' : 'Archivado'
                } (revisión r${activeDetails.setlist.revision_borrador})${
                  activeDetails.setlist.descripcion ? ` · ${activeDetails.setlist.descripcion}` : ''
                }`}
                action={
                  isEditable ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setEditingMeta(true)}
                    >
                      Editar nombre
                    </Button>
                  ) : undefined
                }
              />

              <div className="badge-row">
                <Chip tone="accent">Guardado en IndexedDB</Chip>
                <Chip>
                  {activeRemoteMembership
                    ? `Equipo conectado · Rol: ${activeRemoteMembership.rol ?? 'sin rol'}`
                    : 'Espacio local en dispositivo'}
                </Chip>
              </div>
            </>
          ) : (
            <form className="form-stack" onSubmit={handleSaveMeta} noValidate>
              <TextField
                id="edit-setlist-name"
                label="Nombre del setlist"
                required
                type="text"
                value={metaName}
                onChange={(e) => setMetaName(e.target.value)}
              />
              <TextAreaField
                id="edit-setlist-desc"
                label="Descripción"
                rows={2}
                value={metaDesc}
                onChange={(e) => setMetaDesc(e.target.value)}
              />
              <div className="form-actions">
                <Button type="submit" variant="primary" size="sm">
                  Guardar metadatos
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setEditingMeta(false)}
                >
                  Cancelar
                </Button>
              </div>
            </form>
          )}
        </Surface>

        <div className={isEditable ? 'st-editor-split' : 'page-stack'}>
          <div className="page-stack">
            <section className="field-band" aria-label="Canciones del setlist">
              <div className="panel-header">
                <div>
                  <h3>Secuencia musical</h3>
                  <span className="mmw-field-hint st-mono">
                    {activeDetails.items.length}{' '}
                    {activeDetails.items.length === 1 ? 'canción' : 'canciones'}
                  </span>
                </div>
                {isEditable && (
                  <div className="detail-actions">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => setShowSongPicker((v) => !v)}
                    >
                      + Añadir canción
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={activeDetails.items.length === 0}
                      onClick={() => setShowFreezeForm((v) => !v)}
                    >
                      Congelar instantánea local
                    </Button>
                  </div>
                )}
              </div>

              {isEditable && showFreezeForm && (
                <Surface variant="subtle">
                  <form className="form-stack" onSubmit={handleFreezeSnapshot}>
                    <p className="field-help">
                      Crea una instantánea local inmutable con todas las canciones, arreglos, letras y
                      acordes actuales. No equivale a publicación oficial compartida.
                    </p>
                    <TextField
                      id="freeze-notes"
                      label="Notas de la instantánea (opcional)"
                      type="text"
                      value={freezeNotes}
                      onChange={(e) => setFreezeNotes(e.target.value)}
                      placeholder="Ej. Ensayo jueves · tonos confirmados"
                    />
                    <div className="form-actions">
                      <Button type="submit" variant="primary" size="sm">
                        Confirmar instantánea local
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setShowFreezeForm(false)}
                      >
                        Cancelar
                      </Button>
                    </div>
                  </form>
                </Surface>
              )}

              {activeDetails.items.length === 0 ? (
                <EmptyState
                  title="Sin canciones en este setlist"
                  description="Añade canciones de la biblioteca del equipo para definir orden, arreglo, tonalidad y BPM."
                />
              ) : (
                <ol className="mmw-list">
                  {activeDetails.items.map((item, idx) => {
                    const sDetails = songDetailsMap[item.song_id];
                    const selectedArr = sDetails?.arreglos.find((a) => a.id === item.arrangement_id);
                    const isEditingThis = editingItemId === item.id;
                    const isPreviewingThis = previewItemId === item.id;

                    return (
                      <li key={item.id} className="mmw-list-row">
                        <div className="mmw-list-row-static">
                          <div className="mmw-list-row-main">
                            <div
                              className="mmw-list-row-title num"
                              style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}
                            >
                              <AppIcon
                                name="drag_indicator"
                                size={16}
                                style={{ color: 'var(--text-muted)', flexShrink: 0 }}
                              />
                              <span>
                                {idx + 1}. {sDetails?.song.titulo ?? 'Canción no disponible'}
                              </span>
                            </div>
                            {sDetails?.song.artista && (
                              <div className="mmw-list-row-sub">{sDetails.song.artista}</div>
                            )}
                            <div
                              className="mmw-list-row-meta num"
                              style={{ display: 'flex', flexWrap: 'wrap', columnGap: 'var(--space-3)', rowGap: '2px' }}
                            >
                              <span>
                                Arreglo: <strong>{selectedArr?.nombre_arreglo ?? 'No encontrado'}</strong>
                              </span>
                              <span>
                                Tonalidad:{' '}
                                <strong style={{ color: 'var(--accent-primary)' }}>
                                  {item.tonalidad_raiz} {item.tonalidad_modo}
                                </strong>
                              </span>
                              {item.bpm !== undefined && <span>{item.bpm} BPM</span>}
                            </div>
                            {sDetails && !sDetails.song.activa && (
                              <Chip tone="danger">Canción archivada en biblioteca</Chip>
                            )}
                            {item.notas && <p className="arrangement-notes">{item.notas}</p>}
                          </div>

                          <div className="mmw-list-row-trailing detail-actions">
                            {selectedArr && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => setPreviewItemId(isPreviewingThis ? null : item.id)}
                              >
                                {isPreviewingThis ? 'Ocultar vista' : 'Vista transpuesta'}
                              </Button>
                            )}
                            {isEditable && (
                              <>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  disabled={idx === 0}
                                  onClick={() => void handleMoveItem(item.id, -1)}
                                  aria-label={`Subir ${sDetails?.song.titulo ?? 'canción'}`}
                                >
                                  Subir
                                </Button>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  disabled={idx === activeDetails.items.length - 1}
                                  onClick={() => void handleMoveItem(item.id, 1)}
                                  aria-label={`Bajar ${sDetails?.song.titulo ?? 'canción'}`}
                                >
                                  Bajar
                                </Button>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() =>
                                    isEditingThis ? setEditingItemId(null) : beginEditItem(item)
                                  }
                                >
                                  {isEditingThis ? 'Cerrar' : 'Configurar'}
                                </Button>
                                <Button
                                  variant="danger"
                                  size="sm"
                                  onClick={() => void handleRemoveItem(item.id)}
                                >
                                  Quitar
                                </Button>
                              </>
                            )}
                          </div>
                        </div>

                        {isEditingThis && sDetails && (
                          <form
                            className="form-stack sub-form mmw-row-expand"
                            onSubmit={(e) => void handleSaveItem(e, item)}
                          >
                            <SelectField
                              id={`item-arr-${item.id}`}
                              label="Arreglo"
                              value={itemArrId}
                              onChange={(e) => setItemArrId(e.target.value)}
                            >
                              {sDetails.arreglos.map((arr) => (
                                <option key={arr.id} value={arr.id}>
                                  {arr.nombre_arreglo} (Base: {arr.tonalidad_base_raiz})
                                </option>
                              ))}
                            </SelectField>

                            <div className="mmw-key-mode-grid">
                              <MusicalKeyPicker
                                selectId={`item-key-${item.id}`}
                                label="Tonalidad"
                                value={itemKeyRoot}
                                onChange={(next) => setItemKeyRoot((next || 'C') as NoteRoot)}
                              />

                              <div className="mmw-side-stack">
                                <FormField label="Modo">
                                  <SegmentedControl<KeyMode>
                                    label="Modo"
                                    value={itemKeyMode}
                                    onChange={setItemKeyMode}
                                    options={KEY_MODES.map((m) => ({
                                      value: m,
                                      label: m === 'mayor' ? 'Mayor' : 'Menor',
                                    }))}
                                  />
                                </FormField>

                                <StepperNumber
                                  id={`item-bpm-${item.id}`}
                                  label="BPM"
                                  valueText={itemBpmText}
                                  onChangeText={setItemBpmText}
                                  min={20}
                                  max={350}
                                  unit="BPM"
                                />
                              </div>
                            </div>

                            <TextField
                              id={`item-notes-${item.id}`}
                              label="Notas e indicaciones"
                              type="text"
                              value={itemNotes}
                              onChange={(e) => setItemNotes(e.target.value)}
                            />

                            <div className="form-actions">
                              <Button type="submit" variant="primary" size="sm">
                                Guardar cambios
                              </Button>
                            </div>
                          </form>
                        )}

                        {isPreviewingThis && selectedArr && (
                          <div className="sub-form mmw-row-expand">
                            <ChordTextView
                              key={`${selectedArr.id}-${item.tonalidad_raiz}-${item.id}`}
                              arrangement={selectedArr}
                              initialTargetRoot={item.tonalidad_raiz}
                            />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          </div>

          <div className="page-stack">
            {isEditable && showSongPicker && (
              <SetlistSongPicker
                teamId={activeTeam.id}
                songService={songService}
                onAdd={handleAddItem}
                onOpenSongInLibrary={onOpenSongInLibrary}
                onClose={() => setShowSongPicker(false)}
              />
            )}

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
                  const vers = await setlistService.listVersions(
                    activeDetails.setlist.id,
                    activeTeam.id,
                  );
                  setVersions(vers);
                  await loadEditor(activeDetails.setlist.id);
                  await loadList();
                  await onPendingChange();
                }}
              />
            )}
          </div>
        </div>
      </div>
    );
  }

  const filteredSummaries = summaries.filter(({ setlist, versionsCount }) => {
    if (libraryTab === 'archivados') return setlist.estado === 'archivado';
    if (libraryTab === 'con_version') {
      return setlist.estado !== 'archivado' && (versionsCount > 0 || Boolean(setlist.version_vigente_id));
    }
    if (libraryTab === 'borradores') return setlist.estado === 'borrador';
    return true;
  });
  const featuredSetlist =
    filteredSummaries.find(({ setlist, versionsCount }) => setlist.estado !== 'archivado' && (Boolean(setlist.version_vigente_id) || versionsCount > 0)) ??
    null;

  return (
    <div className="page-stack">
      <PageHeader
        title="Setlists"
        subtitle={`Planificación de ${activeTeam.nombre}`}
        action={
          <Button
            variant="primary"
            onClick={() => {
              setError(null);
              setStatusMessage(null);
              setView({ mode: 'create' });
            }}
          >
            + Nuevo setlist
          </Button>
        }
      />

      <UnderlineTabs<SetlistLibraryTab>
        label="Filtrar setlists por estado"
        value={libraryTab}
        onChange={setLibraryTab}
        items={[
          { id: 'todos', label: 'Todos' },
          { id: 'con_version', label: 'Publicados' },
          { id: 'borradores', label: 'Borradores' },
          { id: 'archivados', label: 'Archivados' },
        ]}
      />

      <div className="search-controls">
        <SearchField
          id="setlist-search"
          label="Buscar setlist por nombre"
          className="search-input-wrap"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onClear={() => setQuery('')}
          placeholder="Buscar setlist..."
        />

        <SwitchControl
          id="setlists-include-archived"
          label="Mostrar archivados"
          checked={includeArchived}
          onChange={setIncludeArchived}
        />
      </div>

      {error && (
        <InlineNotice tone="danger" role="alert">
          {error}
        </InlineNotice>
      )}

      {statusMessage && (
        <InlineNotice tone="info" role="status">
          {statusMessage}
        </InlineNotice>
      )}

      {featuredSetlist && !query && libraryTab === 'todos' && (
        <Surface variant="spotlight">
          <div className="panel-header">
            <div>
              <span
                style={{
                  fontSize: 'var(--text-xs)',
                  fontWeight: 600,
                  color: 'var(--accent-primary)',
                }}
              >
                {featuredSetlist.setlist.version_vigente_id
                  ? 'Setlist publicado vigente'
                  : 'Con instantánea guardada'}
              </span>
              <h2 style={{ marginTop: 2 }}>{featuredSetlist.setlist.nombre}</h2>
              <p className="mmw-section-sub st-mono">
                {featuredSetlist.itemsCount}{' '}
                {featuredSetlist.itemsCount === 1 ? 'canción' : 'canciones'} ·{' '}
                {featuredSetlist.versionsCount}{' '}
                {featuredSetlist.versionsCount === 1 ? 'versión' : 'versiones'}
              </p>
            </div>
            <div className="detail-actions">
              {featuredSetlist.setlist.version_vigente_id && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => onOpenStageMode(featuredSetlist.setlist.version_vigente_id!)}
                >
                  Modo escenario
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => openEditor(featuredSetlist.setlist.id)}
              >
                Abrir editor
              </Button>
            </div>
          </div>
        </Surface>
      )}

      {loading ? (
        <LoadingState label="Cargando setlists desde IndexedDB…" />
      ) : filteredSummaries.length === 0 ? (
        <EmptyState
          title="No hay setlists registrados"
          description={
            query || libraryTab !== 'todos'
              ? 'No se encontraron setlists con los filtros aplicados.'
              : 'Crea el primer setlist del equipo para ordenar canciones, arreglos y tonalidades.'
          }
        />
      ) : (
        <ul className="mmw-list" aria-label="Listado de setlists">
          {filteredSummaries.map(({ setlist, itemsCount, versionsCount }) => (
            <ListRow
              key={setlist.id}
              title={setlist.nombre}
              subtitle={setlist.descripcion || undefined}
              meta={
                <span className="num">
                  {itemsCount} {itemsCount === 1 ? 'canción' : 'canciones'} · Actualizado{' '}
                  {formatDateShort(setlist.updated_at)}
                </span>
              }
              trailing={
                <div className="detail-actions">
                  <Chip
                    tone={
                      setlist.estado === 'archivado'
                        ? 'danger'
                        : setlist.version_vigente_id
                          ? 'success'
                          : 'warning'
                    }
                  >
                    {setlist.estado === 'archivado'
                      ? 'Archivado'
                      : setlist.version_vigente_id
                        ? 'Publicado'
                        : 'Borrador'}
                  </Chip>
                  {versionsCount > 0 && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void openVersions(setlist.id)}
                    >
                      Historial ({versionsCount})
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleDuplicate(setlist.id)}
                  >
                    Duplicar
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => openEditor(setlist.id)}
                  >
                    Abrir
                  </Button>
                </div>
              }
            />
          ))}
        </ul>
      )}
    </div>
  );
};
