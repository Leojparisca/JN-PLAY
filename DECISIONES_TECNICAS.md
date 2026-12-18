# JN PLAY - DECISIONES TÉCNICAS v0.2

**Versión:** 0.2  
**Estado:** CORREGIDO — PENDIENTE DE REVISIÓN INDEPENDIENTE (Fase 2)  
**Última actualización:** 2026-12-16

## Historial de Cambios

| Versión | Fecha | Resumen de cambios |
|---------|-------|--------------------|
| 0.1 | 2026-12-11 | Registro inicial de decisiones técnicas y pendientes. |
| 0.2 | 2026-12-16 | Corrección de cuotas de IndexedDB (`StorageManager.estimate()`, `StorageManager.persist()`, `QuotaExceededError`, respaldo remoto vs local); diferenciación técnica de Web App Manifest, Service Worker, registro de SW, Workbox y `vite-plugin-pwa`; corrección de comparación React Router vs Remix (fusión en React Router v7); corrección de categorías en Testing (Vitest/Jest vs `jsdom` vs React Testing Library); corrección de "Vite deploy" separando build de hosting; eliminación de afirmaciones sin fuente y registro de fechas reales de consulta oficial (`2026-12-16`); corrección de numeración y ortografía. |
| 0.2 (Fase 3.1) | 2026-12-16 | Adopción confirmada de `idb` (`^8.0.4`), `fake-indexeddb` (`^6.2.9`, dev), `vite-plugin-pwa` (`^2.0.0`, dev, estrategia `generateSW`), enrutamiento mínimo sin librería externa en Fase 3.1 y solución puente para creación local sin identidad autenticada (`created_by: null`). |
| 0.2 (Fase 3.2) | 2026-12-16 | Migración IndexedDB `v1 → v2` (`setlists`, `setlist_draft_items`, `setlist_versions`, `setlist_version_items`), estrategia de snapshots musicales inmutables en `SetlistVersionItem`, distinción `estado_publicacion` (`instantanea_local` vs `publicada_oficial`) y guardas de solo lectura para archivados. |
| 0.2 (Fase 3.3) | 2026-12-16 | Arquitectura de Modo escenario (`StageModeView`, `SongSheet` compartido con agrupación por palabra, `stagePreferences` en `localStorage`, autodesplazamiento con `prefers-reduced-motion`, detección de capacidades para `Fullscreen` y `Screen Wake Lock`, y lectura estricta desde snapshots inmutables). |
| 0.2 (Fase 3.4) | 2026-12-16 | Migración IndexedDB `v2 → v3` (`users`, `memberships`, `perfiles_musicales`, `services`, `assignments`, `participations`), `teamAndServiceRepository.ts`, `teamService.ts`, `agendaService.ts`, fechas locales en `agendaDates.ts`, reglas de aislamiento y puente local sin cuentas verificadas. |
| 0.2 (Fase 4) | 2026-12-16 | Evaluación comparativa verificada de backend (Supabase vs Firebase vs Node+PostgreSQL con fecha `2026-12-16`), selección de Supabase, migraciones SQL `0001..0004` con RLS y Storage privado, migración IndexedDB `v4 → v5`, motor de sincronización idempotente, resolución de conflictos sin LWW y cliente `@supabase/supabase-js` (pendiente proyecto externo y `.env.local`). |
| 0.2 (Auditoría Fase 4) | 2026-12-16 | Migraciones correctivas locales `20261216000500` y `20261216000600` (sin alterar `000100..000400`): `SET search_path = ''`, revocación `PUBLIC`/`anon`, identidad desde `auth.users`, permisos por columna (`users`, `teams`, `notifications`), eliminación de `FOR ALL`, privacidad de notificaciones en pull, privacidad/persistencia en push y aplicación real de decisiones en `rpc_resolve_sync_conflict`. |
| 0.2 (2ª Corrección Fase 4) | 2026-12-16 | Endurecimiento final en `000500` y `000600`: esquema interno `private` para los 5 helpers RLS (retirados de `public`), `ALTER DEFAULT PRIVILEGES ... REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated`, privilegio mínimo `USAGE` en `sync_change_seq`, bandera exclusiva `jnplay.allow_publish` para publicación oficial, idempotencia completa de políticas, contratos reales cliente-SQL para `arrangement` (`payload.arrangement` + `song_sections`/`section_lines`/`chord_placements`), acciones de `setlist_draft_items`, flujo en línea `rpc_update_team_settings` (sin LWW) y `rpc_cancel_service_official`, triggers de cursor en `UPDATE` para `participations`/`notifications`, recibos heredados no autopromovidos y resolutores de conflicto para las 7 entidades con conflicto. |
| 0.2 (Finalización Fase 4) | 2026-12-16 | Despliegue verificado de `000500`, `000600` y nueva migración `20261216203800` en `jn-play-dev`, verificación en PostgreSQL 17 real (advisors y prueba transaccional sintética multiusuario), configuración de hosting estático en `vercel.json` y adopción explícita de decisiones conservadoras de producto por mínimo privilegio. |
| 0.2 (Rediseño Hallmark Grid + Refract) | 2026-12-17 | Rediseño visual completo bajo **Hallmark v2.0.0** (`--scope app --redesign full`): paleta OKLCH **Grid** (`tokens.css`) + tipografía **Refract** (`Funnel Display` + `Funnel Sans`), bloqueo de sistema en `DESIGN.md`, eliminación de tarjetas anidadas / *eyebrows* / etiquetas en mayúsculas espaciadas, y **Modo Escenario** en alto contraste oscuro por defecto con cambio en un toque a tema claro. |

