# JN PLAY - BITÁCORA v0.2

**Versión:** 0.2  
**Estado:** CORRECCIÓN DOCUMENTAL v0.2 COMPLETADA — PENDIENTE DE REVISIÓN INDEPENDIENTE POSTERIOR (Fase 2)  
**Última actualización:** 2026-12-16

## Historial de Cambios

| Versión | Fecha | Resumen de cambios |
|---------|-------|--------------------|
| 0.1 | 2026-12-11 | Registro inicial de la Fase 2 (con inconsistencias de conteos, numeración y auditoría pendiente). |
| 0.2 | 2026-12-16 | Corrección de conteos (5 documentos, 29 entidades), separación estricta entre hallazgos detectados, correcciones aplicadas y validaciones comprobadas; corrección de numeración, encabezados y ortografía; registro de auditoría cruzada real de los 24 puntos obligatorios más 2 puntos adicionales de seguridad y rigor técnico. |
| 0.2 (Fase 3.1) | 2026-12-16 | Registro de implementación de la Fase 3.1: arquitectura modular (`domain`, `application`, `infrastructure`, `ui`), selección de `idb`, `fake-indexeddb` y `vite-plugin-pwa`, esquema IndexedDB v1, solución puente `created_by: null` sin identidades falsas, biblioteca de canciones con arreglos y transposición, pruebas y pendientes. |
| 0.2 (Fase 3.2) | 2026-12-16 | Registro de implementación de la Fase 3.2: migración IndexedDB `v1 → v2`, módulo funcional de Setlists, snapshots musicales inmutables (`estado_publicacion: 'instantanea_local'`), borradores desde versiones, tipos preparados de colaboración sin simulación multiusuario y ampliación de pruebas. |
| 0.2 (Fase 3.3) | 2026-12-16 | Registro de implementación de la Fase 3.3: Modo escenario sobre snapshots inmutables, `SongSheet` adaptable sin cortes horizontales, autodesplazamiento con `prefers-reduced-motion`, capacidades `Fullscreen`/`Wake Lock`, preferencias locales y pruebas automatizadas. |
| 0.2 (Fase 3.4) | 2026-12-16 | Registro de implementación de la Fase 3.4: migración IndexedDB `v2 → v3`, módulos locales de Equipo, Integrantes, Perfiles musicales, Agenda, Servicios, Asignaciones y Participaciones con historial, y pruebas integradas. |
| 0.2 (Fase 3.5) | 2026-12-16 | Registro de implementación de la Fase 3.5: migración IndexedDB `v3 → v4`, Comunicaciones locales (`Announcement`, `Notification` idempotente), Administración del equipo local, Auditoría *append-only* (`AuditLog`) y Respaldos JSON con verificación `SHA-256` y restauración atómica. |
| 0.2 (Fase 4) | 2026-12-16 | Selección documentada de Supabase, migraciones SQL `0001..0004` con RLS y Storage privado, migración IndexedDB `v4 → v5`, adaptador `@supabase/supabase-js`, autenticación/invitaciones/gobernanza, motor de sincronización idempotente, resolución de conflictos sin LWW, recursos musicales y asistente de migración local→remoto (pendiente provisión de proyecto externo / Docker). |
| 0.2 (Auditoría Fase 4) | 2026-12-16 | Corrección de seguridad y sincronización mediante migraciones nuevas `20261216000500` y `20261216000600` (sin alterar `20261216000100..20261216000400`): `SET search_path = ''` y revocación `PUBLIC`/`anon` en 18 `SECURITY DEFINER` + 3 triggers, identidad desde `auth.users`, privilegios por columna (`users`, `teams`, `notifications`), bloqueo de escritura directa en `sync_conflicts`, eliminación de `FOR ALL` solapadas, filtro de notificaciones privadas en `rpc_sync_pull_changes`, manejadores reales en `rpc_sync_push_batch` (`rejected_unsupported` + `persisted: true` requerido en cliente) y persistencia real de decisiones en `rpc_resolve_sync_conflict`. |
| 0.2 (Finalización Fase 4) | 2026-12-16 | Despliegue en `jn-play-dev` (`20261216204808`, `20261216205040`, `20261216205051`), verificación PostgreSQL 17 en vivo (advisors y prueba transaccional E2E multiusuario), paridad de pull 2 dispositivos, subida/descarga de `SongResource`, ordenamiento topológico determinista en ráfagas del mismo milisegundo, gobernanza completa en UI (setlists, equipo, agenda, backups, Categoría 3), navegación por secciones en Modo Escenario y `vercel.json`. |
| 0.2 (Hallmark) | 2026-12-17 | Rediseño previo bajo **Hallmark** (Grid + Refract) y limpieza estática inicial. |
| 0.2 (MMW v1.0) | 2026-12-17 | **Modern Musical Workspace · Design System v1.0:** capa compartida en `src/styles/design-system.css` + `src/ui/design-system/`, rediseño integral de las 12 pantallas y formularios con listas separadas (`ListRow`), portadas *spotlight*, selector cromático `MusicalKeyPicker`, diálogos nativos, auditoría visual en navegador (`1280×800` y `390×844`), corrección de herencia oscura/clara y [DISENO_VISUAL_JN_PLAY.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/docs/DISENO_VISUAL_JN_PLAY.md). |
| 0.2 (Stitch v2.0) | 2026-12-18 | **Stitch Design System v2.0:** implementación del prototipo oficial de Google Stitch (`docs/stitch_jn_play_ux_redesign/`) en `index.html`, `src/styles/*`, `src/ui/design-system/*` (iconografía SVG offline `AppIcon`, `UnderlineTabs`, `.st-filter-strip`, `.st-avatar`) y pantallas/navegación móvil + escritorio, preservando el 100% de lógica, permisos, IndexedDB, Supabase y Modo Escenario. |
| 0.2 (UX Cuentas y Equipos) | 2026-12-18 | **Reconstrucción de Cuentas, Equipos, Invitaciones y Sincronización:** diagnóstico real en `jn-play-dev` y corrección integral mediante migración aditiva `20261218000100_invitation_preview_and_team_visibility.sql` (`rpc_preview_invitation`, `rpc_list_team_governance`, `rpc_list_my_join_requests`, visibilidad RLS de equipos pendientes y nombres reales de solicitantes), normalización/persistencia de `?invite=` (`pendingInvite.ts`, `emailRedirectTo`), separación de `Mi cuenta` / `Equipo` / `Sincronización`, hoja `Invitar integrante` con enlace copiable/compartible, bandeja `Solicitudes pendientes` en `Equipo`, sincronización automática en segundo plano, guía [GUIA_RAPIDA_CUENTAS_Y_EQUIPOS.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/docs/GUIA_RAPIDA_CUENTAS_Y_EQUIPOS.md) y batería de pruebas para los Escenarios 1–8. |

---

## 1. Inicio de la Fase 2
- **Fecha:** 2026-12-11
- **Usuario:** LP
- **Descripción:** Inicio de la Fase 2 — Documentación de arquitectura, especificación funcional, modelo de datos normalizado y decisiones técnicas. Fase exclusivamente documental, sin implementación de código nuevo ni modificaciones a archivos de código, configuración o dependencias.

