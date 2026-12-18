import { FormEvent, useEffect, useState } from 'react';
import { SongListItem, createSongService } from '../../application/songService';
import { KEY_MODES, KeyMode, NoteRoot, SongWithDetails } from '../../domain/models';
import { SetlistDraftItemInput, validateSetlistDraftItemInput } from '../../domain/setlistValidation';
import {
  Button,
  Chip,
  EmptyState,
  FormField,
  InlineNotice,
  ListRow,
  LoadingState,
  MusicalKeyPicker,
  SearchField,
  SectionHeader,
  SegmentedControl,
  SelectField,
  StepperNumber,
  Surface,
  TextField,
} from '../design-system';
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
    <Surface variant="elevated" className="mmw-picker-surface">
      <section aria-label="Selector de canciones para setlist" className="form-stack">
        <SectionHeader
          title="Añadir canción al setlist"
          level="h3"
          action={
            <Button variant="ghost" size="sm" onClick={onClose}>
              Cerrar selector
            </Button>
          }
        />

        {error && (
          <InlineNotice tone="danger" role="alert">
            {error}
          </InlineNotice>
        )}

        {!selectedDetails ? (
          <>
            <SearchField
              id="picker-song-search"
              label="Buscar canción del equipo"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onClear={() => setQuery('')}
              placeholder="Buscar por título o artista…"
            />

            {loading ? (
              <LoadingState label="Cargando canciones desde IndexedDB…" />
            ) : songs.length === 0 ? (
              <EmptyState
                title="Sin canciones disponibles"
                description="No hay canciones activas disponibles en la biblioteca de este equipo."
              />
            ) : (
              <ul className="mmw-list" aria-label="Canciones disponibles">
                {songs.map(({ song }) => (
                  <ListRow
                    key={song.id}
                    title={song.titulo}
                    subtitle={song.artista || undefined}
                    trailing={
                      <div className="badge-row num">
                        {song.tonalidad_original_raiz && (
                          <Chip tone="accent">
                            {song.tonalidad_original_raiz} {song.tonalidad_original_modo}
                          </Chip>
                        )}
                        {song.bpm_original !== undefined && <Chip>{song.bpm_original} BPM</Chip>}
                      </div>
                    }
                    onClick={() => void handleSelectSong(song.id)}
                  />
                ))}
              </ul>
            )}
          </>
        ) : (
          <form className="form-stack" onSubmit={handleSubmit} noValidate>
            <SectionHeader
              title={selectedDetails.song.titulo}
              subtitle={selectedDetails.song.artista || undefined}
              level="h3"
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setSelectedDetails(null)}
                >
                  Elegir otra canción
                </Button>
              }
            />

            {selectedDetails.arreglos.length === 0 ? (
              <InlineNotice tone="danger" role="alert">
                <p>
                  Esta canción aún no tiene arreglos registrados. Crea un arreglo primero para poder
                  añadirla al setlist.
                </p>
                <div className="form-actions">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => onOpenSongInLibrary(selectedDetails.song.id)}
                  >
                    Ir a editar arreglos en Canciones
                  </Button>
                </div>
              </InlineNotice>
            ) : (
              <>
                <SelectField
                  id="picker-arr-select"
                  label="Arreglo"
                  required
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
                </SelectField>

                <div className="mmw-key-mode-grid">
                  <MusicalKeyPicker
                    selectId="picker-key-root"
                    label="Tonalidad setlist"
                    value={tonalidadRaiz}
                    onChange={(next) => setTonalidadRaiz((next || 'C') as NoteRoot)}
                  />

                  <div className="mmw-side-stack">
                    <FormField label="Modo">
                      <SegmentedControl<KeyMode>
                        label="Modo"
                        value={tonalidadModo}
                        onChange={setTonalidadModo}
                        options={KEY_MODES.map((m) => ({
                          value: m,
                          label: m === 'mayor' ? 'Mayor' : 'Menor',
                        }))}
                      />
                    </FormField>

                    <StepperNumber
                      id="picker-bpm"
                      label="BPM"
                      valueText={bpmText}
                      onChangeText={setBpmText}
                      min={20}
                      max={350}
                      unit="BPM"
                    />
                  </div>
                </div>

                <TextField
                  id="picker-notes"
                  label="Notas e indicaciones de interpretación"
                  type="text"
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  placeholder="Ej. Entrar suave con piano, repetir coro 2 veces"
                />

                {selectedArrangement && (
                  <div className="form-stack">
                    <div>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setShowPreview((v) => !v)}
                      >
                        {showPreview ? 'Ocultar vista previa' : 'Ver vista previa transpuesta'}
                      </Button>
                    </div>
                    {showPreview && (
                      <ChordTextView
                        key={`${selectedArrangement.id}-${tonalidadRaiz}`}
                        arrangement={selectedArrangement}
                        initialTargetRoot={tonalidadRaiz}
                      />
                    )}
                  </div>
                )}

                <div className="form-actions">
                  <Button type="submit" variant="primary" loading={saving}>
                    {saving ? 'Añadiendo...' : 'Añadir al setlist'}
                  </Button>
                </div>
              </>
            )}
          </form>
        )}
      </section>
    </Surface>
  );
};
