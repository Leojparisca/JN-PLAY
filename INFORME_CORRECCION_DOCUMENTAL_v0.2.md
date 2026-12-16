# JN PLAY — INFORME FINAL DE CORRECCIÓN DOCUMENTAL v0.2

**Fecha:** 2026-12-16  
**Estado:** CORRECCIÓN DOCUMENTAL COMPLETADA CON OBSERVACIONES

---

## 1. Documentos Actualizados y Sus Versiones

| Documento | Versión Anterior | Versión Actual | Estado |
|-----------|-----------------|----------------|--------|
| `DOCUMENTO_MAESTRO.md` | 0.1 (2026-12-11) | **0.2** (2026-12-16) | CORREGIDO — PENDIENTE DE REVISIÓN INDEPENDIENTE |
| `ESPECIFICACION_FUNCIONAL.md` | 0.1 (2026-12-11) | **0.2** (2026-12-16) | CORREGIDO — PENDIENTE DE REVISIÓN INDEPENDIENTE |
| `MODELO_DATOS.md` | 0.1 (2026-12-11) | **0.2** (2026-12-16) | CORREGIDO — PENDIENTE DE REVISIÓN INDEPENDIENTE |
| `DECISIONES_TECNICAS.md` | 0.1 (2026-12-11) | **0.2** (2026-12-16) | CORREGIDO — PENDIENTE DE REVISIÓN INDEPENDIENTE |
| `BITACORA.md` | 0.1 (2026-12-11) | **0.2** (2026-12-16) | CORREGIDO — PENDIENTE DE REVISIÓN INDEPENDIENTE |

Todos los documentos incluyen historial de cambios, versión 0.2 y estado explícito.

---

## 2. Resumen de Cada Corrección

### 2.1. Separación `User` / `Team` / `Membership` (MODELO_DATOS §2.1)
- **Problema v0.1:** Relación directa `Equipo 1:N Miembro` impedía multi-equipo.
- **Corrección:** `User` (identidad global) + `Team` (equipo) + `Membership` (vinculación con `rol` y `estado` independientes). `PerfilMusical` vinculado a `Membership` para permitir instrumentos/funciones distintos por equipo.

### 2.2. Modelo de Incorporación Completo (MODELO_DATOS §2.1.5–2.1.6)
- **Problema v0.1:** `Invitation` mezclaba `aceptada: boolean` con enum, almacenaba código en claro, carecía de `JoinRequest`, suspensión, retirada voluntaria y revocación.
- **Corrección:**
  - `Invitation`: `token_hash` (hash SHA-256, nunca secreto en claro), `token_prefix`, enum `estado` único (`pendiente`, `aceptada`, `expirada`, `revocada`).
  - `JoinRequest`: solicitud formal con `invitation_id` opcional (NULL = solicitud directa), estados `pendiente`/`aprobada`/`rechazada`/`cancelada`.
  - Diferenciación clara: quién invitó (`invitado_por`), quién solicitó (`solicitante_user_id`), quién aprobó (`revisada_por`/`aprobada_por`), quién se incorporó (`Membership.user_id`).
  - 5 estados de `Membership`: `pendiente`, `activa`, `suspendida`, `retirada`, `revocada`.

### 2.3. Rediseño Completo de Versiones de Setlist (MODELO_DATOS §2.3)
- **Problema v0.1:** `Setlist` apuntaba a `Setlist` (FK errónea), `Versión Setlist` mezclaba ítems con versiones.
- **Corrección:** Tres entidades separadas:
  - `Setlist`: identidad, metadatos, `estado`, puntero mutable `version_vigente_id` → `SetlistVersion`.
  - `SetlistDraftItem`: borrador editable independiente de instantáneas publicadas.
  - `SetlistVersion` + `SetlistVersionItem`: inmutables, `version_anterior_id` acíclica (mismo setlist/equipo), `numero_version` creciente, `estado_publicacion` (`instantanea_local` vs `publicada_oficial`), publicación atómica.