---

## 1. Arquitectura Propuesta

### 1.1. Frontend
- **Tecnología:** React + TypeScript + Vite
- **Justificación:** Compatibilidad comprobada, tipado estricto, ecosistema maduro y empaquetado rápido con Vite.
- **Decisión:** **CONFIRMADA** — Implementado en Fase 1 (`package.json`).

### 1.2. Almacenamiento Local (IndexedDB y Storage API)
- **Tecnología:** IndexedDB (librería envolvente `idb` vs `Dexie.js` pendiente de evaluación).
- **Justificación:** El funcionamiento *offline-first* requiere almacenar datos estructurados del equipo, versiones publicadas de setlists, cola local de operaciones (`PendingSyncOperation`), conflictos (`SyncConflict`) y recursos binarios descargados explícitamente. `localStorage` es síncrono, orientado a cadenas clave-valor y limitado (insuficiente para datos estructurados y archivos). `AsyncStorage` pertenece a React Native y no aplica a aplicaciones web.
- **Cuotas, evicción y persistencia (según MDN Storage API):**
  - Las cuotas de almacenamiento **no son fijas** (se elimina cualquier afirmación de rangos garantizados como "50 MB a 1 GB+"). El límite depende dinámicamente del navegador, del sistema operativo, del espacio libre disponible en el dispositivo y de políticas globales por origen.
  - La aplicación puede consultar el consumo aproximado y la cuota estimada mediante `navigator.storage.estimate()` (`usage` y `quota`), antes de descargar recursos pesados (`SongResource`) o realizar escrituras voluminosas.
  - Por defecto, el almacenamiento del navegador opera en modo **best-effort**: ante presión de espacio en disco, el navegador puede eviccionar todo el origen bajo políticas como LRU (*Least Recently Used*).
  - Se puede solicitar almacenamiento persistente con `navigator.storage.persist()`, sujeto a limitaciones: el navegador decide concederlo según heurísticas propias (por ejemplo, si la PWA está instalada o el usuario interactúa frecuentemente) o permisos explícitos, y aun así **no sustituye un respaldo remoto**, pues el usuario puede borrar manualmente los datos del sitio o perder el dispositivo.
  - **Manejo de `QuotaExceededError`:** Toda transacción de escritura en IndexedDB debe capturar `QuotaExceededError` (`DOMException`), evitando fallos silenciosos. Ante este error se debe: (1) impedir pérdida silenciosa de operaciones en `PendingSyncOperation`, (2) ofrecer liberar recursos opcionales descargados para uso offline (como audios o PDFs marcados como descartables localmente), (3) notificar al usuario con claridad, y (4) permitir exportar un respaldo JSON local de borradores o cambios pendientes.
  - **Distinción fundamental:** El almacenamiento local del navegador es un espacio de trabajo offline y caché operativa, **no** un respaldo remoto durable. Los datos oficiales y la recuperación definitiva dependen del respaldo remoto en el servidor (Fase 4).
