# JN PLAY - DOCUMENTO MAESTRO v0.2

**Versión:** 0.2  
**Estado:** CORREGIDO — PENDIENTE DE REVISIÓN INDEPENDIENTE (Fase 2)  
**Última actualización:** 2026-12-16

## Historial de Cambios

| Versión | Fecha | Resumen de cambios |
|---------|-------|--------------------|
| 0.1 | 2026-12-11 | Versión inicial del documento maestro. |
| 0.2 | 2026-12-16 | Actualización de arquitectura y plan de fases para garantizar diseño *offline-first* desde el inicio de la Fase 3 (evitando reescritura de módulos); alineación factual con Fase 1 (`manifest.json` en raíz, Vitest + jsdom + React Testing Library); enlace y consistencia con los 5 documentos v0.2 y el modelo de 29 entidades. |
| 0.2 (Fase 3.1) | 2026-12-16 | Registro de avance real de la Fase 3.1: arquitectura por capas (`domain`, `application`, `infrastructure`, `ui`), persistencia IndexedDB con `idb`, contexto local de equipo, módulo funcional de Canciones (arreglos, secciones, líneas, acordes y transposición), navegación principal y shell PWA con `vite-plugin-pwa`. |
| 0.2 (Fase 3.2) | 2026-12-16 | Implementación del módulo funcional de **Setlists**: migración IndexedDB `v1 → v2`, borradores editables, selector desde biblioteca real, reordenamiento atómico, configuración individual con transposición reutilizada, duplicación, archivado solo lectura, instantáneas locales inmutables (`SetlistVersion` / `SetlistVersionItem`) y creación de borradores desde versiones. |
| 0.2 (Fase 3.3) | 2026-12-16 | Implementación del **Modo Escenario** sobre instantáneas inmutables: lectura sin depender de biblioteca mutable, `SongSheet` adaptable sin cortes horizontales, transposición temporal en memoria, autodesplazamiento con `prefers-reduced-motion`, atajos de teclado, detección de capacidades `Fullscreen` / `Wake Lock` y preferencias locales de dispositivo. |
| 0.2 (Fase 3.4) | 2026-12-16 | Implementación local de **Equipo**, **Integrantes**, **Perfiles musicales**, **Agenda** (calendario mensual y vista cronológica), **Servicios** (asociados a versiones concretas de setlists), **Asignaciones** y **Participaciones** con historial de respuestas, sobre IndexedDB v3. |
| 0.2 (Finalización Fase 4) | 2026-12-16 | Despliegue en `jn-play-dev` (`000500`, `000600` y `20261216203800`), cierre funcional UI Categoría 2/3, navegación por secciones en Modo Escenario, paridad de pull entre dispositivos, `vercel.json` y verificación integral (`14/14` archivos / `44/44` pruebas, `tsc --noEmit`, `vite build` y E2E SQL en PostgreSQL 17). |

---

## 1. Visión General
JN PLAY es una aplicación web progresiva (PWA) gratuita y de código abierto destinada a la organización y gestión integral de equipos de alabanza de iglesias. El proyecto se desarrolla desde cero con tecnologías web modernas, sin bases de datos ni autenticación implementadas en la Fase 1.

El funcionamiento *offline-first* (lecturas confiables sin conexión, cola local de operaciones permitidas con control de revisiones y detección explícita de conflictos sin sobrescrituras silenciosas) es un principio estructural del producto desde su diseño, no un añadido posterior.

## 2. Objetivos
- Organizar la preparación musical de equipos de alabanza (canciones, arreglos estructurados, transposición y recursos)
- Coordinar integrantes, perfiles musicales por equipo, convocatorias y participaciones
- Permitir la pertenencia de una persona a múltiples equipos con roles y membresías independientes
- Preparar servicios y eventos con setlists versionados e inmutables y flujo de colaboración auditable
- Facilitar el desarrollo de presentaciones mediante el Modo Escenario
- Multiplataforma: acceso desde teléfonos y computadoras (*mobile-first*)
- Funcionamiento *offline-first* confiable con persistencia local estructurada y sincronización segura