### 2.4. Modelo Musical Estructurado y Transponible (MODELO_DATOS §2.2)
- **Problema v0.1:** `Acorde` dependía de `numero_puerta`, sin estructura para transposición, sin recursos ni etiquetas.
- **Corrección:** `Song` → `Arrangement` → `SongSection` → `SectionLine` → `ChordPlacement` con `raiz`, `calidad`, `extensiones`, `alteraciones`, `bajo_raiz`, `preferencia_alteraciones` (`sostenidos`/`bemoles`/`auto`). Eliminado `numero_puerta`. `SongResource` (PDF, audio, documentos), `Tag` + `SongTag` para búsqueda. Biblioteca aislada por `Team` (recomendación adoptada).

### 2.5. Entidad `Service` (MODELO_DATOS §2.4.1)
- **Problema v0.1:** Servicios implícitos sin entidad propia, cancelación afectaba al `Setlist`.
- **Corrección:** `Service` con `tipo_evento`, fecha/hora, ubicación, `responsable_membership_id`, referencia concreta a `SetlistVersion` (`setlist_version_id`, nunca dinámica), `funciones_requeridas`, `estado` (`planificado`...`cancelado`). Cancelación de servicio (`estado = 'cancelado'`) **no** modifica ni archiva `Setlist` ni sus versiones.

### 2.6. Integridad Estricta `Assignment` / `Participation` (MODELO_DATOS §2.4.2–2.4.3)
- **Problema v0.1:** `Assignment` apuntaba a `Setlist`, `Participation` tenía `conservada` redundante, sin verificación de membresía/equipo/servicio.
- **Corrección:**
  - `Assignment`: pertenece a `Service` + `Membership`, `funcion_musical`, estado inicial `pendiente`.
  - `Participation`: exige `membership_id === Assignment.membership_id`, `service_id` y `team_id` coincidentes. Historial `es_respuesta_vigente`. Vigencia derivada de `Service.estado` (sin booleano redundante).

### 2.7. Colaboración y Propuestas (MODELO_DATOS §2.3.5–2.3.7)
- **Problema v0.1:** Colaboración mencionada sin entidades.
- **Corrección:**
  - `SetlistCollaborator`: autorización por setlist (no rol global), niveles `proponer_cambios` / `editar_borrador`.
  - `ChangeProposal`: `revision_borrador_base`, objetivo, `valor_anterior`, `valor_propuesto`.
  - `ProposalDecisionEvent`: **append-only** (creada, comentario, aprobada, rechazada, retirada, marcada_obsoleta). Pendiente: ¿Director puede aprobar sus propias propuestas?

### 2.8. Entidades Faltantes Incorporadas
- `Announcement` (`Anuncio`): en lista oficial, relaciones, diagramas, reglas de permisos.
- `Notification`: notificaciones dirigidas con idempotencia.
- `AuditLog`: auditoría append-only de operaciones sensibles.
- `PendingSyncOperation` + `SyncConflict`: entidades técnicas offline-first.

### 2.9. Roles y Permisos Unificados (ESPECIFICACION_FUNCIONAL §3)
- **Problema v0.1:** Dos esquemas mezclados (4 roles + "Director/Colaborador/Integrante").
- **Corrección:** 4 roles globales en `Membership.rol`: `Administrador`, `Director musical`, `Líder`, `Integrante`. `SetlistCollaborator` = autorización por setlist, no quinto rol. Matriz de 12 dimensiones con decisiones pendientes explícitas (autoaprobación Director, alcance `Líder`, respaldo Administrador).

### 2.10. Estrategia Offline-First Coherente (MODELO_DATOS §9, ESPECIFICACION_FUNCIONAL §5)
- **Problema v0.1:** Contradicción: prohibía sobrescrituras silenciosas pero proponía "último cambio ganador".
- **Corrección:** Eliminado último cambio ganador. Clasificación en 3 categorías:
  1. Lectura offline (IndexedDB)
  2. Escritura local encolable (`PendingSyncOperation` con `revision_base`)
  3. Operaciones que **exigen conexión** (publicación, invitaciones, membresías, administración, restauración archivados)
- Separación estricta: Service Worker = solo activos estáticos; IndexedDB = datos privados, cola, conflictos.
- Riesgos de evicción documentados: `StorageManager.estimate()`, `persist()`, `QuotaExceededError`, exportación JSON, recuperación remota.

