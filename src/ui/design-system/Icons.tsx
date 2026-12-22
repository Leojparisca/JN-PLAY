import { SVGProps } from 'react';

export type IconName =
  | 'home'
  | 'library_music'
  | 'queue_music'
  | 'calendar_month'
  | 'group'
  | 'search'
  | 'add'
  | 'chevron_right'
  | 'chevron_left'
  | 'arrow_back'
  | 'arrow_upward'
  | 'arrow_downward'
  | 'close'
  | 'play_arrow'
  | 'pause'
  | 'fullscreen'
  | 'drag_indicator'
  | 'more_vert'
  | 'visibility'
  | 'visibility_off'
  | 'key'
  | 'music_note'
  | 'sync'
  | 'settings'
  | 'check'
  | 'edit'
  | 'person'
  | 'bell'
  | 'link'
  | 'content_copy'
  | 'share'
  | 'headphones'
  | 'mic'
  | 'flame'
  | 'piano'
  | 'guitar'
  | 'drum'
  | 'shirt'
  | 'download'
  | 'more_horiz'
  | 'sun'
  | 'moon'
  | 'monitor'
  | 'chevron_down'
  | 'heart'
  | 'archive'
  | 'unarchive'
  | 'trash'
  | 'history'
  | 'arrow_outward';

interface IconProps extends SVGProps<SVGSVGElement> {
  name: IconName;
  size?: number;
  filled?: boolean;
}

/**
 * Iconografía vectorial inline offline-first alineada con los glifos de Stitch.
 * No depende de red para mostrarse en PWA sin conexión.
 */
export const AppIcon = ({
  name,
  size = 20,
  filled = false,
  className = '',
  ...rest
}: IconProps) => {
  const stroke = filled && (name === 'home' || name === 'play_arrow') ? 'none' : 'currentColor';
  const fill = filled && (name === 'home' || name === 'play_arrow') ? 'currentColor' : 'none';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill}
      stroke={stroke}
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`st-icon ${className}`.trim()}
      {...rest}
    >
      {renderPaths(name, filled)}
    </svg>
  );
};

