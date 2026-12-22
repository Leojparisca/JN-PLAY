import { ServiceVestimenta } from '../../domain/models';
import { detectVestimentaColors } from '../../domain/vestimentaColors';

interface VestimentaBlockProps {
  vestimenta?: ServiceVestimenta | null;
  compact?: boolean;
}

function ColorSwatches({ text }: { text: string }) {
  const swatches = detectVestimentaColors(text);
  if (swatches.length === 0) return null;
  return (
    <span
      className="jn-swatch-row"
      aria-label={`Colores: ${swatches.map((s) => s.label).join(', ')}`}
    >
      {swatches.map((sw) => (
        <span
          key={sw.label}
          className="jn-swatch jn-swatch--satin"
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
    <div className={`jn-vest-editorial${compact ? ' jn-vest-editorial--compact' : ''}`}>
      <span className="jn-micro-label">Vestimenta</span>
      <div className="jn-vest-editorial-grid">
        {mujeres && (
          <div className="jn-vest-editorial-col">
            <span className="jn-vest-editorial-who">Mujeres</span>
            <div className="jn-vest-editorial-val">
              <ColorSwatches text={mujeres} />
              <span>{mujeres}</span>
            </div>
          </div>
        )}
        {hombres && (
          <div className="jn-vest-editorial-col">
            <span className="jn-vest-editorial-who">Hombres</span>
            <div className="jn-vest-editorial-val">
              <ColorSwatches text={hombres} />
              <span>{hombres}</span>
            </div>
          </div>
        )}
      </div>
      {nota && <p className="jn-vest-editorial-note">{nota}</p>}
    </div>
  );
}