### 2.11. Plan de Fases Alineado a Offline-First (DOCUMENTO_MAESTRO §6)
- **Problema v0.1:** Offline-first dejado para Fase 4 final.
- **Corrección:** Fase 3 construye persistencia local sync-ready (`revision_base`, cola, Service Worker shell) **junto con** los módulos funcionales. Fase 4 = backend, auth, sincronización remota.

### 2.12. Decisiones Técnicas Corregidas (DECISIONES_TECNICAS)
- **IndexedDB:** Eliminadas cuotas fijas inventadas. Documentadas `StorageManager.estimate()`, `persist()`, `QuotaExceededError`, distinción local vs respaldo remoto. Fuente MDN verificada 2026-12-16.
- **PWA:** Diferenciadas 5 piezas: Manifest, Service Worker, Registro, Workbox, `vite-plugin-pwa`. No equivalentes.
- **Enrutamiento:** React Router v7 / Remix = fusión (no independientes). Estado: pospuesto.
- **Testing:** Corregidas categorías: Runner (Vitest/Jest) vs Entorno DOM (jsdom/happy-dom) vs Utilidades (React Testing Library). Son complementarias, no rivales.
- **Hosting:** "Vite deploy" corregido: Vite construye (`vite build` → `dist/`), hosting es proveedor externo (Cloudflare Pages, Vercel, Netlify, GitHub Pages).
- **Fuentes:** Todas con URLs oficiales y fecha real de consulta (2026-12-16). Sin afirmaciones sin verificar.

### 2.13. Bitácora Corregida (BITACORA)
- Conteo: **5 documentos** (no 13), **29 entidades** (no 12), **24+2 puntos de auditoría**.
- Separación estricta: hallazgos detectados, correcciones realizadas, validaciones comprobadas.
- Numeración, encabezados, ortografía corregidos.
- No se marca como aprobado lo que está solo planificado.

---

## 3. Cantidad Definitiva de Entidades y Justificación

**Total: 29 entidades**

| Categoría | Entidades (27 dominio/auditoría + 2 técnicas) |
|-----------|-----------------------------------------------|
| **Identidad, equipos, incorporación (6)** | `User`, `Team`, `Membership`, `PerfilMusical`, `Invitation`, `JoinRequest` |
| **Biblioteca musical y recursos (8)** | `Song`, `Arrangement`, `SongSection`, `SectionLine`, `ChordPlacement`, `SongResource`, `Tag`, `SongTag` |
| **Setlists, versiones, colaboración (7)** | `Setlist`, `SetlistDraftItem`, `SetlistVersion`, `SetlistVersionItem`, `SetlistCollaborator`, `ChangeProposal`, `ProposalDecisionEvent` |
| **Servicios y participación (3)** | `Service`, `Assignment`, `Participation` |
| **Comunicaciones y auditoría (3)** | `Announcement` (`Anuncio`), `Notification`, `AuditLog` |
| **Sincronización offline-first (2)** | `PendingSyncOperation`, `SyncConflict` |

**Justificación:** Cada entidad surge de la normalización requerida para:
- Representar los 9 módulos funcionales sin duplicación
- Separar identidad global (`User`) de pertenencia por equipo (`Membership`)
- Desacoplar perfiles musicales de permisos
- Garantizar inmutabilidad de versiones publicadas (`SetlistVersion`/`Item` vs `SetlistDraftItem`)
- Separar ciclo de vida de `Service` del de `Setlist`
- Forzar integridad `Assignment` ↔ `Participation` por membresía/servicio/equipo
- Auditar colaboración append-only sin sobrescribir historial
- Soportar offline-first con cola y conflictos explícitos

---

## 4. Relaciones y Cardinalidades Principales

