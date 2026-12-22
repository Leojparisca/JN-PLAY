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
  const gBody = `${uid}-body`;
  const gRim = `${uid}-rim`;
  const gShadow = `${uid}-shadow`;
  const gGlow = `${uid}-glow`;

  if (eventType === 'ensayo') {
    // 3D clay-style studio headphones with soft rim light
    return (
      <svg className="jn-event-showcase-art" viewBox="0 0 220 200" fill="none" aria-hidden="true">
        <defs>
          <radialGradient id={gGlow} cx="58%" cy="46%" r="54%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={gBody} x1="18%" y1="10%" x2="88%" y2="92%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.98" />
            <stop offset="48%" stopColor="#e2e8f0" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#94a3b8" stopOpacity="0.88" />
          </linearGradient>
          <linearGradient id={gShadow} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#475569" stopOpacity="0.82" />
            <stop offset="100%" stopColor="#0f172a" stopOpacity="0.94" />
          </linearGradient>
          <linearGradient id={gRim} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.08" />
          </linearGradient>
        </defs>
        <circle cx="130" cy="100" r="82" fill={`url(#${gGlow})`} />
        <g transform="translate(26 14) rotate(-14 100 95)">
          <path
            d="M44 104C44 58 74 26 112 26C150 26 180 58 180 104"
            stroke={`url(#${gBody})`}
            strokeWidth="17"
            strokeLinecap="round"
          />
          <path
            d="M50 100C50 61 76 34 112 34C148 34 174 61 174 100"
            stroke={`url(#${gRim})`}
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <rect x="26" y="92" width="32" height="58" rx="16" fill={`url(#${gBody})`} />
          <rect x="49" y="100" width="11" height="42" rx="5.5" fill={`url(#${gShadow})`} />
          <rect x="166" y="92" width="32" height="58" rx="16" fill={`url(#${gBody})`} />
          <rect x="164" y="100" width="11" height="42" rx="5.5" fill={`url(#${gShadow})`} />
        </g>
      </svg>
    );
  }

  if (eventType === 'evento_especial') {
    // 3D clay-style glossy double eighth-note
    return (
      <svg className="jn-event-showcase-art" viewBox="0 0 220 200" fill="none" aria-hidden="true">
        <defs>
          <radialGradient id={gGlow} cx="58%" cy="46%" r="54%">
            <stop offset="0%" stopColor="#a7f3d0" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#a7f3d0" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={gBody} x1="16%" y1="6%" x2="88%" y2="95%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.98" />
            <stop offset="52%" stopColor="#dcfce7" stopOpacity="0.94" />
            <stop offset="100%" stopColor="#64748b" stopOpacity="0.84" />
          </linearGradient>
          <linearGradient id={gShadow} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#065f46" stopOpacity="0.58" />
            <stop offset="100%" stopColor="#022c22" stopOpacity="0.86" />
          </linearGradient>
          <linearGradient id={gRim} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.82" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.1" />
          </linearGradient>
        </defs>
        <circle cx="136" cy="96" r="84" fill={`url(#${gGlow})`} />
        <g transform="translate(26 8) rotate(10 105 100)">
          <rect x="84" y="24" width="84" height="24" rx="12" fill={`url(#${gBody})`} />
          <rect x="84" y="34" width="18" height="104" rx="9" fill={`url(#${gBody})`} />
          <rect x="150" y="28" width="18" height="94" rx="9" fill={`url(#${gBody})`} />
          <ellipse cx="78" cy="144" rx="28" ry="20" transform="rotate(-18 78 144)" fill={`url(#${gBody})`} />
          <ellipse cx="71" cy="137" rx="10" ry="5.5" transform="rotate(-18 71 137)" fill={`url(#${gRim})`} />
          <ellipse cx="144" cy="128" rx="28" ry="20" transform="rotate(-18 144 128)" fill={`url(#${gBody})`} />
          <ellipse cx="137" cy="121" rx="10" ry="5.5" transform="rotate(-18 137 121)" fill={`url(#${gRim})`} />
          <rect x="96" y="54" width="54" height="7" rx="3.5" fill={`url(#${gShadow})`} />
        </g>
      </svg>
    );
  }

  // 'servicio': 3D clay-style stage microphone with smooth matte highlights
  return (
    <svg className="jn-event-showcase-art" viewBox="0 0 220 200" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={gGlow} cx="58%" cy="42%" r="54%">
          <stop offset="0%" stopColor="#7dd3fc" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#7dd3fc" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={gBody} cx="32%" cy="24%" r="74%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.99" />
          <stop offset="52%" stopColor="#dbe4f0" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#7c8ea6" stopOpacity="0.9" />
        </radialGradient>
        <linearGradient id={gShadow} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#334155" stopOpacity="0.78" />
          <stop offset="100%" stopColor="#0f172a" stopOpacity="0.94" />
        </linearGradient>
        <linearGradient id={gRim} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="55%" stopColor="#cbd5e1" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#64748b" stopOpacity="0.86" />
        </linearGradient>
      </defs>
      <circle cx="136" cy="92" r="82" fill={`url(#${gGlow})`} />
      <g transform="translate(30 8) rotate(20 110 100)">
        <circle cx="110" cy="64" r="35" fill={`url(#${gBody})`} />
        <ellipse cx="97" cy="50" rx="12" ry="7.5" transform="rotate(-26 97 50)" fill="#ffffff" fillOpacity="0.7" />
        <rect x="76" y="61" width="68" height="6.5" rx="3.25" fill={`url(#${gShadow})`} />
        <path
          d="M93 93L100.5 174C101.2 181 118.8 181 119.5 174L127 93H93Z"
          fill={`url(#${gRim})`}
        />
        <rect x="96" y="106" width="28" height="5.5" rx="2.75" fill={`url(#${gShadow})`} />
        <circle cx="110" cy="64" r="50" stroke="#ffffff" strokeOpacity="0.18" strokeWidth="2" />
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
                  <AppIcon name="arrow_outward" size={14} />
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
                  <AppIcon name="arrow_outward" size={14} />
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
                <AppIcon name="arrow_outward" size={14} />
                <span>{secondaryCtaLabel}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
};
