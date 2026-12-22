export interface SkeletonListProps {
  rows?: number;
  label?: string;
}

export const SkeletonList = ({ rows = 6, label = 'Cargando…' }: SkeletonListProps) => (
  <div className="onstage-skeleton-list" role="status" aria-label={label}>
    {Array.from({ length: rows }).map((_, idx) => (
      <div key={idx} className="onstage-skeleton-row" aria-hidden="true">
        <div className="onstage-skeleton-main">
          <span className="onstage-skeleton-line onstage-skeleton-line--title" />
          <span className="onstage-skeleton-line onstage-skeleton-line--sub" />
        </div>
        <span className="onstage-skeleton-circle" />
      </div>
    ))}
  </div>
);