```
User 1:N Membership N:1 Team
Membership 1:N PerfilMusical
Team 1:N Invitation (invitado_por: Membership)
User 1:N JoinRequest N:1 Team (0..1 Invitation)
Team 1:N Song 1:N Arrangement 1:N SongSection 1:N SectionLine 1:N ChordPlacement
Song 1:N SongResource, Arrangement 0..N SongResource
Song N:M Tag (SongTag)
Team 1:N Setlist 1:N SetlistDraftItem
Setlist 1:N SetlistVersion (version_anterior_id acíclica)
SetlistVersion 1:N SetlistVersionItem
Setlist 1:N SetlistCollaborator (Membership activa, mismo Team)
Setlist 1:N ChangeProposal 1:N ProposalDecisionEvent (append-only)
Team 1:N Service (0..1 SetlistVersion concreta)
Service 1:N Assignment (Membership activa, mismo Team)
Assignment 1:N Participation (membership_id = Assignment.membership_id, mismo Service/Team)
Team 1:N Announcement (0..1 Service)
Membership 1:N Notification, Team 1:N Notification
Team 0..1:N AuditLog, User 1:N AuditLog
PendingSyncOperation 1:0..1 SyncConflict (local)
```

---

## 5. Reglas de Integridad Nuevas o Corregidas

1. **Aislamiento multi-equipo:** Todo dato operativo pertenece a un `Team`. `User` solo identidad.
2. **Independencia rol/estado:** Solo `Membership.estado = 'activa'` habilita permisos del `rol`.
3. **Seguridad invitaciones:** `token_hash` criptográfico, enum `estado` único, sin booleanos redundantes.
4. **Perfiles ≠ permisos:** `PerfilMusical` ligado a `Membership`, nunca otorga autorización.
5. **Inmutabilidad versiones:** `SetlistVersion`/`Item` inmutables. `version_vigente_id` → `SetlistVersion`. Sucesión acíclica, publicación atómica.
6. **Borrador independiente:** `SetlistDraftItem` editable nunca altera `SetlistVersion`.
7. **Restauración archivados:** Requiere operación explícita autorizada + `AuditLog`, sin tocar versiones.
8. **Consistencia Assignment/Participation:** `Participation.membership_id == Assignment.membership_id`, mismo `service_id`, `team_id`. Nadie responde por otro.
9. **Cancelación Service no destructiva:** `estado = 'cancelado'` conserva Assignment/Participation, no toca Setlist/Version.
10. **Propuestas append-only:** `ProposalDecisionEvent` inmutable, acumulativo, con `revision_borrador_base`.
11. **Modelo musical transponible:** `ChordPlacement` estructurado (raíz, calidad, extensiones, alteraciones, bajo).
12. **Sin sobrescrituras silenciosas:** `PendingSyncOperation.revision_base` + `SyncConflict` (local+remoto+base).

---

## 6. Resolución de Conflictos Entre Módulos y Modelo

| Conflicto v0.1 | Resolución v0.2 |
|---|---|
| `Equipo 1:N Miembro` vs multi-equipo | `User 1:N Membership N:1 Team` |
| `Invitation` con secreto en claro + boolean + enum | `token_hash` + enum único `estado` + `JoinRequest` separado |
| `Setlist` FK a sí mismo para versiones | `Setlist.version_vigente_id → SetlistVersion` (entidad distinta) |
| `Acorde.numero_puerta` vs transposición | `ChordPlacement` estructurado (raíz, calidad, ext., alt., bajo) |
| Sin entidad `Service` | `Service` propia con `setlist_version_id` concreta |
| `Assignment` → `Setlist` | `Assignment` → `Service` + `Membership` |
| `Participation.conservada` redundante | `es_respuesta_vigente` + vigencia derivada de `Service.estado` |
| Colaboración sin entidades | `SetlistCollaborator` + `ChangeProposal` + `ProposalDecisionEvent` append-only |
| Roles 4 + "Director/Colaborador/Integrante" | 4 roles en `Membership.rol` + `SetlistCollaborator` por setlist |
| Último cambio ganador vs no sobrescribir | Eliminado LWW; `PendingSyncOperation` + `SyncConflict` + resolución explícita |
| Offline-first en Fase 4 | IndexedDB sync-ready desde inicio Fase 3 |

---

## 7. Estrategia Offline-First Coherente