## 2. Estado Base Heredado de la Fase 1
- **Fecha de verificación inicial:** 2026-12-11
- **Hechos constatados en el repositorio (`JN-PLAY`):**
  - Entorno documentado: Windows, Node.js v24.15.0, npm 12.0.2, Git 2.55.0.windows.3.
  - Proyecto base React + TypeScript + Vite (`package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`).
  - Paleta oficial: `#050505`, `#FFFFFF`, `#004DA8`, `#AA0E1B`.
  - Git con rama `main`, `.gitignore` y 2 commits históricos de Fase 1 (`41a9c93` y `33be52b`).
  - Stack de pruebas instalado en `package.json`: Vitest + `jsdom` + React Testing Library (`@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`).
  - `manifest.json` presente en la raíz del proyecto e íconos en `public/icons/`.
  - Sin bases de datos, autenticación, almacenamiento remoto, credenciales ni `.env` con secretos.
  - *Nota de rigor:* Las pruebas de Fase 1 (5/5), `typecheck` y `build` fueron registradas como ejecutadas en la sesión del 2026-12-11; durante la Fase 2 documental no se ha modificado código fuente ni se ha ejecutado despliegue.

## 3. Trabajo Documental Realizado (5 Documentos)

1. **[DOCUMENTO_MAESTRO.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/DOCUMENTO_MAESTRO.md)** — `v0.1` (2026-12-11) → **`v0.2` (2026-12-16)**
   - Visión general, objetivos, alcance real de Fase 1, arquitectura, identidad visual, plan de fases alineado con *offline-first* desde el inicio de Fase 3, estado actual y enlaces.
2. **[ESPECIFICACION_FUNCIONAL.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/ESPECIFICACION_FUNCIONAL.md)** — `v0.1` (2026-12-11) → **`v0.2` (2026-12-16)**
   - Especificación de los 9 módulos funcionales, unificación de los 4 roles de equipo + `SetlistCollaborator` por setlist, matriz de permisos de 12 dimensiones, flujo completo de incorporación y membresías, colaboración *append-only* y estrategia *offline-first* en 3 categorías.
3. **[MODELO_DATOS.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/MODELO_DATOS.md)** — `v0.1` (2026-12-11) → **`v0.2` (2026-12-16)**
   - Modelo normalizado de **29 entidades** (**27 entidades de dominio y auditoría + 2 entidades técnicas de sincronización offline**), 4 diagramas ER conceptuales, cardinalidades, reglas de integridad verificables, índices conceptuales, enums oficiales, ciclos de vida y modelo *offline-first*.
4. **[DECISIONES_TECNICAS.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/DECISIONES_TECNICAS.md)** — `v0.1` (2026-12-11) → **`v0.2` (2026-12-16)**
   - Decisiones confirmadas, pendientes de aprobación y pendientes de investigación; análisis corregido de IndexedDB/Storage API, PWA (`Manifest`, Service Worker, registro, Workbox, `vite-plugin-pwa`), React Router v7/Remix, categorías de Testing, construcción vs hosting, riesgos y fuentes oficiales verificadas el 2026-12-16.
5. **[BITACORA.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/BITACORA.md)** *(este documento)* — `v0.1` (2026-12-11) → **`v0.2` (2026-12-16)**
   - Trazabilidad real del trabajo documental, hallazgos de auditoría, correcciones efectuadas, resultados de la auditoría cruzada de 24+ puntos y pendientes abiertos.

## 4. Hallazgos Detectados en v0.1 y Correcciones Realizadas en v0.2

### 4.1. Hallazgos Arquitectónicos y de Modelo de Datos (Corregidos)
1. **Relación directa `Equipo 1:N Miembro`:** Contradecía el requisito multi-equipo. **Corrección:** Se separó en `User`, `Team` y `Membership`, vinculando `PerfilMusical` a `Membership` para permitir instrumentos y funciones distintas por equipo.
2. **Modelo de incorporación incompleto y secreto en claro:** `Invitación` mezclaba `aceptada: boolean` con enum, almacenaba `codigo` en claro y carecía de flujo para solicitudes sin invitación, suspensión, retirada voluntaria y revocación. **Corrección:** Se definieron `Invitation` (con `token_hash` y enum único `estado`) y `JoinRequest` (con `invitation_id` opcional), diferenciando quién invitó, quién solicitó, quién aprobó y quién se incorporó, más los 5 estados de `Membership`.
3. **Versiones de setlists con FK errónea:** `Setlist` apuntaba a `Setlist` y `Versión de Setlist` mezclaba ítems con versiones. **Corrección:** Rediseño completo `Setlist` → `SetlistVersion` → `SetlistVersionItem`, añadiendo `SetlistDraftItem` independiente para borradores, `version_vigente_id` en `Setlist`, `version_anterior_id` acíclica dentro del mismo setlist/equipo, publicación atómica e inmutabilidad total de instantáneas.
4. **Modelo musical insuficiente:** `Acorde` dependía de `numero_puerta`, no representaba letras ni transposición completa ni recursos adjuntos ni etiquetas. **Corrección:** Se diseñó `Song` → `Arrangement` → `SongSection` → `SectionLine` → `ChordPlacement` (con `raiz`, `calidad`, `extensiones`, `alteraciones`, `bajo_raiz`), más `SongResource`, `Tag` y `SongTag`, adoptando biblioteca aislada por `Team`.
5. **Ausencia de `Service`:** Los servicios/ensayos estaban implícitos sin entidad propia y la cancelación afectaba al `Setlist`. **Corrección:** Se incorporó `Service` con referencia concreta a `SetlistVersion`, desacoplando su cancelación del estado del `Setlist`.
6. **Inconsistencias en `Assignment` y `Participation`:** `Assignment` apuntaba a `Setlist` en vez de `Service` y `Participation` tenía un booleano `conservada` redundante. **Corrección:** `Assignment` pertenece a `Service` y `Membership`; `Participation` exige coincidencia exacta de `membership_id`, `service_id` y `team_id`, conserva historial (`es_respuesta_vigente`) y la vigencia tras cancelación se deriva de `Service.estado`.
7. **Falta de entidades para colaboración en setlists:** **Corrección:** Se incorporaron `SetlistCollaborator`, `ChangeProposal` (con `revision_borrador_base`, objetivo, `valor_anterior` y `valor_propuesto`) y `ProposalDecisionEvent` (*append-only*).
8. **Entidades faltantes en listas/diagramas:** `Anuncio` (`Announcement`) no aparecía en la lista de 12 entidades de la bitácora v0.1 y faltaban `Notification` y `AuditLog`. **Corrección:** Incorporadas en la especificación, diagramas ER, cardinalidades y permisos.

