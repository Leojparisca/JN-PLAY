import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createSetlistService } from '../../application/setlistService';
import { calculateSemitones } from '../../domain/chords';
import { getDefaultShowChordsForRole } from '../../domain/labels';
import {
  AccidentalPreference,
  NOTE_ROOTS,
  NoteRoot,
  SetlistVersionWithItems,
  TeamRole,
} from '../../domain/models';
import { validateSetlistSnapshotIntegrity } from '../../domain/setlistValidation';
import { AppIcon } from '../design-system';
import {
  ScrollSpeedLevel,
  StagePreferences,
  clampStageFontSize,
  loadStagePreferences,
  saveStagePreferences,
} from '../../infrastructure/preferences/stagePreferences';
import { SongSheet } from '../components/ChordTextView';
import { useStageCapabilities } from '../hooks/useStageCapabilities';

type SetlistService = ReturnType<typeof createSetlistService>;
type AutoscrollState = 'stopped' | 'playing' | 'paused';

interface StageModeViewProps {
  versionId: string;
  teamId: string;
  setlistService: SetlistService;
  isOnline: boolean;
  userRole?: TeamRole | null;
  onExit: () => void;
}

const SPEED_PIXELS_PER_SEC: Record<ScrollSpeedLevel, number> = {
  1: 12,
  2: 24,
  3: 40,
  4: 60,
  5: 85,
};