| Categoría | Operaciones | Almacenamiento |
|---|---|---|
| **1. Lectura offline** | Biblioteca canciones/arreglos, `SongResource` descargados, `SetlistVersion` publicadas, agenda, asignaciones, participaciones, anuncios, perfiles, transposición en memoria | IndexedDB |
| **2. Escritura local encolable** | Edición `SetlistDraftItem`, `Song`, `Arrangement` (con `revision_base`), `ChangeProposal`, propio `PerfilMusical`, propia `Participation` (sujeta a revalidación servidor) | `PendingSyncOperation` en IndexedDB |
| **3. Exigen conexión** | Publicar `SetlistVersion`, restaurar archivado, aprobar/rechazar `ChangeProposal`, gestionar `SetlistCollaborator`, crear/aceptar/revocar `Invitation`, crear/revisar `JoinRequest`, activar/suspender/retirar/revocar/cambiar rol `Membership`, crear/cancelar `Service` oficial, asignar terceros, exportación completa equipo | Servidor (Supabase) + `AuditLog` |

**Separación estricta:** Service Worker (`Cache API`) = solo shell estático (HTML, JS, CSS, íconos). **Prohibido** datos privados en caché pública. IndexedDB = datos privados, cola, conflictos. Limpieza al cerrar sesión/revocar membresía.

**Recuperación:** `StorageManager.estimate()`, `persist()`, manejo `QuotaExceededError`, alerta operaciones pendientes, exportación JSON local, recuperación desde servidor.

---

## 8. Decisiones Técnicas Confirmadas y Pendientes

### Confirmadas (implementadas en código/Fase 1-3):
1. React + TypeScript + Vite (sin Tailwind)
2. Paleta oficial `#050505`, `#FFFFFF`, `#004DA8`, `#AA0E1B`
3. TypeScript strict mode
4. Git main + .gitignore
5. Vitest + jsdom + React Testing Library
6. `manifest.json` raíz + íconos
7. IndexedDB (`idb ^8.0.4`) con `fake-indexeddb` para tests
8. `vite-plugin-pwa` (`generateSW`) para SW de shell estático
9. Navegación 5 secciones sin librería externa (hash-based)
10. Arquitectura por capas (`domain`, `application`, `infrastructure`, `ui`)
11. Principio offline-first sin LWW, con `revision_base`, `PendingSyncOperation`, `SyncConflict`

### Pendientes de Aprobación Humana (producto):
1. ¿Director musical puede aprobar sus propias `ChangeProposal`?
2. Alcance exacto del rol `Líder` (crear/editar canciones, servicios, proponer sin `SetlistCollaborator`)
3. ¿Administrador puede publicar/ aprobar si no hay Director activo?
4. Exportación repertorio para Director musical
5. Catálogo público compartido entre equipos (futuro)

### Pendientes de Investigación Técnica:
1. `idb` vs `Dexie.js` (transacciones, índices compuestos, `QuotaExceededError`)
2. `StorageManager.persist()` y cuotas en móviles objetivo
3. React Router v7 (Library/SPA) vs alternativas ligeras
4. `generateSW` vs `injectManifest` en `vite-plugin-pwa`
5. Límites/precios oficiales Supabase, Firebase, hosting (Cloudflare Pages, Vercel, Netlify, GitHub Pages)

### Confirmada para Fase 4 (código + SQL listos, pendiente provisión externa):
- **Supabase** (PostgreSQL + Auth + RLS + Storage + RPC) seleccionado, encapsulado tras `RemoteBackendGateway`
- 4 migraciones SQL (`0001..0004`) con RLS completa, bucket privado `song-resources`, regla último Administrador, `token_hash`, publicación atómica, no autoaprobación, idempotencia, conflictos, cursor incremental
- IndexedDB `v5` con `sync_conflicts`, `sync_cursors`, `song_resources`, `local_resource_blobs`, `invitations`, `join_requests`, `setlist_collaborators`, `change_proposals`, `proposal_decision_events`
- `@supabase/supabase-js` instalado, `env.ts` rechaza `service_role` en cliente

---

## 9. Auditoría Cruzada — Resultados Individuales (24 + 2 puntos)

