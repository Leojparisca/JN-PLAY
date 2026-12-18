# Sistema de Diseño Visual — JN PLAY (`Stitch Design System v2.0`)

**Versión:** 2.0  
**Fecha:** 2026-12-18  
**Referencia oficial:** `docs/stitch_jn_play_ux_redesign/` (`jn_play_sistema_de_dise_o.md` + 12 pantallas HTML móvil y escritorio)  
**Estado:** Implementado en el código real de `index.html`, `src/styles/` y `src/ui/`

---

## 1. Filosofía y Dirección Artística

**Stitch Design System v2.0** adopta el lenguaje editorial claro de Google Stitch diseñado específicamente para músicos y equipos de alabanza en ensayo y escenario:

- **Lienzo editorial puro en modo claro:** superficie base `#FFFFFF`, separadores *hairline* de `1px` (`#E2E2E7`), y bloques focales puntuales sobre gris tenue (`#F7F8FA`) con borde `1px` en lugar de tarjetas oscuras pesadas o cajas anidadas.
- **Modo Escenario oscuro de alto contraste:** superficie `#0D0E12` con acordes azul luminoso (`#81AAFF`), letras limpias en blanco (`#FFFFFF`) y controles discretos pensados para lectura a distancia y cero deslumbramiento.
- **Offline-first real en fuentes e íconos:** las tipografías Google (`Red Hat Text`, `Instrument Sans`, `Red Hat Mono`) se enlazan de forma progresiva con *fallbacks* locales inmediatos del sistema, y toda la iconografía vectorial (`AppIcon` en SVG *inline*) funciona sin conexión sin depender de tipografías de íconos remotas.

---

## 2. Paleta Oficial y Tokens CSS (`src/styles/tokens.css`)

Orden de importación desde `src/main.tsx`:
`tokens.css` → `variables.css` → `base.css` → `design-system.css` → `global.css` → `layout.css`.

### 2.1. Colores base, estados semánticos y Modo Escenario

| Categoría | Token | Valor | Uso previsto |
|---|---|---|---|
| Tinta / Negro base | `--brand-ink` / `--text-primary` | `#050505` | Marca `JN`, texto principal, chips de filtro activos |
| Blanco puro | `--brand-white` / `--surface-canvas` | `#FFFFFF` | Lienzo editorial principal y tarjetas de lectura |
| Superficies sutiles | `--surface-subtle` / `--surface-sunken` | `#F7F8FA` / `#F0F0F6` | Barra lateral de escritorio, tarjetas focales (*spotlight*), *Coro* destacado |
| Bordes *hairline* | `--border-subtle` / `--border-strong` | `#E2E2E7` / `#C9CAD2` | Separadores de filas, pestañas, campos e inputs |
| JN Blue | `--accent-primary` | `#004DA8` | CTA primario, enlace activo, acordes en modo claro |
| Azul contenedor | `--accent-soft` / `--accent-on-soft` | `#EDF0FF` / `#002E6A` | Ítem activo de barra lateral, chips y selección |
| JN Red | `--danger` / `--danger-soft` | `#AA0E1B` / `#FFEDEB` | Errores, archivado, cancelación y advertencias críticas |
| Éxito | `--success` / `--success-soft` | `#136F3A` / `#E6F4EC` | Publicado, confirmado y estado en línea |
| Advertencia | `--warning` / `--warning-bg` | `#9A5B00` / `#FEF3DC` | Borrador local, pendiente o sin conexión |
| Modo Escenario oscuro | `--color-stage-bg` / `--color-stage-surface` / `--color-stage-chord` / `--color-stage-mark` | `#0D0E12` / `#15171C` / `#81AAFF` / `#FF8981` | Vista de presentación musical en escenario |

### 2.2. Tipografía y métricas tabulares

- **Display y Headlines (`--font-display`):** `"Red Hat Text", "Segoe UI", system-ui, -apple-system, sans-serif` (títulos de página, cabeceras de sección y nombres de canciones).
- **Cuerpo, controles y letra en escenario (`--font-body`):** `"Instrument Sans", "Segoe UI", system-ui, -apple-system, sans-serif`.
- **Datos técnicos y cifrados (`--font-mono` / `--font-outlier`):** `"Red Hat Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` con `font-variant-numeric: tabular-nums` en BPM, tonalidades, índices `01, 02, 03`, fechas y horarios.

### 2.3. Espaciado (`4px`), radios y transiciones

- **Espaciado:** múltiplos de `4px` (`--space-1: 4px` a `--space-16: 64px`, `--page-x: 20px`, `--section-y: 28px`).
- **Radios:** `--radius-sm: 6px`, `--radius-default: 8px`, `--radius-md: 10px`, `--radius-lg: 14px`, `--radius-xl: 20px`, `--radius-pill: 9999px`.
- **Movimiento:** `--dur-micro: 100ms ease-out`, `--dur-sheet: 220ms cubic-bezier(0.2, 0, 0, 1)`, respetando `@media (prefers-reduced-motion: reduce)`.

---

## 3. Primitivas Compartidas (`src/ui/design-system/`)

Exportadas desde `src/ui/design-system/index.ts`:

