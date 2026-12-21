import { ServiceVestimenta } from '../../domain/models';
import { detectVestimentaColors } from '../../domain/vestimentaColors';
import { AppIcon } from '../design-system';

interface VestimentaBlockProps {
  vestimenta?: ServiceVestimenta | null;
  compact?: boolean;
}

function ColorSwatches({ text }: { text: string }) {
  const swatches = detectVestimentaColors(text);
  if (swatches.length === 0) return null;
  return (
    <span className="jn-swatch-row" aria-label={`Colores: ${swatches.map((s) => s.label).join(', ')}`}>
      {swatches.map((sw) => (
        <span
          key={sw.label}
          className="jn-swatch"
          style={{ backgroundColor: sw.hex }}
          title={sw.label}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

export function VestimentaBlock({ vestimenta, compact = false }: VestimentaBlockProps) {
  const mujeres = vestimenta?.mujeres?.trim();
  const hombres = vestimenta?.hombres?.trim();
  const nota = vestimenta?.nota?.trim();

  if (!mujeres && !hombres && !nota) return null;

  return (
    <div className={`jn-vestimenta-block ${compact ? 'jn-vestimenta-block--compact' : ''}`}>
      <div className="jn-vestimenta-header">
        <AppIcon name="shirt" size={16} />
        <span>Uniforme / Vestimenta</span>
      </div>
      <div className="jn-vestimenta-grid">
        {mujeres && (
          <div className="jn-vestimenta-row">
            <span className="jn-vestimenta-who">Mujeres</span>
            <span className="jn-vestimenta-desc">{mujeres}</span>
            <ColorSwatches text={mujeres} />
          </div>
        )}
        {hombres && (
          <div className="jn-vestimenta-row">
            <span className="jn-vestimenta-who">Hombres</span>
            <span className="jn-vestimenta-desc">{hombres}</span>
            <ColorSwatches text={hombres} />
          </div>
        )}
      </div>
      {nota && <p className="mmw-field-hint" style={{ marginTop: 4 }}>{nota}</p>}
    </div>
  );
}