### 4.2. Hallazgos Funcionales, Offline-First, Técnicos y de Bitácora (Corregidos)
9. **Esquemas de roles mezclados:** Se mencionaban 4 roles globales junto con "Director, Colaborador e Integrante". **Corrección:** Se unificaron los 4 roles en `Membership.rol` (`Administrador`, `Director musical`, `Líder`, `Integrante`), tratando a `SetlistCollaborator` como autorización específica por setlist, junto con matriz de permisos de 12 dimensiones.
10. **Contradicción en estrategia *offline-first*:** `MODELO_DATOS.md` v0.1 proponía *último cambio ganador*, contradiciendo la prohibición de sobrescrituras silenciosas. **Corrección:** Eliminado *último cambio ganador*; introducidas `PendingSyncOperation` y `SyncConflict`, clasificación en 3 categorías de operación, exigencia de conexión para operaciones sensibles y separación estricta entre caché estática del Service Worker e IndexedDB privada.
11. **Plan de fases contrario a *offline-first*:** Fases 3 y 4 v0.1 dejaban *offline-first* para el final. **Corrección:** La Fase 3 inicia con la capa IndexedDB *sync-ready*, `revision_base`, cola de operaciones y Service Worker de shell estático junto con los módulos funcionales, dejando backend, auth y sincronización remota para la Fase 4.
12. **Imprecisiones en `DECISIONES_TECNICAS.md`:** Cuotas fijas inventadas para IndexedDB, mezcla de conceptos PWA, React Router vs Remix presentados como independientes, categorías mezcladas en Testing, expresión errónea "Vite deploy" y fuentes sin fecha real de consulta. **Corrección:** Todo corregido y verificado contra documentación oficial consultada el `2026-12-16`.
13. **Errores internos en `BITACORA.md` v0.1:** Afirmaba "13 documentos" en §4.1 y "12 entidades", prometía 24 puntos de auditoría pero solo listaba 14 con `✓` engañosos bajo un título "Pendiente", tenía numeración duplicada (`## 5`, `### 5.1`, `## 6`, `## 6`) y faltas ortográficas. **Corrección:** Todo corregido en esta versión `v0.2`.

## 5. Estado de Decisiones y Pendientes

### 5.1. Decisiones Documentales Confirmadas en Fase 2 (Pendientes de Revisión Independiente)
1. 5 documentos de diseño versionados en `v0.2` con terminología y conteos unificados.
2. Modelo normalizado de **29 entidades** (`27 de dominio/auditoría + 2 técnicas de sincronización offline`).
3. Cuatro roles globales de equipo en `Membership.rol` + `SetlistCollaborator` por setlist.
4. Biblioteca musical aislada por `Team` como arquitectura base recomendada.
5. Estrategia *offline-first* sin sobrescrituras silenciosas, con `PendingSyncOperation` y `SyncConflict`.
6. Plan de fases con persistencia local *sync-ready* desde el inicio de la Fase 3.

### 5.2. Decisiones de Producto Pendientes de Aprobación Humana
1. ¿Puede el `Director musical` aprobar sus propias `ChangeProposal`?
2. Alcance operativo exacto del rol `Líder` frente a `Director musical` e `Integrante` (creación/edición de canciones, servicios y propuestas sin `SetlistCollaborator`).
3. ¿Puede el `Administrador` publicar `SetlistVersion` o aprobar propuestas musicales cuando no hay `Director musical` activo?
4. Alcance de exportación de repertorio para `Director musical` y evaluación futura de catálogo público compartido entre equipos.

### 5.3. Pendientes de Investigación Técnica (Previos a Implementación en Fases 3 y 4)
1. Comparativa práctica `idb` vs `Dexie.js` (transacciones, índices compuestos y manejo de `QuotaExceededError`).
2. Comportamiento real de `StorageManager.persist()` y cuotas en navegadores móviles objetivo (Android/iOS).
3. Selección de librería de enrutamiento SPA (p. ej. React Router v7 en modo Library/SPA vs alternativas) y de formularios.
4. Evaluación de estrategia `generateSW` vs `injectManifest` en `vite-plugin-pwa`.
5. Consulta oficial de límites, precios y condiciones de Supabase, alternativas de backend y proveedores de hosting estático.

## 6. Auditoría Cruzada v0.2 (Comprobación Documental)

*Nota metodológica:* Esta auditoría verifica **consistencia y completitud entre los cinco documentos en v0.2**. No certifica funcionamiento en tiempo de ejecución (no hay código de Fases 3–4 implementado todavía) ni aprueba automáticamente la Fase 2.

### 6.1. Puntos de Verificación Obligatorios (24 puntos)

| # | Criterio auditado | Resultado documental | Observación / trazabilidad |
|---|---|---|---|
| 1 | Los 9 módulos están representados por conceptos de datos suficientes | **VERIFICADO EN DOCS** | Módulos 1–9 trazados a las 29 entidades en `MODELO_DATOS.md` y `ESPECIFICACION_FUNCIONAL.md`. |
| 2 | Todos los procesos tienen sus entidades y relaciones necesarias | **VERIFICADO EN DOCS** | Incorporación, repertorio, setlists/versiones, propuestas, servicios, asignaciones, comunicaciones y sync cubiertos. |
| 3 | No existen relaciones de cardinalidad contradictorias | **VERIFICADO EN DOCS** | Eliminada `Equipo 1:N Miembro`; corregidas `SetlistVersion`, `Service`, `Assignment` y `Participation`. |
| 4 | Un usuario puede pertenecer a varios equipos | **VERIFICADO EN DOCS** | `User 1:N Membership N:1 Team`. |
| 5 | Rol y estado de membresía son independientes | **VERIFICADO EN DOCS** | `Membership.rol` y `Membership.estado` separados; solo `'activa'` habilita permisos. |
| 6 | Los perfiles musicales son independientes de los permisos | **VERIFICADO EN DOCS** | `PerfilMusical` ligado a `Membership`, sin impacto en autorización. |
| 7 | Invitaciones y solicitudes de ingreso tienen ciclo de vida completo | **VERIFICADO EN DOCS** | `Invitation` (`token_hash`, enum único) + `JoinRequest` + estados `'pendiente'`, `'activa'`, `'suspendida'`, `'retirada'`, `'revocada'`. |
| 8 | Los servicios tienen entidad propia | **VERIFICADO EN DOCS** | Entidad `Service` definida con todos los campos y auditoría. |
| 9 | Asignaciones y participaciones corresponden al mismo integrante | **VERIFICADO EN DOCS** | Invariante `Participation.membership_id == Assignment.membership_id`, mismo `Service` y `Team` *(implementación pendiente en Fases 3–4)*. |
| 10 | La cancelación de un servicio no modifica el setlist | **VERIFICADO EN DOCS** | `Service.estado = 'cancelado'` conserva `Assignment`/`Participation` y no altera `Setlist` ni `SetlistVersion`. |
| 11 | Las versiones publicadas son inmutables | **VERIFICADO EN DOCS** | `SetlistVersion` y `SetlistVersionItem` inmutables; borradores en `SetlistDraftItem`. |
| 12 | El puntero de versión vigente referencia la entidad correcta | **VERIFICADO EN DOCS** | `Setlist.version_vigente_id` apunta a `SetlistVersion`. |
| 13 | Los elementos de cada versión representan un snapshot completo | **VERIFICADO EN DOCS** | `SetlistVersion.snapshot_completo` y `SetlistVersionItem.snapshot_contenido_musical`. |
| 14 | Las propuestas y sus revisiones conservan historial | **VERIFICADO EN DOCS** | `ChangeProposal` + `ProposalDecisionEvent` (*append-only*); pendiente decisión humana sobre autoaprobación del Director. |
| 15 | Los colaboradores tienen permisos específicos por setlist | **VERIFICADO EN DOCS** | `SetlistCollaborator` por setlist sin crear quinto rol global. |
| 16 | La biblioteca permite almacenar letras y acordes de manera estructurada | **VERIFICADO EN DOCS** | `Song` → `Arrangement` → `SongSection` → `SectionLine` → `ChordPlacement`. |
| 17 | La transposición es viable según el modelo musical | **VERIFICADO EN DOCS** | `raiz`, `calidad`, `extensiones`, `alteraciones`, `bajo_raiz` + `tonalidad_base` y `preferencia_alteraciones`; eliminado `numero_puerta`. |
| 18 | Los recursos adjuntos tienen representación | **VERIFICADO EN DOCS** | Entidad `SongResource` vinculada a `Song` y opcionalmente a `Arrangement`. |
| 19 | Los enums coinciden con los ciclos de vida descritos | **VERIFICADO EN DOCS** | Todos los enums de §7 de `MODELO_DATOS.md` coinciden con `ESPECIFICACION_FUNCIONAL.md` y §8 de `MODELO_DATOS.md`. |
| 20 | La estrategia offline no utiliza sobrescrituras silenciosas | **VERIFICADO EN DOCS** | Eliminado *último cambio ganador*; `PendingSyncOperation` (`revision_base`) + `SyncConflict` + `AuditLog`. |
| 21 | Las operaciones sensibles exigen conexión | **VERIFICADO EN DOCS** | Lista explícita en categoría 3 en `MODELO_DATOS.md` y `ESPECIFICACION_FUNCIONAL.md`. |
| 22 | Los diagramas incluyen todas las entidades y relaciones relevantes | **VERIFICADO EN DOCS** | Las 29 entidades y sus relaciones principales figuran en los 4 diagramas de `MODELO_DATOS.md` §3. |
| 23 | Los cinco documentos comparten terminología y conteos | **VERIFICADO EN DOCS** | 5 documentos en `v0.2`, 9 módulos, 4 roles + `SetlistCollaborator`, 29 entidades (27+2), 4 fases. |
| 24 | Las fases del proyecto no contradicen el requisito offline-first | **VERIFICADO EN DOCS** | `DOCUMENTO_MAESTRO.md` Fase 3 construye persistencia local *sync-ready* junto con los módulos funcionales. |