- **`Icons.tsx`:** `AppIcon` SVG vectorial *inline* offline-first (`home`, `library_music`, `queue_music`, `calendar_month`, `group`, `search`, `add`, `chevron_right`, `arrow_back`, `play_arrow`, `pause`, `fullscreen`, `drag_indicator`, `visibility`, `visibility_off`, `sync`, `settings`, etc.) con `aria-hidden="true"` y `flex-shrink: 0`.
- **`Button.tsx`:** `Button` (`primary | secondary | soft | ghost | danger`, `sm | md | lg`, `loading`, `fullWidth`) e `IconButton`.
- **`FormControls.tsx`:** `FormField`, `TextField`, `TextAreaField`, `SelectField`, `SearchField`, `SegmentedControl`, `SwitchControl`, `StepperNumber`, `MusicalKeyPicker`, `FormSection`.
- **`LayoutPrimitives.tsx`:** `PageHeader`, `SectionHeader`, `Surface` (`elevated | subtle | spotlight | flat`), `UnderlineTabs` (pestañas horizontales subrayadas con `role="tab"`), `ListRow`, `Chip` (`neutral | accent | danger | success | warning`), `StatusIndicator`, `EmptyState`, `InlineNotice`, `LoadingState`.
- **`OverlayPrimitives.tsx`:** `OverlayDialog` (`<dialog>` nativo `variant="dialog" | "sheet"` con cierre accesible por teclado y hoja inferior en móvil).

---

## 4. Navegación y Pantallas Rediseñadas

- **Navegación adaptativa (`AppShell.tsx`):**
  - *Escritorio (`>= 768px`):* barra lateral compacta fija (`240px`) sobre `#F7F8FA` con emblema `JN`, 5 destinos (`Inicio`, `Canciones`, `Setlists`, `Agenda`, `Equipo`), accesos de `Notificaciones`, `Administración y respaldos` y `Mi cuenta`, e indicador de estado cotidiano (`Al día`, `Sin conexión`, `Cambios pendientes`, `Sincronizando...`, `En este dispositivo`).
  - *Móvil (`< 768px`):* cabecera superior limpia en `#FFFFFF` y barra inferior fija de 5 pestañas con ícono y etiqueta.
- **Acceso, bienvenida e invitaciones (`AccountAndSyncPanel.tsx`):** marca `JN PLAY`, detección y vista previa automática del enlace `?invite=` (preservada entre registro, confirmación de correo y recargas), pestañas `Iniciar sesión` / `Crear cuenta`, alternador inline de visibilidad de contraseña, recuperación de acceso, estado claro de solicitudes enviadas y sincronización automática con opciones avanzadas plegables.
- **Equipo e invitaciones por enlace (`TeamPage.tsx`, `TeamInviteDialog.tsx`):** selector multi-equipo y opción de crear equipo, acción principal **`Invitar integrante`** en hoja modal con enlace `?invite=` listo para copiar o compartir, bandeja en vivo de **`Solicitudes pendientes`** con nombre real del solicitante, selector de rol en español cotidiano (`Administrador`, `Director musical`, `Líder`, `Integrante`) y aprobación/rechazo en un clic.
- **Inicio (`HomePage.tsx`):** diseño editorial en dos columnas en escritorio (`7:5`), bloque focal `Próximo servicio o ensayo` en `#F7F8FA`, lista numerada `01..03` de `Repertorio para practicar`, `Próximo ensayo`, `Anuncios vigentes` y retícula `2×2` de `Acciones rápidas`.
- **Canciones y Arreglos (`SongsPage.tsx`, `ChordTextView.tsx`, `SongForm.tsx`, `ArrangementEditor.tsx`, `SongResourcesPanel.tsx`):** buscador integrado + chips horizontales de filtro por etiqueta, maestro-detalle en dos columnas en escritorio (`5:7`), barra de metadatos de 3 columnas (`Tonalidad`, `Tempo`, `Compás`), selector `- / semitono / +`, resaltado discreto en secciones `Coro`/`Pre-estribillo`, y selector de archivos a ancho completo.
- **Setlists (`SetlistsPage.tsx`, `SetlistSongPicker.tsx`, `SetlistGovernancePanel.tsx`):** 4 pestañas subrayadas (`Todos`, `Publicados`, `Borradores`, `Archivados`), editor dividido (`7:5` secuencia musical + biblioteca), tarjetas de instantánea inmutable y controles reales de gobernanza por rol.
- **Agenda, Equipo y Administración (`AgendaPage.tsx`, `TeamPage.tsx`, `AdminPage.tsx`):** bloque destacado de próxima actividad, pestañas subrayadas `Calendario mensual` / `Vista cronológica`, avatares circulares con iniciales en `Equipo` y pestañas administrativas unificadas.
- **Modo Escenario (`StageModeView.tsx`):** fondo `#0D0E12`, cabecera discreta, barra de salto por secciones, acordes `#81AAFF`, botones de peligro/deshabilitados con contraste verificado sobre fondo oscuro, transposición en memoria, autodesplazamiento y controles de pantalla completa / Wake Lock.
