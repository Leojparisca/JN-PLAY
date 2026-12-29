import { useCallback, useEffect, useRef, useState } from 'react';
import { SectionDraftInput, SongListItem, createSongService } from '../../application/songService';
import { createSongResourceService } from '../../application/songResourceService';
import {
  ArrangementWithStructure,
  Membership,
  PendingSyncOperation,
  SongWithDetails,
  Tag,
  Team,
} from '../../domain/models';
import { getDefaultShowChordsForRole } from '../../domain/labels';
import { canPerformPermissionAction } from '../../domain/permissions';
import { ArrangementInput, SongInput } from '../../domain/songValidation';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';
import { ArrangementEditor } from '../components/ArrangementEditor';
import { ChordTextView } from '../components/ChordTextView';
import { SongForm } from '../components/SongForm';
import { SkeletonList } from '../components/SkeletonList';
import { SongResourcesPanel } from '../components/SongResourcesPanel';
import {
  AppIcon,
  Button,
  Chip,
  EmptyState,
  InlineNotice,
  OverlayDialog,
  SearchField,
  SectionHeader,
  SegmentedControl,
  SwitchControl,
  UnderlineTabs,
} from '../design-system';

function songCoverEnergyClass(bpm?: number): string {
  if (bpm === undefined) return 'jn-song-cover--neutral';
  return bpm <= 85 ? 'jn-song-cover--worship' : 'jn-song-cover--praise';
}

type SongService = ReturnType<typeof createSongService>;

type SongsViewState =
  | { mode: 'list' }
  | { mode: 'create' }
  | { mode: 'detail'; songId: string }
  | { mode: 'edit'; songId: string }
  | { mode: 'edit-arrangement'; songId: string; arrangement?: ArrangementWithStructure };

interface SongsPageProps {
  activeTeam: Team | null;
  songService: SongService;
  resourceService?: ReturnType<typeof createSongResourceService>;
  gateway?: RemoteBackendGateway | null;
  isOnline?: boolean;
  actorMembershipId?: string | null;
  activeRemoteMembership?: Membership | null;
  initialSongId?: string | null;
  onClearInitialSong?: () => void;
  onReturnToSetlist?: () => void;
  onPendingChange: () => Promise<void>;
  onGoHome: () => void;
}