## 3. Alcance (Fase 1 completada)
- Entorno identificado: Windows, Node.js v24.15.0, npm 12.0.2, Git 2.55.0.windows.3
- Proyecto React + TypeScript + Vite creado desde cero
- Paleta oficial: `#050505`, `#FFFFFF`, `#004DA8`, `#AA0E1B`
- TypeScript en modo estricto (`tsconfig.json`)
- Git con rama `main` y `.gitignore`
- Testing configurado con Vitest + `jsdom` + React Testing Library (`@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`)
- `manifest.json` inicial en la raíz del proyecto e íconos en `public/icons/`
- Sin bases de datos, autenticación, almacenamiento remoto ni Service Worker activo en Fase 1
- Sin credenciales ni archivos `.env` con secretos

## 4. Arquitectura
- **Frontend:** React + TypeScript + Vite (sin Tailwind CSS, estilos personalizados)
- **PWA:** `manifest.json` en raíz + Service Worker futuro (Workbox / `vite-plugin-pwa`) exclusivamente para activos estáticos del shell de la aplicación
- **Persistencia local *offline-first* (Fase 3+):** IndexedDB para datos privados del equipo, recursos descargados explícitamente, `PendingSyncOperation` y `SyncConflict` (nunca en cachés públicas del Service Worker)
- **Testing:** Vitest (runner) + `jsdom` (entorno DOM) + React Testing Library (pruebas de componentes)
- **Estructura actual del proyecto:** `src/` (`app/`, `components/`, `styles/`), `public/icons/`, `tests/`, `manifest.json`, `index.html`

## 5. Identidad Visual
- Negro: `#050505`
- Blanco: `#FFFFFF`
- Azul: `#004DA8`
- Rojo: `#AA0E1B`
- Estética: diseño suizo minimalista, adaptado primero a móviles (*mobile-first*)

## 6. Fases del Proyecto

- **Fase 1 (COMPLETADA):** Entorno, proyecto base React + TypeScript + Vite, `manifest.json` inicial, Vitest + `jsdom` + React Testing Library, Git.
- **Fase 2 (EN CURSO — PENDIENTE DE REVISIÓN INDEPENDIENTE):** Documentación de arquitectura, especificación funcional de los 9 módulos, modelo de datos normalizado (**29 entidades**: 27 de dominio/auditoría + 2 de sincronización offline), matriz de roles y permisos, estrategia *offline-first* y decisiones técnicas.
- **Fase 3 (EN CURSO — FASES 3.1, 3.2, 3.3, 3.4 y 3.5 IMPLEMENTADAS):**
  - **Fase 3.1 (Implementada con observaciones):** Arquitectura por capas, IndexedDB v1 con `idb`, contexto local de equipo, motor musical y módulo **Canciones**, navegación principal y shell PWA (`vite-plugin-pwa`).
  - **Fase 3.2 (Implementada con observaciones):** Migración IndexedDB `v1 → v2`; módulo **Setlists** con instantáneas locales inmutables y creación de nuevos borradores desde versiones.
  - **Fase 3.3 (Implementada con observaciones):** **Modo Escenario** sobre instantáneas inmutables, transposición en memoria, autodesplazamiento, atajos de teclado, `Fullscreen` / `Wake Lock` y preferencias locales.
  - **Fase 3.4 (Implementada):** Migración IndexedDB `v2 → v3`; módulos locales de **Equipo** (integrantes y perfiles musicales independientes de roles), **Agenda** (calendario mensual y vista cronológica), **Servicios** (asociados a versiones concretas de setlist y cancelación no destructiva), **Asignaciones** (funciones requeridas y cobertura) y **Participaciones** (historial de respuestas con consistencia de membresía/servicio/equipo).
  - **Fase 3.5 (Implementada):** Migración IndexedDB `v3 → v4` (23 almacenes); **Comunicaciones locales** (`Announcement` con vigencia/expiración/archivado y `Notification` idempotente de alcance local), **Administración local** (contadores reales, edición de configuración de `Team`, estado de almacenamiento con advertencia), **Auditoría *append-only*** (`AuditLog`) y **Respaldos JSON** versionados con integridad `SHA-256`, validación previa y restauración atómica.
  - **Pendiente:** Recursos adjuntos (`SongResource`), verificación manual offline en navegador real y Fase 4 (backend, autenticación, invitaciones, roles verificados y sincronización remota).