### 6.2. Puntos Adicionales Verificados en la Auditoría
| # | Criterio adicional | Resultado documental | Observación |
|---|---|---|---|
| 25 | Seguridad de tokens de invitación y aislamiento de caché PWA | **VERIFICADO EN DOCS** | `Invitation.token_hash` sin secretos en claro; datos privados fuera de `Cache API` del Service Worker. |
| 26 | Rigor técnico y trazabilidad de fuentes en `DECISIONES_TECNICAS.md` | **VERIFICADO EN DOCS** | Cuotas dinámicas MDN, distinción de piezas PWA, React Router v7/Remix, testing por capas, build vs hosting y fechas reales `2026-12-16`. |

## 7. Confirmación de Restricciones de la Fase 2

- [x] No se implementaron funcionalidades ni componentes React nuevos
- [x] No se modificaron archivos `.tsx`, `.ts`, `.css`, `.html`, `package.json` ni lockfiles
- [x] No se instalaron dependencias nuevas
- [x] No se crearon bases de datos, migraciones ni credenciales ni `.env`
- [x] No se conectaron servicios externos ni se publicó la aplicación
- [x] No se realizaron commits en Git
- [x] No se declaró aprobada la Fase 2 (queda sujeta a revisión independiente posterior)

## 8. Estado Final de la Corrección Documental v0.2

- **Estado:** **FASE 4 INTEGRADA EN `jn-play-dev` — LISTA CON ACCIONES EXTERNAS PENDIENTES PARA PILOTO EN PRODUCCIÓN (SMTP, REDIRECT URLS Y HOSTING HTTPS)**
- **Documentos actualizados:** `MODELO_DATOS.md`, `ESPECIFICACION_FUNCIONAL.md`, `DECISIONES_TECNICAS.md`, `DOCUMENTO_MAESTRO.md` y `BITACORA.md`.

## 19. Implementación del Rediseño Oficial de Google Stitch — Design System v2.0 (2026-12-18)