function renderPaths(name: IconName, filled: boolean) {
  switch (name) {
    case 'bell':
      return <><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>;
    case 'home':
      return filled ? (
        <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-5.5h-5V21H5a1 1 0 0 1-1-1v-9.5Z" />
      ) : (
        <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-5.5h-5V21H5a1 1 0 0 1-1-1v-9.5Z" />
      );
    case 'library_music':
      return (
        <>
          <rect x="7" y="4" width="13" height="13" rx="2" />
          <path d="M4 8v10a2 2 0 0 0 2 2h10" />
          <path d="M12 13V8.5l4-1V12" />
          <circle cx="11" cy="13.5" r="1.3" fill="currentColor" stroke="none" />
          <circle cx="15" cy="12.5" r="1.3" fill="currentColor" stroke="none" />
        </>
      );
    case 'queue_music':
      return (
        <>
          <path d="M4 7h10" />
          <path d="M4 11h10" />
          <path d="M4 15h6" />
          <path d="M16 17V7l4-1v4" />
          <circle cx="14.5" cy="17.5" r="2" />
        </>
      );
    case 'calendar_month':
      return (
        <>
          <rect x="4" y="5" width="16" height="15" rx="2" />
          <path d="M8 3v4M16 3v4M4 10h16" />
          <path d="M8 14h2M12 14h2M16 14h0M8 17h2M12 17h2" />
        </>
      );
    case 'group':
      return (
        <>
          <circle cx="9" cy="8.5" r="3" />
          <path d="M3.5 19a5.5 5.5 0 0 1 11 0" />
          <circle cx="16.5" cy="9.5" r="2.2" />
          <path d="M16 14a4.5 4.5 0 0 1 4.5 4.5" />
        </>
      );
    case 'search':
      return (
        <>
          <circle cx="11" cy="11" r="6.5" />
          <path d="m20 20-4-4" />
        </>
      );
    case 'add':
      return <path d="M12 5v14M5 12h14" />;
    case 'chevron_right':
      return <path d="m9 6 6 6-6 6" />;
    case 'chevron_left':
      return <path d="m15 6-6 6 6 6" />;
    case 'arrow_back':
      return <path d="M19 12H5m6-6-6 6 6 6" />;
    case 'arrow_upward':
      return <path d="M12 19V5m-6 6 6-6 6 6" />;
    case 'arrow_downward':
      return <path d="M12 5v14m-6-6 6 6 6-6" />;
    case 'close':
      return <path d="M6 6l12 12M18 6 6 18" />;
    case 'play_arrow':
      return <path d="M7 5.5v13l11-6.5-11-6.5Z" fill="currentColor" stroke="none" />;
    case 'pause':
      return (
        <>
          <rect x="6.5" y="5" width="3.5" height="14" rx="1" fill="currentColor" stroke="none" />
          <rect x="14" y="5" width="3.5" height="14" rx="1" fill="currentColor" stroke="none" />
        </>
      );
    case 'fullscreen':
      return <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />;
    case 'drag_indicator':
      return (
        <>
          <circle cx="9" cy="6" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="15" cy="6" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="9" cy="12" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="15" cy="12" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="9" cy="18" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="15" cy="18" r="1.2" fill="currentColor" stroke="none" />
        </>
      );
    case 'more_vert':
      return (
        <>
          <circle cx="12" cy="5.5" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="12" cy="18.5" r="1.4" fill="currentColor" stroke="none" />
        </>
      );
    case 'visibility':
      return (
        <>
          <path d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" />
          <circle cx="12" cy="12" r="2.5" />
        </>
      );
    case 'visibility_off':
      return (
        <>
          <path d="M3 3l18 18" />
          <path d="M10.6 10.6A2.5 2.5 0 0 0 13.4 13.4" />
          <path d="M9.9 6.2A9.8 9.8 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-3.2 4.1M6.6 8.1A15.8 15.8 0 0 0 2.5 12S6 18 12 18c1.5 0 2.9-.3 4.1-.8" />
        </>
      );
    case 'key':
      return (
        <>
          <circle cx="8" cy="14.5" r="3.5" />
          <path d="m10.8 12 7.7-7.7M16 7l2.5 2.5M18.5 4.5 21 7" />
        </>
      );
    case 'music_note':
      return (
        <>
          <path d="M11 17V5l7-1.5v3.5l-7 1.5" />
          <circle cx="8.5" cy="17.5" r="2.5" />
        </>
      );
    case 'sync':
      return (
        <>
          <path d="M20 11a8 8 0 0 0-14.5-4.5L4 8" />
          <path d="M4 4v4h4" />
          <path d="M4 13a8 8 0 0 0 14.5 4.5L20 16" />
          <path d="M20 20v-4h-4" />
        </>
      );
    case 'settings':
      return (
        <>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.65 1.65 0 0 0-1.8-.3 1.65 1.65 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.65 1.65 0 0 0-1-1.5 1.65 1.65 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.65 1.65 0 0 0 .3-1.8 1.65 1.65 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.65 1.65 0 0 0 1.5-1 1.65 1.65 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.65 1.65 0 0 0 1.8.3H9a1.65 1.65 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.65 1.65 0 0 0 1 1.5 1.65 1.65 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.65 1.65 0 0 0-.3 1.8V9a1.65 1.65 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.65 1.65 0 0 0-1.5 1Z" />
        </>
      );
    case 'check':
      return <path d="m5 12.5 4.5 4.5L19 7" />;
    case 'edit':
      return (
        <>
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </>
      );
    case 'person':
      return (
        <>
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5 19.5c.8-3 3.5-4.5 7-4.5s6.2 1.5 7 4.5" />
        </>
      );
    case 'link':
      return (
        <>
          <path d="M10 13a5 5 0 0 0 7.5.5l2.5-2.5a5 5 0 0 0-7.1-7.1L11.5 5.3" />
          <path d="M14 11a5 5 0 0 0-7.5-.5L4 13a5 5 0 0 0 7.1 7.1l1.4-1.4" />
        </>
      );
    case 'content_copy':
      return (
        <>
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </>
      );
    case 'share':
      return (
        <>
          <circle cx="18" cy="5" r="2.5" />
          <circle cx="6" cy="12" r="2.5" />
          <circle cx="18" cy="19" r="2.5" />
          <path d="m8.2 10.9 7.6-4.4M8.2 13.1l7.6 4.4" />
        </>
      );
    case 'headphones':
      return (
        <>
          <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
          <rect x="3" y="13" width="4" height="6" rx="1.5" />
          <rect x="17" y="13" width="4" height="6" rx="1.5" />
        </>
      );
    case 'mic':
      return (
        <>
          <rect x="9" y="3" width="6" height="10" rx="3" />
          <path d="M6 10v1a6 6 0 0 0 12 0v-1M12 17v4M9 21h6" />
        </>
      );
    case 'flame':
      return (
        <path d="M12 2.5c2 3.2 6 5.8 6 10.5a6 6 0 1 1-12 0c0-2.5 1.2-4.6 2.5-6.2.4 1.6 1.5 2.4 2.5 2.4-1-2.2-.2-4.7 1-6.7Z" />
      );
    case 'piano':
      return (
        <>
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="M7.5 5v8M12 5v8M16.5 5v8M7.5 13v6M12 13v6M16.5 13v6" />
        </>
      );
    case 'guitar':
      return (
        <>
          <circle cx="9" cy="15" r="4.5" />
          <path d="m12.2 11.8 6.8-6.8M17.5 3.5l3 3M8 16l2-2" />
        </>
      );
    case 'drum':
      return (
        <>
          <ellipse cx="12" cy="9" rx="7.5" ry="3.2" />
          <path d="M4.5 9v7c0 1.8 3.4 3.2 7.5 3.2s7.5-1.4 7.5-3.2V9M8 12v6.2M16 12v6.2M6 4l4 3.5M18 4l-4 3.5" />
        </>
      );
    case 'shirt':
      return (
        <path d="m8 4 2 2h4l2-2 4 3-2 4-2-1v9H8v-9l-2 1-2-4 4-3Z" />
      );
    case 'download':
      return (
        <>
          <path d="M12 4v11m0 0-4-4m4 4 4-4M4 19h16" />
        </>
      );
    case 'more_horiz':
      return (
        <>
          <circle cx="6" cy="12" r="1.5" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
          <circle cx="18" cy="12" r="1.5" fill="currentColor" stroke="none" />
        </>
      );
    case 'sun':
      return (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2.5v2M12 19.5v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2.5 12h2M19.5 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
        </>
      );
    case 'moon':
      return (
        <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
      );
    case 'monitor':
      return (
        <>
          <rect x="3" y="4" width="18" height="12" rx="2" />
          <path d="M8 20h8M12 16v4" />
        </>
      );
    case 'chevron_down':
      return <path d="m6 9 6 6 6-6" />;
    case 'heart':
      return (
        <path d="M12 20.5 4.9 13.4a5 5 0 0 1 7.1-7.1 5 5 0 0 1 7.1 7.1L12 20.5Z" />
      );
    case 'archive':
      return (
        <>
          <rect x="3" y="4" width="18" height="4" rx="1" />
          <path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8" />
          <path d="M10 12h4" />
        </>
      );
    case 'unarchive':
      return (
        <>
          <rect x="3" y="4" width="18" height="4" rx="1" />
          <path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8" />
          <path d="M12 16v-5M9.5 13.5 12 11l2.5 2.5" />
        </>
      );
    case 'trash':
      return (
        <>
          <path d="M3 6h18" />
          <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
          <path d="M19 6v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
          <path d="M10 11v6M14 11v6" />
        </>
      );
    case 'history':
      return (
        <>
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
          <path d="M3 3v5h5" />
          <path d="M12 7v5l3 2" />
        </>
      );
    case 'arrow_outward':
      return (
        <>
          <path d="M7 17 17 7" />
          <path d="M8 7h9v9" />
        </>
      );
  }
}