- **Decisión:** **CONFIRMADA (`idb ^8.0.4`)** — Implementada en Fase 3.1 (`src/infrastructure/idb/`). Se eligió `idb` frente a `Dexie.js` por su tamaño mínimo, tipado estricto nativo con `DBSchema`, control explícito de transacciones atómicas multi-tabla, migraciones ordenadas en `upgrade(db, oldVersion)` y captura directa de `QuotaExceededError` sin introducir una capa ORM reactiva innecesaria. Para pruebas automatizadas en `jsdom` se incorporó `fake-indexeddb ^6.2.9` como `devDependency`.
- **Solución de compatibilidad sin autenticación (Fase 3.1 y 3.2):** `MODELO_DATOS.md` define `Team.created_by`, `Song.created_by`, `Arrangement.created_by` y `PendingSyncOperation.actor_membership_id` obligatorios en un entorno autenticado. Para respetar la prohibición de inventar usuarios o membresías falsas antes de la Fase 4, en las Fases 3.1 y 3.2 locales estos campos admiten `null` como origen local no autenticado, preservando obligatorio `team_id` y `revision`, para vincularse a la `Membership` autenticada cuando se conecte el backend en Fase 4.
- **Modo escenario y visualización musical (Fase 3.3):**
  - **Fuente de datos:** `StageModeView` lee exclusivamente desde `SetlistVersion` y `SetlistVersionItem.snapshot_contenido_musical` validados con `validateSetlistSnapshotIntegrity`, sin consultar registros mutables de `songs` ni `arrangements`.
  - **Renderizado compartido sin cortes horizontales:** Se extrajo `SongSheet` en `src/ui/components/ChordTextView.tsx` agrupando letra y acordes por palabra para adaptarse a pantallas móviles/tabletas sin scroll horizontal ni pérdida de alineación, preservando líneas vacías e indicaciones.
  - **Autodesplazamiento:** Desplaza únicamente el contenedor musical mediante temporizador controlado y acumulativo con 5 niveles comprensibles (`Muy lenta` a `Muy rápida`), pausa automática ante interacción manual, reinicio al cambiar de canción, limpieza al desmontar y pasos discretos cuando `prefers-reduced-motion: reduce` está activo.
  - **Capacidades del navegador (`useStageCapabilities.ts`):** Detección explícita de `Fullscreen API` y `Screen Wake Lock API` (activación solo tras acción del usuario, re-adquisición en `visibilitychange` cuando procede, liberación al desmontar/salir y manejo de rechazos sin simular capacidades).
  - **Preferencias de dispositivo:** Tamaño de letra, velocidad de scroll, preferencia de alteraciones y visibilidad de controles se persisten en `localStorage` (`jn-play:stage-preferences`), completamente separadas de los snapshots inmutables.
  - **Estrategia offline:** Los datos musicales provienen de IndexedDB y el shell estático del Service Worker (`vite-plugin-pwa`); no se almacenan datos privados en `Cache API`. No se agregaron nuevas dependencias en Fase 3.3.
- **Equipo, Agenda, Servicios y Asignaciones (Fase 3.4):**
  - **Migración IndexedDB `v2 → v3`:** Se incrementó `CURRENT_DB_VERSION = 3` en `src/infrastructure/idb/db.ts`, conservando los 14 almacenes previos y añadiendo `users` (`by-email`), `memberships` (`by-team`, `by-user`), `perfiles_musicales` (`by-membership`), `services` (`by-team`, `by-fecha`, `by-setlist-version`), `assignments` (`by-service`, `by-membership`, `by-team`) y `participations` (`by-assignment`, `by-membership`, `by-service`).
  - **Repositorios y servicios:** `teamAndServiceRepository.ts`, `teamService.ts` y `agendaService.ts` ejecutan transacciones atómicas para registros locales, perfiles musicales, creación/cancelación de servicios, asignaciones y registro append-only de respuestas en `participations` (actualizando `es_respuesta_vigente`).
  - **Aislamiento y fechas locales:** Todas las consultas y escrituras validan `team_id`; `agendaDates.ts` opera únicamente con fechas locales `YYYY-MM-DD` para evitar desfases de zona horaria.
  - **Limitaciones locales y pendientes:** Sin autenticación ni backend, los integrantes se registran con `origen = 'registro_local'` y `rol = null`, y las respuestas se registran localmente en nombre de la membresía asignada; la seguridad real por sesión, invitaciones y sincronización remota corresponden a Fase 4. No se agregaron nuevas dependencias en Fase 3.4.