| # | Criterio | Resultado | Trazabilidad |
|---|----------|-----------|--------------|
| 1 | 9 módulos representados por datos suficientes | **VERIFICADO** | `MODELO_DATOS.md` §2, `ESPECIFICACION_FUNCIONAL.md` §2 |
| 2 | Procesos con entidades y relaciones necesarias | **VERIFICADO** | Incorporación, repertorio, setlists, propuestas, servicios, asignaciones, comunicaciones, sync |
| 3 | Sin cardinalidades contradictorias | **VERIFICADO** | Eliminada `Equipo 1:N Miembro`; corregidas `SetlistVersion`, `Service`, `Assignment`, `Participation` |
| 4 | Usuario en varios equipos | **VERIFICADO** | `User 1:N Membership N:1 Team` |
| 5 | Rol y estado independientes | **VERIFICADO** | `Membership.rol` / `estado` separados; solo `'activa'` habilita |
| 6 | Perfiles musicales ≠ permisos | **VERIFICADO** | `PerfilMusical` ligado a `Membership`, sin impacto autorización |
| 7 | Invitaciones y solicitudes con ciclo completo | **VERIFICADO** | `Invitation` (`token_hash`, enum) + `JoinRequest` + 5 estados `Membership` |
| 8 | Servicios con entidad propia | **VERIFICADO** | Entidad `Service` completa con auditoría |
| 9 | Asignaciones/participaciones = mismo integrante | **VERIFICADO** | Invariante `Participation.membership_id == Assignment.membership_id`, mismo Service/Team |
| 10 | Cancelación servicio no modifica setlist | **VERIFICADO** | `Service.estado='cancelado'` conserva todo, no toca `Setlist`/`Version` |
| 11 | Versiones publicadas inmutables | **VERIFICADO** | `SetlistVersion`/`Item` inmutables; borradores en `SetlistDraftItem` |
| 12 | Puntero versión vigente correcto | **VERIFICADO** | `Setlist.version_vigente_id → SetlistVersion` |
| 13 | Ítems de versión = snapshot completo | **VERIFICADO** | `SetlistVersion.snapshot_completo` + `SetlistVersionItem.snapshot_contenido_musical` |
| 14 | Propuestas conservan historial append-only | **VERIFICADO** | `ChangeProposal` + `ProposalDecisionEvent`; pendiente autoaprobación Director |
| 15 | Colaboradores = permisos por setlist | **VERIFICADO** | `SetlistCollaborator` por setlist, no quinto rol global |
| 16 | Biblioteca letras/acordes estructurada | **VERIFICADO** | `Song → Arrangement → SongSection → SectionLine → ChordPlacement` |
| 17 | Transposición viable | **VERIFICADO** | `raiz`, `calidad`, `extensiones`, `alteraciones`, `bajo_raiz` + `tonalidad_base` + `preferencia_alteraciones` |
| 18 | Recursos adjuntos representados | **VERIFICADO** | Entidad `SongResource` (PDF, audio, documento, imagen, enlace) |
| 19 | Enums coinciden con ciclos de vida | **VERIFICADO** | §7 `MODELO_DATOS.md` = `ESPECIFICACION_FUNCIONAL.md` = §8 `MODELO_DATOS.md` |
| 20 | Offline sin sobrescrituras silenciosas | **VERIFICADO** | Eliminado LWW; `PendingSyncOperation` + `SyncConflict` + `AuditLog` |
| 21 | Operaciones sensibles exigen conexión | **VERIFICADO** | Lista explícita categoría 3 en ambos documentos |
| 22 | Diagramas incluyen todas las entidades | **VERIFICADO** | 4 diagramas ER en `MODELO_DATOS.md` §3 con 29 entidades |
| 23 | 5 documentos comparten terminología/conteos | **VERIFICADO** | v0.2, 9 módulos, 4 roles + Collaborator, 29 entidades (27+2), 4 fases |
| 24 | Fases no contradicen offline-first | **VERIFICADO** | Fase 3 = persistencia local sync-ready + módulos; Fase 4 = backend/auth/sync |
| 25 | Seguridad tokens + aislamiento caché PWA | **VERIFICADO** | `token_hash` sin claro; datos privados solo IndexedDB, nunca `Cache API` SW |
| 26 | Rigor técnico y fuentes en `DECISIONES_TECNICAS.md` | **VERIFICADO** | Cuotas dinámicas MDN, distinción 5 piezas PWA, React Router v7/Remix, testing por capas, build vs hosting, fechas 2026-12-16 |

**Todos los 26 puntos: VERIFICADO EN DOCS**

---

## 10. Problemas Que Continúan Abiertos

