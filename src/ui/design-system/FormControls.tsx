import {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import { NOTE_ROOTS, NoteRoot } from '../../domain/models';

interface FormFieldProps {
  id?: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: ReactNode;
  className?: string;
}

export const FormField = ({
  id,
  label,
  required = false,
  hint,
  error,
  children,
  className = '',
}: FormFieldProps) => (
  <div className={`mmw-field ${error ? 'mmw-field--error' : ''} ${className}`.trim()}>
    <label htmlFor={id} className="mmw-label">
      <span>{label}</span>
      {required && <span aria-hidden="true"> *</span>}
    </label>
    {children}
    {error ? (
      <p className="mmw-field-error" role="alert">
        {error}
      </p>
    ) : hint ? (
      <p className="mmw-field-hint">{hint}</p>
    ) : null}
  </div>
);

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
}

export const TextField = ({
  id,
  label,
  hint,
  error,
  required,
  className = '',
  ...rest
}: TextFieldProps) => {
  const input = (
    <input
      id={id}
      className={`mmw-input ${error ? 'mmw-input--error' : ''} ${className}`.trim()}
      aria-invalid={error ? 'true' : undefined}
      aria-required={required || undefined}
      required={required}
      {...rest}
    />
  );
  if (!label) return input;
  return (
    <FormField id={id} label={label} required={required} hint={hint} error={error}>
      {input}
    </FormField>
  );
};

interface TextAreaFieldProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string;
}

export const TextAreaField = ({
  id,
  label,
  hint,
  error,
  required,
  className = '',
  ...rest
}: TextAreaFieldProps) => {
  const area = (
    <textarea
      id={id}
      className={`mmw-input mmw-textarea ${error ? 'mmw-input--error' : ''} ${className}`.trim()}
      aria-invalid={error ? 'true' : undefined}
      required={required}
      {...rest}
    />
  );
  if (!label) return area;
  return (
    <FormField id={id} label={label} required={required} hint={hint} error={error}>
      {area}
    </FormField>
  );
};

interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}

export const SelectField = ({
  id,
  label,
  hint,
  error,
  required,
  className = '',
  children,
  ...rest
}: SelectFieldProps) => {
  const select = (
    <select
      id={id}
      className={`mmw-input mmw-select ${error ? 'mmw-input--error' : ''} ${className}`.trim()}
      aria-invalid={error ? 'true' : undefined}
      required={required}
      {...rest}
    >
      {children}
    </select>
  );
  if (!label) return select;
  return (
    <FormField id={id} label={label} required={required} hint={hint} error={error}>
      {select}
    </FormField>
  );
};

interface SearchFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
  onClear?: () => void;
}

export const SearchField = ({
  id,
  label,
  value,
  onClear,
  className = '',
  ...rest
}: SearchFieldProps) => (
  <FormField id={id} label={label} className={className}>
    <div className="mmw-search-wrap">
      <svg
        className="mmw-search-icon"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        id={id}
        type="search"
        className="mmw-input mmw-search-input"
        value={value}
        {...rest}
      />
      {onClear && String(value ?? '').length > 0 && (
        <button
          type="button"
          className="mmw-search-clear"
          onClick={onClear}
          aria-label="Limpiar búsqueda"
        >
          ×
        </button>
      )}
    </div>
  </FormField>
);

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  badge?: string | number;
  disabled?: boolean;
}

interface SegmentedControlProps<T extends string> {
  label: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  asTabs?: boolean;
  asGroup?: boolean;
  className?: string;
}

export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  asTabs = false,
  asGroup = false,
  className = '',
}: SegmentedControlProps<T>) {
  return (
    <div
      className={`mmw-segmented ${className}`.trim()}
      role={asTabs ? 'tablist' : asGroup ? 'group' : 'radiogroup'}
      aria-label={label}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role={asTabs ? 'tab' : asGroup ? undefined : 'radio'}
            aria-selected={asTabs ? active : undefined}
            aria-checked={!asTabs && !asGroup ? active : undefined}
            aria-pressed={asGroup ? active : undefined}
            disabled={opt.disabled}
            className={`mmw-segmented-item ${active ? 'mmw-segmented-item--active' : ''}`}
            onClick={() => onChange(opt.value)}
          >
            <span>{opt.label}</span>
            {opt.badge !== undefined && <span className="mmw-segmented-badge">{opt.badge}</span>}
          </button>
        );
      })}
    </div>
  );
}