### 19.1. Sistema de Diseño, Tokens e Iconografía Offline
- **Referencia y tokens:** adopción de los tokens oficiales de `docs/stitch_jn_play_ux_redesign/jn_play_sistema_de_dise_o.md` en [tokens.css](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/styles/tokens.css), [base.css](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/styles/base.css), [design-system.css](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/styles/design-system.css), [global.css](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/styles/global.css) y [layout.css](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/styles/layout.css) (`#050505`, `#FFFFFF`, `#004DA8`, `#AA0E1B`, `#F7F8FA`, `#F0F0F6`, `#E2E2E7`, `#136F3A`/`#E6F4EC`, `#9A5B00`/`#FEF3DC` y Modo Escenario `#0D0E12`/`#81AAFF`/`#FF8981`).
- **Tipografías e íconos sin red:** enlaces progresivos en [index.html](file:///C:/Users/LP/.jnmusica/JN-PLAY/index.html) (`Red Hat Text`, `Instrument Sans`, `Red Hat Mono`) con *fallbacks* locales inmediatos y nueva iconografía SVG vectorial *inline* en [Icons.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/design-system/Icons.tsx) + `UnderlineTabs` en [LayoutPrimitives.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/design-system/LayoutPrimitives.tsx).
- **Uso de Ponytail:** instalado y cargado [ponytail/SKILL.md](file:///C:/Users/LP/.gemini/config/plugins/ponytail/skills/ponytail/SKILL.md) (`v5.4.0`), aplicado con ediciones incrementales y reutilización de primitivas compartidas sin alterar dominio, infraestructura ni migraciones SQL.

### 19.2. Adaptación de Pantallas, Verificación en Navegador y Correcciones Posteriores
- **Pantallas migradas:** [AppShell.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/components/AppShell.tsx) (barra lateral clara de `240px` + navegación móvil de 5 pestañas), [AccountAndSyncPanel.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/components/AccountAndSyncPanel.tsx) (acceso con pestañas subrayadas, visibilidad de contraseña y hojas inferiores reales), [HomePage.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/pages/HomePage.tsx) (grilla `7:5`, servicio focal, repertorio numerado `01..03` y acciones rápidas), [SongsPage.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/pages/SongsPage.tsx) + [ChordTextView.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/components/ChordTextView.tsx) (chips de filtro, maestro-detalle `5:7`, selector `- / 0 / +` y resaltado de `Coro`), [SetlistsPage.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/pages/SetlistsPage.tsx) (4 pestañas de estado y editor dividido `7:5`), [AgendaPage.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/pages/AgendaPage.tsx), [TeamPage.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/pages/TeamPage.tsx) (avatares con iniciales), [AdminPage.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/pages/AdminPage.tsx) y [SongResourcesPanel.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/components/SongResourcesPanel.tsx).
- **Verificación en vivo y pulido (`vite preview` `4176` en `1366×768` y `390×844`):** la inspección visual interactiva confirmó cero errores de consola, cero desbordamiento horizontal y operación real completa (equipo, canciones, arreglos, transposición, setlist, instantánea, Modo Escenario, agenda y miembros); además permitió detectar y corregir el encojimiento del ícono en la barra lateral (`flex-shrink: 0`), el contraste del botón `Salir` y estado deshabilitado de `Siguiente` en Modo Escenario, el recorte de la pestaña `Archivados` en móvil (`Publicados`), separación sin punto colgante al envolver ítems del editor, ajuste de ancho en `<input type="file">`, coherencia de etiquetas (`Servicio` / `Programado`) y concordancia singular/plural.

## 18. Rediseño Integral del Sistema Visual — Modern Musical Workspace v1.0 (2026-12-17)

### 18.1. Sistema de Diseño y Primitivas Compartidas
- **Tokens y estilos (`src/styles/`):** actualización de `tokens.css`, `base.css`, `design-system.css`, `global.css` y `layout.css` sobre la paleta `#050505`, `#FFFFFF`, `#1F40BE`, `#E94031`, escala espacial múltiplo de `4px`, radios `6/10/14px` y cifras tabulares `.num`.
- **Componentes reutilizables (`src/ui/design-system/`):** `Button`, `IconButton`, `FormField`, `TextField`, `TextAreaField`, `SelectField`, `SearchField`, `SegmentedControl`, `SwitchControl`, `StepperNumber`, `MusicalKeyPicker`, `FormSection`, `PageHeader`, `SectionHeader`, `Surface`, `Chip`, `StatusIndicator`, `ListRow`, `EmptyState`, `InlineNotice`, `LoadingState` y `OverlayDialog`.
- **Documentación visual:** creada guía de implementación en [docs/DISENO_VISUAL_JN_PLAY.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/docs/DISENO_VISUAL_JN_PLAY.md).
- *Nota honesta sobre Ponytail:* La skill Ponytail no estuvo disponible en el entorno de ejecución; la modularidad se mantuvo manualmente mediante la capa `src/ui/design-system/` y ediciones acotadas sin tocar dominio, infraestructura ni migraciones.

### 18.2. Rediseño de Pantallas, Formularios y Verificación en Navegador
- Se migraron las pantallas y formularios (`AppShell`, `HomePage`, `SongsPage`, `SongForm`, `ArrangementEditor`, `ChordTextView`, `SongResourcesPanel`, `SetlistsPage`, `SetlistSongPicker`, `SetlistGovernancePanel`, `AgendaPage`, `ServiceForm`, `TeamPage`, `AdminPage`, `CommunicationsPanel`, `BackupsPanel`, `AccountAndSyncPanel` y `StageModeView`) conservando el 100 % de los contratos de negocio y pruebas existentes.
- **Verificación en vivo (escritorio `1280×800` y móvil `390×844`):** la inspección visual detectó inicialmente 6 defectos de contraste heredado por `.field-band` oscuro, botones *ghost* sobre *spotlight* y etiquetas `.toolbar-label` en Modo Escenario, además de márgenes predeterminados en `<dd>` y recorte menor de texto provisional en móvil; todos quedaron corregidos y verificados posteriormente en `npm run typecheck`, `npm test` (14 archivos / 44 pruebas) y `npm run build` PWA.

## 17. Finalización Integral y Despliegue en `jn-play-dev` (2026-12-16)

### 17.1. Migraciones Desplegadas y Verificación en Vivo en PostgreSQL 17 (`jn-play-dev`)
- Se aplicaron las migraciones pendientes sobre `jn-play-dev` (`aubovgkcyzwoonsyqtcw`, `us-east-1`) mediante Supabase MCP, conservando intactas `20261216000100..20261216000400`. Versiones registradas por `list_migrations`:
  - `20261216204808` (`security_hardening_rls_and_privileges` ← archivo local `20261216000500`, con guarda `pg_has_role(current_user, 'supabase_admin', 'MEMBER')` para ejecución bajo rol `postgres`).
  - `20261216205040` (`sync_push_and_conflict_resolution` ← archivo local `20261216000600`).
  - `20261216205051` (`fk_indexes_and_online_governance_rpcs` ← archivo local `20261216203800`, 39 índices FK + `public.rpc_restore_setlist_official`).
- **Verificación real en base viva:**
  - `pg_proc`: todas las funciones de `public` y `private` tienen `search_path=""`, `anon_exec = false` en el 100%, los 5 helpers RLS viven en `private` fuera de PostgREST y únicamente las 17 RPCs autenticadas conservan `EXECUTE` para `authenticated`.
  - Security Advisor (`get_advisors`): 0 errores; 17 avisos `WARN` esperados sobre esas mismas RPCs `SECURITY DEFINER` autenticadas con control interno de membresía/rol.
  - Performance Advisor (`get_advisors`): 0 avisos de `auth_rls_initplan` ni `multiple_permissive_policies`; permanecen 5 avisos `INFO` de FK compuestas secundarias y avisos esperados de índices aún no usados por tener 0 filas de producción.
  - Bucket privado `'song-resources'` verificado (`public = false`, límite 50 MB).
  - Prueba transaccional sintética `BEGIN; ... ROLLBACK;` ejecutada directamente en PostgreSQL 17 impersonando dos usuarios JWT (`Piloto A` administrador + `Piloto B` director musical): creación de equipo, invitación + aceptación pendiente + bloqueo antes de aprobación, aprobación vía `rpc_review_join_request`, bloqueo de autoescalamiento de rol, push atómico de canción + arreglo con secciones/líneas/acordes + setlist + ítem, publicación oficial, archivado, restauración `rpc_restore_setlist_official` y aislamiento de notificaciones privadas en `rpc_sync_pull_changes` (`LIVE_SQL_E2E_OK`, 0 filas residuales tras `ROLLBACK`).

### 17.2. Cierre Funcional de Cliente, Sincronización y Despliegue
- **Sincronización e IndexedDB:** ordenamiento topológico determinista en [syncAndConflict.ts](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/domain/syncAndConflict.ts) para operaciones en el mismo milisegundo; subida automática de binarios `SongResource` antes del lote en [syncEngineService.ts](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/application/syncEngineService.ts); limpieza `stripNullish` y reemplazo completo de hijos anidados y `setlist_versions` en [syncAndResourceRepository.ts](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/infrastructure/idb/syncAndResourceRepository.ts).
- **Gobernanza y Categoría 3 en UI:** [SetlistGovernancePanel.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/components/SetlistGovernancePanel.tsx), actualización de [SetlistsPage.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/pages/SetlistsPage.tsx), [TeamPage.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/pages/TeamPage.tsx), [AgendaPage.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/pages/AgendaPage.tsx), [AdminPage.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/pages/AdminPage.tsx), [BackupsPanel.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/components/BackupsPanel.tsx), [SongsPage.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/pages/SongsPage.tsx), [SongResourcesPanel.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/components/SongResourcesPanel.tsx), [AccountAndSyncPanel.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/components/AccountAndSyncPanel.tsx), [AppShell.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/components/AppShell.tsx), [HomePage.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/pages/HomePage.tsx) y salto por secciones en [StageModeView.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/pages/StageModeView.tsx) + [ChordTextView.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/src/ui/components/ChordTextView.tsx).
- **Hosting preparado:** [vercel.json](file:///C:/Users/LP/.jnmusica/JN-PLAY/vercel.json) para despliegue estático con *fallback* SPA y `no-cache` en `/sw.js` y `/manifest.json`.
- **Nota honesta sobre Ponytail y red de sandbox:** la skill *Ponytail* no estuvo disponible en este entorno (`Access Denied` en `~/.config/opencode`), y el entorno de terminal está aislado de la red (`ENOTFOUND` al consultar HTTPS directamente desde shell), por lo que las validaciones remotas se ejecutaron mediante MCP autenticado sobre `jn-play-dev`.

### 17.3. Validaciones Finales Ejecutadas
- `npm run typecheck` (`tsc --noEmit`): **APROBADO**.
- `npm test` (`vitest run`): **14/14 archivos / 44/44 pruebas APROBADAS** (`jsdom` + `fake-indexeddb` + simulador en memoria `InMemoryRemoteProtocolServer`), incluida [tests/finalIntegrationAndGovernance.test.tsx](file:///C:/Users/LP/.jnmusica/JN-PLAY/tests/finalIntegrationAndGovernance.test.tsx).
- `npm run build` (`vite build`): **APROBADO** (`vite-plugin-pwa v2.0.0`, `11` entradas precacheadas, `dist/sw.js` y `dist/manifest.json` generados).
- **Acciones externas pendientes del propietario:** configurar SMTP propio y *Site URL* / *Redirect URLs* en Supabase Auth, publicar el frontend en HTTPS (por ejemplo Vercel con `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`), y ejecutar la prueba manual en 2 dispositivos reales (instalación PWA, modo avión y sincronización real).

## 16. Segunda Corrección de Fase 4 — Integridad de Sincronización, Conflictos, Identidad y Permisos (2026-12-16)

### 16.1. Endurecimiento de Privilegios e Identidad (`20261216000500`)
- Trasladados los 5 helpers RLS (`current_app_user_id`, `has_active_membership`, `has_team_role`, `get_my_membership_id`, `can_collaborate_setlist`) desde `public` hacia esquema interno `private` (no expuesto por PostgREST), actualizando todas las políticas de `public.*`, `storage.objects` y RPCs y eliminando los helpers antiguos de `public`.
- Ampliado `ALTER DEFAULT PRIVILEGES ... REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated` (incluyendo roles creadores `postgres`/`supabase_admin`), restringido `public.sync_change_seq` a `USAGE` únicamente (sin `UPDATE`), añadida bandera dedicada `jnplay.allow_publish` en `tr_protect_setlists_publication_columns` y `rpc_publish_setlist_version`, y añadido `DROP POLICY IF EXISTS` en la totalidad de políticas para idempotencia.
- Endurecidas `rpc_ensure_app_user` (solo guarda correo en `public.users.email` si `email_confirmed_at IS NOT NULL`), `rpc_accept_invitation` (persiste `'expirada'` mediante respuesta estructurada sin rollback, bloquea reactivación de `activa`/`revocada`/`suspendida` y evita `join_requests` duplicados), `rpc_review_join_request` (limpia membresía `'pendiente'` cuando rechaza), `rpc_update_membership_access` (impide alterar `p_new_rol` en autoretirada) y agregadas RPCs en línea `rpc_update_team_settings` y `rpc_cancel_service_official`.

### 16.2. Contratos Cliente-SQL, Offline-First y Conflictos (`20261216000600` + servicios)
- `songService.ts` envía `sections` completas dentro del payload anidado `arrangement`; `setlistService.ts` incluye `item`/`order`/`items` completos en acciones de borrador; `teamService.ts`, `adminAndBackupService.ts` y `agendaService.ts` dejan de encolar operaciones Categoría 3 (`membership`, `team`, `cancelService`) en `pending_sync_operations` y `cancelAssignmentAdmin` usa la revisión real de la asignación.
- `rpc_sync_push_batch` consume `payload.arrangement` + estructura completa (`song_sections`, `section_lines`, `chord_placements`), ejecuta persistencia real de `setlist_draft_items` (`add_item`, `update_item`, `reorder`, `remove_item`) prohibiendo publicar/restaurar archivados, completa todos los campos de `service` y `announcement`, valida `participation` contra servicio cancelado y `cancelada_admin`, rechaza `soft_delete` sin fila remota en `perfil_musical` y rechaza `team` (sin LWW), verifica `ROW_COUNT`/`ON CONFLICT DO NOTHING` en `change_proposal`, protege colisiones inter-equipo, no promueve recibos heredados sin `persisted: true`, y audita toda escritura aplicada.
- `tr_sync_cursor_participations` y `tr_sync_cursor_notifications` actualizados a `BEFORE INSERT OR UPDATE`; `rpc_resolve_sync_conflict` cubre las 7 entidades conflictables (`song`, `arrangement`, `setlist`, `perfil_musical`, `service`, `assignment`, `announcement`) manteniendo `Director musical` exclusivo para `setlists`.

### 16.3. Validaciones Locales
- Ejecutadas tras la última edición: `npm run typecheck`, `npm test` (`13` archivos / `41` pruebas aprobadas en `Vitest` + simulador en memoria + verificación estática SQL) y `npm run build`.
- **Pendiente contra PostgreSQL vivo:** Despliegue revisado y ejecución real en PostgreSQL 17 / Supabase (`jn-play-dev`), incluyendo verificación de `pg_default_acl`, `pg_proc`, Security/Performance Advisors y pruebas con JWTs reales.

## 15. Auditoría Correctiva de Seguridad y Sincronización — Fase 4 (2026-12-16)

### 15.1. Alcance y Protección de Migraciones Aplicadas
- Se mantuvieron intactas las migraciones aplicadas `20261216000100` a `20261216000400` y no se ejecutó ninguna operación contra el proyecto Supabase remoto (`jn-play-dev`), ni `db push` / `db reset`, ni commits en Git.
- Todas las correcciones SQL quedaron en `20261216000500_security_hardening_rls_and_privileges.sql` y `20261216000600_sync_push_and_conflict_resolution.sql`.

### 15.2. Correcciones Aplicadas
- **Privilegios y `search_path` (`20261216000500`):** `SET search_path = ''`, referencias completamente calificadas (`public.*`, `auth.*`, `pg_catalog.*`), `ALTER DEFAULT PRIVILEGES ... REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon`, y `REVOKE ALL ... FROM PUBLIC, anon` en las 18 funciones `SECURITY DEFINER` y 3 funciones trigger (conservando `EXECUTE` a `authenticated` únicamente donde aplica).
- **Identidad, columnas, RLS y setlists (`20261216000500`):** `rpc_ensure_app_user` y `rpc_accept_invitation` leen correo y `email_confirmed_at` directamente desde `auth.users` sin confiar en `p_email`; `users` limitado por `GRANT UPDATE (nombre, telefono, avatar_url)` + trigger `tg_protect_users_identity_columns`; `teams` limitado a `(nombre, descripcion, direccion, telefono)`; `notifications` limitado a `(leida, leida_en)` restringiendo compartidas a Dirección/Admin; `sync_conflicts` bloqueado a mutación directa fuera de RPC; `setlists_write` y todas las `FOR ALL` reemplazadas por políticas por operación con `(SELECT auth.uid())` en `users`.
- **Sincronización y conflictos (`20261216000600` + cliente):** `rpc_sync_pull_changes` filtra notificaciones con `(t.membership_id IS NULL OR t.membership_id = v_my_membership_id)`; `rpc_sync_push_batch` implementa persistencia real por entidad (`song`, `arrangement`, `setlist`, `team`, `perfil_musical`, `service`, `assignment`, `participation`, `announcement`, `change_proposal`) y devuelve `'rejected_unsupported'` (`persisted: false`) para no soportadas (`membership`, `song_resource`, `setlist_collaborator`); `syncEngineService.ts` exige `persisted === true` antes de marcar `'sincronizada'`; `rpc_resolve_sync_conflict` verifica revisión vigente y aplica `resuelto_local` / `resuelto_remoto` / `resuelto_fusionado` sobre la entidad antes de cerrar el conflicto.

### 15.3. Validaciones
- `npm run typecheck`, `npm test` (`13` archivos / `39` pruebas pasando, incluyendo `tests/auditSecurityAndSync.test.ts`), y `npm run build` ejecutados localmente tras la última edición.
- **Pendiente:** Ejecución y validación contra PostgreSQL/Supabase vivo una vez revisadas y aprobadas las migraciones `20261216000500` y `20261216000600`.

## 14. Registro de Implementación — Fase 4 (2026-12-16)

### 14.1. Proveedor, Auditoría y Límites Externos Verificados
- Se auditó el proyecto y se verificó que Docker Desktop no tiene el motor activo en este equipo y no existe `.env.local` ni proyecto remoto creado. No se crearon cuentas, proyectos ni credenciales externas.
- Tras consultar fuentes oficiales (`2026-12-16`), se seleccionó **Supabase** frente a Firebase y backend propio PostgreSQL, documentando cuotas reales del Plan Free (`50,000 MAUs`, `500 MB DB`, `1 GB Storage / 50 MB por archivo`, `5 GB + 5 GB egress`, pausa a los 7 días de inactividad, sin backups automáticos y SMTP integrado limitado a 2 correos/hora) y `Pro ($25/mes)`.

### 14.2. Implementación Realizada (Etapas 4.1 a 4.5 en Código y Migraciones)
- **Migraciones SQL (`supabase/`):** `config.toml`, `README.md`, `0001_initial_schema.sql`, `0002_rls_and_security.sql`, `0003_rpc_workflows.sql`, `0004_sync_push_and_linking.sql` (RLS completo, bucket privado `song-resources`, regla de último Administrador, consumo atómico único de `token_hash`, no autoaprobación de propuestas, idempotencia `sync_operation_receipts`, conflictos `sync_conflicts` y cursor incremental `sync_cursor`).
- **Cliente e IndexedDB `v4 → v5`:** `.env.example`, `src/infrastructure/config/env.ts` (rechaza claves `service_role` en cliente), `src/domain/permissions.ts`, `src/domain/syncAndConflict.ts`, `src/infrastructure/idb/db.ts`, `src/infrastructure/idb/syncAndResourceRepository.ts`, `src/infrastructure/remote/backendGateway.ts` y `src/infrastructure/remote/supabaseGateway.ts` (`@supabase/supabase-js`).
- **Aplicación e Interfaz:** `syncEngineService.ts`, `songResourceService.ts`, `authAndGovernanceService.ts`, `AccountAndSyncPanel.tsx`, `SongResourcesPanel.tsx` integrados en `AppShell.tsx`, `HomePage.tsx` y `SongsPage.tsx`.
- **Pruebas automatizadas:** `tests/helpers/remoteProtocolHarness.ts`, `tests/fase4SecurityAndSync.test.ts` y `tests/fase4Ui.test.tsx`.

### 14.3. Pendientes Obligatorios Antes de Declarar Fase 4 en Producción
- Crear proyecto Supabase o iniciar Docker Desktop (`npx supabase start`), copiar `.env.example` a `.env.local`, aplicar `0001..0004` en PostgreSQL real, configurar SMTP propio y ejecutar pruebas E2E contra una instancia Supabase viva.

## 13. Registro de Implementación — Fase 3.5 (2026-12-16)

### 13.1. Auditoría Previa y Adaptaciones Compatibles
- Se verificaron los 5 documentos, el esquema IndexedDB v3 (20 almacenes), servicios y repositorios existentes y el estado limpio de Git en `main` sin realizar commits ni revertir cambios.
- Sin autenticación ni backend, los anuncios mantienen `creado_por: null` y estado explícito (`borrador`, `activo`, `archivado`), las notificaciones operan con alcance `equipo_local` (`membership_id: null`) e idempotencia por `clave_idempotencia`, y `AuditLog` registra eventos locales con actores nulos (`actor_user_id: null`, `actor_membership_id: null`) en modo *append-only*.

### 13.2. Archivos Creados / Modificados y Cambios en IndexedDB
- **Dominio:** `src/domain/models.ts`, `src/domain/communicationsValidation.ts`, `src/domain/backup.ts`.
- **Infraestructura:** `src/infrastructure/idb/db.ts` (migración segura `v3 → v4` hasta 23 almacenes añadiendo `announcements`, `notifications` e `audit_logs`), `src/infrastructure/idb/communicationsAndAuditRepository.ts`, `src/infrastructure/idb/teamAndServiceRepository.ts`.
- **Aplicación:** `src/application/communicationsService.ts`, `src/application/adminAndBackupService.ts`, `src/application/teamService.ts`, `src/application/agendaService.ts`.
- **Interfaz:** `src/ui/components/CommunicationsPanel.tsx`, `src/ui/components/BackupsPanel.tsx`, `src/ui/pages/AdminPage.tsx`, `src/ui/pages/HomePage.tsx`, `src/ui/components/AppShell.tsx`, `src/styles/global.css`.
- **Pruebas:** `tests/communicationsAndBackups.test.ts`, `tests/adminAndCommunicationsUi.test.tsx`.

### 13.3. Resultados y Pendientes
- Ejecutadas tras la última edición: `npm run typecheck`, `npm test` (`10` archivos / `30` pruebas pasando) y `npm run build` (incluyendo `sw.js` y `manifest.json`).
- **Pendiente:** Verificación manual interactiva en navegador real (instalación PWA, flujo offline, descarga y restauración real de archivo JSON), adjuntos `SongResource` y Fase 4 (autenticación, autorización multiusuario, push y sincronización remota).

## 12. Registro de Implementación — Fase 3.4 (2026-12-16)

### 12.1. Auditoría Previa y Adaptaciones Compatibles
- Se revisaron los documentos v0.2, los módulos de Fases 3.1–3.3, `db.ts` (v2) y `git status` sin descartar ni restaurar archivos existentes.
- Para permitir gestión local sin simular usuarios verificados ni roles administrativos, `User` usa `es_registro_local: true` y `email` opcional, `Membership` usa `origen = 'registro_local'` con `rol = null` y estado `'pendiente'`/`'retirada'`, y `Service` / `Assignment` admiten `responsable_membership_id` y `creado_por` nullable hasta Fase 4.

### 12.2. Archivos Creados / Modificados y Cambios en IndexedDB
- **Dominio:** `src/domain/models.ts`, `src/domain/agendaDates.ts`, `src/domain/teamAndServiceValidation.ts`.
- **Infraestructura:** `src/infrastructure/idb/db.ts` (migración `v2 → v3` añadiendo `users`, `memberships`, `perfiles_musicales`, `services`, `assignments`, `participations`), `src/infrastructure/idb/teamAndServiceRepository.ts`.
- **Aplicación:** `src/application/teamService.ts`, `src/application/agendaService.ts`.
- **Interfaz:** `src/ui/pages/TeamPage.tsx`, `src/ui/components/ServiceForm.tsx`, `src/ui/pages/AgendaPage.tsx`, `src/ui/components/AppShell.tsx`, `src/styles/layout.css`.
- **Pruebas:** `tests/teamAndAgenda.test.ts`, `tests/teamAndAgendaUi.test.tsx`, `tests/root.test.tsx`.

### 12.3. Resultados y Pendientes
- Ejecutadas tras la última edición: `npm run typecheck`, `npm test` y `npm run build`.
- **Pendiente:** Verificación manual interactiva en navegador real (flujo offline completo), módulo de Comunicaciones (`Announcement`, `Notification`), `SongResource`, autenticación, invitaciones reales y sincronización remota en Fase 4.

## 11. Registro de Implementación — Fase 3.3 (2026-12-16)

### 11.1. Auditoría Previa y Protección de Cambios
- Se verificaron los documentos vigentes, el modelo de snapshots (`SetlistVersion`, `SetlistVersionItem`, `SongInterpretationSnapshot`), `ChordTextView.tsx`, `SetlistsPage.tsx`, `AppShell.tsx`, `vite.config.ts` y `git status`, sin descartar ni revertir cambios previos.

### 11.2. Implementación Realizada
1. **Validación de snapshots (`src/domain/setlistValidation.ts`):** `validateSetlistSnapshotIntegrity` detecta instantáneas inexistentes o dañadas sin inventar contenido ni leer la biblioteca mutable.
2. **Visualización musical compartida (`src/ui/components/ChordTextView.tsx`):** Extracción de `SongSheet` con agrupación por palabra para ajuste fluido sin scroll horizontal, preservación de líneas vacías e indicaciones y reutilización directa en Modo escenario.
3. **Preferencias y capacidades (`stagePreferences.ts`, `useStageCapabilities.ts`):** Preferencias por dispositivo en `localStorage` y detección segura de `Fullscreen API` y `Screen Wake Lock API` con liberación al desmontar/salir.
4. **Modo escenario (`src/ui/pages/StageModeView.tsx`, `SetlistsPage.tsx`, `AppShell.tsx`):** Pantalla completa sin navegación administrativa, lectura exclusiva de snapshots, navegación secuencial y por lista (respetando apariciones repetidas), transposición temporal en memoria, autodesplazamiento con pausa manual y `prefers-reduced-motion`, y atajos de teclado sin interferir en formularios.

### 11.3. Pruebas y Verificación Manual
- Pruebas automatizadas ejecutadas tras la última edición (`tsc --noEmit`, `vitest run`, `vite build`).
- **Verificación manual pendiente:** Sigue pendiente la prueba interactiva en navegador real (`vite preview` / servidor HTTPS) para confirmar instalación PWA, recarga offline, `Fullscreen` y `Screen Wake Lock` en dispositivo físico/navegador.

## 10. Registro de Implementación — Fase 3.2 (2026-12-16)

### 10.1. Auditoría Previa y Protección de Cambios
- Se revisaron los documentos v0.2, el código existente de Fase 3.1 (`models.ts`, `db.ts`, `repositories.ts`, `songService.ts`, `AppShell.tsx`, `SongsPage.tsx`, `ChordTextView.tsx`), `package.json` y `git status` sin descartar ni restaurar archivos existentes.

### 10.2. Cambios Realizados en Código e IndexedDB
1. **Dominio (`src/domain/`):** Ampliación de `models.ts` (`Setlist`, `SetlistDraftItem`, `SetlistVersion`, `SetlistVersionItem`, `SongInterpretationSnapshot`, `SetlistSnapshotDocument`, más tipos de colaboración `SetlistCollaborator`, `ChangeProposal`, `ProposalDecisionEvent`) y creación de `setlistValidation.ts`.
2. **IndexedDB `v1 → v2` (`src/infrastructure/idb/db.ts`, `setlistRepository.ts`):** Migración segura conservando los 10 almacenes v1 y añadiendo `setlists`, `setlist_draft_items`, `setlist_versions` y `setlist_version_items`. Repositorio de versiones inmutables sin métodos de edición/borrado.
3. **Aplicación (`src/application/setlistService.ts`):** Gestión de borradores, ordenamiento atómico, configuración individual por interpretación, duplicación, archivado solo lectura (rechazando restauración oficial local), congelación de instantáneas locales (`freezeLocalSnapshot`) y creación de nuevos borradores independientes desde versiones (`createDraftFromVersion`).
4. **Interfaz (`src/ui/`):** `SetlistSongPicker.tsx`, `SetlistsPage.tsx`, adaptación mínima de `ChordTextView.tsx` (`initialTargetRoot`), enlace ida/vuelta con `SongsPage.tsx` e integración en `AppShell.tsx`.

### 10.3. Problemas Detectados y Limitaciones
- **Distinción entre instantánea local y publicación oficial:** Se incorporó `SetlistVersion.estado_publicacion` (`'instantanea_local'` vs `'publicada_oficial'`) en `MODELO_DATOS.md` y en código para no reutilizar ni alterar el significado de `Setlist.estado = 'publicado'`.
- **Restauración de archivados y colaboración multiusuario:** Permanecen bloqueadas localmente hasta contar con backend, autenticación y decisión de producto sobre autoaprobación del Director musical (Fase 4).
- **Prueba manual offline en navegador real:** Continúa pendiente de ejecución por el usuario.

### 10.4. Validaciones Ejecutadas (2026-12-16)
- `npm run typecheck`, `npm test` y `npm run build` ejecutados después de la última edición.

## 9. Registro de Implementación — Fase 3.1 (2026-12-16)

### 9.1. Decisiones Técnicas Aplicadas
1. **Persistencia IndexedDB (`idb ^8.0.4`):** Esquema versionado `jn-play-local` (v1) con 10 stores necesarios para esta entrega (`teams`, `app_state`, `songs`, `arrangements`, `song_sections`, `section_lines`, `chord_placements`, `tags`, `song_tags`, `pending_sync_operations`), transacciones atómicas multi-store y captura de `QuotaExceededError`.
2. **Índices IndexedDB sin claves booleanas:** Se evitó indexar campos booleanos (`activa`) por incompatibilidad con la especificación W3C IndexedDB, usando índices por `team_id`, `titulo`, `song_id`, `arrangement_id`, `section_id`, `line_id` y `estado`.
3. **Puente de identidad local (`created_by: null`, `actor_membership_id: null`):** Se evitó crear usuarios o membresías falsas antes de la Fase 4 manteniendo estricto aislamiento por `team_id`.
4. **Navegación sin librería externa:** Navegación de 5 secciones (`Inicio`, `Canciones`, `Setlists`, `Agenda`, `Equipo`) con barra inferior móvil y barra lateral en escritorio mediante `src/ui/navigation.ts`.
5. **PWA (`vite-plugin-pwa ^2.0.0`, `generateSW`):** Generación de `dist/sw.js` y `dist/manifest.json` cacheando únicamente activos estáticos del shell e íconos (`public/icons/`, `public/favicon.ico`), sin almacenar datos privados en `Cache API`.

### 9.2. Validaciones Ejecutadas (2026-12-16)
- `npm run typecheck` (`tsc --noEmit`): **PASÓ** sin errores.
- `npm test` (`vitest run` con `fake-indexeddb` + `@testing-library/react`): **3 archivos / 11 pruebas PASARON** (`tests/chords.test.ts` 5, `tests/persistence.test.ts` 4, `tests/root.test.tsx` 2).
- `npm run build` (`vite build`): **PASÓ**, generando `dist/sw.js`, `dist/manifest.json` y el paquete de producción.
- **No ejecutado todavía:** Prueba manual interactiva en navegador desconectado sobre `vite preview` o servidor HTTPS.

### 9.3. Pendientes Tras Fase 3.1
- Verificación manual de instalación PWA y comportamiento offline tras recarga en navegador real.
- Implementación en próximas entregas de Setlists, Versiones Inmutables, Modo Escenario, Agenda/Servicios y Equipo/Membresías, así como sincronización remota en Fase 4.
