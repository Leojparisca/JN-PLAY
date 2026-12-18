import { ReactNode } from 'react';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}

export const PageHeader = ({ title, subtitle, action }: PageHeaderProps) => (
  <header className="page-header">
    <div className="mmw-page-header-copy">
      <h1>{title}</h1>
      {subtitle && <p className="page-subtitle">{subtitle}</p>}
    </div>
    {action && <div className="mmw-page-header-action">{action}</div>}
  </header>
);

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  level?: 'h2' | 'h3';
}

export const SectionHeader = ({
  title,
  subtitle,
  action,
  level = 'h2',
}: SectionHeaderProps) => {
  const Heading = level;
  return (
    <div className="panel-header">
      <div>
        <Heading>{title}</Heading>
        {subtitle && <p className="mmw-section-sub">{subtitle}</p>}
      </div>
      {action && <div className="detail-actions">{action}</div>}
    </div>
  );
};

export type SurfaceVariant = 'elevated' | 'subtle' | 'spotlight' | 'flat';

interface SurfaceProps {
  variant?: SurfaceVariant;
  className?: string;
  children: ReactNode;
}

export const Surface = ({
  variant = 'elevated',
  className = '',
  children,
}: SurfaceProps) => (
  <section className={`mmw-surface mmw-surface--${variant} ${className}`.trim()}>
    {children}
  </section>
);

export type ChipTone = 'neutral' | 'accent' | 'danger' | 'success' | 'warning';

interface ChipProps {
  tone?: ChipTone;
  children: ReactNode;
  className?: string;
}

export const Chip = ({ tone = 'neutral', children, className = '' }: ChipProps) => (
  <span className={`mmw-chip mmw-chip--${tone} ${className}`.trim()}>{children}</span>
);

export interface UnderlineTabItem<T extends string> {
  id: T;
  label: string;
  count?: number;
}

interface UnderlineTabsProps<T extends string> {
  label: string;
  value: T;
  onChange: (value: T) => void;
  items: readonly UnderlineTabItem<T>[];
  className?: string;
}

export function UnderlineTabs<T extends string>({
  label,
  value,
  onChange,
  items,
  className = '',
}: UnderlineTabsProps<T>) {
  return (
    <div role="tablist" aria-label={label} className={`st-tabs ${className}`.trim()}>
      {items.map((item) => {
        const selected = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={selected}
            className={`st-tab ${selected ? 'st-tab--active' : ''}`}
            onClick={() => onChange(item.id)}
          >
            <span>{item.label}</span>
            {typeof item.count === 'number' && (
              <span className="st-mono" style={{ fontSize: 'var(--text-xs)', opacity: 0.8 }}>
                ({item.count})
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

interface StatusIndicatorProps {
  tone?: ChipTone;
  label: string;
  pulse?: boolean;
}

export const StatusIndicator = ({
  tone = 'neutral',
  label,
  pulse = false,
}: StatusIndicatorProps) => (
  <span className={`mmw-status mmw-status--${tone}`}>
    <span
      className={`mmw-status-dot ${pulse ? 'mmw-status-dot--pulse' : ''}`}
      aria-hidden="true"
    />
    <span>{label}</span>
  </span>
);

interface ListRowProps {
  title: ReactNode;
  subtitle?: ReactNode;
  meta?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
  selected?: boolean;
  className?: string;
}

export const ListRow = ({
  title,
  subtitle,
  meta,
  trailing,
  onClick,
  selected = false,
  className = '',
}: ListRowProps) => {
  const classes = [
    'mmw-list-row',
    onClick ? 'mmw-list-row--interactive' : '',
    selected ? 'mmw-list-row--selected' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  if (onClick) {
    return (
      <li className={classes}>
        <button type="button" className="mmw-list-row-trigger" onClick={onClick}>
          <div className="mmw-list-row-main">
            <div className="mmw-list-row-title">{title}</div>
            {subtitle && <div className="mmw-list-row-sub">{subtitle}</div>}
            {meta && <div className="mmw-list-row-meta">{meta}</div>}
          </div>
          {trailing && <div className="mmw-list-row-trailing">{trailing}</div>}
        </button>
      </li>
    );
  }

  return (
    <li className={classes}>
      <div className="mmw-list-row-static">
        <div className="mmw-list-row-main">
          <div className="mmw-list-row-title">{title}</div>
          {subtitle && <div className="mmw-list-row-sub">{subtitle}</div>}
          {meta && <div className="mmw-list-row-meta">{meta}</div>}
        </div>
        {trailing && <div className="mmw-list-row-trailing">{trailing}</div>}
      </div>
    </li>
  );
};

interface EmptyStateProps {
  title: string;
  description: string;
  action?: ReactNode;
}

export const EmptyState = ({ title, description, action }: EmptyStateProps) => (
  <div className="mmw-empty-state">
    <h2>{title}</h2>
    <p className="mmw-empty-desc">{description}</p>
    {action && <div className="mmw-empty-action">{action}</div>}
  </div>
);

interface InlineNoticeProps {
  tone?: 'info' | 'warning' | 'danger' | 'success';
  title?: string;
  role?: 'alert' | 'status';
  children: ReactNode;
}

export const InlineNotice = ({
  tone = 'info',
  title,
  role = tone === 'danger' ? 'alert' : 'status',
  children,
}: InlineNoticeProps) => (
  <div className={`mmw-notice mmw-notice--${tone}`} role={role}>
    {title && <strong className="mmw-notice-title">{title}</strong>}
    <div>{children}</div>
  </div>
);

export const LoadingState = ({ label }: { label: string }) => (
  <div className="mmw-loading" role="status">
    <div className="mmw-skeleton-line mmw-skeleton-line--lg" aria-hidden="true" />
    <div className="mmw-skeleton-line mmw-skeleton-line--md" aria-hidden="true" />
    <span className="mmw-field-hint">{label}</span>
  </div>
);
