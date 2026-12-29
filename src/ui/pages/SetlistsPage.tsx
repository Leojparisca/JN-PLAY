import {
  FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useMorphFeedback } from '../hooks/useMorphFeedback';
import {
  createAuthAndGovernanceService,
} from '../../application/authAndGovernanceService';
import {
  createAgendaService,
} from '../../application/agendaService';
import {
  createSetlistService,
} from '../../application/setlistService';
import {
  createSongService,
} from '../../application/songService';
import {
  createTeamService,
} from '../../application/teamService';
import {
  ArrangementWithStructure,
  KEY_MODES,
  KeyMode,
  Membership,
  NoteRoot,
  SetlistDraftItem,
  SetlistCollaborator,
  SetlistVersion,
  SetlistVersionWithItems,
  SetlistWithDraftItems,
  SongWithDetails,
  Service,
  Team,
  TeamMemberDetails,
} from '../../domain/models';
import {
  canPerformPermissionAction,
} from '../../domain/permissions';
import {
  SetlistDraftItemInput,
  canEditSetlist,
  validateSetlistInput,
} from '../../domain/setlistValidation';
import {
  SetlistListSummary,
} from '../../infrastructure/idb/setlistRepository';
import {
  createSyncAndResourceRepositories,
} from '../../infrastructure/idb/syncAndResourceRepository';
import {
  RemoteBackendGateway,
} from '../../infrastructure/remote/backendGateway';
import {
  ChordTextView,
} from '../components/ChordTextView';
import {
  SetlistGovernancePanel,
} from '../components/SetlistGovernancePanel';
import {
  SetlistSongPicker,
} from '../components/SetlistSongPicker';
import {
  AppIcon,
  Button,
  Chip,
  EmptyState,
  InlineNotice,
  ListRow,
  LoadingState,
  OverlayDialog,
  PageHeader,
  SectionHeader,
  SelectField,
  StepperNumber,
  Surface,
  TextAreaField,
  TextField,
} from '../design-system';