1. **Decisiones de producto pendientes (4):** Autoaprobación Director, alcance `Líder`, respaldo Administrador sin Director, exportación Director / catálogo público.
2. **Investigaciones técnicas pendientes (5):** `idb` vs `Dexie.js`, `StorageManager.persist()` en móviles, enrutamiento SPA, estrategia `vite-plugin-pwa`, límites/precios proveedores.
3. **Fase 4 — Configuración externa obligatoria:** Crear proyecto Supabase (o Docker Desktop `npx supabase start`), aplicar 4 migraciones SQL, configurar `.env.local` con `VITE_SUPABASE_URL` + `PUBLISHABLE_KEY`, SMTP propio (Plan Free = 2 correos/hora), pruebas E2E contra instancia viva.
4. **Verificación manual PWA offline:** Prueba interactiva en navegador real (`vite preview` / HTTPS) de instalación, recarga offline, flujos completos, `Fullscreen`/`Wake Lock`.
5. **Commits de Git:** No se han realizado commits desde los 2 históricos de Fase 1 (`33be52b`, `41a9c93`). Pendiente decisión del usuario.

---

## 11. Confirmación de No Modificación de Código, Configuración o Dependencias

✅ **Confirmado:** Durante la corrección documental v0.2 (2026-12-16) **no se modificaron**:
- Archivos `.tsx`, `.ts` de implementación
- Archivos `.css`, `.html`
- `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`
- Lockfiles (`package-lock.json`)
- Dependencias (no se instalaron nuevas)
- Migraciones SQL (ya existían `0001..0004`, solo se documentaron)
- Bases de datos, credenciales, archivos `.env`
- Servicios externos

La Fase 2 es **exclusivamente documental** según restricciones.

---

## 12. Confirmación de No Commits

✅ **Confirmado:** No se realizaron commits en Git durante la corrección documental v0.2. El repositorio mantiene los **2 commits históricos originales de Fase 1** en rama `main`:
- `33be52b` — commit inicial Fase 1
- `41a9c93` — fixes de testing Fase 1

---

## 13. Clasificación Final

### **CORRECCIÓN DOCUMENTAL COMPLETADA CON OBSERVACIONES**

**Justificación:**
- ✅ Los 5 documentos están en versión **0.2** con historial de cambios
- ✅ Todas las correcciones solicitadas (secciones 3.1–3.8, 4–9 del prompt original) han sido aplicadas
- ✅ Modelo normalizado de **29 entidades** coherente con 9 módulos funcionales
- ✅ Auditoría cruzada de **26 puntos** verificada en documentos (consistencia interna)
- ✅ Estrategia offline-first coherente sin LWW, con 3 categorías de operación
- ✅ Decisiones técnicas corregidas con fuentes oficiales verificadas (2026-12-16)
- ✅ Bitácora corregida: conteos, numeración, separación hallazgos/correcciones/validaciones
- ✅ No se modificó código, configuración, dependencias ni se hicieron commits

**Observaciones (no bloqueantes para la corrección documental):**
- ⚠️ 4 decisiones de producto pendientes de aprobación humana
- ⚠️ 5 investigaciones técnicas pendientes antes de implementar Fases 3–4
- ⚠️ Fase 4 implementada en código/SQL pero **pendiente provisión de proyecto Supabase o Docker** y pruebas contra instancia viva
- ⚠️ Verificación manual PWA offline en navegador real pendiente
- ⚠️ Fase 2 **no declarada aprobada** — queda sujeta a revisión independiente posterior

---

## 14. Próximos Pasos Recomendados

1. **Revisión independiente** de los 5 documentos v0.2 por parte del equipo/producto
2. **Aprobación de las 4 decisiones de producto pendientes** (§8.2)
3. **Ejecución de investigaciones técnicas pendientes** (§8.3) antes de continuar implementación
4. **Provisión de proyecto Supabase** (o Docker local) y configuración `.env.local`
5. **Aplicación de migraciones `0001..0004`** en PostgreSQL real
6. **Pruebas E2E contra instancia viva** + verificación manual PWA offline
7. **Commits deliberados** una vez validado el stack completo

---

**Fin del informe.**  
JN PLAY — Fase 2 Corrección Documental v0.2 — 2026-12-16