### 1.3. Backend y Base de Datos Remota
- **Alternativas evaluadas (consulta documental verificada el `2026-12-16`):**
  1. **Supabase (PostgreSQL + Auth + RLS + Storage + Realtime + RPC):**
     - *Plan Free ($0/mes):* hasta 2 proyectos activos, `50,000 MAUs` en Auth, `500 MB` de base PostgreSQL, `1 GB` en Storage con límite global de `50 MB` por archivo, `5 GB` de database egress + `5 GB` de cached egress, Realtime (`200` conexiones concurrentes y `2M` mensajes/mes).
     - *Limitaciones críticas del Plan Free:* pausa automática tras **1 semana (7 días) de inactividad**, **sin respaldos automáticos ni PITR** (requiere exportación manual con CLI/`pg_dump` o respaldo JSON local en JN PLAY), y SMTP integrado limitado a **2 correos/hora** solo a miembros de organización (obliga a configurar **SMTP propio** para registro/recuperación en producción).
     - *Plan Pro ($25/mes base):* elimina pausa por inactividad, `8 GB` DB, `100 GB` Storage, `250 GB` egress, `100,000 MAUs`, crédito compute de `$10` y respaldos diarios automáticos con retención de 7 días.
     - *Portabilidad:* esquema SQL estándar PostgreSQL, migraciones versionadas en `supabase/migrations/` y aislamiento detrás de `RemoteBackendGateway`.
  2. **Firebase (Spark / Blaze):**
     - *Plan Spark ($0/mes sin tarjeta):* Auth `50,000 MAUs` (Email/Social; sin SMS), Cloud Firestore `1 GiB`, `50,000` lecturas/día, `20,000` escrituras/día, `20,000` borrados/día y `10 GiB`/mes de egress; Hosting `10 GB` y `360 MB`/día; Cloud Functions requiere pasar a Blaze (pago por uso).
     - *Desventaja estructural:* Firestore es NoSQL orientado a documentos; imponer atomicidad multi-entidad (último Administrador, `SetlistVersion` + `SetlistVersionItem`, FK compuesta `Participation ↔ Assignment`, auditoría relacional) resulta más frágil y acopla más la lógica al proveedor.
  3. **Backend propio (Node.js + PostgreSQL + S3 + Auth):**
     - *Ventajas:* control absoluto y cero pausa por inactividad si corre en VPS gestionado.
     - *Desventajas:* requiere construir y operar servidor HTTP, rotación JWT/refresh tokens, correo transaccional, firma de URLs S3 y respaldo continuo desde cero, aumentando costo fijo mensual y superficie de mantenimiento.
- **Recomendación y Selección:** **CONFIRMADA EN CÓDIGO PARA FASE 4: Supabase (`@supabase/supabase-js`)** como mejor ajuste relacional y económico para JN PLAY, manteniendo toda llamada aislada en `src/infrastructure/remote/supabaseGateway.ts` tras `RemoteBackendGateway` y mitigando las restricciones del plan gratuito con respaldos JSON locales (Fase 3.5), SMTP personalizado en producción y migraciones SQL portables. **Pendiente de creación externa del proyecto y configuración de `.env.local` por el propietario.**

### 1.4. Autenticación y Autorización
- **Tecnología:** **Supabase Auth + Row Level Security (RLS) + funciones SQL `SECURITY DEFINER`**.
- **Justificación:** La identidad se gestiona exclusivamente en `auth.users` sin almacenar contraseñas en `public.users`. Las variables de cliente admiten únicamente `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` (bloqueando `service_role` en `src/infrastructure/config/env.ts`). Toda regla crítica (4 roles, membresía `'activa'`, último Administrador activo, consumo único de `Invitation.token_hash`, no autoaprobación de `ChangeProposal` y Bucket privado `'song-resources'` por `team_id`) reside en PostgreSQL (`supabase/migrations/`), con helpers internos encapsulados en el esquema no expuesto `private`.
- **Decisión:** **CONFIRMADA Y DESPLEGADA EN `jn-play-dev` (`aubovgkcyzwoonsyqtcw`, `us-east-1`)** — Verificada en PostgreSQL 17 mediante advisors y prueba transaccional E2E (`ROLLBACK`). Pendiente configuración de **SMTP propio** y **Site URL / Redirect URLs** en Supabase Dashboard para uso del equipo.

