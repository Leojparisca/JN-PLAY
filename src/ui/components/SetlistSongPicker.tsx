import { FormEvent, useEffect, useState } from 'react';
import { SongListItem, createSongService } from '../../application/songService';
import { KEY_MODES, KeyMode, NOTE_ROOTS, NoteRoot, SongWithDetails } from '../../domain/models';
import { SetlistDraftItemInput, validateSetlistDraftItemInput } from '../../domain/setlistValidation';
import { ChordTextView } from './ChordTextView';

type SongService = ReturnType<typeof createSongService>;

interface SetlistSongPickerProps {
  teamId: string;
  songService: SongService;
  onAdd: (input: SetlistDraftItemInput) => Promise<void>;
  onOpenSongInLibrary: (songId: string) => void;
  onClose: () => void;
}

export const SetlistSongPicker = ({
  teamId,
  songService,
  onAdd,
  onOpenSongInLibrary,
  onClose,
}: SetlistSongPickerProps) => {
  const [query, setQuery] = useState('');
  const [songs, setSongs] = useState<SongListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedDetails, setSelectedDetails] = useState<SongWithDetails | null>(null);

  const [arrangementId, setArrangementId] = useState('');
  const [tonalidadRaiz, setTonalidadRaiz] = useState<NoteRoot>('C');
  const [tonalidadModo, setTonalidadModo] = useState<KeyMode>('mayor');
  const [bpmText, setBpmText] = useState('');
  const [notas, setNotas] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        setLoading(true);
        setError(null);
        const res = await songService.listSongs(teamId, { query });
        if (active) setSongs(res);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Error al cargar canciones.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [query, songService, teamId]);

  const handleSelectSong = async (songId: string) => {
    try {
      setError(null);
      setShowPreview(false);
      const details = await songService.getSongDetails(songId, teamId);
      if (!details) return;
      setSelectedDetails(details);
      const firstArr = details.arreglos[0];
      if (firstArr) {
        setArrangementId(firstArr.id);
        setTonalidadRaiz(firstArr.tonalidad_base_raiz);
        setTonalidadModo(firstArr.tonalidad_base_modo);
        const bpm = firstArr.bpm_referencia ?? details.song.bpm_original;
        setBpmText(bpm !== undefined ? String(bpm) : '');
      } else {
        setArrangementId('');
        setTonalidadRaiz(details.song.tonalidad_original_raiz ?? 'C');
        setTonalidadModo(details.song.tonalidad_original_modo ?? 'mayor');
        setBpmText(
          details.song.bpm_original !== undefined ? String(details.song.bpm_original) : '',
        );
      }
      setNotas('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al consultar la canción.');
    }
  };

  const selectedArrangement = selectedDetails?.arreglos.find((a) => a.id === arrangementId);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedDetails) return;
    setError(null);

    let bpm: number | undefined;
    if (bpmText.trim() !== '') {
      const parsed = Number(bpmText.trim());
      if (!Number.isInteger(parsed)) {
        setError('El BPM debe ser un número entero.');
        return;
      }
      bpm = parsed;
    }

    const input: SetlistDraftItemInput = {
      song_id: selectedDetails.song.id,
      arrangement_id: arrangementId,
      tonalidad_raiz: tonalidadRaiz,
      tonalidad_modo: tonalidadModo,
      bpm,
      notas: notas || undefined,
    };

    const validation = validateSetlistDraftItemInput(input);
    if (!validation.valid) {
      setError(validation.errors[0]);
      return;
    }

    try {
      setSaving(true);
      await onAdd(input);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo añadir la canción al setlist.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="panel-card" aria-label="Selector de canciones para setlist">
      <div className="panel-header">
        <h3>Añadir canción al setlist</h3>
        <button type="button" className="btn-secundario btn-compact" onClick={onClose}>
          Cerrar selector
        </button>
      </div>

      {error && (
        <div className="alert-rojo form-alert" role="alert">
          {error}
        </div>
      )}

      {!selectedDetails ? (
        <>
          <div className="form-field">
            <label htmlFor="picker-song-search">Buscar canción del equipo</label>
            <input
              id="picker-song-search"
              type="search"
              className="input-control"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por título o artista..."
            />
          </div>

          {loading ? (
            <p className="empty-hint">Cargando canciones desde IndexedDB...</p>
          ) : songs.length === 0 ? (
            <p className="empty-hint">
              No hay canciones activas disponibles en la biblioteca de este equipo.
            </p>
          ) : (
            <ul className="song-list" aria-label="Canciones disponibles">
              {songs.map(({ song }) => (
                <li key={song.id} className="song-card">
                  <button
                    type="button"
                    className="song-card-trigger"
                    onClick={() => void handleSelectSong(song.id)}
                  >
                    <div>
                      <strong>{song.titulo}</strong>
                      {song.artista && <p className="song-artist">{song.artista}</p>}
                    </div>
                    <div className="song-card-meta">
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
        </>
      ) : (
        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          <div className="panel-header">
            <div>
              <strong>{selectedDetails.song.titulo}</strong>
              {selectedDetails.song.artista && (
                <p className="song-artist">{selectedDetails.song.artista}</p>
              )}
            </div>
            <button
              type="button"
              className="btn-secundario btn-compact"
              onClick={() => setSelectedDetails(null)}
            >
              Elegir otra canción
            </button>
          </div>

          {selectedDetails.arreglos.length === 0 ? (
            <div className="alert-rojo form-alert">
              <p>
                Esta canción aún no tiene arreglos registrados. Crea un arreglo primero para poder
                añadirla al setlist.
              </p>
              <div className="form-actions" style={{ marginTop: '0.5rem' }}>
                <button
                  type="button"
                  className="btn-primario btn-compact"
                  onClick={() => onOpenSongInLibrary(selectedDetails.song.id)}
                >
                  Ir a editar arreglos en Canciones
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="form-field">
                <label htmlFor="picker-arr-select">Arreglo *</label>
                <select
                  id="picker-arr-select"
                  className="input-control"
                  value={arrangementId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setArrangementId(nextId);
                    const arr = selectedDetails.arreglos.find((a) => a.id === nextId);
                    if (arr) {
                      setTonalidadRaiz(arr.tonalidad_base_raiz);
                      setTonalidadModo(arr.tonalidad_base_modo);
                      const bpm = arr.bpm_referencia ?? selectedDetails.song.bpm_original;
                      setBpmText(bpm !== undefined ? String(bpm) : '');
                    }
                  }}
                >
                  {selectedDetails.arreglos.map((arr) => (
                    <option key={arr.id} value={arr.id}>
                      {arr.nombre_arreglo} (Base: {arr.tonalidad_base_raiz} {arr.tonalidad_base_modo})
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-grid-3">
                <div className="form-field">
                  <label htmlFor="picker-key-root">Tonalidad setlist</label>
                  <select
                    id="picker-key-root"
                    className="input-control"
                    value={tonalidadRaiz}
                    onChange={(e) => setTonalidadRaiz(e.target.value as NoteRoot)}
                  >
                    {NOTE_ROOTS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-field">
                  <label htmlFor="picker-key-mode">Modo</label>
                  <select
                    id="picker-key-mode"
                    className="input-control"
                    value={tonalidadModo}
                    onChange={(e) => setTonalidadModo(e.target.value as KeyMode)}
                  >
                    {KEY_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-field">
                  <label htmlFor="picker-bpm">BPM</label>
                  <input
                    id="picker-bpm"
                    type="number"
                    min={20}
                    max={350}
                    className="input-control"
                    value={bpmText}
                    onChange={(e) => setBpmText(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-field">
                <label htmlFor="picker-notes">Notas e indicaciones de interpretación</label>
                <input
                  id="picker-notes"
                  type="text"
                  className="input-control"
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  placeholder="Ej. Entrar suave con piano, repetir coro 2 veces"
                />
              </div>

              {selectedArrangement && (
                <div>
                  <button
                    type="button"
                    className="btn-secundario btn-compact"
                    onClick={() => setShowPreview((v) => !v)}
                  >
                    {showPreview ? 'Ocultar vista previa' : 'Ver vista previa transpuesta'}
                  </button>
                  {showPreview && (
                    <div style={{ marginTop: '0.75rem' }}>
                      <ChordTextView
                        key={`${selectedArrangement.id}-${tonalidadRaiz}`}
                        arrangement={selectedArrangement}
                        initialTargetRoot={tonalidadRaiz}
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="form-actions">
                <button type="submit" className="btn-primario" disabled={saving}>
                  {saving ? 'Añadiendo...' : 'Añadir al setlist'}
                </button>
              </div>
            </>
          )}
        </form>
      )}
    </section>
  );
};