- **Fase 4 (DESPLEGADA EN SUPABASE `jn-play-dev`, LISTA CON ACCIONES EXTERNAS PENDIENTES PARA PILOTO):**
  - **Proveedor seleccionado (`DECISIONES_TECNICAS.md`):** Supabase (PostgreSQL + Auth + RLS + Storage + RPC) mediante `@supabase/supabase-js` encapsulado en `src/infrastructure/remote/`.
  - **Migraciones SQL desplegadas en `jn-play-dev` (`aubovgkcyzwoonsyqtcw`, `us-east-1`):** `20261216000100..20261216000400` + `20261216204808` (`20261216000500`), `20261216205040` (`20261216000600`) y `20261216205051` (`20261216203800`): esquema completo de 29 entidades, RLS con helpers en esquema interno `private`, privilegios mínimos sin ejecución `anon`, bucket privado `'song-resources'`, regla atómica de último Administrador, `token_hash` de un solo uso, publicación y restauración oficial de setlists, push/pull incremental completo y resolución de conflictos sin LWW.
  - **Cliente, UI e IndexedDB v5:** Autenticación/sesión con enlace `?invite=` y selector multi-equipo, gobernanza completa en pantalla (`JoinRequest`, invitaciones, roles, vinculación de perfil local, colaboradores/propuestas de setlist y acciones Categoría 3 solo en línea), cola topológica determinista en ráfagas del mismo milisegundo, subida/descarga real de `SongResource`, navegación por secciones en Modo Escenario y [vercel.json](file:///C:/Users/LP/.jnmusica/JN-PLAY/vercel.json) para hosting estático SPA/PWA.
  - **Pendiente externo del propietario antes del piloto real:** Configurar **SMTP propio** y **Site URL / Redirect URLs** en Supabase Dashboard, publicar `dist/` en hosting HTTPS (Vercel con `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`), y validar prueba manual multi-dispositivo y offline en navegador real.

## 7. Estado Actual
- Validaciones ejecutadas al cierre de Fase 4: `npm run typecheck` (`tsc --noEmit` sin errores), `npm test` (`14/14` archivos / `44/44` pruebas en Vitest + `jsdom` + `fake-indexeddb` + simulador en memoria), `npm run build` (Vite + `vite-plugin-pwa`, 11 entradas precacheadas, `dist/sw.js` y `dist/manifest.json`) y verificación en `jn-play-dev` vivo (Security/Performance Advisors sin errores + transacción sintética `BEGIN; ... ROLLBACK;` de ciclo multiusuario).
- Acciones externas pendientes para el propietario: configurar SMTP + Redirect URLs en Supabase y desplegar el paquete estático en HTTPS para pruebas reales con el equipo (sin commits nuevos en `main`, preservando los cambios locales sin sobrescribir).

## 8. Documentos del Proyecto y Enlaces
- Directorio del proyecto: `C:\Users\LP\.jnmusica\JN-PLAY`
- [DOCUMENTO_MAESTRO.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/DOCUMENTO_MAESTRO.md) *(este archivo)*
- [ESPECIFICACION_FUNCIONAL.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/ESPECIFICACION_FUNCIONAL.md)
- [MODELO_DATOS.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/MODELO_DATOS.md)
- [DECISIONES_TECNICAS.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/DECISIONES_TECNICAS.md)
- [BITACORA.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/BITACORA.md)