type SetlistService = ReturnType<typeof createSetlistService>;
type SongService = ReturnType<typeof createSongService>;
type SetlistLibraryTab = 'con_version' | 'borradores' | 'archivados';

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
  agendaService?: ReturnType<typeof createAgendaService>;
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
  onSyncBeforePublish: () => Promise<boolean>;
  requestedVersionId?: string | null;
  onClearRequestedVersion?: () => void;
  dataUpdatedAt?: string | null;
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
  agendaService,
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
  onSyncBeforePublish,
  requestedVersionId,
  onClearRequestedVersion,
  dataUpdatedAt,
}: SetlistsPageProps) => {
  const [view, setView] = useState<SetlistViewMode>(() =>
    selectedSetlistId && ((!activeRemoteMembership && activeTeam?.created_by == null) ||
      canPerformPermissionAction('setlist:edit_draft', { membership: activeRemoteMembership }))
      ? { mode: 'editor', setlistId: selectedSetlistId } : { mode: 'list' },
  );
  const [summaries, setSummaries] = useState<SetlistListSummary[]>([]);
  const [collaborations, setCollaborations] = useState<Record<string, SetlistCollaborator>>({});
  const [teamMembers, setTeamMembers] = useState<TeamMemberDetails[]>([]);
  const [query, setQuery] = useState('');
  const [libraryTab, setLibraryTab] = useState<SetlistLibraryTab>('con_version');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const publishMorph = useMorphFeedback();
  const localWorkspace = !activeRemoteMembership && activeTeam?.created_by == null;
  const canManage = localWorkspace || canPerformPermissionAction('setlist:edit_draft', { membership: activeRemoteMembership });
  const canPublish = canPerformPermissionAction('setlist:publish_official', { membership: activeRemoteMembership });
  const canDeleteSetlists = localWorkspace || canPerformPermissionAction('setlist:delete', { membership: activeRemoteMembership });
  const canEditList = (id: string) => canManage ||
    (summaries.find(s => s.setlist.id === id)?.setlist.estado !== 'publicado' &&
      canPerformPermissionAction('setlist:edit_draft', {
        membership: activeRemoteMembership, collaborator: collaborations[id],
      }));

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
  const [confirmPermanentDelete, setConfirmPermanentDelete] = useState(false);
  const [linkedServicesForDelete, setLinkedServicesForDelete] = useState(0);
  const [deletingSetlist, setDeletingSetlist] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [governanceDialogOpen, setGovernanceDialogOpen] = useState(false);

  // Snapshot freeze form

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
  const [services, setServices] = useState<Service[]>([]);
  const [expandedSnapshotItemId, setExpandedSnapshotItemId] = useState<string | null>(null);

  useEffect(() => {
    if (activeTeam && agendaService) {
      void agendaService.listServices(activeTeam.id).then(setServices).catch(() => setServices([]));
    } else setServices([]);
  }, [activeTeam, agendaService, dataUpdatedAt]);

  async function openPublished(versionId: string) {
    if (!activeTeam) return;
    try {
      const loaded = await setlistService.getVersionDetails(versionId, activeTeam.id);
      if (!loaded || loaded.version.estado_publicacion !== 'publicada_oficial') {
        setError('La publicación todavía no está disponible en este dispositivo.');
        return;
      }
      setActiveVersion(loaded);
      setExpandedSnapshotItemId(null);
      setView({ mode: 'version-detail', setlistId: loaded.version.setlist_id, versionId });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo abrir la publicación.');
    }
  }

  useEffect(() => {
    if (requestedVersionId && activeTeam) {
      void openPublished(requestedVersionId);
      onClearRequestedVersion?.();
    }
  }, [requestedVersionId, activeTeam]);

  useEffect(() => {
    if (!selectedSetlistId || canEditList(selectedSetlistId) || !activeTeam) return;
    void setlistService.getSetlistDetails(selectedSetlistId, activeTeam.id).then((details) => {
      if (details?.setlist.version_vigente_id && details.setlist.estado !== 'archivado') {
        void openPublished(details.setlist.version_vigente_id);
      }
    });
  }, [selectedSetlistId, canManage, collaborations, activeTeam, setlistService]);

  const loadList = useCallback(async () => {
    if (!activeTeam) {
      setSummaries([]);
      return;
    }
    try {
      if (!hasLoadedRef.current) setLoading(true);
      setError(null);
      const data = await setlistService.listSetlists(activeTeam.id, {
        query,
        includeArchived: libraryTab === 'archivados',
      });
      if (!canManage && syncRepo && activeRemoteMembership) {
        const entries = await Promise.all(data.map(async ({ setlist }) => {
          const mine = (await syncRepo.listCollaborators(setlist.id))
            .find((c) => c.membership_id === activeRemoteMembership.id && c.estado === 'activo');
          return [setlist.id, mine] as const;
        }));
        setCollaborations(Object.fromEntries(entries.filter((entry): entry is readonly [string, SetlistCollaborator] => Boolean(entry[1]))));
      } else {
        setCollaborations({});
      }
      setSummaries(data);
      hasLoadedRef.current = true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar los setlists.');
    } finally {
      setLoading(false);
    }
  }, [activeTeam, libraryTab, query, setlistService, canManage, syncRepo, activeRemoteMembership]);

  const hasLoadedRef = useRef(false);

  const loadEditor = useCallback(
    async (setlistId: string) => {
      if (!activeTeam) return;
      try {
        if (!hasLoadedRef.current) setLoading(true);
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
        if (!hasLoadedRef.current) setLoading(true);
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
    if (dataUpdatedAt && view.mode === 'list') void loadList();
  }, [dataUpdatedAt, loadList, view.mode]);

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
      <div className="page-stack setlist-page">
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
      setStatusMessage('Nombre y descripción guardados.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al actualizar el setlist.');
    }
  };

  const handleAddItem = async (input: SetlistDraftItemInput) => {
    if (!activeDetails) return;
    await setlistService.addDraftItem(activeDetails.setlist.id, activeTeam.id, input);
    await Promise.all([loadEditor(activeDetails.setlist.id), loadList(), onPendingChange()]);
    setShowSongPicker(false);
    setStatusMessage('Canción añadida.');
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
      setStatusMessage('Cambios guardados.');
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
      setStatusMessage('Orden actualizado.');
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

  const openPermanentDeleteConfirm = async () => {
    if (!activeDetails) return;
    setError(null);
    try {
      const count = await setlistService.countLinkedServices(activeDetails.setlist.id, activeTeam.id);
      setLinkedServicesForDelete(count);
      setConfirmPermanentDelete(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo preparar la eliminación.');
    }
  };

  const handlePermanentDeleteSetlist = async () => {
    if (!activeDetails || deletingSetlist) return;
    setDeletingSetlist(true);
    setError(null);
    try {
      await setlistService.deleteSetlist(activeDetails.setlist.id, activeTeam.id);
      setConfirmPermanentDelete(false);
      onSelectSetlistId(null);
      await Promise.all([loadList(), onPendingChange()]);
      setStatusMessage('Setlist eliminado permanentemente.');
      setView({ mode: 'list' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar el setlist.');
    } finally {
      setDeletingSetlist(false);
    }
  };

  const handlePublish = async () => {
    if (!activeDetails || !authService || !activeRemoteMembership || !canPublish || publishing) return;
    if (!gateway || !isOnline) {
      setError('Conéctate para publicar el setlist al equipo.');
      return;
    }
    setPublishing(true);
    publishMorph.startLoading();
    setError(null);
    setStatusMessage(null);
    try {
      if (!(await onSyncBeforePublish())) {
        throw new Error('Hay cambios pendientes o en conflicto. Revisa la sincronización antes de publicar.');
      }
      const { version } = await setlistService.freezeLocalSnapshot(
        activeDetails.setlist.id,
        activeTeam.id,
      );
      await authService.publishSetlistOfficial(gateway, true, {
        setlistId: activeDetails.setlist.id,
        teamId: activeTeam.id,
        localVersionId: version.id,
        actorMembership: activeRemoteMembership,
      });
      await Promise.all([loadEditor(activeDetails.setlist.id), loadList(), onPendingChange()]);
      publishMorph.triggerSuccess(900);
      setStatusMessage('Publicado. El equipo recibirá la actualización automáticamente.');
    } catch (err) {
      publishMorph.triggerError(450);
      setError(err instanceof Error ? err.message : 'No se pudo publicar el setlist.');
    } finally {
      setPublishing(false);
    }
  };

  const saveLocalVersion = async () => {
    if (!activeDetails) return;
    try {
      await setlistService.freezeLocalSnapshot(activeDetails.setlist.id, activeTeam.id);
      await Promise.all([loadEditor(activeDetails.setlist.id), loadList()]);
      setStatusMessage('Versión local guardada.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la versión.');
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
      <div className="page-stack setlist-page">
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
      <div className="page-stack setlist-page">
        <div className="jn-version-topbar">
          <button
            type="button"
            className="st-back-link"
            onClick={() => { onSelectSetlistId(null); setView({ mode: 'list' }); }}
          >
            <AppIcon name="arrow_back" size={18} />
            <span>Setlists</span>
          </button>
          {canManage && (
            <Button
              variant="secondary"
              size="sm"
              title="Crear nuevo borrador desde esta versión"
              onClick={() => void handleCreateDraftFromVersion(activeVersion.version.id)}
            >
              <AppIcon name="content_copy" size={15} />
              <span>Nuevo borrador</span>
            </Button>
          )}
        </div>

        {error && (
          <InlineNotice tone="danger" role="alert">
            {error}
          </InlineNotice>
        )}

        <Surface variant="spotlight">
          <SectionHeader
            title={`${activeVersion.version.snapshot_completo.nombre} (v${activeVersion.version.numero_version})`}
            subtitle="Lista de canciones de solo lectura"
            action={
              <Chip tone="accent">
                {activeVersion.version.estado_publicacion === 'publicada_oficial'
                  ? 'Publicada oficialmente'
                  : 'Versión de trabajo'}
              </Chip>
            }
          />

          {activeVersion.version.snapshot_completo.descripcion && (
            <p className="page-subtitle">{activeVersion.version.snapshot_completo.descripcion}</p>
          )}

          <dl className="meta-strip">
            {services.filter(s => s.setlist_version_id === activeVersion.version.id ||
              (!s.setlist_version_id && s.setlist_id === activeVersion.version.setlist_id)).map(s => (
              <div key={s.id}>
                <dt>Servicio</dt>
                <dd>{s.titulo} · {formatDateShort(s.fecha)} · {s.hora_inicio}</dd>
              </div>
            ))}
            <div>
              <dt>Versión del</dt>
              <dd className="num">{formatDateShort(activeVersion.version.created_at)}</dd>
            </div>
            <div>
              <dt>Canciones</dt>
              <dd className="num">{activeVersion.items.length}</dd>
            </div>
          </dl>

          {activeVersion.version.notas_publicacion && (
            <p className="arrangement-notes">{activeVersion.version.notas_publicacion}</p>
          )}

          <Button
            variant="primary"
            className="jn-version-stage-cta"
            onClick={() => onOpenStageMode(activeVersion.version.id)}
          >
            <AppIcon name="play_arrow" size={17} filled />
            <span>Modo escenario</span>
          </Button>
        </Surface>

        <section className="field-band">
          <SectionHeader title="Canciones" />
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
                        {isExpanded ? 'Ocultar cifrado' : 'Ver cifrado'}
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
      <div className="page-stack setlist-page">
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
            title={`Historial ${activeDetails ? `de ${activeDetails.setlist.nombre}` : ''}`}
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
              title="Sin versiones guardadas"
              description="Este setlist aún no tiene versiones guardadas."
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
                        Abrir versión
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
        <div className="page-stack setlist-page">
          <LoadingState label="Cargando editor del setlist…" />
        </div>
      );
    }
    const isEditable = canEditList(activeDetails.setlist.id) && canEditSetlist(activeDetails.setlist.estado);
    const archived = activeDetails.setlist.estado === 'archivado';
    const currentVersion = versions.find((v) => v.id === activeDetails.setlist.version_vigente_id);
    const hasChanges = !currentVersion ||
      activeDetails.setlist.revision_borrador > currentVersion.snapshot_completo.revision_borrador_origen + 1;

    return (
      <div className="page-stack setlist-page">
        <div className="jn-editor-topbar">
          <button
            type="button"
            className="st-back-link"
            onClick={() => {
              onSelectSetlistId(null);
              setView({ mode: 'list' });
            }}
          >
            <AppIcon name="arrow_back" size={18} />
            <span>Setlists</span>
          </button>
          <button
            type="button"
            className="jn-team-icon-btn"
            aria-label="Más opciones"
            title="Más opciones"
            onClick={() => setMoreMenuOpen(true)}
          >
            <AppIcon name="more_horiz" size={19} />
          </button>
        </div>

        <OverlayDialog
          open={moreMenuOpen}
          title="Opciones del setlist"
          variant="sheet"
          onClose={() => setMoreMenuOpen(false)}
        >
          <div className="jn-more-menu-actions">
            {isEditable && (
              <Button
                variant="secondary"
                onClick={() => {
                  setMoreMenuOpen(false);
                  void onPendingChange();
                  setLibraryTab(activeDetails.setlist.version_vigente_id ? 'con_version' : 'borradores');
                  onSelectSetlistId(null);
                  setView({ mode: 'list' });
                }}
              >
                {activeDetails.setlist.version_vigente_id ? 'Guardar cambios' : 'Guardar borrador'}
              </Button>
            )}
            {isEditable && (
              <Button
                variant="secondary"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setEditingMeta(true);
                }}
              >
                Editar nombre
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() => {
                setMoreMenuOpen(false);
                void openVersions(activeDetails.setlist.id);
              }}
            >
              Historial ({activeDetails.versionsCount})
            </Button>
            {authService && syncRepo && activeRemoteMembership && (
              <Button
                variant="secondary"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setGovernanceDialogOpen(true);
                }}
              >
                Colaboración y propuestas
              </Button>
            )}
            {canManage && (
              <Button
                variant="secondary"
                onClick={() => {
                  setMoreMenuOpen(false);
                  void handleDuplicate(activeDetails.setlist.id);
                }}
              >
                Duplicar
              </Button>
            )}
            {isEditable && (
              <Button
                variant="danger"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setConfirmArchive(true);
                }}
              >
                Archivar
              </Button>
            )}
            {canDeleteSetlists && (
              <Button
                variant="danger"
                onClick={() => {
                  setMoreMenuOpen(false);
                  void openPermanentDeleteConfirm();
                }}
              >
                Eliminar permanentemente
              </Button>
            )}
          </div>
        </OverlayDialog>

        {authService && syncRepo && activeRemoteMembership && (
          <OverlayDialog
            open={governanceDialogOpen}
            title="Colaboración y propuestas"
            variant="sheet"
            onClose={() => setGovernanceDialogOpen(false)}
          >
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
          </OverlayDialog>
        )}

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

        {archived && (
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

        <OverlayDialog
          open={confirmPermanentDelete}
          title="Eliminar setlist permanentemente"
          onClose={() => setConfirmPermanentDelete(false)}
        >
          <div className="form-stack">
            <p>
              <strong>¿Eliminar "{activeDetails.setlist.nombre}" permanentemente?</strong> Esta
              acción es irreversible y borrará el setlist, sus borradores, historial de versiones,
              colaboradores y propuestas.
            </p>
            {linkedServicesForDelete > 0 && (
              <InlineNotice tone="warning" role="status">
                Este setlist está vinculado a {linkedServicesForDelete}{' '}
                {linkedServicesForDelete === 1 ? 'servicio' : 'servicios'}. Se desvinculará de esos
                servicios sin eliminarlos de la agenda.
              </InlineNotice>
            )}
            <div className="form-actions">
              <Button
                variant="danger"
                loading={deletingSetlist}
                onClick={() => void handlePermanentDeleteSetlist()}
              >
                Confirmar eliminación permanente
              </Button>
              {isEditable && !archived && (
                <Button
                  variant="secondary"
                  disabled={deletingSetlist}
                  onClick={async () => {
                    setConfirmPermanentDelete(false);
                    await handleArchive();
                  }}
                >
                  Archivar en su lugar
                </Button>
              )}
              <Button
                variant="ghost"
                disabled={deletingSetlist}
                onClick={() => setConfirmPermanentDelete(false)}
              >
                Cancelar
              </Button>
            </div>
          </div>
        </OverlayDialog>

        <div className="jn-team-bento">
          {!editingMeta ? (
            <>
              <div className="jn-team-bento-top">
                <div style={{ minWidth: 0 }}>
                  <span className="jn-team-bento-chip">
                    <span className={`jn-status-dot ${archived ? 'jn-status-dot--danger' : activeDetails.setlist.version_vigente_id ? 'jn-status-dot--success' : 'jn-status-dot--warning'}`} />
                    {archived ? 'Archivado' : activeDetails.setlist.version_vigente_id ? 'Publicado' : 'Borrador'} · r{activeDetails.setlist.revision_borrador}
                    {currentVersion && hasChanges ? ' · Sin publicar' : ''}
                  </span>
                  <div className="jn-editor-hero-title-row">
                    <h1 className="jn-team-bento-title">{activeDetails.setlist.nombre}</h1>
                    {isEditable && (
                      <button
                        type="button"
                        className="jn-editor-edit-icon"
                        aria-label="Editar nombre"
                        title="Editar nombre"
                        onClick={() => setEditingMeta(true)}
                      >
                        <AppIcon name="edit" size={15} />
                      </button>
                    )}
                  </div>
                  {activeDetails.setlist.descripcion && (
                    <p className="jn-team-bento-sub">{activeDetails.setlist.descripcion}</p>
                  )}
                </div>
                <span className="jn-editor-saved">
                  <AppIcon name="check" size={13} />
                  Guardado
                </span>
              </div>

              <div className="jn-team-bento-foot">
                {activeDetails.setlist.version_vigente_id && (
                  <button
                    type="button"
                    className="jn-push-bento-btn jn-setlist-stage-btn"
                    onClick={() => onOpenStageMode(activeDetails.setlist.version_vigente_id!)}
                  >
                    <AppIcon name="play_arrow" size={15} />
                    <span>Modo escenario</span>
                  </button>
                )}
                {isEditable && canPublish && (
                  <button
                    type="button"
                    className={`jn-editor-ghost-btn jn-morph-btn${
                      publishMorph.feedback !== 'idle' ? ` is-${publishMorph.feedback}` : ''
                    }`}
                    disabled={publishing || !isOnline || !hasChanges || activeDetails.items.length === 0}
                    onClick={() => void handlePublish()}
                  >
                    {publishMorph.feedback === 'loading' && (
                      <span className="jn-btn-spinner" aria-hidden="true" />
                    )}
                    {publishMorph.feedback === 'success' && (
                      <span aria-hidden="true">✓</span>
                    )}
                    <span>
                      {publishing ? 'Publicando…' : activeDetails.setlist.version_vigente_id ? 'Publicar actualización' : 'Publicar'}
                    </span>
                  </button>
                )}
                {isEditable && localWorkspace && (
                  <button
                    type="button"
                    className="jn-editor-ghost-btn"
                    disabled={!activeDetails.items.length}
                    onClick={() => void saveLocalVersion()}
                  >
                    Guardar versión local
                  </button>
                )}
              </div>
            </>
          ) : (
            <form className="form-stack jn-editor-meta-form" onSubmit={handleSaveMeta} noValidate>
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
        </div>

        <div className={isEditable ? 'st-editor-split' : 'page-stack'}>
          <div className="page-stack setlist-page">
            <section className="field-band" aria-label="Canciones del setlist">
              <div className="jn-editor-seq-head">
                <div>
                  <h3 className="jn-notif-section-title">Secuencia musical</h3>
                  <span className="jn-member-tile-meta">
                    {activeDetails.items.length}{' '}
                    {activeDetails.items.length === 1 ? 'canción' : 'canciones'}
                  </span>
                </div>
                {isEditable && (
                  <button
                    type="button"
                    className="jn-team-invite-btn jn-editor-add-btn"
                    aria-label="+ Añadir canción"
                    onClick={() => setShowSongPicker((v) => !v)}
                  >
                    <AppIcon name="add" size={16} />
                    <span>Añadir</span>
                  </button>
                )}
              </div>


              {activeDetails.items.length === 0 ? (
                <EmptyState
                  title="Sin canciones en este setlist"
                  description="Añade canciones de la biblioteca del equipo para definir orden, arreglo, tonalidad y BPM."
                />
              ) : (
                <ol className="jn-editorial-list jn-stagger-group">
                  {activeDetails.items.map((item, idx) => {
                    const sDetails = songDetailsMap[item.song_id];
                    const selectedArr = sDetails?.arreglos.find((a) => a.id === item.arrangement_id);
                    const isEditingThis = editingItemId === item.id;
                    const isPreviewingThis = previewItemId === item.id;
                    const quickKeys: NoteRoot[] = ['C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B'];

                    return (
                      <li key={item.id} className="jn-seq-tile">
                        <div className="jn-seq-tile-row">
                          <AppIcon
                            name="drag_indicator"
                            size={15}
                            style={{ color: 'var(--text-muted)', flexShrink: 0 }}
                          />
                          <span className="jn-seq-badge" aria-hidden="true">
                            <strong>
                              {item.tonalidad_raiz}
                              {item.tonalidad_modo === 'menor' ? 'm' : ''}
                            </strong>
                            <small>{item.bpm !== undefined ? item.bpm : '—'}</small>
                          </span>
                          <div className="jn-member-tile-main">
                            <span className="jn-member-tile-name">
                              {idx + 1}. {sDetails?.song.titulo ?? 'Canción no disponible'}
                            </span>
                            <span className="jn-member-tile-meta">
                              {selectedArr?.nombre_arreglo ?? 'Sin arreglo'} · {item.tonalidad_raiz} {item.tonalidad_modo}
                              {item.bpm !== undefined ? ` · ${item.bpm} BPM` : ''}
                            </span>
                            {sDetails && !sDetails.song.activa && (
                              <Chip tone="danger">Canción archivada</Chip>
                            )}
                            {item.notas && !isEditingThis && (
                              <span className="jn-seq-note">{item.notas}</span>
                            )}
                          </div>
                          <div className="jn-setlist-tile-actions">
                            {selectedArr && (
                              <button
                                type="button"
                                className={`jn-icon-bare${isPreviewingThis ? ' jn-icon-bare--active' : ''}`}
                                aria-label={isPreviewingThis ? 'Ocultar vista' : 'Vista transpuesta'}
                                title={isPreviewingThis ? 'Ocultar vista' : 'Vista transpuesta'}
                                onClick={() => setPreviewItemId(isPreviewingThis ? null : item.id)}
                              >
                                <AppIcon name={isPreviewingThis ? 'visibility_off' : 'music_note'} size={17} />
                              </button>
                            )}
                            {isEditable && (
                              <>
                                <button
                                  type="button"
                                  className={`jn-icon-bare${isEditingThis ? ' jn-icon-bare--active' : ''}`}
                                  aria-label={isEditingThis ? 'Cerrar' : 'Configurar'}
                                  title={isEditingThis ? 'Cerrar' : 'Configurar'}
                                  onClick={() =>
                                    isEditingThis ? setEditingItemId(null) : beginEditItem(item)
                                  }
                                >
                                  <AppIcon name={isEditingThis ? 'close' : 'settings'} size={17} />
                                </button>
                                {!isEditingThis && (
                                  <button
                                    type="button"
                                    className="jn-icon-bare jn-icon-bare--danger"
                                    aria-label="Quitar"
                                    title="Quitar canción"
                                    onClick={() => void handleRemoveItem(item.id)}
                                  >
                                    <AppIcon name="trash" size={17} />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>

                        {isEditingThis && sDetails && (
                          <form
                            className="jn-seq-editor"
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

                            <div className="jn-seq-bpm-mode-row">
                              <StepperNumber
                                id={`item-bpm-${item.id}`}
                                label="BPM"
                                valueText={itemBpmText}
                                onChangeText={setItemBpmText}
                                min={20}
                                max={350}
                              />
                              <div className="jn-seq-mode-wrap">
                                <span className="jn-micro-label">Modo</span>
                                <div className="jn-seg-tabs jn-seq-mode-tabs" role="group" aria-label="Modo">
                                  {KEY_MODES.map((m) => (
                                    <button
                                      key={m}
                                      type="button"
                                      className={`jn-seg-tab${itemKeyMode === m ? ' jn-seg-tab--active' : ''}`}
                                      aria-pressed={itemKeyMode === m}
                                      onClick={() => setItemKeyMode(m)}
                                    >
                                      {m === 'mayor' ? 'Mayor' : 'Menor'}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>

                            <div className="jn-seq-key-row">
                              <span className="jn-micro-label">Tonalidad</span>
                              <div className="jn-team-filter-chips" role="group" aria-label="Tonalidad">
                                {quickKeys.map((k) => {
                                  const active = itemKeyRoot === k;
                                  return (
                                    <button
                                      key={k}
                                      type="button"
                                      className={`jn-team-filter-chip${active ? ' jn-team-filter-chip--active' : ''}`}
                                      aria-pressed={active}
                                      onClick={() => setItemKeyRoot(k)}
                                    >
                                      {k}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            <TextField
                              id={`item-notes-${item.id}`}
                              label="Notas e indicaciones"
                              type="text"
                              value={itemNotes}
                              onChange={(e) => setItemNotes(e.target.value)}
                              placeholder="Ej. Entrar suave en piano..."
                            />

                            <div className="jn-seq-editor-foot">
                              <Button type="submit" variant="primary" size="sm">
                                Guardar cambios
                              </Button>
                              <div className="jn-setlist-tile-actions">
                                <button
                                  type="button"
                                  className="jn-icon-bare"
                                  disabled={idx === 0}
                                  onClick={() => void handleMoveItem(item.id, -1)}
                                  aria-label={`Subir ${sDetails?.song.titulo ?? 'canción'}`}
                                  title="Subir"
                                >
                                  <AppIcon name="arrow_upward" size={17} />
                                </button>
                                <button
                                  type="button"
                                  className="jn-icon-bare"
                                  disabled={idx === activeDetails.items.length - 1}
                                  onClick={() => void handleMoveItem(item.id, 1)}
                                  aria-label={`Bajar ${sDetails?.song.titulo ?? 'canción'}`}
                                  title="Bajar"
                                >
                                  <AppIcon name="arrow_downward" size={17} />
                                </button>
                                <button
                                  type="button"
                                  className="jn-icon-bare jn-icon-bare--danger"
                                  aria-label="Quitar"
                                  title="Quitar canción"
                                  onClick={() => void handleRemoveItem(item.id)}
                                >
                                  <AppIcon name="trash" size={17} />
                                </button>
                              </div>
                            </div>
                          </form>
                        )}

                        {isPreviewingThis && selectedArr && (
                          <div className="jn-seq-editor">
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

          <div className="page-stack setlist-page">
            {isEditable && showSongPicker && (
              <SetlistSongPicker
                teamId={activeTeam.id}
                songService={songService}
                onAdd={handleAddItem}
                onOpenSongInLibrary={onOpenSongInLibrary}
                onClose={() => setShowSongPicker(false)}
              />
            )}
          </div>
        </div>
      </div>
    );
  }

  const filteredSummaries = summaries.filter(({ setlist, hasUnpublishedChanges }) => {
    if (!canEditList(setlist.id) && (!setlist.version_vigente_id || setlist.estado === 'archivado')) return false;
    if (libraryTab === 'archivados') return setlist.estado === 'archivado';
    if (libraryTab === 'con_version') {
      return setlist.estado !== 'archivado' && Boolean(setlist.version_vigente_id);
    }
    if (libraryTab === 'borradores') return canEditList(setlist.id) && (setlist.estado === 'borrador' || !!hasUnpublishedChanges);
    return true;
  });
  const featuredSetlist =
    libraryTab === 'con_version' && !query.trim()
      ? filteredSummaries.find((s) => Boolean(s.setlist.version_vigente_id && s.publishedVersion))
      : undefined;

  return (
    <div className="page-stack setlist-page">
      <div className="jn-team-header">
        <h1 className="jn-team-header-title">Setlists</h1>
        {canManage && (
          <button
            type="button"
            className="jn-team-invite-btn jn-plus-toggle"
            aria-label="+ Crear setlist"
            onClick={() => {
              setError(null);
              setStatusMessage(null);
              setView({ mode: 'create' });
            }}
          >
            <AppIcon name="add" size={16} />
            <span>Nuevo</span>
          </button>
        )}
      </div>

      <div className="jn-seg-tabs" role="tablist" aria-label="Filtrar setlists por estado">
        <button
          type="button"
          role="tab"
          aria-selected={libraryTab === 'con_version'}
          className={`jn-seg-tab${libraryTab === 'con_version' ? ' jn-seg-tab--active' : ''}`}
          onClick={() => setLibraryTab('con_version')}
        >
          Publicados
        </button>
        {(canManage || Object.keys(collaborations).length > 0) && (
          <button
            type="button"
            role="tab"
            aria-selected={libraryTab === 'borradores'} aria-label="En borrador"
            className={`jn-seg-tab${libraryTab === 'borradores' ? ' jn-seg-tab--active' : ''}`}
            onClick={() => setLibraryTab('borradores')}
          >
            Borradores
          </button>
        )}
        {canManage && (
          <button
            type="button"
            role="tab"
            aria-selected={libraryTab === 'archivados'}
            className={`jn-seg-tab${libraryTab === 'archivados' ? ' jn-seg-tab--active' : ''}`}
            onClick={() => setLibraryTab('archivados')}
          >
            Archivados
          </button>
        )}
      </div>

      {featuredSetlist && featuredSetlist.publishedVersion && (
        <div className="jn-team-bento">
          <div className="jn-team-bento-top">
            <div>
              <span className="jn-team-bento-kicker">Listo para tocar</span>
              <h2 className="jn-team-bento-title">
                {!canEditList(featuredSetlist.setlist.id)
                  ? featuredSetlist.publishedVersion.snapshot_completo.nombre
                  : featuredSetlist.setlist.nombre}
              </h2>
              <p className="jn-team-bento-sub">
                {featuredSetlist.itemsCount}{' '}
                {featuredSetlist.itemsCount === 1 ? 'canción' : 'canciones'} · v
                {featuredSetlist.publishedVersion.numero_version} Oficial
              </p>
            </div>
            <span className="jn-team-bento-chip">
              v{featuredSetlist.publishedVersion.numero_version}
            </span>
          </div>
          <div className="jn-team-bento-foot">
            <button
              type="button"
              className="jn-push-bento-btn jn-setlist-stage-btn"
              onClick={() => onOpenStageMode(featuredSetlist.setlist.version_vigente_id!)}
            >
              <AppIcon name="play_arrow" size={15} />
              <span>Modo escenario</span>
            </button>
            <button
              type="button"
              className="jn-team-bento-link"
              onClick={() => void openPublished(featuredSetlist.setlist.version_vigente_id!)}
            >
              Abrir →
            </button>
          </div>
        </div>
      )}

      <div className="jn-team-search-pill">
        <AppIcon name="search" size={16} />
        <input
          id="setlist-search"
          type="search"
          className="jn-team-search-input"
          aria-label="Buscar setlist por nombre"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar setlist..."
        />
        {query && (
          <button
            type="button"
            className="jn-team-search-clear"
            aria-label="Limpiar búsqueda"
            onClick={() => setQuery('')}
          >
            <AppIcon name="close" size={14} />
          </button>
        )}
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

      <span className="jn-micro-label">
        {libraryTab === 'con_version'
          ? 'Setlists publicados'
          : libraryTab === 'borradores'
            ? 'En borrador'
            : 'Archivados'}
      </span>

      {loading ? (
        <LoadingState label="Cargando setlists…" />
      ) : filteredSummaries.length === 0 ? (
        <EmptyState
          title="No hay setlists registrados"
          description={
            query || libraryTab !== 'con_version'
              ? 'No se encontraron setlists con los filtros aplicados.'
              : 'Crea el primer setlist del equipo para ordenar canciones, arreglos y tonalidades.'
          }
        />
      ) : (
        <ul className="jn-editorial-list" aria-label="Listado de setlists">
          {filteredSummaries.map(({ setlist, itemsCount, versionsCount, publishedVersion, hasUnpublishedChanges }) => {
            const title = !canEditList(setlist.id) && publishedVersion
              ? publishedVersion.snapshot_completo.nombre
              : setlist.nombre;
            const statusDotClass =
              setlist.estado === 'archivado'
                ? 'jn-role-dot--danger'
                : setlist.version_vigente_id
                  ? 'jn-role-dot--admin'
                  : 'jn-role-dot--warning';
            const statusLabel =
              setlist.estado === 'archivado'
                ? 'Archivado'
                : publishedVersion
                  ? `v${publishedVersion.numero_version}`
                  : 'Borrador';
            return (
              <li key={setlist.id} className="jn-setlist-tile">
                <button
                  type="button"
                  className="jn-setlist-tile-main"
                  onClick={() => {
                    if (canEditList(setlist.id)) openEditor(setlist.id);
                    else if (setlist.version_vigente_id) void openPublished(setlist.version_vigente_id);
                  }}
                >
                  <span className="jn-notif-icon">
                    <AppIcon name="queue_music" size={19} />
                  </span>
                  <span className="jn-member-tile-main">
                    <span className="jn-member-tile-name">{title}</span>
                    <span className="jn-member-tile-meta">
                      {itemsCount} {itemsCount === 1 ? 'canción' : 'canciones'} ·{' '}
                      {formatDateShort(setlist.updated_at)}
                      {canEditList(setlist.id) && hasUnpublishedChanges ? ' · Sin publicar' : ''}
                    </span>
                  </span>
                </button>
                <div className="jn-setlist-tile-actions">
                  <span className={`jn-role-dot jn-setlist-pill ${statusDotClass}`}>{statusLabel}</span>
                  {canManage && versionsCount > 0 && (
                    <button
                      type="button"
                      className="jn-icon-bare"
                      aria-label={`Historial (${versionsCount})`}
                      title={`Historial (${versionsCount})`}
                      onClick={() => void openVersions(setlist.id)}
                    >
                      <AppIcon name="history" size={17} />
                    </button>
                  )}
                  {canManage && (
                    <button
                      type="button"
                      className="jn-icon-bare"
                      aria-label="Duplicar"
                      title="Duplicar setlist"
                      onClick={() => void handleDuplicate(setlist.id)}
                    >
                      <AppIcon name="content_copy" size={17} />
                    </button>
                  )}
                  {!canEditList(setlist.id) && setlist.version_vigente_id && (
                    <button
                      type="button"
                      className="jn-icon-bare"
                      aria-label="Consultar"
                      title="Consultar setlist publicado"
                      onClick={() => void openPublished(setlist.version_vigente_id!)}
                    >
                      <AppIcon name="visibility" size={17} />
                    </button>
                  )}
                  {canEditList(setlist.id) && (
                    <button
                      type="button"
                      className="jn-icon-bare jn-icon-bare--active"
                      aria-label="Editar"
                      title="Editar setlist"
                      onClick={() => openEditor(setlist.id)}
                    >
                      <AppIcon name="edit" size={17} />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