### 1.5. Construcción y Hosting (Despliegue)
- **Distinción técnica:** **Vite** compila el paquete estático en `dist/` (`vite build`), y `vite preview` es únicamente un servidor local de evaluación. El alojamiento y despliegue recaen en un proveedor estático con HTTPS obligatorio (requisito de Service Workers y Storage APIs).
- **Configuración preparada:** Se incorporó [vercel.json](file:///C:/Users/LP/.jnmusica/JN-PLAY/vercel.json) para despliegue estático con *fallback* SPA a `/index.html` (excluyendo activos, `/sw.js`, `/workbox-*.js`, `/manifest.json` e íconos) y cabeceras `no-cache` sobre `/sw.js` y `/manifest.json`.
- **Decisión:** **CONFIGURACIÓN ESTÁTICA PREPARADA (`vercel.json`), PENDIENTE DESPLIEGUE EXTERNO POR EL PROPIETARIO** — Requiere vincular el proyecto en Vercel (o equivalente HTTPS estático), definir `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` y añadir su dominio a *Redirect URLs* de Supabase Auth.

### 1.6. PWA: Manifest, Service Worker, Registro, Workbox y `vite-plugin-pwa`
Cada pieza cumple una función distinta y **no son tecnologías equivalentes**:
1. **Web App Manifest (`manifest.json`):** Archivo declarativo JSON con metadatos de instalación de la app (nombre, íconos, `start_url`, `display`, colores). *Estado actual en Fase 1:* existe `manifest.json` en la raíz del proyecto referenciado desde `index.html`.
2. **Service Worker (Service Worker API):** Script que el navegador ejecuta en segundo plano, separado de la pestaña web, actuando como proxy programable de red para precaché de activos estáticos y operación offline del shell. **Regla de seguridad:** el Service Worker **no** debe guardar datos privados de usuarios o equipos en cachés públicas (`Cache API`); los datos privados residen únicamente en IndexedDB.
3. **Registro del Service Worker:** Código en la aplicación cliente (por ejemplo `navigator.serviceWorker.register(...)` o el módulo virtual `virtual:pwa-register` provisto por `vite-plugin-pwa`) que registra el worker y gestiona ciclos de actualización (`onNeedRefresh`, `onOfflineReady`). *Estado actual:* no implementado aún (existe comentario marcador en `index.html`).
4. **Workbox:** Conjunto de librerías oficiales de Chrome/Google (`workbox-precaching`, `workbox-routing`, `workbox-strategies`, `workbox-window`, etc.) que implementan patrones probados de precaché y enrutamiento dentro de un Service Worker.
5. **`vite-plugin-pwa`:** Plugin de compilación para Vite que integra la generación/inyección del Web App Manifest y genera o compila el Service Worker apoyándose en Workbox bajo dos estrategias: `generateSW` (generación automática para precaché estándar) o `injectManifest` (Service Worker personalizado manteniendo el manifiesto de precaché `self.__WB_MANIFEST`).
- **Decisión:** **CONFIRMADA EN FASE 3.1 (`vite-plugin-pwa ^2.0.0`, estrategia `generateSW`)** — `manifest.json` e íconos en `public/icons/` + `public/favicon.ico`; `vite-plugin-pwa` genera `dist/sw.js` con Workbox precacheando únicamente activos estáticos del shell (`globPatterns: ['**/*.{js,css,html,ico,png,svg}']` y `navigateFallback: 'index.html'`), sin caché de API ni datos privados. El registro se ejecuta de forma segura en `src/infrastructure/pwa/registerSw.ts`.

---

## 2. Alternativas Evaluadas y Estado por Categoría

| Aspecto | Opciones consideradas | Estado / Criterio |
|---|---|---|
| **Estilos CSS** | CSS personalizado con variables vs Tailwind CSS | **CONFIRMADA:** CSS personalizado sin Tailwind (requisito de Fase 1). |
| **Enrutamiento** | React Router v7 (Library/SPA Mode vs Framework Mode) vs estado de navegación mínimo con hash | **CONFIRMADA PARA FASE 3.1 (sin librería externa):** Navegación principal de 5 secciones (`Inicio`, `Canciones`, `Setlists`, `Agenda`, `Equipo`) implementada con estado React sincronizado con `window.location.hash` (`src/ui/navigation.ts`). Se pospone evaluar `react-router` v7 (modo Library/SPA) para fases posteriores si crecen rutas anidadas con parámetros. |
| **Formularios** | React Hook Form vs Formik vs formularios controlados nativos | **PENDIENTE DE INVESTIGACIÓN** (no instalado en Fase 1). |
| **Testing** | **Runner:** Vitest vs Jest \| **Entorno DOM:** `jsdom` vs `happy-dom` / Browser Mode \| **Utilidades UI:** React Testing Library | **CONFIRMADA (herramientas complementarias, no rivales):** En `package.json` de Fase 1 ya están configurados conjuntamente **Vitest** (test runner) + **`jsdom`** (entorno DOM) + **React Testing Library** (`@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`). Jest sería alternativa al runner Vitest, mientras que React Testing Library funciona sobre ambos. |
| **Almacenamiento local** | IndexedDB (`idb` vs `Dexie.js`) vs `localStorage` | **IndexedDB elegido como estándar web**; selección entre `idb` y `Dexie.js` **PENDIENTE DE INVESTIGACIÓN**. |
| **Hosting** | Proveedores estáticos/CDN (Cloudflare Pages, Vercel, Netlify, GitHub Pages) | **SIN DEFINIR** (Vite solo construye el bundle `dist/`, no aloja). |

---

## 3. Decisiones Confirmadas

1. **React + TypeScript + Vite** — Stack base implementado en Fase 1.
2. **Sin Tailwind CSS** — Estilos propios con variables CSS.
3. **Paleta oficial:** `#050505`, `#FFFFFF`, `#004DA8`, `#AA0E1B`.
4. **TypeScript en modo estricto** — Configurado en `tsconfig.json`.
5. **Git con rama `main` y `.gitignore`** — Repositorio inicializado en Fase 1.
6. **Stack de pruebas:** Vitest + `jsdom` + React Testing Library (`@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`) configurado en Fase 1.
7. **Sin bases de datos, autenticación ni almacenamiento remoto en Fase 1 y Fase 2.**
8. **Sin credenciales ni `.env` con secretos.**
9. **Web App Manifest inicial (`manifest.json` en raíz)** creado en Fase 1.
10. **Principio arquitectónico *offline-first* sin sobrescrituras silenciosas:** Sin *último cambio ganador*; uso obligatorio de `revision_base`, cola local `PendingSyncOperation` y `SyncConflict` desde la Fase 3, manteniendo datos privados fuera de cachés públicas del Service Worker.

---

## 4. Recomendaciones Pendientes de Aprobación

1. **Librería envolvente de IndexedDB:** Evaluar `idb` (ligera, cercana a la API nativa) frente a `Dexie.js` (consultas, índices y esquema declarativo más expresivos).
2. **Enrutamiento SPA en Fase 3:** Evaluar React Router v7 en modo Library/SPA frente a alternativas ligeras de SPA según necesidades de navegación offline.
3. **Backend y Storage remoto para Fase 4:** Comparar Supabase frente a backend propio (Node.js + PostgreSQL) u otras opciones tras consultar documentación oficial y límites reales.
4. **Proveedor de hosting estático:** Comparar plataformas estáticas con HTTPS y fallback SPA tras consultar condiciones oficiales vigentes.
5. **Estrategia de Service Worker con `vite-plugin-pwa`:** Evaluar `generateSW` vs `injectManifest` para precaché exclusivo del shell estático.
6. **Alcance de la biblioteca musical por `Team`:** Confirmado el aislamiento por equipo como recomendación principal; mantener como decisión futura si existirá catálogo público compartible.

---

## 5. Pendientes de Investigación

1. **Comparativa práctica `idb` vs `Dexie.js`** con transacciones de `PendingSyncOperation`, `SyncConflict` y manejo de `QuotaExceededError`.
2. **Límites, precios y políticas vigentes** de Supabase y proveedores alternativos de backend/hosting (sin consultar aún).
3. **Comportamiento real de `StorageManager.persist()` y cuotas de IndexedDB** en navegadores móviles objetivo (Chrome Android, Safari iOS).
4. **Protocolo concreto de sincronización diferencial y resolución asistida de conflictos** para arreglos musicales (`SongSection`, `SectionLine`, `ChordPlacement`) y `SetlistDraftItem`.

---

## 6. Fuentes Oficiales Consultadas

*(Todas las fuentes siguientes fueron verificadas y corresponden exactamente al tema descrito. Fecha real de consulta: **2026-12-16**).*

- **MDN — Storage quotas and eviction criteria (`StorageManager.estimate()`, `persist()`, `QuotaExceededError`):**  
  https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
- **MDN — IndexedDB API:**  
  https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API
- **MDN — Web App Manifest:**  
  https://developer.mozilla.org/en-US/docs/Web/Manifest
- **MDN — Service Worker API:**  
  https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API
- **GitHub — `vite-plugin-pwa` (documentación oficial del plugin):**  
  https://github.com/vite-pwa/vite-plugin-pwa
- **Chrome for Developers — Workbox:**  
  https://developer.chrome.com/docs/workbox/
- **Vite — Deploying a Static Site:**  
  https://vite.dev/guide/static-deploy.html
- **React Router — Documentación oficial (fusión React Router v7 / Remix):**  
  https://reactrouter.com/
- **Vitest — Test Environment (`jsdom` / Browser Mode):**  
  https://vitest.dev/guide/environment.html
- **Testing Library — React Testing Library:**  
  https://testing-library.com/docs/react-testing-library/intro/

### Fuentes Pendientes de Consulta
- Documentación de límites, precios y planes de **Supabase**, **Firebase** y proveedores de hosting (**Cloudflare Pages**, **Vercel**, **Netlify**, **GitHub Pages**): *No consultadas aún en Fase 2; no se realizan estimaciones ni afirmaciones sobre sus cuotas.*
- Documentación y benchmarks de **`idb`** y **`Dexie.js`**: *Pendiente para evaluación técnica previa a la Fase 3.*

---

## 7. Estado Resumido de Decisiones

| Categoría | Estado |
|-----------|--------|
| Arquitectura frontend (React + TS + Vite) | **CONFIRMADA** |
| Testing (Vitest + `jsdom` + React Testing Library) | **CONFIRMADA** |
| Almacenamiento local (IndexedDB como tecnología / librería por elegir) | **PARCIALMENTE CONFIRMADA / PENDIENTE INVESTIGACIÓN** |
| PWA (Manifest creado / Service Worker y `vite-plugin-pwa` pendientes) | **PARCIALMENTE CONFIRMADA / PENDIENTE FASE 3** |
| Enrutamiento SPA (React Router v7 modo SPA u otro) | **PENDIENTE DE APROBACIÓN** |
| Backend, base de datos remota y autenticación | **SUPABSE SELECCIONADO Y ADAPTADO EN CÓDIGO/SQL — PENDIENTE PROYECTO EXTERNO** |
| Hosting y despliegue estático | **CONFIGURACIÓN `vercel.json` PREPARADA — PENDIENTE DESPLIEGUE EXTERNO HTTPS** |
| Migración IndexedDB `v3 → v4` (`announcements`, `notifications`, `audit_logs`) y formato de respaldo JSON `jn-play-backup` v1 con verificación `SHA-256` | **IMPLEMENTADA (Fase 3.5)** |

### 7.2. Decisiones Conservadoras de Producto Adoptadas en Fase 4 (Mínimo Privilegio)
1. **No autoaprobación de propuestas (`allowDirectorSelfApproval = false`):** Un autor no puede aprobar ni rechazar su propia `ChangeProposal` (aplicado en cliente y en `rpc_review_change_proposal`).
2. **Alcance estricto del rol `Líder`:** Sin permisos administrativos ni de edición de repertorio/servicios por defecto; colabora en setlists únicamente cuando recibe `SetlistCollaborator` explícito.
3. **Publicación oficial exclusiva de `Director musical`:** `rpc_publish_setlist_version` y `rpc_review_change_proposal` quedan reservadas al `Director musical` activo; el `Administrador` no sustituye automáticamente la dirección musical, conservando en cambio `rpc_restore_setlist_official`, gestión de membresías, equipo, servicios y respaldos.
4. **Respaldos JSON completos con sesión remota vinculada:** Exportación y restauración completa del espacio de trabajo restringidas a `Administrador` activo cuando existe contexto remoto vinculado.
5. **Uso de la skill *Ponytail*:** Activa (`v5.4.0`) durante la reconstrucción de la experiencia de cuentas, equipos, invitaciones y sincronización automática.

### 7.3. Decisiones de Reconstrucción UX — Cuentas, Equipos, Invitaciones y Sincronización Automática (2026-12-18)
1. **Un solo uso en `rpc_accept_invitation` + `rpc_preview_invitation` para UX sin falsos errores:** Se mantiene `rpc_accept_invitation` estrictamente de un solo uso y rechazo ante reenvíos directos; se añade `rpc_preview_invitation(p_token_hash)` (`SECURITY DEFINER`, `search_path = ''`, exponiendo solo metadatos públicos seguros) para que el cliente distinga de antemano entre invitación válida, vencida, cancelada, ya usada por el mismo usuario (`used_by_me`), usada por otro (`used_by_other`) o usuario ya activo (`already_active`).
2. **Visibilidad RLS de equipos con membresía o solicitud pendiente:** `teams_select_active_member` permite leer la fila del equipo a miembros con estado `pendiente` o solicitantes con `join_requests` en curso para evitar que `listMyTeamsAndMemberships()` descarte equipos recién solicitados. `rpc_list_team_governance` y `rpc_list_my_join_requests` entregan nombres reales y estado actualizado sin depender del cursor de sincronización local.
3. **Flujo basado en enlace (`?invite=`) con persistencia entre registro y confirmación de correo:** El parámetro `?invite=` se normaliza en `extractInvitationToken` y se resguarda en `localStorage` (`pendingInvite.ts`), pasándose en `emailRedirectTo` durante `signUp` para sobrevivir registro, verificación de correo y recargas.
4. **Sincronización automática transparente sin LWW:** `AppShell` ejecuta la sincronización en segundo plano al autenticar, al cambiar a red `online` y tras ediciones locales con debouncing, mostrando estados en lenguaje cotidiano (`Al día`, `Sin conexión`, `Sincronizando...`, `Cambios pendientes`, `No se pudo sincronizar`). La resolución de conflictos conserva explícitamente el flujo manual sin *último cambio ganador*.

### 7.1. Formato de Respaldo Local y Restauración Atómica (Fase 3.5)
- **Alcance del respaldo (`jn-play-backup` v1):** Exporta los 23 almacenes de IndexedDB v4 (incluidos `pending_sync_operations`, `announcements`, `notifications` y `audit_logs`) más la lista blanca de preferencias locales de presentación (`stage_preferences`), registrando `format_version`, `schema_version`, conteos por almacén y resumen `SHA-256` mediante Web Crypto API (`crypto.subtle.digest` con degradación explícita si el contexto carece de Web Crypto).
- **Exclusiones:** No respalda credenciales remotas inexistentes, no vuelca claves arbitrarias de `localStorage` y no respalda activos de `Cache API` del Service Worker.
- **Restauración atómica:** Valida sintaxis JSON, versión compatible (`1 <= schema_version <= 4`), huella `SHA-256` (cuando esté presente) e integridad referencial cruzada completa antes de abrir una transacción única `readwrite` sobre los 23 almacenes; exige descarga previa de respaldo de seguridad y confirmación explícita en dos pasos, registrando `respaldo_restaurado` en `AuditLog` dentro de la misma transacción.

---

## 7.4. Perfil y actividad personal

La sección Perfil reutiliza la membresía activa y los datos de IndexedDB. La edición de identidad y fotografía requiere conexión. Las fotografías se almacenan en el bucket privado `profile-photos`, con rutas y políticas vinculadas al identificador de Auth.

La instancia de desarrollo carece de tablas publicadas en Realtime. La aplicación recupera novedades mediante la sincronización incremental periódica y al reconectar. Las lecturas se registran por membresía en `notification_reads`. Los disparadores del servidor generan avisos idempotentes para cambios de actividad.

## 8. Riesgos Técnicos y Mitigaciones

| Riesgo | Probabilidad | Impacto | Mitigación |
|--------|-------------|---------|------------|
| **Evicción o pérdida de almacenamiento local (`best-effort`)** | Media | Alta | Monitorear con `StorageManager.estimate()`, solicitar `persist()` cuando proceda, alertar sobre `PendingSyncOperation` sin subir, ofrecer exportación JSON local y respaldar en servidor en Fase 4. |
| **Desbordamiento de cuota (`QuotaExceededError`) por audios/PDFs** | Media | Media | Descarga offline selectiva por recurso (`SongResource`), verificación de cuota antes de guardar blobs y liberación guiada de archivos locales re-descargables. |
| **Exposición de datos privados en caché pública del Service Worker** | Baja | Crítica | Política estricta: Service Worker solo cachea activos estáticos del shell; datos de equipos y tokens nunca entran en `Cache API`, solo en IndexedDB con limpieza al cerrar sesión. |
| **Conflictos concurrentes al sincronizar ediciones offline** | Alta | Alta | Prohibir *último cambio ganador*; exigir `revision_base` en `PendingSyncOperation` y conservar local + remoto + base en `SyncConflict` para resolución explícita y auditada. |
| **Acoplamiento prematuro a un proveedor backend** | Media | Alta | Aislar acceso a datos detrás de repositorios/servicios compatibles con el modelo normalizado de 27 entidades de dominio. |
| **Elección inadecuada entre `idb` y `Dexie.js`** | Media | Media | Prototipar transacciones de cola offline e índices compuestos antes de iniciar los módulos de la Fase 3. |
