import { ReactNode, useId } from 'react';
import { ServiceEventType } from '../../domain/models';
import { AppIcon } from '../design-system';

export interface EventShowcaseCardProps {
  eventType: ServiceEventType;
  canceled?: boolean;
  size?: 'hero' | 'compact';
  eyebrow?: string;
  title: string;
  headingLevel?: 'h2' | 'h3';
  subtitle?: string;
  meta?: ReactNode;
  badge?: ReactNode;
  ctaLabel?: string;
  onCtaClick?: () => void;
  secondaryCtaLabel?: string;
  onSecondaryCtaClick?: () => void;
  onCardClick?: () => void;
  children?: ReactNode;
  ariaLabel?: string;
}

const EventArt3D = ({
  eventType,
  uid,
}: {
  eventType: ServiceEventType;
  uid: string;
}) => {
  const gMain = `${uid}-main`;
  const gDark = `${uid}-dark`;
  const gGlow = `${uid}-glow`;

  if (eventType === 'ensayo') {
    // 3D-shaded studio headphones (offline SVG clay style)
    return (
      <svg
        className="jn-event-showcase-art"
        viewBox="0 0 220 200"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gMain} x1="25%" y1="10%" x2="85%" y2="92%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.98" />
            <stop offset="52%" stopColor="#dbeafe" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#94a3b8" stopOpacity="0.86" />
          </linearGradient>
          <linearGradient id={gDark} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#475569" stopOpacity="0.78" />
            <stop offset="100%" stopColor="#0f172a" stopOpacity="0.92" />
          </linearGradient>
          <radialGradient id={gGlow} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="130" cy="96" r="80" fill={`url(#${gGlow})`} />
        <g transform="translate(22 10) rotate(-14 100 95)">
          <path
            d="M44 104C44 59 73 28 112 28C151 28 180 59 180 104"
            stroke={`url(#${gMain})`}
            strokeWidth="18"
            strokeLinecap="round"
          />
          <path
            d="M52 100C52 63 77 37 112 37C147 37 172 63 172 100"
            stroke="#ffffff"
            strokeOpacity="0.45"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <rect x="26" y="92" width="32" height="58" rx="16" fill={`url(#${gMain})`} />
          <rect x="48" y="99" width="12" height="44" rx="6" fill={`url(#${gDark})`} />
          <rect x="166" y="92" width="32" height="58" rx="16" fill={`url(#${gMain})`} />
          <rect x="164" y="99" width="12" height="44" rx="6" fill={`url(#${gDark})`} />
          <circle cx="112" cy="118" r="22" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="3" />
          <circle cx="112" cy="118" r="11" fill="#ffffff" fillOpacity="0.28" />
        </g>
      </svg>
    );
  }

  if (eventType === 'evento_especial') {
    // 3D-shaded sculpted music note + luminous stage prism
    return (
      <svg
        className="jn-event-showcase-art"
        viewBox="0 0 220 200"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gMain} x1="15%" y1="8%" x2="88%" y2="95%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.98" />
            <stop offset="55%" stopColor="#d1fae5" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#64748b" stopOpacity="0.82" />
          </linearGradient>
          <linearGradient id={gDark} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#065f46" stopOpacity="0.6" />
            <stop offset="100%" stopColor="#022c22" stopOpacity="0.88" />
          </linearGradient>
          <radialGradient id={gGlow} cx="55%" cy="45%" r="52%">
            <stop offset="0%" stopColor="#a7f3d0" stopOpacity="0.36" />
            <stop offset="100%" stopColor="#a7f3d0" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="134" cy="96" r="84" fill={`url(#${gGlow})`} />
        <g transform="translate(26 4) rotate(10 105 100)">
          <rect x="84" y="22" width="84" height="24" rx="11" fill={`url(#${gMain})`} />
          <rect x="84" y="34" width="18" height="104" rx="9" fill={`url(#${gMain})`} />
          <rect x="150" y="26" width="18" height="96" rx="9" fill={`url(#${gMain})`} />
          <ellipse cx="78" cy="144" rx="28" ry="21" transform="rotate(-18 78 144)" fill={`url(#${gMain})`} />
          <ellipse cx="72" cy="138" rx="11" ry="6" transform="rotate(-18 72 138)" fill="#ffffff" fillOpacity="0.65" />
          <ellipse cx="144" cy="128" rx="28" ry="21" transform="rotate(-18 144 128)" fill={`url(#${gMain})`} />
          <ellipse cx="138" cy="122" rx="11" ry="6" transform="rotate(-18 138 122)" fill="#ffffff" fillOpacity="0.65" />
          <rect x="96" y="54" width="54" height="8" rx="4" fill={`url(#${gDark})`} />
        </g>
      </svg>
    );
  }

  // Default: 'servicio' — Sculpted 3D stage microphone + luminous worship rings
  return (
    <svg
      className="jn-event-showcase-art"
      viewBox="0 0 220 200"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gMain} x1="18%" y1="6%" x2="88%" y2="95%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.98" />
          <stop offset="52%" stopColor="#cbd5e1" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#64748b" stopOpacity="0.86" />
        </linearGradient>
        <linearGradient id={gDark} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#334155" stopOpacity="0.72" />
          <stop offset="100%" stopColor="#0f172a" stopOpacity="0.92" />
        </linearGradient>
        <radialGradient id={gGlow} cx="55%" cy="42%" r="52%">
          <stop offset="0%" stopColor="#7dd3fc" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#7dd3fc" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="132" cy="90" r="82" fill={`url(#${gGlow})`} />
      <g transform="translate(26 4) rotate(18 110 100)">
        <circle cx="110" cy="64" r="36" fill={`url(#${gMain})`} />
        <ellipse cx="99" cy="52" rx="13" ry="9" transform="rotate(-24 99 52)" fill="#ffffff" fillOpacity="0.62" />
        <rect x="75" y="61" width="70" height="7" rx="3.5" fill={`url(#${gDark})`} />
        <path
          d="M92 94L100 174C100.8 181 119.2 181 120 174L128 94H92Z"
          fill={`url(#${gMain})`}
        />
        <rect x="94" y="106" width="32" height="6" rx="3" fill={`url(#${gDark})`} />
        <circle cx="110" cy="64" r="52" stroke="#ffffff" strokeOpacity="0.22" strokeWidth="2.5" />
        <circle cx="110" cy="64" r="68" stroke="#ffffff" strokeOpacity="0.12" strokeWidth="2" />
      </g>
    </svg>
  );
};

