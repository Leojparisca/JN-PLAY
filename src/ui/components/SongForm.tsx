import { FormEvent, useState } from 'react';
import { KEY_MODES, KeyMode, NOTE_ROOTS, NoteRoot, Song } from '../../domain/models';
import { SongInput, validateSongInput } from '../../domain/songValidation';

interface SongFormProps {
  teamId: string;
  initialSong?: Song;
  initialTags?: string[];
  onSubmit: (data: Omit<SongInput, 'team_id'>, tagNames: string[]) => Promise<void>;
  onCancel: () => void;
}

export const SongForm = ({
  teamId,
  initialSong,
  initialTags = [],
  onSubmit,
  onCancel,
}: SongFormProps) => {
  const [titulo, setTitulo] = useState(initialSong?.titulo ?? '');
  const [artista, setArtista] = useState(initialSong?.artista ?? '');
  const [autores, setAutores] = useState(initialSong?.autores ?? '');
  const [tonalidadRaiz, setTonalidadRaiz] = useState<string>(
    initialSong?.tonalidad_original_raiz ?? '',
  );
  const [tonalidadModo, setTonalidadModo] = useState<KeyMode>(
    initialSong?.tonalidad_original_modo ?? 'mayor',
  );
  const [bpmText, setBpmText] = useState(
    initialSong?.bpm_original !== undefined ? String(initialSong.bpm_original) : '',
  );
  const [compas, setCompas] = useState(initialSong?.compas_original ?? '');
  const [notas, setNotas] = useState(initialSong?.notas_generales ?? '');
  const [tagsText, setTagsText] = useState(initialTags.join(', '));
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrors([]);

    let bpmOriginal: number | undefined;
    if (bpmText.trim() !== '') {
      const parsedBpm = Number(bpmText.trim());
      if (!Number.isInteger(parsedBpm)) {
        setErrors(['El BPM original debe ser un número entero válido.']);
        return;
      }
      bpmOriginal = parsedBpm;
    }

    const payload: Omit<SongInput, 'team_id'> = {
      titulo,
      artista: artista || undefined,
      autores: autores || undefined,
      tonalidad_original_raiz: tonalidadRaiz ? (tonalidadRaiz as NoteRoot) : undefined,
      tonalidad_original_modo: tonalidadRaiz ? tonalidadModo : undefined,
      bpm_original: bpmOriginal,
      compas_original: compas || undefined,
      notas_generales: notas || undefined,
    };

    const validation = validateSongInput({ ...payload, team_id: teamId });
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    const tagNames = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t.length > 0);

    try {
      setSaving(true);
      await onSubmit(payload, tagNames);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al guardar la canción.';
      setErrors([msg]);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="panel-card form-stack" onSubmit={handleSubmit} noValidate>
      <div className="panel-header">
        <h2>{initialSong ? 'Editar canción' : 'Nueva canción'}</h2>
      </div>

      {errors.length > 0 && (
        <div className="alert-rojo form-alert" role="alert">
          <ul>
            {errors.map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="form-field">
        <label htmlFor="song-titulo">Título *</label>
        <input
          id="song-titulo"
          type="text"
          className="input-control"
          value={titulo}
          onChange={(e) => setTitulo(e.target.value)}
          placeholder="Ej. Sublime Gracia"
          required
        />
      </div>

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="song-artista">Artista / Intérprete</label>
          <input
            id="song-artista"
            type="text"
            className="input-control"
            value={artista}
            onChange={(e) => setArtista(e.target.value)}
            placeholder="Ej. Tradicional / Banda"
          />
        </div>

        <div className="form-field">
          <label htmlFor="song-autores">Autoría</label>
          <input
            id="song-autores"
            type="text"
            className="input-control"
            value={autores}
            onChange={(e) => setAutores(e.target.value)}
            placeholder="Ej. John Newton"
          />
        </div>
      </div>

      <div className="form-grid-3">
        <div className="form-field">
          <label htmlFor="song-key-root">Tonalidad original</label>
          <select
            id="song-key-root"
            className="input-control"
            value={tonalidadRaiz}
            onChange={(e) => setTonalidadRaiz(e.target.value)}
          >
            <option value="">Sin especificar</option>
            {NOTE_ROOTS.map((root) => (
              <option key={root} value={root}>
                {root}
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label htmlFor="song-key-mode">Modo</label>
          <select
            id="song-key-mode"
            className="input-control"
            value={tonalidadModo}
            onChange={(e) => setTonalidadModo(e.target.value as KeyMode)}
            disabled={!tonalidadRaiz}
          >
            {KEY_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {mode}
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label htmlFor="song-bpm">BPM</label>
          <input
            id="song-bpm"
            type="number"
            min={20}
            max={350}
            className="input-control"
            value={bpmText}
            onChange={(e) => setBpmText(e.target.value)}
            placeholder="Ej. 72"
          />
        </div>
      </div>

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="song-compas">Compás</label>
          <input
            id="song-compas"
            type="text"
            className="input-control"
            value={compas}
            onChange={(e) => setCompas(e.target.value)}
            placeholder="Ej. 4/4, 6/8"
          />
        </div>

        <div className="form-field">
          <label htmlFor="song-tags">Etiquetas (separadas por coma)</label>
          <input
            id="song-tags"
            type="text"
            className="input-control"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="Ej. Adoración, Domingo, Lenta"
          />
        </div>
      </div>

      <div className="form-field">
        <label htmlFor="song-notas">Notas generales</label>
        <textarea
          id="song-notas"
          className="input-control"
          rows={3}
          value={notas}
          onChange={(e) => setNotas(e.target.value)}
          placeholder="Observaciones generales de la canción..."
        />
      </div>

      <div className="form-actions">
        <button type="submit" className="btn-primario" disabled={saving}>
          {saving ? 'Guardando...' : 'Guardar canción'}
        </button>
        <button type="button" className="btn-secundario" onClick={onCancel} disabled={saving}>
          Cancelar
        </button>
      </div>
    </form>
  );
};