interface SwitchControlProps {
  id?: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  description?: string;
}

export const SwitchControl = ({
  id,
  label,
  checked,
  onChange,
  disabled = false,
  description,
}: SwitchControlProps) => (
  <label htmlFor={id} className={`mmw-switch ${disabled ? 'mmw-switch--disabled' : ''}`}>
    <span className="mmw-switch-copy">
      <span className="mmw-switch-label">{label}</span>
      {description && <span className="mmw-field-hint">{description}</span>}
    </span>
    <span className="mmw-switch-control">
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="mmw-switch-track" aria-hidden="true">
        <span className="mmw-switch-thumb" />
      </span>
    </span>
  </label>
);

interface StepperNumberProps {
  id: string;
  label: string;
  valueText: string;
  onChangeText: (next: string) => void;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  unit?: string;
}

export const StepperNumber = ({
  id,
  label,
  valueText,
  onChangeText,
  min = 20,
  max = 350,
  step = 1,
  placeholder,
  unit,
}: StepperNumberProps) => {
  const bump = (delta: number) => {
    const parsed = Number(valueText.trim());
    const current = Number.isFinite(parsed) && valueText.trim() !== '' ? parsed : 100;
    const clamped = Math.max(min, Math.min(max, Math.round(current + delta)));
    onChangeText(String(clamped));
  };

  return (
    <FormField id={id} label={label}>
      <div className="mmw-stepper">
        <button
          type="button"
          className="mmw-stepper-btn"
          onClick={() => bump(-step)}
          aria-label="Reducir valor"
          title={`Disminuir ${label}`}
        >
          −
        </button>
        <input
          id={id}
          type="number"
          min={min}
          max={max}
          className="mmw-input mmw-stepper-input num"
          value={valueText}
          onChange={(e) => onChangeText(e.target.value)}
          placeholder={placeholder}
        />
        {unit && <span className="mmw-stepper-unit">{unit}</span>}
        <button
          type="button"
          className="mmw-stepper-btn"
          onClick={() => bump(step)}
          aria-label="Aumentar valor"
          title={`Aumentar ${label}`}
        >
          +
        </button>
      </div>
    </FormField>
  );
};

interface MusicalKeyPickerProps {
  selectId: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  allowEmpty?: boolean;
  required?: boolean;
}

/**
 * Selector musical dual: ofrece banda táctil cromática rápida junto al <select> nativo
 * sincronizado para accesibilidad por teclado, lectores de pantalla y compatibilidad con tests.
 */
export const MusicalKeyPicker = ({
  selectId,
  label,
  value,
  onChange,
  allowEmpty = false,
  required = false,
}: MusicalKeyPickerProps) => (
  <div className="mmw-key-picker">
    <SelectField
      id={selectId}
      label={label}
      required={required}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {allowEmpty && <option value="">Sin especificar</option>}
      {NOTE_ROOTS.map((root) => (
        <option key={root} value={root}>
          {root}
        </option>
      ))}
    </SelectField>
    <div className="mmw-key-grid" role="group" aria-label="Selector cromático rápido">
      {allowEmpty && (
        <button
          type="button"
          className={`mmw-key-pill ${value === '' ? 'mmw-key-pill--active' : ''}`}
          aria-pressed={value === ''}
          onClick={() => onChange('')}
        >
          —
        </button>
      )}
      {NOTE_ROOTS.map((root: NoteRoot) => {
        const active = value === root;
        return (
          <button
            key={root}
            type="button"
            className={`mmw-key-pill ${active ? 'mmw-key-pill--active' : ''}`}
            aria-pressed={active}
            onClick={() => onChange(root)}
          >
            {root}
          </button>
        );
      })}
    </div>
  </div>
);

interface FormSectionProps {
  title?: string;
  description?: string;
  children: ReactNode;
}

export const FormSection = ({ title, description, children }: FormSectionProps) => (
  <section className="mmw-form-section">
    {title && <h3 className="mmw-form-legend">{title}</h3>}
    {description && <p className="mmw-field-hint">{description}</p>}
    <div className="mmw-form-section-body">{children}</div>
  </section>
);
