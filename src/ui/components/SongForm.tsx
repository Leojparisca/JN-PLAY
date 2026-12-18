import { FormEvent, useState } from 'react';
import { KEY_MODES, KeyMode, NoteRoot, Song } from '../../domain/models';
import { SongInput, validateSongInput } from '../../domain/songValidation';
import {
  Button,
  FormField,
  FormSection,
  InlineNotice,
  MusicalKeyPicker,
  SectionHeader,
  SegmentedControl,
  StepperNumber,
  Surface,
  TextAreaField,
  TextField,
} from '../design-system';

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
    <Surface variant="elevated" className="mmw-form-surface">
      <form className="form-stack" onSubmit={handleSubmit} noValidate>
        <SectionHeader
          title={initialSong ? 'Editar canción' : 'Nueva canción'}
          subtitle="Registra identidad musical, tonalidad base y etiquetas de repertorio."
        />

        {errors.length > 0 && (
          <InlineNotice tone="danger" role="alert">
            <ul className="mmw-error-list">
              {errors.map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          </InlineNotice>
        )}

        <FormSection title="Identidad de la canción">
          <TextField
            id="song-titulo"
            label="Título"
            required
            type="text"
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            placeholder="Ej. Sublime Gracia"
          />

          <div className="form-grid-2">
            <TextField
              id="song-artista"
              label="Artista / Intérprete"
              type="text"
              value={artista}
              onChange={(e) => setArtista(e.target.value)}
              placeholder="Ej. Tradicional / Banda"
            />
            <TextField
              id="song-autores"
              label="Autoría"
              type="text"
              value={autores}
              onChange={(e) => setAutores(e.target.value)}
              placeholder="Ej. John Newton"
            />
          </div>
        </FormSection>

        <FormSection
          title="Referencia musical y clasificación"
          description="El tono y BPM base sirven como punto de partida al crear arreglos o planificar setlists."
        >
          <div className="mmw-key-mode-grid">
            <MusicalKeyPicker
              selectId="song-key-root"
              label="Tonalidad original"
              value={tonalidadRaiz}
              onChange={(next) => setTonalidadRaiz(next)}
              allowEmpty
            />

            <div className="mmw-side-stack">
              <FormField label="Modo">
                <SegmentedControl
                  label="Modo"
                  value={tonalidadModo}
                  onChange={(next) => setTonalidadModo(next)}
                  options={KEY_MODES.map((mode) => ({
                    value: mode,
                    label: mode === 'mayor' ? 'Mayor' : 'Menor',
                    disabled: !tonalidadRaiz,
                  }))}
                />
              </FormField>

              <StepperNumber
                id="song-bpm"
                label="BPM"
                valueText={bpmText}
                onChangeText={setBpmText}
                min={20}
                max={350}
                placeholder="Ej. 72"
                unit="BPM"
              />
            </div>
          </div>

          <div className="form-grid-2">
            <TextField
              id="song-compas"
              label="Compás"
              type="text"
              value={compas}
              onChange={(e) => setCompas(e.target.value)}
              placeholder="Ej. 4/4, 6/8"
            />
            <TextField
              id="song-tags"
              label="Etiquetas (separadas por coma)"
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="Ej. Adoración, Domingo, Lenta"
            />
          </div>

          <TextAreaField
            id="song-notas"
            label="Notas generales"
            rows={3}
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            placeholder="Observaciones generales de la canción..."
          />
        </FormSection>

        <div className="form-actions">
          <Button type="submit" variant="primary" loading={saving}>
            {saving ? 'Guardando...' : 'Guardar canción'}
          </Button>
          <Button type="button" variant="secondary" onClick={onCancel} disabled={saving}>
            Cancelar
          </Button>
        </div>
      </form>
    </Surface>
  );
};