export const SongsPage = ({
  activeTeam,
  songService,
  resourceService,
  gateway = null,
  isOnline = true,
  actorMembershipId = null,
  activeRemoteMembership = null,
  initialSongId,
  onClearInitialSong,
  onReturnToSetlist,
  onPendingChange,
  onGoHome,
}: SongsPageProps) => {
  const canWriteSongs =
    !activeRemoteMembership ||
    canPerformPermissionAction('song:write', { membership: activeRemoteMembership });
  const canDeleteSongs =
    !activeRemoteMembership ||
    canPerformPermissionAction('song:delete', { membership: activeRemoteMembership });
  const [view, setView] = useState<SongsViewState>({ mode: 'list' });
  const [items, setItems] = useState<SongListItem[]>([]);
  const [teamTags, setTeamTags] = useState<Tag[]>([]);
  const [pendingOps, setPendingOps] = useState<PendingSyncOperation[]>([]);
  const [query, setQuery] = useState('');
  const [selectedTagId, setSelectedTagId] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<SongWithDetails | null>(null);
  const [selectedArrangementId, setSelectedArrangementId] = useState<string>('');
  const [detailTab, setDetailTab] = useState<'cifrado' | 'recursos'>('cifrado');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favoriteSongIds, setFavoriteSongIds] = useState<string[]>([]);

  useEffect(() => {
    if (!activeTeam || typeof window === 'undefined') {
      setFavoriteSongIds([]);
      return;
    }
    try {
      const raw = window.localStorage.getItem(`jn-play:favorite-songs:${activeTeam.id}`);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      setFavoriteSongIds(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
    } catch {
      setFavoriteSongIds([]);
    }
  }, [activeTeam?.id]);

  const toggleFavoriteSong = useCallback(
    (songId: string) => {
      if (!activeTeam) return;
      setFavoriteSongIds((prev) => {
        const next = prev.includes(songId) ? prev.filter((id) => id !== songId) : [...prev, songId];
        try {
          window.localStorage.setItem(`jn-play:favorite-songs:${activeTeam.id}`, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
    },
    [activeTeam],
  );
  const [sheetViewMode, setSheetViewMode] = useState<'letra' | 'acordes'>(() =>
    getDefaultShowChordsForRole(activeRemoteMembership?.rol) ? 'acordes' : 'letra',
  );
  const currentDetailSongId = view.mode === 'detail' ? view.songId : null;

  useEffect(() => {
    setSheetViewMode(
      getDefaultShowChordsForRole(activeRemoteMembership?.rol) ? 'acordes' : 'letra',
    );
  }, [activeRemoteMembership?.rol, currentDetailSongId]);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteDraftRefs, setDeleteDraftRefs] = useState(0);
  const [deletingSong, setDeletingSong] = useState(false);

  const loadList = useCallback(async () => {
    if (!activeTeam) {
      setItems([]);
      setTeamTags([]);
      setPendingOps([]);
      return;
    }
    try {
      if (!hasLoadedRef.current) setLoading(true);
      setError(null);
      const [listData, tagsData, pendingData] = await Promise.all([
        songService.listSongs(activeTeam.id, {
          query,
          tagId: selectedTagId || undefined,
          includeArchived,
        }),
        songService.listTeamTags(activeTeam.id),
        songService.listPendingOperations(activeTeam.id),
      ]);
      setItems(listData);
      setTeamTags(tagsData);
      setPendingOps(pendingData);
      hasLoadedRef.current = true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar la biblioteca.');
    } finally {
      setLoading(false);
    }
  }, [activeTeam, includeArchived, query, selectedTagId, songService]);

  const hasLoadedRef = useRef(false);

  const loadSongDetails = useCallback(
    async (songId: string) => {
      if (!activeTeam) return;
      try {
        if (!hasLoadedRef.current) setLoading(true);
        setError(null);
        const loaded = await songService.getSongDetails(songId, activeTeam.id);
        if (!loaded) {
          setDetails(null);
          setView({ mode: 'list' });
          return;
        }
        setDetails(loaded);
        setSelectedArrangementId((prev) =>
          loaded.arreglos.some((a) => a.id === prev) ? prev : loaded.arreglos[0]?.id ?? '',
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al abrir la canción.');
      } finally {
        setLoading(false);
      }
    },
    [activeTeam, songService],
  );

  useEffect(() => {
    setView({ mode: 'list' });
    setDetails(null);
  }, [activeTeam?.id]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (!activeTeam || !initialSongId) return;
    void (async () => {
      await loadSongDetails(initialSongId);
      setView({ mode: 'detail', songId: initialSongId });
      onClearInitialSong?.();
    })();
  }, [activeTeam, initialSongId, loadSongDetails, onClearInitialSong]);

  if (!activeTeam) {
    return (
      <div className="page-stack">
        <header className="page-header">
          <h1>Canciones</h1>
        </header>
        <section className="panel-card">
          <p className="empty-hint">
            Selecciona o crea un equipo local en Inicio para acceder a su biblioteca de canciones.
          </p>
          <button type="button" className="btn-primario" onClick={onGoHome}>
            Ir a Inicio
          </button>
        </section>
      </div>
    );
  }

  const handleCreateSong = async (data: Omit<SongInput, 'team_id'>, tagNames: string[]) => {
    const created = await songService.createSong({ ...data, team_id: activeTeam.id }, tagNames);
    await Promise.all([loadList(), onPendingChange()]);
    await loadSongDetails(created.id);
    setView({ mode: 'detail', songId: created.id });
  };

  const handleUpdateSong = async (
    songId: string,
    data: Omit<SongInput, 'team_id'>,
    tagNames: string[],
  ) => {
    await songService.updateSong(songId, activeTeam.id, data, tagNames);
    await Promise.all([loadList(), onPendingChange(), loadSongDetails(songId)]);
    setView({ mode: 'detail', songId });
  };

  const handleToggleArchive = async (songId: string, archived: boolean) => {
    try {
      setError(null);
      await songService.setSongArchived(songId, activeTeam.id, archived);
      await Promise.all([loadList(), onPendingChange(), loadSongDetails(songId)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el estado de archivo.');
    }
  };

  const openDeleteConfirm = async (songId: string) => {
    setError(null);
    try {
      const refs = await songService.countSongDraftReferences(songId, activeTeam.id);
      setDeleteDraftRefs(refs);
      setConfirmDeleteOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo preparar la eliminación.');
    }
  };

  const handlePermanentDelete = async () => {
    if (!details || deletingSong) return;
    setDeletingSong(true);
    setError(null);
    try {
      await songService.deleteSong(details.song.id, activeTeam.id);
      setConfirmDeleteOpen(false);
      setDetails(null);
      await Promise.all([loadList(), onPendingChange()]);
      setView({ mode: 'list' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar la canción.');
    } finally {
      setDeletingSong(false);
    }
  };

  const handleSaveArrangement = async (
    input: ArrangementInput,
    sections: SectionDraftInput[],
    arrangementId?: string,
  ) => {
    const saved = await songService.saveArrangement(input, sections, arrangementId);
    await Promise.all([loadList(), onPendingChange(), loadSongDetails(input.song_id)]);
    setSelectedArrangementId(saved.id);
    setView({ mode: 'detail', songId: input.song_id });
  };

  if (view.mode === 'create') {
    return (
      <div className="page-stack">
        <SongForm
          teamId={activeTeam.id}
          onSubmit={handleCreateSong}
          onCancel={() => setView({ mode: 'list' })}
        />
      </div>
    );
  }

  if (view.mode === 'edit' && details && details.song.id === view.songId) {
    return (
      <div className="page-stack">
        <SongForm
          teamId={activeTeam.id}
          initialSong={details.song}
          initialTags={details.tags.map((t) => t.nombre)}
          onSubmit={(data, tagNames) => handleUpdateSong(details.song.id, data, tagNames)}
          onCancel={() => setView({ mode: 'detail', songId: details.song.id })}
        />
      </div>
    );
  }

  if (view.mode === 'edit-arrangement' && details && details.song.id === view.songId) {
    return (
      <div className="page-stack">
        <ArrangementEditor
          songId={details.song.id}
          teamId={activeTeam.id}
          defaultKeyRoot={details.song.tonalidad_original_raiz}
          defaultKeyMode={details.song.tonalidad_original_modo}
          defaultBpm={details.song.bpm_original}
          initialArrangement={view.arrangement}
          onSave={handleSaveArrangement}
          onCancel={() => setView({ mode: 'detail', songId: details.song.id })}
        />
      </div>
    );
  }

  if (view.mode === 'detail' && details) {
    const activeArrangement =
      details.arreglos.find((a) => a.id === selectedArrangementId) ?? details.arreglos[0];
    const hasPendingSongOp = pendingOps.some((op) => op.entidad_id === details.song.id);

    const keyLabel = details.song.tonalidad_original_raiz
      ? `${details.song.tonalidad_original_raiz}${
          details.song.tonalidad_original_modo === 'menor' ? 'm' : ''
        }`
      : '—';

    return (
      <div className="page-stack">
        <div className="st-sticky-detail-bar">
          <div className="detail-actions">
            <button
              type="button"
              className="st-back-link"
              onClick={() => setView({ mode: 'list' })}
            >
              <AppIcon name="arrow_back" size={18} />
              <span>Volver a la biblioteca</span>
            </button>
            {onReturnToSetlist && (
              <Button variant="secondary" size="sm" onClick={onReturnToSetlist}>
                ← Volver al setlist
              </Button>
            )}
          </div>
          <div className="detail-actions">
            {canWriteSongs && (
              <>
                <button
                  type="button"
                  className="jn-icon-bare"
                  aria-label="Editar canción"
                  title="Editar canción"
                  onClick={() => setView({ mode: 'edit', songId: details.song.id })}
                >
                  <AppIcon name="edit" size={20} />
                </button>
                <button
                  type="button"
                  className={`jn-icon-bare${details.song.activa ? '' : ' jn-icon-bare--active'}`}
                  aria-label={details.song.activa ? 'Archivar' : 'Restaurar'}
                  title={details.song.activa ? 'Archivar' : 'Restaurar'}
                  onClick={() => handleToggleArchive(details.song.id, details.song.activa)}
                >
                  <AppIcon name={details.song.activa ? 'archive' : 'unarchive'} size={20} />
                </button>
                {canDeleteSongs && (
                  <button
                    type="button"
                    className="jn-icon-bare jn-icon-bare--danger"
                    aria-label="Eliminar permanentemente"
                    title="Eliminar permanentemente"
                    onClick={() => void openDeleteConfirm(details.song.id)}
                  >
                    <AppIcon name="trash" size={20} />
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        <OverlayDialog
          open={confirmDeleteOpen}
          title="Eliminar canción permanentemente"
          onClose={() => setConfirmDeleteOpen(false)}
        >
          <div className="form-stack">
            <p>
              <strong>¿Eliminar "{details.song.titulo}" de forma permanente?</strong> Esta acción
              es irreversible y borrará la canción, sus arreglos y sus recursos locales.
            </p>
            {deleteDraftRefs > 0 && (
              <InlineNotice tone="warning" role="status">
                Esta canción está incluida en {deleteDraftRefs}{' '}
                {deleteDraftRefs === 1 ? 'setlist en borrador' : 'setlists en borrador'}. Se
                retirará de esos borradores sin alterar versiones congeladas anteriores.
              </InlineNotice>
            )}
            <div className="form-actions">
              <Button
                variant="danger"
                loading={deletingSong}
                onClick={() => void handlePermanentDelete()}
              >
                Confirmar eliminación permanente
              </Button>
              {details.song.activa && (
                <Button
                  variant="secondary"
                  disabled={deletingSong}
                  onClick={async () => {
                    setConfirmDeleteOpen(false);
                    await handleToggleArchive(details.song.id, true);
                  }}
                >
                  Archivar en su lugar
                </Button>
              )}
              <Button
                variant="ghost"
                disabled={deletingSong}
                onClick={() => setConfirmDeleteOpen(false)}
              >
                Cancelar
              </Button>
            </div>
          </div>
        </OverlayDialog>

        {error && (
          <InlineNotice tone="danger" role="alert">
            {error}
          </InlineNotice>
        )}

        <div className="st-master-detail">
          {/* Columna izquierda en escritorio: lista rápida de canciones */}
          {items.length > 0 && (
            <aside className="st-desktop-sidebar-list" aria-label="Canciones del equipo">
              <div className="panel-header" style={{ marginBottom: 'var(--space-3)' }}>
                <strong>Biblioteca ({items.length})</strong>
              </div>
              <ul className="mmw-list">
                {items.map(({ song }) => {
                  const isSel = song.id === details.song.id;
                  return (
                    <li
                      key={song.id}
                      className={`mmw-list-row ${isSel ? 'mmw-list-row--selected' : ''}`}
                    >
                      <button
                        type="button"
                        className="mmw-list-row-trigger"
                        onClick={() => void loadSongDetails(song.id)}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', minWidth: 0 }}>
                          <span
                            className={`jn-song-cover ${songCoverEnergyClass(song.bpm_original)}`}
                            style={{ width: '2.4rem', height: '2.4rem' }}
                            aria-hidden="true"
                          >
                            <span className="jn-song-cover-key" style={{ fontSize: 'var(--text-xs)' }}>
                              {song.tonalidad_original_raiz ?? '—'}
                            </span>
                            <span className="jn-song-cover-bpm">
                              {song.bpm_original ?? '—'}
                            </span>
                          </span>
                          <div className="mmw-list-row-main">
                            <span className="mmw-list-row-title">{song.titulo}</span>
                            {song.artista && (
                              <span className="mmw-list-row-sub">{song.artista}</span>
                            )}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </aside>
          )}

          {/* Columna principal (Stitch Screen 4: Canción y arreglo musical) */}
          <div className="page-stack">
            <header className="mmw-page-header-copy" style={{ gap: 'var(--space-2)' }}>
              <div className="panel-header">
                <div>
                  <h2>{details.song.titulo}</h2>
                  {details.song.artista && (
                    <p className="page-subtitle">{details.song.artista}</p>
                  )}
                </div>
                <div className="badge-row">
                  {!details.song.activa && <Chip tone="danger">Archivada</Chip>}
                  <Chip tone="accent">
                    {hasPendingSongOp ? 'Guardada local · pendiente sync' : 'Guardada localmente'}
                  </Chip>
                </div>
              </div>

              <dl className="st-meta-bar-3">
                <div>
                  <dt>Tonalidad</dt>
                  <dd style={{ color: 'var(--accent-primary)' }}>{keyLabel}</dd>
                </div>
                <div>
                  <dt>Tempo</dt>
                  <dd>{details.song.bpm_original !== undefined ? `${details.song.bpm_original} BPM` : '—'}</dd>
                </div>
                <div>
                  <dt>Compás</dt>
                  <dd>{details.song.compas_original || '—'}</dd>
                </div>
              </dl>

              <div className="badge-row">
                {details.song.autores && (
                  <span className="mmw-field-hint">Autores: {details.song.autores}</span>
                )}
                <span className="mmw-field-hint st-mono">v{details.song.revision}</span>
                {details.tags.map((t) => (
                  <Chip key={t.id}>{t.nombre}</Chip>
                ))}
              </div>

              {details.song.notas_generales && (
                <p className="arrangement-notes">{details.song.notas_generales}</p>
              )}
            </header>

            <UnderlineTabs
              label="Secciones de la canción"
              value={detailTab}
              onChange={setDetailTab}
              items={[
                { id: 'cifrado', label: 'Letra y acordes', count: details.arreglos.length },
                ...(resourceService
                  ? [{ id: 'recursos' as const, label: 'Recursos adjuntos' }]
                  : []),
              ]}
            />

            {detailTab === 'cifrado' && (
              <section className="field-band">
                {(() => {
                  const arrActions = canWriteSongs ? (
                    <div className="detail-actions" style={{ gap: 2 }}>
                      {activeArrangement && (
                        <button
                          type="button"
                          className="jn-icon-bare"
                          aria-label="Editar arreglo"
                          title="Editar arreglo"
                          onClick={() =>
                            setView({
                              mode: 'edit-arrangement',
                              songId: details.song.id,
                              arrangement: activeArrangement,
                            })
                          }
                        >
                          <AppIcon name="edit" size={19} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="jn-icon-bare jn-icon-bare--active"
                        aria-label="+ Nuevo arreglo"
                        title="Nuevo arreglo"
                        onClick={() =>
                          setView({
                            mode: 'edit-arrangement',
                            songId: details.song.id,
                          })
                        }
                      >
                        <AppIcon name="add" size={21} />
                      </button>
                    </div>
                  ) : null;

                  return (
                    <>
                      <SectionHeader
                        title={`Arreglos (${details.arreglos.length})`}
                        action={details.arreglos.length === 0 ? arrActions ?? undefined : undefined}
                      />

                      {details.arreglos.length === 0 ? (
                        <EmptyState
                          title="Sin arreglos registrados"
                          description="Crea un arreglo para registrar secciones, letras y acordes transponibles."
                        />
                      ) : (
                        <div className="form-stack">
                          <div className="onstage-arrangement-row">
                            <SegmentedControl<'letra' | 'acordes'>
                              label="Vista de canción"
                              value={sheetViewMode}
                              onChange={setSheetViewMode}
                              options={[
                                { value: 'letra', label: 'Letra' },
                                { value: 'acordes', label: 'Acordes' },
                              ]}
                            />
                            {details.arreglos.length >= 2 && (
                              <select
                                aria-label="Arreglos de la canción"
                                className="onstage-arrangement-select"
                                value={activeArrangement?.id ?? ''}
                                onChange={(e) => setSelectedArrangementId(e.target.value)}
                              >
                                {details.arreglos.map((arr) => (
                                  <option key={arr.id} value={arr.id}>
                                    {arr.nombre_arreglo} ({arr.tonalidad_base_raiz}
                                    {arr.tonalidad_base_modo === 'menor' ? 'm' : ''})
                                  </option>
                                ))}
                              </select>
                            )}
                            {arrActions}
                          </div>
                          {activeArrangement && (
                            <ChordTextView
                              key={activeArrangement.id}
                              arrangement={activeArrangement}
                              showChords={sheetViewMode === 'acordes'}
                            />
                          )}
                        </div>
                      )}
                    </>
                  );
                })()}
              </section>
            )}

            {detailTab === 'recursos' && resourceService && (
              <SongResourcesPanel
                songId={details.song.id}
                teamId={activeTeam.id}
                gateway={gateway}
                isOnline={isOnline}
                actorMembershipId={actorMembershipId}
                resourceService={resourceService}
              />
            )}
          </div>
        </div>
      </div>
    );
  }

  const visibleItems = favoritesOnly
    ? items.filter(({ song }) => favoriteSongIds.includes(song.id))
    : items;
  const activeFilterLabel = favoritesOnly
    ? 'Favoritas'
    : selectedTagId
      ? teamTags.find((t) => t.id === selectedTagId)?.nombre ?? 'Canciones'
      : 'Canciones';

  return (
    <div className="page-stack">
      <header className="onstage-page-header">
        <button
          type="button"
          className="onstage-header-trigger"
          onClick={() => setFilterSheetOpen(true)}
          aria-label="Filtrar canciones por carpeta o etiqueta"
        >
          <span>{activeFilterLabel}</span>
          <AppIcon name="chevron_down" size={20} />
        </button>

        {canWriteSongs ? (
          <button
            type="button"
            className={`onstage-circle-add jn-plus-toggle${filterSheetOpen ? ' is-open' : ''}`}
            aria-label="+ Nueva canción"
            title="Nueva canción"
            onClick={() => setView({ mode: 'create' })}
          >
            <AppIcon name="add" size={22} />
          </button>
        ) : (
          <Chip>Solo lectura</Chip>
        )}
      </header>

      <div className="onstage-search-wrap">
        <SearchField
          id="song-search"
          label="Buscar por título, artista o etiqueta"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onClear={() => setQuery('')}
          placeholder="Buscar por título, autor o tono…"
        />
      </div>

      <div className="jn-songs-meta-row">
        <span className="jn-songs-count-pill" aria-live="polite">
          <span key={visibleItems.length} className="jn-odometer-num">
            {visibleItems.length}
          </span>
          <span>{visibleItems.length === 1 ? 'canción' : 'canciones'}</span>
        </span>
      </div>

      <OverlayDialog
        open={filterSheetOpen}
        title="Mostrar"
        onClose={() => setFilterSheetOpen(false)}
        variant="sheet"
      >
        <div className="stack-md">
          <div className="onstage-filter-list">
            <button
              type="button"
              className={`onstage-filter-item ${!favoritesOnly && selectedTagId === '' ? 'is-active' : ''}`}
              onClick={() => {
                setFavoritesOnly(false);
                setSelectedTagId('');
                setFilterSheetOpen(false);
              }}
            >
              <span>Todas las canciones</span>
              {!favoritesOnly && selectedTagId === '' && <AppIcon name="check" size={18} />}
            </button>

            <button
              type="button"
              className={`onstage-filter-item ${favoritesOnly ? 'is-active' : ''}`}
              onClick={() => {
                setFavoritesOnly(true);
                setSelectedTagId('');
                setFilterSheetOpen(false);
              }}
            >
              <span>Favoritas ({favoriteSongIds.length})</span>
              {favoritesOnly && <AppIcon name="check" size={18} />}
            </button>

            {teamTags.map((tag) => {
              const active = !favoritesOnly && selectedTagId === tag.id;
              return (
                <button
                  key={tag.id}
                  type="button"
                  className={`onstage-filter-item ${active ? 'is-active' : ''}`}
                  onClick={() => {
                    setFavoritesOnly(false);
                    setSelectedTagId(tag.id);
                    setFilterSheetOpen(false);
                  }}
                >
                  <span>{tag.nombre}</span>
                  {active && <AppIcon name="check" size={18} />}
                </button>
              );
            })}
          </div>

          <SwitchControl
            id="songs-include-archived"
            label="Mostrar archivadas"
            checked={includeArchived}
            onChange={setIncludeArchived}
          />
        </div>
      </OverlayDialog>

      {error && (
        <InlineNotice tone="danger" role="alert">
          {error}
        </InlineNotice>
      )}

      {loading ? (
        <SkeletonList rows={7} label="Cargando canciones desde IndexedDB…" />
      ) : visibleItems.length === 0 ? (
        <EmptyState
          title="No hay canciones registradas"
          description={
            query || selectedTagId || favoritesOnly
              ? 'No se encontraron canciones con los filtros aplicados.'
              : 'Agrega la primera canción del equipo para empezar a organizar arreglos y acordes.'
          }
        />
      ) : (
        <ul className="onstage-song-list" aria-label="Listado de canciones">
          {visibleItems.map(({ song }) => {
            const isFav = favoriteSongIds.includes(song.id);
            const keyLabel = song.tonalidad_original_raiz
              ? `${song.tonalidad_original_raiz}${song.tonalidad_original_modo === 'menor' ? 'm' : ''}`
              : null;
            return (
              <li key={song.id} className="onstage-song-card">
                <button
                  type="button"
                  className="onstage-song-main"
                  onClick={async () => {
                    setDetailTab('cifrado');
                    await loadSongDetails(song.id);
                    setView({ mode: 'detail', songId: song.id });
                  }}
                >
                  <span className="onstage-song-title">{song.titulo}</span>
                  <span className="onstage-song-meta">
                    {song.artista && <span>{song.artista}</span>}
                    {keyLabel && <span className="onstage-key-pill">{keyLabel}</span>}
                    {!song.activa && <Chip tone="danger">Archivada</Chip>}
                  </span>
                </button>
                <button
                  type="button"
                  className={`onstage-fav-btn ${isFav ? 'is-fav' : ''}`}
                  aria-label={isFav ? 'Quitar de favoritas' : 'Marcar como favorita'}
                  aria-pressed={isFav}
                  onClick={() => toggleFavoriteSong(song.id)}
                >
                  <AppIcon name="heart" size={18} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