export const EventShowcaseCard = ({
  eventType,
  canceled = false,
  size = 'compact',
  eyebrow,
  title,
  headingLevel = 'h3',
  subtitle,
  meta,
  badge,
  ctaLabel,
  onCtaClick,
  secondaryCtaLabel,
  onSecondaryCtaClick,
  onCardClick,
  children,
  ariaLabel,
}: EventShowcaseCardProps) => {
  const uid = useId().replace(/:/g, '');
  const toneClass = canceled
    ? 'jn-event-showcase--cancelado'
    : `jn-event-showcase--${eventType}`;
  const HeadingTag = headingLevel;

  return (
    <article
      className={`jn-event-showcase ${toneClass} jn-event-showcase--${size}${
        onCardClick ? ' jn-event-showcase--interactive' : ''
      }`}
      aria-label={ariaLabel}
      onClick={onCardClick}
      onKeyDown={
        onCardClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onCardClick();
              }
            }
          : undefined
      }
      tabIndex={onCardClick ? 0 : undefined}
      role={onCardClick ? 'button' : undefined}
    >
      <EventArt3D eventType={eventType} uid={uid} />
      <div className="jn-event-showcase-content">
        {(eyebrow || badge) && (
          <div className="jn-event-showcase-top">
            {eyebrow && <span className="jn-event-showcase-eyebrow">{eyebrow}</span>}
            {badge && <div className="jn-event-showcase-badge">{badge}</div>}
          </div>
        )}

        <HeadingTag className="jn-event-showcase-title">{title}</HeadingTag>

        {subtitle && <p className="jn-event-showcase-sub">{subtitle}</p>}
        {meta && <div className="jn-event-showcase-meta">{meta}</div>}

        {children && <div className="jn-event-showcase-body">{children}</div>}

        {(ctaLabel || secondaryCtaLabel) && (
          <div className="jn-event-showcase-actions">
            {ctaLabel && onCtaClick && (
              onCardClick ? (
                <span className="jn-event-showcase-link" aria-hidden="true">
                  <AppIcon name="arrow_outward" size={15} />
                  <span>{ctaLabel}</span>
                </span>
              ) : (
                <button
                  type="button"
                  className="jn-event-showcase-link"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCtaClick();
                  }}
                >
                  <AppIcon name="arrow_outward" size={15} />
                  <span>{ctaLabel}</span>
                </button>
              )
            )}
            {secondaryCtaLabel && onSecondaryCtaClick && (
              <button
                type="button"
                className="jn-event-showcase-link jn-event-showcase-link--secondary"
                onClick={(e) => {
                  e.stopPropagation();
                  onSecondaryCtaClick();
                }}
              >
                <AppIcon name="arrow_outward" size={15} />
                <span>{secondaryCtaLabel}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
};
