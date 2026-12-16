import { RefObject, useCallback, useEffect, useRef, useState } from 'react';

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: 'release', listener: () => void) => void;
  removeEventListener?: (type: 'release', listener: () => void) => void;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
}

export function useStageCapabilities(containerRef: RefObject<HTMLElement | null>) {
  const fullscreenSupported =
    typeof document !== 'undefined' &&
    typeof document.documentElement?.requestFullscreen === 'function';

  const wakeLockSupported =
    typeof navigator !== 'undefined' &&
    Boolean((navigator as NavigatorWithWakeLock).wakeLock?.request);

  const [isFullscreen, setIsFullscreen] = useState<boolean>(
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false,
  );
  const [fullscreenNote, setFullscreenNote] = useState<string | null>(null);

  const [wakeLockWanted, setWakeLockWanted] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [wakeLockNote, setWakeLockNote] = useState<string | null>(null);
  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    if (!fullscreenSupported) {
      setFullscreenNote('Pantalla completa nativa no disponible en este navegador.');
      return;
    }
    setFullscreenNote(null);
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        const target = containerRef.current ?? document.documentElement;
        await target.requestFullscreen();
      }
    } catch {
      setFullscreenNote('El navegador bloqueó o no permitió la pantalla completa nativa.');
    }
  }, [containerRef, fullscreenSupported]);

  const releaseWakeLock = useCallback(async () => {
    const sentinel = sentinelRef.current;
    sentinelRef.current = null;
    setWakeLockActive(false);
    if (sentinel && !sentinel.released) {
      try {
        await sentinel.release();
      } catch {
        // Ignora error al liberar un bloqueo ya liberado por el sistema
      }
    }
  }, []);

  const acquireWakeLock = useCallback(async () => {
    const wl = (navigator as NavigatorWithWakeLock).wakeLock;
    if (!wl?.request) {
      setWakeLockNote('Screen Wake Lock no soportado en este navegador.');
      return;
    }
    setWakeLockNote(null);
    try {
      const sentinel = await wl.request('screen');
      sentinelRef.current = sentinel;
      setWakeLockActive(true);
      sentinel.addEventListener?.('release', () => {
        if (sentinelRef.current === sentinel) {
          sentinelRef.current = null;
          setWakeLockActive(false);
        }
      });
    } catch {
      setWakeLockActive(false);
      setWakeLockNote('No se pudo activar la pantalla continua en este contexto.');
    }
  }, []);

  const toggleWakeLock = useCallback(async () => {
    if (!wakeLockSupported) {
      setWakeLockNote('Screen Wake Lock no soportado en este navegador.');
      return;
    }
    if (wakeLockWanted || wakeLockActive) {
      setWakeLockWanted(false);
      await releaseWakeLock();
    } else {
      setWakeLockWanted(true);
      await acquireWakeLock();
    }
  }, [acquireWakeLock, releaseWakeLock, wakeLockActive, wakeLockSupported, wakeLockWanted]);

  useEffect(() => {
    if (typeof document === 'undefined' || !wakeLockWanted) return;
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && wakeLockWanted && !sentinelRef.current) {
        void acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [acquireWakeLock, wakeLockWanted]);

  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        void document.exitFullscreen().catch(() => undefined);
      }
      void releaseWakeLock();
    };
  }, [releaseWakeLock]);

  return {
    fullscreenSupported,
    isFullscreen,
    fullscreenNote,
    toggleFullscreen,
    wakeLockSupported,
    wakeLockActive,
    wakeLockNote,
    toggleWakeLock,
  };
}