export const StageModeView = ({
  versionId,
  teamId,
  setlistService,
  isOnline,
  userRole,
  onExit,
}: StageModeViewProps) => {
  const stageRootRef = useRef<HTMLDivElement | null>(null);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const scrollRemainderRef = useRef<number>(0);

  const [snapshot, setSnapshot] = useState<SetlistVersionWithItems | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const [showSongDrawer, setShowSongDrawer] = useState(false);
  const [settingsMounted, setSettingsMounted] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [sheetDragY, setSheetDragY] = useState(0);
  const [isDraggingSheet, setIsDraggingSheet] = useState(false);
  const settingsSheetRef = useRef<HTMLElement | null>(null);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartTimeRef = useRef<number>(0);
  const settingsCloseTimerRef = useRef<number | null>(null);
  const settingsRaf1Ref = useRef<number | null>(null);
  const settingsRaf2Ref = useRef<number | null>(null);
  const [stageTheme, setStageTheme] = useState<'dark' | 'light'>(() => loadStagePreferences().theme ?? 'dark');
  const [keyOverrides, setKeyOverrides] = useState<Record<string, NoteRoot>>({});
  const [prefs, setPrefs] = useState<StagePreferences>(() => loadStagePreferences());
  const effectiveShowChords =
    prefs.showChords !== undefined ? prefs.showChords : getDefaultShowChordsForRole(userRole);
  const [scrollState, setScrollState] = useState<AutoscrollState>('stopped');

  const prefersReducedMotion = useMemo(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const clearSettingsTimers = useCallback(() => {
    if (settingsCloseTimerRef.current !== null) {
      window.clearTimeout(settingsCloseTimerRef.current);
      settingsCloseTimerRef.current = null;
    }
    if (settingsRaf1Ref.current !== null) {
      window.cancelAnimationFrame(settingsRaf1Ref.current);
      settingsRaf1Ref.current = null;
    }
    if (settingsRaf2Ref.current !== null) {
      window.cancelAnimationFrame(settingsRaf2Ref.current);
      settingsRaf2Ref.current = null;
    }
  }, []);

  useEffect(() => () => clearSettingsTimers(), [clearSettingsTimers]);

  const openSettings = useCallback(() => {
    clearSettingsTimers();
    dragStartYRef.current = null;
    setIsDraggingSheet(false);
    setSheetDragY(0);
    setSettingsMounted(true);
    if (prefersReducedMotion || import.meta.env.MODE === 'test') {
      setSettingsVisible(true);
      return;
    }
    setSettingsVisible(false);
    settingsRaf1Ref.current = window.requestAnimationFrame(() => {
      settingsRaf1Ref.current = null;
      void settingsSheetRef.current?.offsetHeight;
      settingsRaf2Ref.current = window.requestAnimationFrame(() => {
        settingsRaf2Ref.current = null;
        setSettingsVisible(true);
      });
    });
  }, [clearSettingsTimers, prefersReducedMotion]);

  const closeSettings = useCallback(() => {
    clearSettingsTimers();
    dragStartYRef.current = null;
    setIsDraggingSheet(false);
    setSheetDragY(0);
    setSettingsVisible(false);
    if (prefersReducedMotion || import.meta.env.MODE === 'test') {
      setSettingsMounted(false);
      return;
    }
    settingsCloseTimerRef.current = window.setTimeout(() => {
      settingsCloseTimerRef.current = null;
      setSettingsMounted(false);
    }, 240);
  }, [clearSettingsTimers, prefersReducedMotion]);

  const handleSheetTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement | null)?.closest('button')) return;
    const touch = e.touches[0];
    if (!touch) return;
    dragStartYRef.current = touch.clientY;
    dragStartTimeRef.current = Date.now();
    setIsDraggingSheet(true);
    setSheetDragY(0);
  }, []);

  const handleSheetTouchMove = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const touch = e.touches[0];
    if (!touch) return;
    const delta = touch.clientY - dragStartYRef.current;
    setSheetDragY(delta > 0 ? delta : 0);
  }, []);

  const handleSheetTouchEnd = useCallback(() => {
    if (dragStartYRef.current === null) return;
    const elapsed = Date.now() - dragStartTimeRef.current;
    const shouldDismiss = sheetDragY > 80 || (sheetDragY > 24 && elapsed < 260);
    dragStartYRef.current = null;
    setIsDraggingSheet(false);
    if (shouldDismiss) {
      closeSettings();
    } else {
      setSheetDragY(0);
    }
  }, [closeSettings, sheetDragY]);

  const capabilities = useStageCapabilities(stageRootRef);

  const updatePrefs = useCallback((patch: Partial<StagePreferences>) => {
    setPrefs((prev) => {
      const next: StagePreferences = {
        ...prev,
        ...patch,
        fontSizePx:
          patch.fontSizePx !== undefined ? clampStageFontSize(patch.fontSizePx) : prev.fontSizePx,
      };
      saveStagePreferences(next);
      return next;
    });
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        setLoading(true);
        setLoadError(null);
        const data = await (setlistService.getStageVersionDetails
          ? setlistService.getStageVersionDetails(versionId, teamId)
          : setlistService.getVersionDetails(versionId, teamId));
        const check = validateSetlistSnapshotIntegrity(data);
        if (!check.valid || !data) {
          if (active) {
            setSnapshot(null);
            setLoadError(check.errors[0] ?? 'La instantánea no se pudo cargar.');
          }
          return;
        }
        if (active) {
          setSnapshot(data);
          setCurrentIndex(0);
          setKeyOverrides({});
          setScrollState('stopped');
        }
      } catch (err) {
        if (active) {
          setSnapshot(null);
          setLoadError(
            err instanceof Error ? err.message : 'Error al leer la instantánea en IndexedDB.',
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [setlistService, teamId, versionId]);

  const items = snapshot?.items ?? [];
  const currentItem = items[currentIndex];
  const [songNavDir, setSongNavDir] = useState<'next' | 'prev' | null>(null);
  const [fontDir, setFontDir] = useState<'up' | 'down'>('up');
  const [transposeDir, setTransposeDir] = useState<'up' | 'down'>('up');
  const [transposeTick, setTransposeTick] = useState(0);
  const [chordsFlash, setChordsFlash] = useState(false);

  const haptic = useCallback(() => {
    try {
      navigator.vibrate?.(8);
    } catch {
      // noop
    }
  }, []);

  useEffect(() => {
    if (!chordsFlash) return;
    const t = window.setTimeout(() => setChordsFlash(false), 180);
    return () => window.clearTimeout(t);
  }, [chordsFlash]);

  const selectSongAt = useCallback(
    (nextIndex: number) => {
      if (nextIndex < 0 || nextIndex >= items.length) return;
      setScrollState('stopped');
      scrollRemainderRef.current = 0;
      setSongNavDir(nextIndex > currentIndex ? 'next' : nextIndex < currentIndex ? 'prev' : null);
      setCurrentIndex(nextIndex);
      setShowSongDrawer(false);
      if (scrollAreaRef.current) {
        scrollAreaRef.current.scrollTop = 0;
      }
    },
    [currentIndex, items.length],
  );

  // Autodesplazamiento sobre el área musical únicamente
  useEffect(() => {
    if (scrollState !== 'playing') {
      return;
    }

    const tickMs = prefersReducedMotion ? 300 : 50;
    const pxPerSecond = SPEED_PIXELS_PER_SEC[prefs.scrollSpeed];
    const pxPerTick = (pxPerSecond * tickMs) / 1000;

    const timerId = window.setInterval(() => {
      const el = scrollAreaRef.current;
      if (!el) return;
      scrollRemainderRef.current += pxPerTick;
      const wholePx = Math.floor(scrollRemainderRef.current);
      if (wholePx >= 1) {
        el.scrollTop += wholePx;
        scrollRemainderRef.current -= wholePx;
      }
    }, tickMs);

    return () => {
      window.clearInterval(timerId);
    };
  }, [prefs.scrollSpeed, prefersReducedMotion, scrollState]);

  const togglePlayPauseScroll = useCallback(() => {
    setScrollState((prev) => (prev === 'playing' ? 'paused' : 'playing'));
  }, []);

  const stopScroll = useCallback(() => {
    setScrollState('stopped');
    scrollRemainderRef.current = 0;
    if (scrollAreaRef.current) {
      scrollAreaRef.current.scrollTop = 0;
    }
  }, []);

  const pauseOnManualInteraction = useCallback(() => {
    setScrollState((prev) => (prev === 'playing' ? 'paused' : prev));
  }, []);

  // Atajos de teclado cuando el foco no está en un control de formulario
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeSettings();
        setShowSongDrawer(false);
        return;
      }
      if (settingsMounted || showSongDrawer) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        selectSongAt(currentIndex - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        selectSongAt(currentIndex + 1);
      } else if (e.key === ' ') {
        e.preventDefault();
        togglePlayPauseScroll();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [currentIndex, settingsMounted, showSongDrawer, closeSettings, selectSongAt, togglePlayPauseScroll]);

  if (loading) {
    return (
      <div className="stage-shell" data-stage-theme={stageTheme} ref={stageRootRef}>
        <div className="stage-empty-card" role="status">
          Cargando instantánea del Modo escenario desde IndexedDB…
        </div>
      </div>
    );
  }

  if (loadError || !snapshot || !currentItem) {
    return (
      <div className="stage-shell" data-stage-theme={stageTheme} ref={stageRootRef}>
        <div className="stage-empty-card">
          <div className="alert-rojo form-alert" role="alert">
            <strong>No se pudo abrir el Modo escenario</strong>
            <p>{loadError ?? 'Instantánea no disponible.'}</p>
          </div>
          <button type="button" className="btn-primario" onClick={onExit}>
            Salir del Modo escenario
          </button>
        </div>
      </div>
    );
  }

  const snap = currentItem.snapshot_contenido_musical;
  const activeKeyRoot = keyOverrides[currentItem.id] ?? currentItem.tonalidad_raiz;
  const effectiveBpm =
    currentItem.bpm ?? snap.arrangement_bpm_referencia ?? snap.song_bpm_original;
  const semitonesFromSetlist = calculateSemitones(currentItem.tonalidad_raiz, activeKeyRoot);

  const shiftCurrentKey = (delta: number) => {
    const chromatic: readonly NoteRoot[] = [
      'C',
      'C#',
      'D',
      'D#',
      'E',
      'F',
      'F#',
      'G',
      'G#',
      'A',
      'A#',
      'B',
    ];
    const idx = chromatic.findIndex((n) => calculateSemitones(n, activeKeyRoot) === 0);
    const nextIdx = (((idx >= 0 ? idx : 0) + delta) % 12 + 12) % 12;
    setTransposeDir(delta >= 0 ? 'up' : 'down');
    setTransposeTick((prev) => prev + 1);
    setChordsFlash(true);
    haptic();
    setKeyOverrides((prev) => ({ ...prev, [currentItem.id]: chromatic[nextIdx] }));
  };

  return (
    <div
      className={`stage-shell${settingsVisible ? ' stage-shell--settings-open' : ''}`}
      data-stage-theme={stageTheme}
      ref={stageRootRef}
      aria-label="Modo escenario"
    >
      <header className="stage-header stage-compact-header">
        <button
          type="button"
          className="stage-header-icon-btn"
          aria-label="Salir del Modo escenario"
          onClick={() => {
            setScrollState('stopped');
            onExit();
          }}
        >
          <AppIcon name="arrow_back" size={20} />
        </button>
        <div className="stage-current-title">
          <h1 title={snap.song_titulo}>{snap.song_titulo}</h1>
          <span
            key={transposeTick}
            className={`meta-pill st-mono${
              transposeTick > 0 ? ` jn-transpose-key jn-dir-${transposeDir}` : ''
            }`}
          >
            {activeKeyRoot}
            {currentItem.tonalidad_modo === 'menor' ? 'm' : ''}
            {effectiveBpm !== undefined ? ` · ${effectiveBpm} BPM` : ''}
            {semitonesFromSetlist !== 0 && (
              <span className="stage-transpose-delta" aria-hidden="true">
                {' '}
                ({semitonesFromSetlist > 0 ? `+${semitonesFromSetlist}` : semitonesFromSetlist})
              </span>
            )}
          </span>
        </div>
        <button
          type="button"
          className="stage-header-icon-btn"
          aria-label="Ajustes"
          aria-expanded={settingsMounted}
          onClick={openSettings}
        >
          <span className="stage-settings-gear" aria-hidden="true">
            <AppIcon name="settings" size={20} />
          </span>
        </button>
      </header>
      {settingsMounted && <div className={`stage-settings-overlay${settingsVisible ? ' is-open' : ''}`}>
        <button type="button" className="stage-settings-backdrop" aria-label="Cerrar ajustes" onClick={closeSettings} />
        <section
          ref={settingsSheetRef}
          className={`stage-settings-sheet${isDraggingSheet ? ' is-dragging' : ''}`}
          role="dialog"
          aria-modal="true"
          aria-label="Ajustes de escenario"
          style={
            isDraggingSheet
              ? { transform: `translateY(${sheetDragY}px)`, transition: 'none' }
              : undefined
          }
        >
          <div
            className="stage-sheet-drag-zone"
            onTouchStart={handleSheetTouchStart}
            onTouchMove={handleSheetTouchMove}
            onTouchEnd={handleSheetTouchEnd}
            onTouchCancel={handleSheetTouchEnd}
          >
            <div className="stage-sheet-handle" aria-hidden="true" />
            <div className="stage-settings-heading">
              <div className="stage-settings-title-col">
                <strong>Ajustes</strong>
                <p className="stage-sheet-subtitle">
                  {snapshot.version.snapshot_completo.nombre} · v{snapshot.version.numero_version} ·{' '}
                  <span>
                    {snapshot.version.estado_publicacion === 'instantanea_local'
                      ? 'Instantánea local'
                      : 'Publicada oficialmente'}
                  </span>
                  {effectiveBpm !== undefined ? ` · ${effectiveBpm} BPM` : ''}
                  {!isOnline && (
                    <>
                      {' · '}
                      <span>Sin conexión (local)</span>
                    </>
                  )}
                </p>
              </div>
              <button type="button" className="stage-sheet-done-btn" onClick={closeSettings}>
                Listo
              </button>
            </div>
          </div>

          <div className="stage-sheet-body">
            <div className="stage-sheet-group">
              <span className="stage-sheet-eyebrow">LECTURA</span>
              <div className="stage-sheet-row">
                <span className="stage-sheet-label">Tamaño</span>
                <div className="stage-stepper">
                  <button
                    type="button"
                    className="stage-stepper-btn"
                    onClick={() => {
                      setFontDir('down');
                      haptic();
                      updatePrefs({ fontSizePx: prefs.fontSizePx - 2 });
                    }}
                    aria-label="Reducir tamaño de letra"
                  >
                    A-
                  </button>
                  <span
                    key={prefs.fontSizePx}
                    className={`stage-stepper-val st-mono jn-tick-${fontDir}`}
                    aria-label="Tamaño de letra actual"
                  >
                    {prefs.fontSizePx}px
                  </span>
                  <button
                    type="button"
                    className="stage-stepper-btn"
                    onClick={() => {
                      setFontDir('up');
                      haptic();
                      updatePrefs({ fontSizePx: prefs.fontSizePx + 2 });
                    }}
                    aria-label="Aumentar tamaño de letra"
                  >
                    A+
                  </button>
                </div>
              </div>

              <div className="stage-sheet-row">
                <span className="stage-sheet-label">Mostrar acordes</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={effectiveShowChords}
                  aria-label="Mostrar acordes"
                  className={`stage-ios-switch${effectiveShowChords ? ' is-on' : ''}`}
                  onClick={() => {
                    haptic();
                    updatePrefs({ showChords: !effectiveShowChords });
                  }}
                >
                  <span className="stage-ios-switch-thumb" aria-hidden="true" />
                </button>
              </div>

              <div className="stage-sheet-row">
                <span className="stage-sheet-label">Columnas</span>
                <div
                  className="stage-segmented"
                  role="group"
                  aria-label="Columnas"
                  style={
                    {
                      '--seg-count': 2,
                      '--seg-index': (prefs.columns ?? 1) === 2 ? 1 : 0,
                    } as React.CSSProperties
                  }
                >
                  <span className="stage-seg-indicator" aria-hidden="true" />
                  {([1, 2] as const).map((cols) => (
                    <button
                      key={cols}
                      type="button"
                      className={`stage-seg-btn${(prefs.columns ?? 1) === cols ? ' is-active' : ''}`}
                      onClick={() => {
                        haptic();
                        updatePrefs({ columns: cols });
                      }}
                    >
                      {cols}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="stage-sheet-group">
              <span className="stage-sheet-eyebrow">TONO</span>
              <div className="stage-sheet-row">
                <div className="stage-sheet-label-stack">
                  <span className="stage-sheet-label">Tonalidad</span>
                  {semitonesFromSetlist !== 0 && (
                    <span className="stage-sheet-hint">
                      planificado: {currentItem.tonalidad_raiz} ·{' '}
                      <button
                        type="button"
                        className="stage-sheet-reset-link"
                        onClick={() =>
                          setKeyOverrides((prev) => {
                            const copy = { ...prev };
                            delete copy[currentItem.id];
                            return copy;
                          })
                        }
                      >
                        Restaurar
                      </button>
                    </span>
                  )}
                </div>
                <div className="stage-stepper">
                  <button
                    type="button"
                    className="stage-stepper-btn"
                    onClick={() => shiftCurrentKey(-1)}
                    aria-label="Bajar un semitono"
                  >
                    -1
                  </button>
                  <span
                    key={transposeTick}
                    className={`stage-stepper-select-wrap${
                      transposeTick > 0 ? ` jn-tick-${transposeDir}` : ''
                    }`}
                  >
                    <select
                      id="stage-key-select"
                      aria-label="Tono:"
                      className="stage-stepper-select"
                      value={activeKeyRoot}
                      onChange={(e) =>
                        setKeyOverrides((prev) => ({
                          ...prev,
                          [currentItem.id]: e.target.value as NoteRoot,
                        }))
                      }
                    >
                      {NOTE_ROOTS.map((root) => (
                        <option key={root} value={root}>
                          {root}
                        </option>
                      ))}
                    </select>
                  </span>
                  <button
                    type="button"
                    className="stage-stepper-btn"
                    onClick={() => shiftCurrentKey(1)}
                    aria-label="Subir un semitono"
                  >
                    +1
                  </button>
                </div>
              </div>

              <div className="stage-sheet-row">
                <span className="stage-sheet-label">Alteraciones</span>
                <div
                  className="stage-segmented"
                  role="group"
                  aria-label="Notación de alteraciones"
                  style={
                    {
                      '--seg-count': 3,
                      '--seg-index':
                        prefs.accidentalPreference === 'sostenidos'
                          ? 1
                          : prefs.accidentalPreference === 'bemoles'
                            ? 2
                            : 0,
                    } as React.CSSProperties
                  }
                >
                  <span className="stage-seg-indicator" aria-hidden="true" />
                  {(
                    [
                      { value: 'auto', label: 'Auto' },
                      { value: 'sostenidos', label: '#' },
                      { value: 'bemoles', label: 'b' },
                    ] as Array<{ value: AccidentalPreference; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`stage-seg-btn${prefs.accidentalPreference === opt.value ? ' is-active' : ''}`}
                      onClick={() => {
                        haptic();
                        updatePrefs({ accidentalPreference: opt.value });
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="stage-sheet-group">
              <span className="stage-sheet-eyebrow">AUTO-SCROLL &amp; PANTALLA</span>
              <div className="stage-sheet-row stage-sheet-row--stack">
                <span className="stage-sheet-label">Auto-scroll</span>
                <div
                  className="stage-segmented stage-segmented--full"
                  role="group"
                  aria-label="Auto-scroll"
                  style={
                    {
                      '--seg-count': 4,
                      '--seg-index':
                        scrollState !== 'playing'
                          ? 0
                          : prefs.scrollSpeed <= 2
                            ? 1
                            : prefs.scrollSpeed === 3
                              ? 2
                              : 3,
                    } as React.CSSProperties
                  }
                >
                  <span className="stage-seg-indicator" aria-hidden="true" />
                  <button
                    type="button"
                    className={`stage-seg-btn${scrollState !== 'playing' ? ' is-active' : ''}`}
                    onClick={() => {
                      haptic();
                      stopScroll();
                    }}
                  >
                    Off
                  </button>
                  {(
                    [
                      { speed: 2, label: 'Lenta' },
                      { speed: 3, label: 'Media' },
                      { speed: 4, label: 'Rápida' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.speed}
                      type="button"
                      className={`stage-seg-btn${
                        scrollState === 'playing' && prefs.scrollSpeed === opt.speed ? ' is-active' : ''
                      }`}
                      onClick={() => {
                        haptic();
                        updatePrefs({ scrollSpeed: opt.speed });
                        setScrollState('playing');
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="stage-sheet-row">
                <span className="stage-sheet-label">Tema claro</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={stageTheme === 'light'}
                  aria-label="Tema claro"
                  className={`stage-ios-switch stage-ios-switch--theme${stageTheme === 'light' ? ' is-on' : ''}`}
                  onClick={() => {
                    haptic();
                    const theme = stageTheme === 'dark' ? 'light' : 'dark';
                    setStageTheme(theme);
                    updatePrefs({ theme });
                  }}
                >
                  <span className="stage-ios-switch-thumb" aria-hidden="true" />
                </button>
              </div>

              <div className="stage-sheet-row">
                <span className="stage-sheet-label">Mantener pantalla activa</span>
                <button
                  type="button"
                  aria-pressed={capabilities.wakeLockActive}
                  aria-label={capabilities.wakeLockActive ? 'Pantalla activa: Sí' : 'Mantener pantalla activa'}
                  className={`stage-ios-switch${capabilities.wakeLockActive ? ' is-on' : ''}`}
                  onClick={() => {
                    haptic();
                    void capabilities.toggleWakeLock();
                  }}
                  disabled={!capabilities.wakeLockSupported}
                >
                  <span className="stage-ios-switch-thumb" aria-hidden="true" />
                </button>
              </div>

              <button
                type="button"
                className="stage-sheet-action-row"
                onClick={() => void capabilities.toggleFullscreen()}
                disabled={!capabilities.fullscreenSupported}
              >
                <span>{capabilities.isFullscreen ? 'Salir pantalla completa' : 'Pantalla completa'}</span>
                <AppIcon name="fullscreen" size={18} />
              </button>
            </div>
          </div>

          {(prefersReducedMotion || capabilities.fullscreenNote || capabilities.wakeLockNote) && (
            <p className="field-help">
              {[
                prefersReducedMotion
                  ? 'Movimiento reducido del sistema detectado: desplazamiento por pasos discretos.'
                  : '',
                capabilities.fullscreenNote ?? '',
                capabilities.wakeLockNote ?? '',
              ]
                .filter(Boolean)
                .join(' ')}
            </p>
          )}
        </section>
      </div>}

      <main
        ref={scrollAreaRef}
        className="stage-music-area"
        aria-label="Contenido musical"
        onWheel={pauseOnManualInteraction}
        onTouchStart={pauseOnManualInteraction}
        onPointerDown={pauseOnManualInteraction}
      >
        <span className="sr-only" role="status">Scroll: {scrollState === 'playing' ? 'Activo' : scrollState === 'paused' ? 'Pausado' : 'Detenido'}</span>
        {currentItem.notas_interpretacion && (
          <p className="stage-interpretation-note">
            <strong>Indicaciones:</strong> {currentItem.notas_interpretacion}
          </p>
        )}

        {snap.arrangement_notas_musicales && (
          <p className="arrangement-notes">{snap.arrangement_notas_musicales}</p>
        )}

        {snap.secciones.length > 1 && (
          <nav className="stage-sections-rail" aria-label="Navegación por secciones">
            {snap.secciones.map((sec, idx) => {
              const isActive = (activeSectionId ?? snap.secciones[0]?.id) === sec.id && (activeSectionId !== null || idx === 0);
              return (
                <button
                  key={sec.id}
                  type="button"
                  className={`stage-section-pill${isActive ? ' is-active' : ''}`}
                  onClick={() => {
                    setActiveSectionId(sec.id);
                    const el = document.getElementById(`song-section-${sec.id}`);
                    if (el && typeof el.scrollIntoView === 'function') {
                      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }
                  }}
                >
                  {sec.etiqueta_seccion}
                </button>
              );
            })}
          </nav>
        )}

        <div
          key={currentItem.id}
          className={`stage-song-stage${songNavDir ? ` is-${songNavDir}` : ''}${
            chordsFlash ? ' is-chords-flash' : ''
          }`}
        >
          <SongSheet
            secciones={snap.secciones}
            baseRoot={snap.arrangement_tonalidad_base_raiz}
            baseMode={snap.arrangement_tonalidad_base_modo}
            targetRoot={activeKeyRoot}
            preference={prefs.accidentalPreference}
            fontSizePx={prefs.fontSizePx}
            showChords={effectiveShowChords}
            columns={prefs.columns ?? 1}
            variant="stage"
          />
        </div>
      </main>
      {items.length > 1 && <footer className="stage-song-navigation">
        <button type="button" disabled={currentIndex === 0} onClick={() => selectSongAt(currentIndex - 1)}>‹ Anterior</button>
        <button type="button" aria-expanded={showSongDrawer} onClick={() => setShowSongDrawer(v => !v)}>{currentIndex + 1} / {items.length}</button>
        <button type="button" disabled={currentIndex >= items.length - 1} onClick={() => selectSongAt(currentIndex + 1)}>Siguiente ›</button>
      </footer>}
      {showSongDrawer && (
        <nav className="stage-song-drawer" aria-label="Canciones del setlist en Modo escenario">
          <ol className="stage-drawer-list">
            {items.map((item, idx) => {
              const itemSnap = item.snapshot_contenido_musical;
              const isCurrent = idx === currentIndex;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={
                      isCurrent ? 'stage-drawer-item stage-drawer-item-active' : 'stage-drawer-item'
                    }
                    aria-current={isCurrent ? 'step' : undefined}
                    onClick={() => { selectSongAt(idx); setShowSongDrawer(false); }}
                  >
                    <span>
                      {idx + 1}. {itemSnap.song_titulo}
                    </span>
                    <span className="meta-pill">
                      {keyOverrides[item.id] ?? item.tonalidad_raiz} {item.tonalidad_modo}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
      )}

    </div>
  );
};
