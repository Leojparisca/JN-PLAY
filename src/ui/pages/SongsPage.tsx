import { useCallback, useEffect, useState } from 'react';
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
import { canPerformPermissionAction } from '../../domain/permissions';
import { ArrangementInput, SongInput } from '../../domain/songValidation';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';
import { ArrangementEditor } from '../components/ArrangementEditor';
import { ChordTextView } from '../components/ChordTextView';
import { SongForm } from '../components/SongForm';
import { SongResourcesPanel } from '../components/SongResourcesPanel';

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

  const loadList = useCallback(async () => {
    if (!activeTeam) {
      setItems([]);
      setTeamTags([]);
      setPendingOps([]);
      return;
    }
    try {
      setLoading(true);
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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar la biblioteca.');
    } finally {
      setLoading(false);
    }
  }, [activeTeam, includeArchived, query, selectedTagId, songService]);

  const loadSongDetails = useCallback(
    async (songId: string) => {
      if (!activeTeam) return;
      try {
        setLoading(true);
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

    return (
      <div className="page-stack">
        <div className="detail-topbar">
          <button
            type="button"
            className="btn-secundario btn-compact"
            onClick={() => setView({ mode: 'list' })}
          >
            ← Volver a la biblioteca
          </button>
          <div className="detail-actions">
            {onReturnToSetlist && (
              <button
                type="button"
                className="btn-secundario btn-compact"
                onClick={onReturnToSetlist}
              >
                ← Volver al setlist
              </button>
            )}
            {canWriteSongs && (
              <>
                <button
                  type="button"
                  className="btn-secundario btn-compact"
                  onClick={() => setView({ mode: 'edit', songId: details.song.id })}
                >
                  Editar canción
                </button>
                <button
                  type="button"
                  className={details.song.activa ? 'btn-peligro btn-compact' : 'btn-primario btn-compact'}
                  onClick={() => handleToggleArchive(details.song.id, details.song.activa)}
                >
                  {details.song.activa ? 'Archivar' : 'Restaurar'}
                </button>
              </>
            )}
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
              <h1>{details.song.titulo}</h1>
              {details.song.artista && <p className="page-subtitle">{details.song.artista}</p>}
            </div>
            <div className="badge-row">
              {!details.song.activa && <span className="badge-rojo">Archivada</span>}
              <span className="badge-local">
                {hasPendingSongOp ? 'Guardada local · pendiente sync' : 'Guardada localmente'}
              </span>
            </div>
          </div>

          <dl className="meta-strip">
            {details.song.autores && (
              <div>
                <dt>Autores</dt>
                <dd>{details.song.autores}</dd>
              </div>
            )}
            {details.song.tonalidad_original_raiz && (
              <div>
                <dt>Tonalidad original</dt>
                <dd>
                  {details.song.tonalidad_original_raiz} {details.song.tonalidad_original_modo}
                </dd>
              </div>
            )}
            {details.song.bpm_original !== undefined && (
              <div>
                <dt>BPM</dt>
                <dd>{details.song.bpm_original}</dd>
              </div>
            )}
            {details.song.compas_original && (
              <div>
                <dt>Compás</dt>
                <dd>{details.song.compas_original}</dd>
              </div>
            )}
            <div>
              <dt>Revisión local</dt>
              <dd>v{details.song.revision}</dd>
            </div>
          </dl>

          {details.tags.length > 0 && (
            <div className="tag-list">
              {details.tags.map((t) => (
                <span key={t.id} className="tag-pill">
                  {t.nombre}
                </span>
              ))}
            </div>
          )}

          {details.song.notas_generales && (
            <p className="arrangement-notes">{details.song.notas_generales}</p>
          )}
        </section>

        <section className="panel-card">
          <div className="panel-header">
            <h2>Arreglos ({details.arreglos.length})</h2>
            <div className="detail-actions">
              {activeArrangement && (
                <button
                  type="button"
                  className="btn-secundario btn-compact"
                  onClick={() =>
                    setView({
                      mode: 'edit-arrangement',
                      songId: details.song.id,
                      arrangement: activeArrangement,
                    })
                  }
                >
                  Editar arreglo
                </button>
              )}
              <button
                type="button"
                className="btn-primario btn-compact"
                onClick={() =>
                  setView({
                    mode: 'edit-arrangement',
                    songId: details.song.id,
                  })
                }
              >
                + Nuevo arreglo
              </button>
            </div>
          </div>

          {details.arreglos.length === 0 ? (
            <p className="empty-hint">
              Esta canción aún no tiene arreglos. Crea un arreglo para registrar secciones, letras y
              acordes transponibles.
            </p>
          ) : (
            <>
              <div className="arrangement-tabs" role="tablist" aria-label="Arreglos de la canción">
                {details.arreglos.map((arr) => (
                  <button
                    key={arr.id}
                    type="button"
                    role="tab"
                    aria-selected={arr.id === activeArrangement?.id}
                    className={
                      arr.id === activeArrangement?.id ? 'tab-btn tab-btn-active' : 'tab-btn'
                    }
                    onClick={() => setSelectedArrangementId(arr.id)}
                  >
                    {arr.nombre_arreglo} ({arr.tonalidad_base_raiz})
                  </button>
                ))}
              </div>
              {activeArrangement && (
                <ChordTextView key={activeArrangement.id} arrangement={activeArrangement} />
              )}
            </>
          )}
        </section>

        {resourceService && (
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
    );
  }

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <h1>Canciones</h1>
          <p className="page-subtitle">Biblioteca de {activeTeam.nombre}</p>
        </div>
        {canWriteSongs ? (
          <button
            type="button"
            className="btn-primario"
            onClick={() => setView({ mode: 'create' })}
          >
            + Nueva canción
          </button>
        ) : (
          <span className="meta-pill">Modo lectura ({activeRemoteMembership?.rol})</span>
        )}
      </header>

      <section className="panel-card search-bar-card">
        <div className="search-controls">
          <div className="form-field search-input-wrap">
            <label htmlFor="song-search">Buscar por título, artista o etiqueta</label>
            <input
              id="song-search"
              type="search"
              className="input-control"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar canción…"
            />
          </div>

          {teamTags.length > 0 && (
            <div className="form-field">
              <label htmlFor="tag-filter">Etiqueta</label>
              <select
                id="tag-filter"
                className="input-control"
                value={selectedTagId}
                onChange={(e) => setSelectedTagId(e.target.value)}
              >
                <option value="">Todas</option>
                {teamTags.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.nombre}
                  </option>
                ))}
              </select>
            </div>
          )}

          <label className="checkbox-inline">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
            />
            Mostrar archivadas
          </label>
        </div>
      </section>

      {error && (
        <div className="alert-rojo form-alert" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="panel-card" role="status">
          Cargando canciones desde IndexedDB…
        </div>
      ) : items.length === 0 ? (
        <div className="panel-card empty-state">
          <h2>No hay canciones registradas</h2>
          <p className="empty-hint">
            {query || selectedTagId
              ? 'No se encontraron canciones con los filtros aplicados.'
              : 'Agrega la primera canción del equipo para empezar a organizar arreglos y acordes.'}
          </p>
        </div>
      ) : (
        <ul className="song-list" aria-label="Listado de canciones">
          {items.map(({ song, tags }) => (
            <li key={song.id} className="song-card">
              <button
                type="button"
                className="song-card-trigger"
                onClick={async () => {
                  await loadSongDetails(song.id);
                  setView({ mode: 'detail', songId: song.id });
                }}
              >
                <div className="song-card-main">
                  <h3>{song.titulo}</h3>
                  {song.artista && <p className="song-artist">{song.artista}</p>}
                  {tags.length > 0 && (
                    <div className="tag-list">
                      {tags.map((t) => (
                        <span key={t.id} className="tag-pill">
                          {t.nombre}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="song-card-meta">
                  {!song.activa && <span className="badge-rojo">Archivada</span>}
                  {song.tonalidad_original_raiz && (
                    <span className="meta-pill">
                      {song.tonalidad_original_raiz} {song.tonalidad_original_modo}
                    </span>
                  )}
                  {song.bpm_original !== undefined && (
                    <span className="meta-pill">{song.bpm_original} BPM</span>
                  )}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
