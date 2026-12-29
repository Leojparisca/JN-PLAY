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
import {
  SCROLL_SPEED_LABELS,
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
  const [showSongDrawer, setShowSongDrawer] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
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
  const [transposeDir, setTransposeDir] = useState<'up' | 'down'>('up');
  const [transposeTick, setTransposeTick] = useState(0);
  const [chordsFlash, setChordsFlash] = useState(false);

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
        setSettingsOpen(false);
        setShowSongDrawer(false);
        return;
      }
      if (settingsOpen || showSongDrawer) return;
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
  }, [currentIndex, settingsOpen, showSongDrawer, selectSongAt, togglePlayPauseScroll]);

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
    setKeyOverrides((prev) => ({ ...prev, [currentItem.id]: chromatic[nextIdx] }));
  };

  return (
    <div
      className="stage-shell"
      data-stage-theme={stageTheme}
      ref={stageRootRef}
      aria-label="Modo escenario"
    >
      <header className="stage-header stage-compact-header">
        <button type="button" className="btn-secundario stage-header-button" onClick={() => {
          setScrollState('stopped'); onExit();
        }}>← Salir</button>
        <div className="stage-current-title">
          <h1 title={snap.song_titulo}>{snap.song_titulo}</h1>
          <span
            key={transposeTick}
            className={`meta-pill${
              transposeTick > 0 ? ` jn-transpose-key jn-dir-${transposeDir}` : ''
            }`}
          >
            {activeKeyRoot}{currentItem.tonalidad_modo === 'menor' ? 'm' : ''}
          </span>
        </div>
        <button type="button" className="btn-secundario stage-header-button" aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen(true)}>⚙ Ajustes</button>
      </header>
      {settingsOpen && <div className="stage-settings-overlay">
        <button type="button" className="stage-settings-backdrop" aria-label="Cerrar ajustes" onClick={() => setSettingsOpen(false)} />
        <section className="stage-settings-sheet" role="dialog" aria-modal="true" aria-label="Ajustes de escenario">
          <div className="stage-settings-heading"><strong>Ajustes</strong>
            <button type="button" className="btn-secundario" onClick={() => setSettingsOpen(false)}>Listo</button></div>
          <div className="stage-control-group">
            <button
              type="button"
              className={`btn-secundario jn-stage-theme-switch is-${stageTheme}`}
              onClick={() => {
                const theme = stageTheme === 'dark' ? 'light' : 'dark';
                setStageTheme(theme); updatePrefs({ theme });
              }}
            >
              <span className="jn-stage-theme-track" aria-hidden="true">
                <span className="jn-stage-theme-thumb" />
              </span>
              <span>{stageTheme === 'dark' ? 'Tema claro' : 'Tema oscuro'}</span>
            </button>
            <span>{snapshot.version.snapshot_completo.nombre} · v{snapshot.version.numero_version}</span>
            <span>{snapshot.version.estado_publicacion === 'instantanea_local' ? 'Instantánea local' : 'Publicada oficialmente'}</span>
            {!isOnline && <span>Sin conexión (local)</span>}
            {effectiveBpm !== undefined && <span>{effectiveBpm} BPM</span>}
            {semitonesFromSetlist !== 0 && <span>planificado: {currentItem.tonalidad_raiz}</span>}
            {!isOnline && <span>Sin conexión</span>}
          </div>
        <section className="stage-controls" aria-label="Controles de escenario">
          <div className="stage-controls-row">
            <div className="stage-control-group">
              <label><input type="checkbox" checked={effectiveShowChords}
                onChange={e => updatePrefs({ showChords: e.target.checked })} /> Mostrar acordes</label>
              <label>Columnas <select className="input-control input-compact" value={prefs.columns ?? 1}
                onChange={e => updatePrefs({ columns: Number(e.target.value) as 1 | 2 })}>
                <option value={1}>Una</option><option value={2}>Dos</option>
              </select></label>
            </div>
            <div className="stage-control-group">
              <label htmlFor="stage-key-select" className="toolbar-label">
                Tono:
              </label>
              <select
                id="stage-key-select"
                className="input-control input-compact"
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
              <button
                type="button"
                className="btn-secundario btn-compact"
                onClick={() => shiftCurrentKey(-1)}
                aria-label="Bajar un semitono"
              >
                -1 st
              </button>
              <button
                type="button"
                className="btn-secundario btn-compact"
                onClick={() => shiftCurrentKey(1)}
                aria-label="Subir un semitono"
              >
                +1 st
              </button>
              {semitonesFromSetlist !== 0 && (
                <button
                  type="button"
                  className="btn-secundario btn-compact"
                  onClick={() =>
                    setKeyOverrides((prev) => {
                      const copy = { ...prev };
                      delete copy[currentItem.id];
                      return copy;
                    })
                  }
                >
                  Restaurar tono
                </button>
              )}
              <select
                aria-label="Preferencia de alteraciones"
                className="input-control input-compact"
                value={prefs.accidentalPreference}
                onChange={(e) =>
                  updatePrefs({ accidentalPreference: e.target.value as AccidentalPreference })
                }
              >
                <option value="auto">Auto</option>
                <option value="sostenidos">Sostenidos (#)</option>
                <option value="bemoles">Bemoles (b)</option>
              </select>
            </div>

            <div className="stage-control-group">
              <button
                type="button"
                className="btn-secundario btn-compact"
                onClick={() => updatePrefs({ fontSizePx: prefs.fontSizePx - 2 })}
                aria-label="Reducir tamaño de letra"
              >
                A-
              </button>
              <span className="toolbar-label" aria-label="Tamaño de letra actual">
                {prefs.fontSizePx}px
              </span>
              <button
                type="button"
                className="btn-secundario btn-compact"
                onClick={() => updatePrefs({ fontSizePx: prefs.fontSizePx + 2 })}
                aria-label="Aumentar tamaño de letra"
              >
                A+
              </button>
            </div>
          </div>

          <div className="stage-controls-row">
            <div className="stage-control-group">
              <button
                type="button"
                className={
                  scrollState === 'playing'
                    ? 'btn-primario btn-compact'
                    : 'btn-secundario btn-compact'
                }
                onClick={togglePlayPauseScroll}
              >
                {scrollState === 'playing'
                  ? 'Pausar scroll'
                  : scrollState === 'paused'
                    ? 'Reanudar scroll'
                    : 'Iniciar scroll'}
              </button>
              {scrollState !== 'stopped' && (
                <button
                  type="button"
                  className="btn-secundario btn-compact"
                  onClick={stopScroll}
                >
                  Detener
                </button>
              )}
              <label htmlFor="stage-scroll-speed" className="toolbar-label">
                Velocidad:
              </label>
              <select
                id="stage-scroll-speed"
                className="input-control input-compact"
                value={prefs.scrollSpeed}
                onChange={(e) =>
                  updatePrefs({ scrollSpeed: Number(e.target.value) as ScrollSpeedLevel })
                }
              >
                {([1, 2, 3, 4, 5] as const).map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {SCROLL_SPEED_LABELS[lvl]}
                  </option>
                ))}
              </select>
              <span className="meta-pill">
                Scroll:{' '}
                {scrollState === 'playing'
                  ? 'Activo'
                  : scrollState === 'paused'
                    ? 'Pausado'
                    : 'Detenido'}
              </span>
            </div>

            <div className="stage-control-group">
              <button
                type="button"
                className="btn-secundario btn-compact"
                onClick={() => void capabilities.toggleFullscreen()}
                disabled={!capabilities.fullscreenSupported}
              >
                {capabilities.isFullscreen ? 'Salir pantalla completa' : 'Pantalla completa'}
              </button>
              <button
                type="button"
                className={
                  capabilities.wakeLockActive
                    ? 'btn-primario btn-compact'
                    : 'btn-secundario btn-compact'
                }
                onClick={() => void capabilities.toggleWakeLock()}
                disabled={!capabilities.wakeLockSupported}
              >
                {capabilities.wakeLockActive ? 'Pantalla activa: Sí' : 'Mantener pantalla activa'}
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
            {snap.secciones.map((sec) => (
              <button
                key={sec.id}
                type="button"
                className="btn-secundario btn-compact"
                onClick={() => {
                  const el = document.getElementById(`song-section-${sec.id}`);
                  if (el && typeof el.scrollIntoView === 'function') {
                    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }
                }}
              >
                {sec.etiqueta_seccion}
              </button>
            ))}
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
