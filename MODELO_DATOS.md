# JN PLAY - MODELO DE DATOS v0.2

**Versión:** 0.2  
**Estado:** CORREGIDO — PENDIENTE DE REVISIÓN INDEPENDIENTE (Fase 2)  
**Última actualización:** 2026-12-16

## Historial de Cambios

| Versión | Fecha | Resumen de cambios |
|---------|-------|--------------------|
| 0.1 | 2026-12-11 | Borrador inicial del modelo de datos (12 entidades preliminares). |
| 0.2 | 2026-12-16 | Rediseño integral tras auditoría v0.1: separación `User` / `Team` / `Membership`; `PerfilMusical` vinculado a `Membership`; ciclo de vida de `Invitation` (con `token_hash`) y `JoinRequest`; rediseño `Setlist` → `SetlistVersion` → `SetlistVersionItem` + `SetlistDraftItem`; modelo musical estructurado y transponible (`Song`, `Arrangement`, `SongSection`, `SectionLine`, `ChordPlacement`, `SongResource`, `Tag`, `SongTag`) eliminando `numero_puerta`; incorporación de `Service`; integridad estricta en `Assignment` y `Participation`; colaboración y propuestas (`SetlistCollaborator`, `ChangeProposal`, `ProposalDecisionEvent` append-only); inclusión formal de `Announcement` (`Anuncio`), `Notification`, `AuditLog` y entidades técnicas de sincronización offline (`PendingSyncOperation`, `SyncConflict`) eliminando la estrategia de último cambio ganador. |
| 0.2 (Anexo Fase 3.2) | 2026-12-16 | Adición justificada en `SetlistVersion`: `estado_publicacion` (`'instantanea_local'` vs `'publicada_oficial'`) y `publicada_por` / `publicada_en` opcionales en instantáneas locales previas a Fase 4, manteniendo intacto `Setlist.estado` y sin redefinir `'publicado'`. |
| 0.2 (Anexo Fase 3.4) | 2026-12-16 | Adaptaciones compatibles para operación local previa a autenticación: `User.email` opcional cuando `es_registro_local = true`; `Membership.origen` admite `'registro_local'` con `rol` nullable y estado local `'pendiente'`/`'retirada'` (sin simular `'activa'`); `PerfilMusical.notas` opcional; `Service.descripcion` opcional y campos `responsable_membership_id`/`created_by`/`Assignment.creado_por` nullable hasta Fase 4. |
| 0.2 (Finalización Fase 4) | 2026-12-16 | Despliegue en PostgreSQL 17 (`jn-play-dev`) de `000500`, `000600` y `20261216203800`: paridad completa de colecciones en `rpc_sync_pull_changes` (incluidos `song_sections`, `section_lines`, `chord_placements`, `setlist_draft_items`, `setlist_versions` con `items`, `setlist_collaborators`, `change_proposals`, `proposal_decision_events`, `invitations` con `token_hash` redactado y `join_requests`), índices FK y RPC oficial en línea `rpc_restore_setlist_official`. |

---

## 1. Propósito

Diseñar un modelo de datos normalizado, coherente y preparado para operar con arquitectura *offline-first* desde el inicio. La cantidad final de entidades surge estrictamente de la normalización requerida para representar los nueve módulos funcionales sin duplicación de información, relaciones ambiguas, claves foráneas redundantes, estados contradictorios ni sobrescrituras silenciosas.

### Resumen de Entidades (29 entidades en total)

- **Entidades de dominio y auditoría (27):**
  - *Identidad, equipos e incorporación (6):* `User`, `Team`, `Membership`, `PerfilMusical`, `Invitation`, `JoinRequest`
  - *Biblioteca musical y recursos (8):* `Song`, `Arrangement`, `SongSection`, `SectionLine`, `ChordPlacement`, `SongResource`, `Tag`, `SongTag`
  - *Setlists, versiones y colaboración (7):* `Setlist`, `SetlistDraftItem`, `SetlistVersion`, `SetlistVersionItem`, `SetlistCollaborator`, `ChangeProposal`, `ProposalDecisionEvent`
  - *Servicios y participación (3):* `Service`, `Assignment`, `Participation`
  - *Comunicaciones y auditoría (3):* `Announcement` (`Anuncio`), `Notification`, `AuditLog`
- **Entidades técnicas de sincronización offline-first (2):**
  - `PendingSyncOperation`, `SyncConflict`

---

## 2. Entidades y Especificaciones

### 2.1. Identidad, Equipos, Membresías e Incorporación

#### 2.1.1. `User` (Usuario)
- **Propósito:** Identidad global única de una persona en JN PLAY, independiente de los equipos a los que pertenezca.
- **Campos:**
  - `id`: UUID (PK)
  - `nombre`: varchar(100) - obligatorio
  - `email`: varchar(150) - obligatorio en cuentas verificadas; opcional en registros locales previos a Fase 4 (`es_registro_local = true`)
  - `es_registro_local`: boolean - obligatorio en modo local, default false (distingue fichas locales sin cuenta autenticada)
  - `telefono`: varchar(20) - opcional
  - `imagen_perfil`: varchar(255) - opcional
  - `created_at`: timestamp - obligatorio
  - `updated_at`: timestamp - obligatorio
- **Regla crítica:** Los datos personales globales residen únicamente en `User`. Ningún rol de equipo, estado de membresía ni perfil musical de equipo pertenece a `User`.

#### 2.1.2. `Team` (Equipo)
- **Propósito:** Representar un equipo de alabanza (iglesia, campus o ministerio).
- **Campos:**
  - `id`: UUID (PK)
  - `nombre`: varchar(100) - obligatorio
  - `descripcion`: text - opcional
  - `direccion`: varchar(200) - opcional
  - `telefono`: varchar(20) - opcional
  - `created_by`: UUID - FK a `User` - obligatorio
  - `created_at`: timestamp - obligatorio
  - `updated_at`: timestamp - obligatorio
- **Regla:** No existe relación directa `Team 1:N User`; toda vinculación persona-equipo se realiza mediante `Membership`.

#### 2.1.3. `Membership` (Membresía)
- **Propósito:** Vincular a un `User` con un `Team`, encapsulando su rol de autorización y el estado de su pertenencia dentro de ese equipo específico.
- **Campos:**
  - `id`: UUID (PK)
  - `user_id`: UUID - FK a `User` - obligatorio
  - `team_id`: UUID - FK a `Team` - obligatorio
  - `rol`: enum(`'administrador'`, `'director_musical'`, `'lider'`, `'integrante'`) - opcional mientras `estado = 'pendiente'` (y `NULL` en registros locales previos a Fase 4); obligatorio al activar (`'activa'`)
  - `estado`: enum(`'pendiente'`, `'activa'`, `'suspendida'`, `'retirada'`, `'revocada'`) - obligatorio, default `'pendiente'`
  - `origen`: enum(`'creador'`, `'invitacion'`, `'solicitud_directa'`, `'registro_local'`) - obligatorio
  - `invitation_id`: UUID - FK a `Invitation` - opcional (solo si `origen = 'invitacion'`)
  - `join_request_id`: UUID - FK a `JoinRequest` - opcional
  - `aprobada_por`: UUID - FK a `Membership` (del mismo `Team`) - opcional
  - `aprobada_en`: timestamp - opcional
  - `suspendida_por`: UUID - FK a `Membership` (del mismo `Team`) - opcional
  - `suspendida_en`: timestamp - opcional
  - `finalizada_por`: UUID - FK a `Membership` (del mismo `Team`) - opcional (el propio usuario en retirada voluntaria o el administrador en revocación)
  - `finalizada_en`: timestamp - opcional
  - `motivo_estado`: text - opcional
  - `revision`: integer - obligatorio, default 1
  - `created_at`: timestamp - obligatorio
  - `updated_at`: timestamp - obligatorio
- **Reglas críticas:**
  - Un `User` puede tener múltiples `Membership` en distintos `Team`, con roles y estados independientes en cada uno.
  - Unicidad vigente: un `User` no puede tener más de una `Membership` en estado `'pendiente'`, `'activa'` o `'suspendida'` para el mismo `Team`.
  - `rol` y `estado` son conceptos independientes. Una `Membership` en estado `'pendiente'`, `'suspendida'`, `'retirada'` o `'revocada'` **no posee permisos operativos** de una membresía `'activa'`.

#### 2.1.4. `PerfilMusical` (Perfil Musical)
- **Propósito:** Registrar instrumentos, nivel de habilidad y funciones musicales de una `Membership` dentro de un equipo.
- **Campos:**
  - `id`: UUID (PK)
  - `membership_id`: UUID - FK a `Membership` - obligatorio
  - `instrumento`: varchar(50) - obligatorio
  - `habilidad_nivel`: enum(`'beginner'`, `'intermediate'`, `'advanced'`, `'expert'`) - opcional
  - `funcion`: varchar(50) - opcional (ej: `"vocalista principal"`, `"guitarra eléctrica"`, `"batería"`, `"piano"`)
  - `es_principal`: boolean - obligatorio, default false
  - `revision`: integer - obligatorio, default 1
  - `created_at`: timestamp - obligatorio
  - `updated_at`: timestamp - obligatorio
- **Evaluación de diseño (vinculación a `Membership` vs `User`):** Se vincula a `Membership` porque una misma persona puede desempeñar instrumentos o funciones distintas en cada equipo (por ejemplo, guitarrista en el equipo A y pianista en el equipo B). En fases futuras podría ofrecerse copiar perfiles desde otro equipo como asistente de UX sin acoplar permisos ni compartir registros entre equipos.
- **Restricciones:** Único `(membership_id, instrumento, funcion)`. Nunca otorga permisos de autorización.

#### 2.1.5. `Invitation` (Invitación)
- **Propósito:** Autorizar y rastrear invitaciones emitidas por un administrador para incorporarse a un `Team`.
- **Campos:**
  - `id`: UUID (PK)
  - `team_id`: UUID - FK a `Team` - obligatorio
  - `token_hash`: varchar(128) - obligatorio, único (hash criptográfico del código o token; nunca se persiste el secreto en claro)
  - `token_prefix`: varchar(12) - opcional (fragmento no sensible para identificación en panel administrativo)
  - `canal`: enum(`'enlace'`, `'codigo'`, `'email'`) - obligatorio
  - `email_destinatario`: varchar(150) - opcional (obligatorio cuando `canal = 'email'`)
  - `rol_sugerido`: enum(`'administrador'`, `'director_musical'`, `'lider'`, `'integrante'`) - obligatorio, default `'integrante'`
  - `estado`: enum(`'pendiente'`, `'aceptada'`, `'expirada'`, `'revocada'`) - obligatorio, default `'pendiente'`
  - `invitado_por`: UUID - FK a `Membership` (administrador del `Team`) - obligatorio
  - `expira_en`: timestamp - obligatorio
  - `aceptada_por_user_id`: UUID - FK a `User` - opcional
  - `aceptada_en`: timestamp - opcional
  - `revocada_por`: UUID - FK a `Membership` (administrador del `Team`) - opcional
  - `revocada_en`: timestamp - opcional
  - `created_at`: timestamp - obligatorio
  - `updated_at`: timestamp - obligatorio
- **Reglas críticas:**
  - Un único enum `estado` gobierna todo el ciclo de vida; no existe campo booleano redundante como `aceptada`.
  - Si `email_destinatario` está definido, la aceptación valida que corresponda al `User` autenticado con ese correo.
  - No puede aceptarse una invitación en estado `'expirada'`, `'revocada'` o `'aceptada'`, ni fuera de `expira_en`.

#### 2.1.6. `JoinRequest` (Solicitud de Incorporación)
- **Propósito:** Registrar formalmente toda solicitud de ingreso de un `User` a un `Team`, provenga de una `Invitation` aceptada o de una solicitud directa sin invitación.
- **Campos:**
  - `id`: UUID (PK)
  - `team_id`: UUID - FK a `Team` - obligatorio
  - `solicitante_user_id`: UUID - FK a `User` - obligatorio
  - `invitation_id`: UUID - FK a `Invitation` - opcional (`NULL` si es solicitud directa sin invitación)
  - `mensaje_solicitud`: text - opcional
  - `estado`: enum(`'pendiente'`, `'aprobada'`, `'rechazada'`, `'cancelada'`) - obligatorio, default `'pendiente'`
  - `revisada_por`: UUID - FK a `Membership` (administrador del `Team`) - opcional
  - `revisada_en`: timestamp - opcional
  - `motivo_decision`: text - opcional
  - `created_at`: timestamp - obligatorio
  - `updated_at`: timestamp - obligatorio
- **Distinción de actores:**
  - `Invitation.invitado_por`: quién invitó.
  - `JoinRequest.solicitante_user_id`: quién solicitó entrar.
  - `JoinRequest.revisada_por` / `Membership.aprobada_por`: quién aprobó o rechazó.
  - `Membership.user_id`: quién se incorporó finalmente.

---

### 2.2. Biblioteca Musical y Recursos

#### Decisión de alcance de la biblioteca musical
- **Recomendación adoptada:** La biblioteca musical (`Song` y todas sus entidades derivadas) **pertenece a cada `Team`** (`team_id` obligatorio en `Song`). Es la alternativa más sencilla que garantiza aislamiento completo de contenido, arreglos propios, notas internas, archivos adjuntos y sincronización offline por equipo sin colisiones de edición ni problemas de derechos entre iglesias o ministerios distintos.
- **Decisión pendiente de aprobación futura:** Evaluar en fases posteriores si se habilitará una biblioteca pública de referencia o copia controlada entre equipos autorizados sin romper el aislamiento por `Team`.

#### 2.2.1. `Song` (Canción)
- **Propósito:** Metadatos generales y compartidos de una canción dentro de la biblioteca de un `Team`.
- **Campos:**
  - `id`: UUID (PK)
  - `team_id`: UUID - FK a `Team` - obligatorio
  - `titulo`: varchar(150) - obligatorio
  - `artista`: varchar(100) - opcional
  - `autores`: varchar(200) - opcional
  - `tonalidad_original_raiz`: enum(`'C'`, `'C#'`, `'Db'`, `'D'`, `'D#'`, `'Eb'`, `'E'`, `'F'`, `'F#'`, `'Gb'`, `'G'`, `'G#'`, `'Ab'`, `'A'`, `'A#'`, `'Bb'`, `'B'`) - opcional
  - `tonalidad_original_modo`: enum(`'mayor'`, `'menor'`) - opcional
  - `bpm_original`: integer - opcional
  - `compas_original`: varchar(10) - opcional (ej: `'4/4'`, `'6/8'`)
  - `notas_generales`: text - opcional
  - `activa`: boolean - obligatorio, default true (eliminación lógica)
  - `revision`: integer - obligatorio, default 1
  - `created_by`: UUID - FK a `Membership` - obligatorio
  - `created_at`: timestamp - obligatorio
  - `updated_at`: timestamp - obligatorio

#### 2.2.2. `Arrangement` (Arreglo)
- **Propósito:** Versión o arreglo musical específico de una `Song`, sin duplicar sus metadatos generales.
- **Campos:**
  - `id`: UUID (PK)
  - `song_id`: UUID - FK a `Song` - obligatorio
  - `team_id`: UUID - FK a `Team` - obligatorio (debe coincidir con `Song.team_id`)
  - `nombre_arreglo`: varchar(100) - obligatorio (ej: `"Versión original"`, `"Acústico"`, `"Banda completa"`)
  - `descripcion`: text - opcional
  - `tonalidad_base_raiz`: enum(`'C'`, `'C#'`, `'Db'`, `'D'`, `'D#'`, `'Eb'`, `'E'`, `'F'`, `'F#'`, `'Gb'`, `'G'`, `'G#'`, `'Ab'`, `'A'`, `'A#'`, `'Bb'`, `'B'`) - obligatorio
  - `tonalidad_base_modo`: enum(`'mayor'`, `'menor'`) - obligatorio
  - `preferencia_alteraciones`: enum(`'sostenidos'`, `'bemoles'`, `'auto'`) - obligatorio, default `'auto'` (permite ortografía enarmónica coherente al transponer)
  - `bpm_referencia`: integer - opcional
  - `compas`: varchar(10) - opcional
  - `notas_musicales`: text - opcional
  - `es_predeterminado`: boolean - obligatorio, default false
  - `revision`: integer - obligatorio, default 1
  - `created_by`: UUID - FK a `Membership` - obligatorio
  - `created_at`: timestamp - obligatorio
  - `updated_at`: timestamp - obligatorio

#### 2.2.3. `SongSection` (Sección de Arreglo)
- **Propósito:** Secciones musicales ordenadas de un `Arrangement`.
- **Campos:**
  - `id`: UUID (PK)
  - `arrangement_id`: UUID - FK a `Arrangement` - obligatorio
  - `tipo_seccion`: enum(`'introduccion'`, `'estrofa'`, `'preestribillo'`, `'coro'`, `'puente'`, `'instrumental'`, `'solo'`, `'final'`, `'otro'`) - obligatorio
  - `etiqueta_seccion`: varchar(50) - obligatorio (ej: `"Estrofa 1"`, `"Coro"`, `"Puente 2"`)
  - `orden`: integer - obligatorio
  - `indicaciones_seccion`: text - opcional
  - `created_at`: timestamp - obligatorio
  - `updated_at`: timestamp - obligatorio
- **Restricción:** Único `(arrangement_id, orden)`.

#### 2.2.4. `SectionLine` (Línea de Sección)
- **Propósito:** Línea ordenada dentro de una `SongSection` que almacena el texto estructurado de la letra (o secuencia instrumental) sobre el cual se posicionan los acordes.
- **Campos:**
  - `id`: UUID (PK)
  - `section_id`: UUID - FK a `SongSection` - obligatorio
  - `orden`: integer - obligatorio
  - `tipo_linea`: enum(`'letra'`, `'instrumental'`, `'indicacion'`) - obligatorio, default `'letra'`
  - `texto_letra`: text - opcional (contenido textual de la línea; vacío si `tipo_linea = 'instrumental'`)
  - `compases_texto`: varchar(100) - opcional (guía de compases en secciones instrumentales)
  - `created_at`: timestamp - obligatorio
- **Restricción:** Único `(section_id, orden)`.

#### 2.2.5. `ChordPlacement` (Acorde Posicionado)
- **Propósito:** Representar un acorde musical estructurado, interpretable y transponible, anclado a una posición exacta dentro de una `SectionLine`.
- **Campos:**
  - `id`: UUID (PK)
  - `line_id`: UUID - FK a `SectionLine` - obligatorio
  - `posicion_caracter`: integer - obligatorio (desplazamiento `>= 0` sobre `texto_letra` o secuencia de ranuras instrumentales)
  - `orden_en_linea`: integer - obligatorio
  - `beat_posicion`: decimal(4,2) - opcional (posición rítmica dentro del compás si se especifica)
  - `raiz`: enum(`'C'`, `'C#'`, `'Db'`, `'D'`, `'D#'`, `'Eb'`, `'E'`, `'F'`, `'F#'`, `'Gb'`, `'G'`, `'G#'`, `'Ab'`, `'A'`, `'A#'`, `'Bb'`, `'B'`) - obligatorio
  - `calidad`: enum(`'maj'`, `'min'`, `'dim'`, `'aug'`, `'sus2'`, `'sus4'`, `'5'`, `'dom'`) - obligatorio, default `'maj'`
  - `extensiones`: varchar(30) - opcional (ej: `'7'`, `'maj7'`, `'9'`, `'11'`, `'13'`, `'6'`)
  - `alteraciones`: varchar(30) - opcional (ej: `'b5'`, `'#5'`, `'b9'`, `'#9'`, `'#11'`, `'add9'`)
  - `bajo_raiz`: enum(`'C'`, `'C#'`, `'Db'`, `'D'`, `'D#'`, `'Eb'`, `'E'`, `'F'`, `'F#'`, `'Gb'`, `'G'`, `'G#'`, `'Ab'`, `'A'`, `'A#'`, `'Bb'`, `'B'`) - opcional (para inversiones y acordes híbridos como `G/B` o `D/F#`)
  - `simbolo_display_override`: varchar(30) - opcional (solo ajuste visual excepcional; la lógica de transposición siempre opera sobre `raiz`, `calidad`, `extensiones`, `alteraciones`, `bajo_raiz` y `Arrangement.preferencia_alteraciones`)
  - `notas_acorde`: varchar(100) - opcional (ej: `"acorde de paso"`, `"arpegio"`)
  - `created_at`: timestamp - obligatorio
- **Regla crítica:** Se elimina `numero_puerta` como representación principal del acorde. La transposición calcula el desplazamiento en semitonos entre `Arrangement.tonalidad_base_raiz` y la tonalidad destino solicitada (en `SetlistDraftItem`, `SetlistVersionItem` o Modo Escenario), transponiendo tanto `raiz` como `bajo_raiz` y conservando `calidad`, `extensiones` y `alteraciones`.

#### 2.2.6. `SongResource` (Recurso Adjunto)
- **Propósito:** Representar archivos PDF, pistas de audio, partituras o documentos vinculados a una `Song` o `Arrangement`.
- **Campos:**
  - `id`: UUID (PK)
  - `team_id`: UUID - FK a `Team` - obligatorio
  - `song_id`: UUID - FK a `Song` - obligatorio
  - `arrangement_id`: UUID - FK a `Arrangement` - opcional
  - `tipo_recurso`: enum(`'pdf'`, `'audio'`, `'documento'`, `'imagen'`, `'enlace_referencia'`) - obligatorio
  - `nombre`: varchar(200) - obligatorio
  - `mime_type`: varchar(100) - opcional
  - `tamano_bytes`: bigint - opcional
  - `storage_key`: varchar(500) - opcional (identificador en almacenamiento de objetos; NULL si es enlace externo)
  - `url_externa`: varchar(500) - opcional
  - `checksum_sha256`: varchar(64) - opcional
  - `subido_por`: UUID - FK a `Membership` - obligatorio
  - `created_at`: timestamp - obligatorio

#### 2.2.7. `Tag` (Etiqueta / Categoría)
- **Propósito:** Vocabulario de etiquetas y categorías de búsqueda por equipo.
- **Campos:**
  - `id`: UUID (PK)
  - `team_id`: UUID - FK a `Team` - obligatorio
  - `nombre`: varchar(50) - obligatorio
  - `tipo`: enum(`'etiqueta'`, `'categoria'`) - obligatorio
  - `created_at`: timestamp - obligatorio
- **Restricción:** Único `(team_id, nombre, tipo)`.

#### 2.2.8. `SongTag` (Etiquetado de Canción)
- **Propósito:** Relación N:M entre `Song` y `Tag`.
- **Campos:**
  - `id`: UUID (PK)
  - `song_id`: UUID - FK a `Song` - obligatorio
  - `tag_id`: UUID - FK a `Tag` - obligatorio
  - `created_at`: timestamp - obligatorio
- **Restricción:** Único `(song_id, tag_id)`. Ambas entidades deben pertenecer al mismo `Team`.

---

### 2.3. Setlists, Versiones Inmutables y Colaboración

#### 2.3.1. `Setlist`
- **Propósito:** Identidad, metadatos generales, estado y puntero mutable hacia la versión publicada vigente de una planificación musical.
- **Campos:**
  - `id`: UUID (PK)
  - `team_id`: UUID - FK a `Team` - obligatorio
  - `nombre`: varchar(150) - obligatorio (ej: `"Domingo 01 - Mayo 2026"`)
  - `descripcion`: text - opcional
  - `estado`: enum(`'borrador'`, `'en_revision'`, `'publicado'`, `'archivado'`) - obligatorio, default `'borrador'`
  - `version_vigente_id`: UUID - FK a `SetlistVersion` - opcional (`NULL` hasta la primera publicación; puntero mutable hacia la versión oficial vigente)
  - `revision_borrador`: integer - obligatorio, default 1 (se incrementa con cada edición en `SetlistDraftItem` o metadatos del borrador)
  - `created_by`: UUID - FK a `Membership` - obligatorio
  - `archived_by`: UUID - FK a `Membership` - opcional
  - `archived_at`: timestamp - opcional
  - `restored_by`: UUID - FK a `Membership` - opcional
  - `restored_at`: timestamp - opcional
  - `created_at`: timestamp - obligatorio
  - `updated_at`: timestamp - obligatorio
- **Reglas críticas:**
  - `version_vigente_id` referencia únicamente a una `SetlistVersion` (nunca una clave foránea hacia `Setlist` ni viceversa para simular versiones).
  - Si `version_vigente_id` está definida, debe pertenecer al mismo `Setlist` y `Team`.
  - Un `Setlist` en estado `'archivado'` es de solo lectura; restaurarlo requiere operación explícita autorizada y auditada sin modificar ninguna `SetlistVersion` histórica.

#### 2.3.2. `SetlistDraftItem` (Ítem de Borrador de Setlist)
- **Propósito:** Almacenar el trabajo en curso del borrador editable de un `Setlist`, manteniéndolo completamente independiente de las instantáneas publicadas (`SetlistVersion` y `SetlistVersionItem`).
- **Campos:**
  - `id`: UUID (PK)
  - `setlist_id`: UUID - FK a `Setlist` - obligatorio
  - `song_id`: UUID - FK a `Song` - obligatorio
  - `arrangement_id`: UUID - FK a `Arrangement` - obligatorio
  - `posicion`: integer - obligatorio
  - `tonalidad_raiz`: enum(`'C'`, `'C#'`, `'Db'`, `'D'`, `'D#'`, `'Eb'`, `'E'`, `'F'`, `'F#'`, `'Gb'`, `'G'`, `'G#'`, `'Ab'`, `'A'`, `'A#'`, `'Bb'`, `'B'`) - obligatorio
  - `tonalidad_modo`: enum(`'mayor'`, `'menor'`) - obligatorio
  - `bpm`: integer - opcional
  - `notas`: text - opcional
  - `updated_by`: UUID - FK a `Membership` - obligatorio
  - `updated_at`: timestamp - obligatorio
- **Regla:** El borrador nuevo parte vacío o se inicializa copiando los ítems de `SetlistVersionItem` vigentes hacia `SetlistDraftItem` sin alterar la instantánea publicada anterior.

#### 2.3.3. `SetlistVersion` (Versión Publicada de Setlist)
- **Propósito:** Instantánea oficial, completa e inmutable de un `Setlist` en un punto de publicación.
- **Campos:**
  - `id`: UUID (PK)
  - `setlist_id`: UUID - FK a `Setlist` - obligatorio
  - `team_id`: UUID - FK a `Team` - obligatorio (coincide con `Setlist.team_id`)
  - `numero_version`: integer - obligatorio (`>= 1`, secuencial por `setlist_id`)
  - `version_anterior_id`: UUID - FK a `SetlistVersion` - opcional (`NULL` solo en `numero_version = 1`)
  - `estado_publicacion`: enum(`'instantanea_local'`, `'publicada_oficial'`) - obligatorio (distingue instantáneas locales congeladas offline sin backend/auth de versiones publicadas oficialmente en el equipo; una instantánea local nunca cambia `Setlist.estado` a `'publicado'`)
  - `publicada_por`: UUID - FK a `Membership` - obligatorio en `'publicada_oficial'`; `NULL` en `'instantanea_local'` sin autenticación
  - `publicada_en`: timestamp - obligatorio en `'publicada_oficial'`; `NULL` en `'instantanea_local'`
  - `notas_publicacion`: text - opcional
  - `snapshot_completo`: jsonb / texto estructurado - obligatorio (instantánea íntegra de metadatos del setlist e ítems con sus letras, acordes, tonalidades, BPM y notas al instante de publicar)
  - `created_at`: timestamp - obligatorio
- **Reglas obligatorias:**
  - **Inmutabilidad absoluta:** Una `SetlistVersion` publicada nunca se edita ni se elimina.
  - Publicar una nueva versión no cambia el contenido ni estado de las versiones anteriores.
  - `version_anterior_id` debe pertenecer al mismo `setlist_id` y `team_id`.
  - Prohibidas las autorreferencias (`version_anterior_id <> id`) y los ciclos en la cadena de sucesión (`numero_version` estrictamente mayor que el de `version_anterior_id`).
  - La publicación es una **operación atómica**: crea `SetlistVersion` + sus `SetlistVersionItem`, actualiza `Setlist.version_vigente_id`, cambia `Setlist.estado = 'publicado'` y registra evento en `AuditLog`.

#### 2.3.4. `SetlistVersionItem` (Ítem de Versión Publicada)
- **Propósito:** Representar de forma normalizada cada canción incluida dentro de una `SetlistVersion` inmutable.
- **Campos:**
  - `id`: UUID (PK)
  - `setlist_version_id`: UUID - FK a `SetlistVersion` - obligatorio
  - `song_id`: UUID - FK a `Song` - obligatorio
  - `arrangement_id`: UUID - FK a `Arrangement` - obligatorio
  - `posicion`: integer - obligatorio
  - `tonalidad_raiz`: enum(`'C'`, `'C#'`, `'Db'`, `'D'`, `'D#'`, `'Eb'`, `'E'`, `'F'`, `'F#'`, `'Gb'`, `'G'`, `'G#'`, `'Ab'`, `'A'`, `'A#'`, `'Bb'`, `'B'`) - obligatorio
  - `tonalidad_modo`: enum(`'mayor'`, `'menor'`) - obligatorio
  - `bpm`: integer - opcional
  - `notas_interpretacion`: text - opcional
  - `snapshot_contenido_musical`: jsonb / texto estructurado - obligatorio (copia congelada de secciones, líneas y acordes del arreglo al momento de publicación, garantizando reproducción exacta aunque la canción se modifique posteriormente)
- **Restricciones:** Inmutable junto con `SetlistVersion`. Único `(setlist_version_id, posicion)`.

#### 2.3.5. `SetlistCollaborator` (Colaborador Autorizado de Setlist)
- **Propósito:** Conceder autorización explícita y auditable a una `Membership` activa para colaborar sobre un `Setlist` específico, sin crear un rol global adicional.
- **Campos:**
  - `id`: UUID (PK)
  - `setlist_id`: UUID - FK a `Setlist` - obligatorio
  - `membership_id`: UUID - FK a `Membership` - obligatorio (mismo `Team` que `Setlist`, estado `'activa'`)
  - `nivel_acceso`: enum(`'proponer_cambios'`, `'editar_borrador'`) - obligatorio, default `'proponer_cambios'`
  - `autorizado_por`: UUID - FK a `Membership` (Director musical o Administrador del `Team`) - obligatorio
  - `estado`: enum(`'activo'`, `'revocado'`) - obligatorio, default `'activo'`
  - `created_at`: timestamp - obligatorio
  - `revoked_at`: timestamp - opcional

#### 2.3.6. `ChangeProposal` (Propuesta de Modificación)
- **Propósito:** Registrar propuestas de cambio sobre el borrador actual de un `Setlist` antes de afectar el borrador oficial o publicarse.
- **Campos:**
  - `id`: UUID (PK)
  - `setlist_id`: UUID - FK a `Setlist` - obligatorio
  - `team_id`: UUID - FK a `Team` - obligatorio
  - `revision_borrador_base`: integer - obligatorio (valor de `Setlist.revision_borrador` sobre el que se formuló la propuesta)
  - `autor_membership_id`: UUID - FK a `Membership` - obligatorio
  - `tipo_cambio`: enum(`'agregar_cancion'`, `'quitar_cancion'`, `'reordenar'`, `'cambiar_arreglo'`, `'cambiar_tonalidad'`, `'cambiar_bpm'`, `'editar_notas'`, `'editar_metadatos'`) - obligatorio
  - `elemento_objetivo_tipo`: enum(`'setlist'`, `'setlist_draft_item'`) - obligatorio
  - `elemento_objetivo_id`: UUID - opcional (NULL al proponer agregar un nuevo ítem aún no creado en `SetlistDraftItem`)
  - `valor_anterior`: jsonb / texto estructurado - opcional
  - `valor_propuesto`: jsonb / texto estructurado - obligatorio
  - `comentario_autor`: text - opcional
  - `estado`: enum(`'pendiente'`, `'aprobada'`, `'rechazada'`, `'retirada'`, `'obsoleta'`) - obligatorio, default `'pendiente'`
  - `created_at`: timestamp - obligatorio
  - `updated_at`: timestamp - obligatorio

#### 2.3.7. `ProposalDecisionEvent` (Evento de Revisión de Propuesta)
- **Propósito:** Historial acumulativo e inmutable (**append-only**) de toda creación, comentario, aprobación, rechazo, retiro u obsolescencia sobre una `ChangeProposal`.
- **Campos:**
  - `id`: UUID (PK)
  - `proposal_id`: UUID - FK a `ChangeProposal` - obligatorio
  - `actor_membership_id`: UUID - FK a `Membership` - obligatorio
  - `accion`: enum(`'creada'`, `'comentario'`, `'aprobada'`, `'rechazada'`, `'retirada'`, `'marcada_obsoleta'`) - obligatorio
  - `estado_resultante`: enum(`'pendiente'`, `'aprobada'`, `'rechazada'`, `'retirada'`, `'obsoleta'`) - obligatorio
  - `comentario`: text - opcional
  - `revision_borrador_momento`: integer - obligatorio
  - `created_at`: timestamp - obligatorio
- **Reglas críticas:**
  - Estrictamente *append-only*: una nueva decisión inserta un nuevo `ProposalDecisionEvent` sin sobrescribir ni borrar eventos anteriores.
  - Si se aprueba la propuesta, el borrador (`SetlistDraftItem` / `Setlist`) se actualiza y `Setlist.revision_borrador` se incrementa.
  - **Decisión pendiente:** Definir si el `Director musical` puede aprobar sus propias propuestas.

---

### 2.4. Servicios, Asignaciones y Participaciones

#### 2.4.1. `Service` (Servicio / Ensayo / Evento)
- **Propósito:** Representar un servicio, ensayo o evento calendarizado de un `Team`, desacoplado del ciclo de vida del `Setlist`.
- **Campos:**
  - `id`: UUID (PK)
  - `team_id`: UUID - FK a `Team` - obligatorio
  - `tipo_evento`: enum(`'servicio'`, `'ensayo'`, `'evento_especial'`) - obligatorio
  - `titulo`: varchar(150) - obligatorio
  - `fecha`: date - obligatorio
  - `hora_inicio`: time - obligatorio
  - `hora_fin`: time - opcional
  - `ubicacion`: varchar(200) - opcional
  - `responsable_membership_id`: UUID - FK a `Membership` (del mismo `Team`) - obligatorio en modo multiusuario; nullable en planificación local previa a Fase 4
  - `setlist_id`: UUID - FK a `Setlist` (del mismo `Team`) - opcional
  - `setlist_version_id`: UUID - FK a `SetlistVersion` - opcional (referencia a una versión publicada o instantánea local concreta, nunca dinámica; si existe, debe pertenecer a `setlist_id` y `team_id`)
  - `funciones_requeridas`: jsonb / lista estructurada - opcional (plantilla o listado de funciones musicales requeridas para detectar puestos aún sin cubrir)
  - `estado`: enum(`'planificado'`, `'confirmado'`, `'en_curso'`, `'finalizado'`, `'cancelado'`) - obligatorio, default `'planificado'`
  - `descripcion`: text - opcional
  - `notas`: text - opcional
  - `cancelado_por`: UUID - FK a `Membership` - opcional
  - `cancelado_en`: timestamp - opcional
  - `motivo_cancelacion`: text - opcional
  - `revision`: integer - obligatorio, default 1
  - `created_by`: UUID - FK a `Membership` - obligatorio
  - `created_at`: timestamp - obligatorio
  - `updated_at`: timestamp - obligatorio
- **Reglas críticas:**
  - La cancelación pertenece exclusivamente a `Service` (`estado = 'cancelado'`).
  - Cancelar un `Service` **no** modifica ni archiva automáticamente su `Setlist` ni sus `SetlistVersion`.
  - Cuando `setlist_version_id` está asignado, el servicio apunta a esa instantánea concreta e inmutable; publicar una versión posterior en el `Setlist` no cambia automáticamente el `Service` a menos que un responsable autorizado lo actualice explícitamente.

#### 2.4.2. `Assignment` (Asignación)
- **Propósito:** Convocar formalmente a una `Membership` activa a cubrir una función musical en un `Service`.
- **Campos:**
  - `id`: UUID (PK)
  - `service_id`: UUID - FK a `Service` - obligatorio
  - `team_id`: UUID - FK a `Team` - obligatorio (coincide con `Service.team_id` y `Membership.team_id`)
  - `membership_id`: UUID - FK a `Membership` - obligatorio
  - `funcion_musical`: varchar(100) - obligatorio
  - `estado`: enum(`'pendiente'`, `'aceptada'`, `'rechazada'`, `'tentativa'`, `'cancelada_admin'`) - obligatorio, default `'pendiente'`
  - `notas`: text - opcional
  - `creado_por`: UUID - FK a `Membership` - obligatorio
  - `revision`: integer - obligatorio, default 1
  - `created_at`: timestamp - obligatorio
  - `updated_at`: timestamp - obligatorio
- **Reglas:**
  - Estado inicial al crear la convocatoria: `'pendiente'`.
  - Para responder a una posición abierta, primero debe crearse la `Assignment` asignada formalmente a una `Membership` activa.
  - Si `Service.estado = 'cancelado'`, las `Assignment` conservan su historial intacto; el estado del servicio determina que ya no constituyen compromisos vigentes.

#### 2.4.3. `Participation` (Participación)
- **Propósito:** Registrar la respuesta e historial de respuestas de la `Membership` convocada en una `Assignment`.
- **Campos:**
  - `id`: UUID (PK)
  - `assignment_id`: UUID - FK a `Assignment` - obligatorio
  - `service_id`: UUID - FK a `Service` - obligatorio (coincide con `Assignment.service_id`)
  - `team_id`: UUID - FK a `Team` - obligatorio (coincide con `Assignment.team_id`)
  - `membership_id`: UUID - FK a `Membership` - obligatorio (debe ser exactamente igual a `Assignment.membership_id`)
  - `respuesta`: enum(`'aceptado'`, `'rechazado'`, `'disponible_tentativa'`) - obligatorio
  - `comentario`: text - opcional
  - `es_respuesta_vigente`: boolean - obligatorio, default true (si el integrante cambia su respuesta, el registro previo pasa a `false` y se crea un nuevo registro, preservando trazabilidad)
  - `respondida_en`: timestamp - obligatorio
- **Restricciones verificables:**
  - `Participation.membership_id = Assignment.membership_id`
  - `Participation.service_id = Assignment.service_id`
  - `Participation.team_id = Assignment.team_id = Service.team_id = Membership.team_id`
  - Ninguna persona puede crear una `Participation` sobre la `Assignment` de otra `Membership`.
  - No existe campo booleano redundante `conservada`: si el `Service` pasa a `'cancelado'`, las filas de `Participation` y `Assignment` se conservan íntegras y la regla de negocio derivada determina que no son compromisos vigentes.

---

### 2.5. Comunicaciones y Auditoría

#### 2.5.1. `Announcement` (`Anuncio`)
- **Propósito:** Comunicaciones importantes dirigidas a los integrantes activos de un `Team`.
- **Campos:**
  - `id`: UUID (PK)
  - `team_id`: UUID - FK a `Team` - obligatorio
  - `service_id`: UUID - FK a `Service` - opcional
  - `titulo`: varchar(150) - obligatorio
  - `contenido`: text - obligatorio
  - `prioridad`: enum(`'normal'`, `'importante'`, `'urgente'`) - obligatorio, default `'normal'`
  - `creado_por`: UUID - FK a `Membership` - obligatorio
  - `visible_desde`: timestamp - obligatorio
  - `visible_hasta`: timestamp - opcional (fecha/hora de expiración de visibilidad)
  - `activo`: boolean - obligatorio, default true (eliminación lógica)
  - `revision`: integer - obligatorio, default 1
  - `created_at`: timestamp - obligatorio
  - `updated_at`: timestamp - obligatorio

#### 2.5.2. `Notification` (Notificación)
- **Propósito:** Avisos dirigidos a una `Membership` concreta sobre asignaciones, servicios, propuestas, decisiones de membresía o anuncios importantes.
- **Campos:**
  - `id`: UUID (PK)
  - `team_id`: UUID - FK a `Team` - obligatorio
  - `membership_id`: UUID - FK a `Membership` - obligatorio
  - `tipo`: enum(`'asignacion'`, `'servicio'`, `'propuesta'`, `'membresia'`, `'anuncio'`) - obligatorio
  - `referencia_tipo`: varchar(50) - opcional
  - `referencia_id`: UUID - opcional
  - `titulo`: varchar(150) - obligatorio
  - `mensaje`: text - obligatorio
  - `leida`: boolean - obligatorio, default false
  - `leida_en`: timestamp - opcional
  - `created_at`: timestamp - obligatorio

#### 2.5.3. `AuditLog` (Registro de Auditoría)
- **Propósito:** Trazabilidad inmutable (*append-only*) de operaciones sensibles, cambios de estado críticos y resolución de conflictos offline.
- **Campos:**
  - `id`: UUID (PK)
  - `team_id`: UUID - FK a `Team` - opcional
  - `actor_user_id`: UUID - FK a `User` - obligatorio
  - `actor_membership_id`: UUID - FK a `Membership` - opcional
  - `accion`: varchar(100) - obligatorio
  - `entidad_tipo`: varchar(50) - obligatorio
  - `entidad_id`: UUID - obligatorio
  - `contexto`: jsonb / texto estructurado - obligatorio (estado anterior, estado nuevo, revisión base, resolución de conflicto, comentario)
  - `created_at`: timestamp - obligatorio

---

### 2.6. Entidades Técnicas de Sincronización Offline-First

#### 2.6.1. `PendingSyncOperation` (Cola Local de Operaciones)
- **Propósito:** Persistir en IndexedDB las escrituras locales permitidas offline hasta su sincronización validada con el servidor.
- **Campos:**
  - `id`: UUID (PK)
  - `team_id`: UUID - obligatorio
  - `actor_membership_id`: UUID - obligatorio
  - `entidad_tipo`: varchar(50) - obligatorio
  - `entidad_id`: UUID - obligatorio
  - `operacion`: enum(`'create'`, `'update'`, `'soft_delete'`) - obligatorio
  - `revision_base`: integer - obligatorio (revisión del registro al momento de editar offline; `0` si es creación)
  - `payload`: jsonb / objeto estructurado - obligatorio
  - `estado`: enum(`'pendiente'`, `'sincronizando'`, `'sincronizada'`, `'conflicto'`, `'rechazada'`) - obligatorio, default `'pendiente'`
  - `error_detalle`: text - opcional
  - `created_at_local`: timestamp - obligatorio
  - `synced_at`: timestamp - opcional

#### 2.6.2. `SyncConflict` (Conflicto de Sincronización)
- **Propósito:** Preservar íntegramente las versiones involucradas ante un cambio concurrente detectado al sincronizar, impidiendo sobrescrituras silenciosas.
- **Campos:**
  - `id`: UUID (PK)
  - `pending_operation_id`: UUID - FK a `PendingSyncOperation` - obligatorio
  - `team_id`: UUID - obligatorio
  - `entidad_tipo`: varchar(50) - obligatorio
  - `entidad_id`: UUID - obligatorio
  - `actor_membership_id`: UUID - obligatorio
  - `revision_base`: integer - obligatorio
  - `revision_remota`: integer - obligatorio
  - `datos_base`: jsonb / objeto estructurado - opcional (ancestro común si está disponible en caché local)
  - `datos_locales`: jsonb / objeto estructurado - obligatorio
  - `datos_remotos`: jsonb / objeto estructurado - obligatorio
  - `estado`: enum(`'pendiente'`, `'resuelto_local'`, `'resuelto_remoto'`, `'resuelto_fusionado'`) - obligatorio, default `'pendiente'`
  - `resuelto_por_membership_id`: UUID - opcional
  - `resuelto_en`: timestamp - opcional
  - `created_at`: timestamp - obligatorio

#### 2.6.3. Adaptaciones Compatibles de Fase 3.5 (Comunicaciones, Auditoría y Respaldos Locales)
Para operar localmente antes de incorporar autenticación e identidades reales en Fase 4:
- **`Announcement`:** Se explicita `estado` (`'borrador' | 'activo' | 'archivado'`) junto a `activo` y se admite `creado_por: UUID | null` (nulo en registros locales sin sesión). El ciclo visible en dispositivo distingue `borrador`, `programado`, `visible`, `vencido` y `archivado` sin simular distribución entre dispositivos.
- **`Notification`:** Se añade `alcance: 'equipo_local' | 'membresia'`, admitiendo `membership_id: null` para notificaciones locales de alcance de equipo y `clave_idempotencia` indexada (`by-idempotencia`) para evitar duplicados ante recargas o reintentos, sin fabricar destinatarios ficticios.
- **`AuditLog`:** Opera como almacén *append-only* en IndexedDB `v4` (`audit_logs`) con `actor_user_id: null`, `actor_membership_id: null`, `origen_evento: 'local' | 'remoto'` y prohibición de edición/eliminación en repositorio y aplicación.

#### 2.6.4. Modelo Remoto, Sincronización Incremental y Conflictos (Fase 4)
- **Esquema SQL remoto (`supabase/migrations/0001..0004`):** Implementa las entidades de dominio en PostgreSQL con llaves primarias UUID compatibles con cliente, restricciones compuestas (`Participation` referenciando `(assignment_id, service_id, team_id, membership_id)` en `assignments`), triggers de inmutabilidad en `setlist_versions`, `setlist_version_items`, `proposal_decision_events` y `audit_logs`, secuencia monótona `sync_cursor` (`BIGINT`), tabla de idempotencia `sync_operation_receipts(team_id, idempotency_key)` y registro de importaciones `migration_batches`.
- **IndexedDB `v4 → v5`:** Añade `sync_conflicts`, `sync_cursors`, `song_resources`, `local_resource_blobs`, `invitations`, `join_requests`, `setlist_collaborators`, `change_proposals` y `proposal_decision_events`.
- **Ampliaciones en `PendingSyncOperation`:** `clave_idempotencia`, `dependencias`, `intentos`, `ultimo_error`, `proximo_reintento_at`, estados `'enviando'`, `'error_recuperable'` y `'rechazada_autorizacion'`, y tipos `'song_resource'`, `'change_proposal'` y `'setlist_collaborator'`.
- **Almacenamiento de recursos (`SongResource`):** Bucket privado `song-resources` con prefijo `<team_id>/<song_id>/...`, límite de `50 MB` y separación explícita entre metadatos sincronizables y caché binaria local opcional (`local_resource_blobs`).

---

## 3. Diagramas ER (Conceptuales)

### 3.1. Identidad, Equipos, Incorporación y Comunicaciones
```
+------------+       1:N       +----------------+       N:1       +------------+
|    User    |---------------->|   Membership   |<----------------|    Team    |
+------------+                 +----------------+                 +------------+
| id (PK)    |                 | id (PK)        |                 | id (PK)    |
| email (UQ) |                 | user_id (FK)   |                 | nombre     |
+-----+------+                 | team_id (FK)   |                 | created_by |
      |                        | rol, estado    |                 +--+--+--+---+
      | 1:N                    +---+--------+---+                    |  |  |
      v                            |        |                        |  |  +--- 1:N --> Announcement
+--------------+                   | 1:N    | 1:N                    |  |                 (service_id opt)
| JoinRequest  |<--- N:1 opt ------+--------+----------- Invitation  |  |
+--------------+    (invitation_id)         |           +------------+  +--- 1:N --> AuditLog
| solicitante  |                            v                           |
| revisada_por |                 +----------------+                     +--- 1:N --> Notification
+--------------+                 | PerfilMusical  |
                                 +----------------+
                                 | membership_id  |
                                 | instrumento    |
                                 +----------------+
```

### 3.2. Biblioteca Musical y Recursos
```
+------------+  1:N  +------------+  1:N  +---------------+  1:N  +---------------+
|    Team    |------>|    Song    |------>|  Arrangement  |------>|  SongSection  |
+------------+       +------------+       +---------------+       +---------------+
      |                    |                     |                        | 1:N
      | 1:N                | 1:N                 | 0..N                   v
      v                    v                     v                +---------------+
+------------+       +------------+       +---------------+       |  SectionLine  |
|    Tag     |       |  SongTag   |<------| SongResource  |       +---------------+
+------------+       +------------+       +---------------+               | 1:N
      |                    ^                                              v
      +------- 1:N --------+                                      +---------------+
                                                                  | ChordPlacement|
                                                                  +---------------+
```

### 3.3. Setlists, Versiones Inmutables, Colaboración y Servicios
```
+------------+  1:N  +------------------+  1:N  +--------------------+
|  Setlist   |------>| SetlistDraftItem |       | SetlistCollaborator|
+------------+       +------------------+       +--------------------+
| id (PK)    |                 ^                          ^
| version_   |                 | objetivo opt             | N:1
| vigente_id +----+            |                          |
+-----+------+    |      +-----+----------+         +-----+-------+
      |           |      | ChangeProposal |         |   Setlist   |
      | 1:N       |      +----------------+         +-------------+
      v           v             | 1:N
+--------------------+          v
|   SetlistVersion   |   +-----------------------+
+--------------------+   | ProposalDecisionEvent | (append-only)
| id (PK)            |   +-----------------------+
| setlist_id (FK)    |
| version_anterior_id| (self FK sin ciclos)
+---------+----------+
          | 1:N
          v
+--------------------+       +-------------+  1:N  +--------------+  1:N  +---------------+
| SetlistVersionItem |<------|   Service   |------>|  Assignment  |------>| Participation |
+--------------------+ (ref  +-------------+       +--------------+       +---------------+
                      concreta)| setlist_id  |       | membership_id|======>| membership_id |
                               | setlist_    |       +--------------+       +---------------+
                               | version_id  |          (Restricción: misma Membership,
                               +-------------+           mismo Service y mismo Team)
```

### 3.4. Sincronización Offline-First (Almacenamiento Local)
```
+----------------------+  1:0..1  +------------------+       +----------+
| PendingSyncOperation |--------->|   SyncConflict   |------>| AuditLog |
+----------------------+          +------------------+       +----------+
| revision_base        |          | datos_base       |
| payload              |          | datos_locales    |
| estado               |          | datos_remotos    |
+----------------------+          +------------------+
```

---

## 4. Relaciones y Cardinalidades Principales

- `User 1:N Membership` — Un usuario puede pertenecer a múltiples equipos.
- `Team 1:N Membership` — Un equipo tiene múltiples membresías.
- `Membership 1:N PerfilMusical` — Una membresía puede registrar múltiples instrumentos/funciones en ese equipo.
- `Team 1:N Invitation` — Un equipo emite invitaciones; `Membership 1:N Invitation` (como `invitado_por`).
- `User 1:N JoinRequest` y `Team 1:N JoinRequest` — Un usuario puede solicitar ingreso a equipos; opcionalmente `Invitation 0..1:1 JoinRequest`.
- `Team 1:N Song` — Cada canción pertenece a un equipo.
- `Song 1:N Arrangement` — Una canción tiene uno o varios arreglos.
- `Arrangement 1:N SongSection` → `SongSection 1:N SectionLine` → `SectionLine 1:N ChordPlacement`.
- `Song 1:N SongResource` (y opcionalmente `Arrangement 1:N SongResource`).
- `Song N:M Tag` mediada por `SongTag`.
- `Team 1:N Setlist` — Un equipo posee muchos setlists.
- `Setlist 1:N SetlistDraftItem` — Ítems del borrador independiente vigente.
- `Setlist 1:N SetlistVersion` — Un setlist tiene versiones publicadas inmutables; `Setlist.version_vigente_id` apunta a `0..1 SetlistVersion`.
- `SetlistVersion 0..1:0..1 SetlistVersion` (`version_anterior_id`) — Sucesión acíclica dentro del mismo `Setlist` y `Team`.
- `SetlistVersion 1:N SetlistVersionItem` — Elementos de la instantánea publicada.
- `Setlist 1:N SetlistCollaborator` y `Membership 1:N SetlistCollaborator` — Colaboración específica por setlist.
- `Setlist 1:N ChangeProposal` → `ChangeProposal 1:N ProposalDecisionEvent` (append-only).
- `Team 1:N Service` — Un equipo agenda servicios, ensayos y eventos.
- `SetlistVersion 0..1:N Service` (y `Setlist 0..1:N Service`) — Un servicio referencia una versión publicada concreta (no dinámica).
- `Service 1:N Assignment` y `Membership 1:N Assignment`.
- `Assignment 1:N Participation` (historial de respuestas con una sola vigente) y `Membership 1:N Participation` (siempre la misma `Membership` de la `Assignment`).
- `Team 1:N Announcement` (`Anuncio`), opcionalmente vinculado a `Service 0..1:N Announcement`.
- `Membership 1:N Notification` y `Team 1:N Notification`.
- `Team 0..1:N AuditLog` y `User 1:N AuditLog`.
- `PendingSyncOperation 1:0..1 SyncConflict` (en almacenamiento local).

---

## 5. Reglas de Integridad y Restricciones Verificables

1. **Aislamiento multi-equipo y separación de identidad:** Todo dato operativo pertenece a un `Team`. `User` solo guarda identidad global; `rol` y `estado` pertenecen a `Membership`.
2. **Independencia rol vs estado:** Solo `Membership.estado = 'activa'` habilita los permisos de `Membership.rol`. Una membresía `'pendiente'`, `'suspendida'`, `'retirada'` o `'revocada'` carece de acceso privado.
3. **Seguridad de invitaciones:** `Invitation.token_hash` almacena únicamente un hash criptográfico. El estado de la invitación se representa con un único enum (`'pendiente'`, `'aceptada'`, `'expirada'`, `'revocada'`).
4. **Perfiles musicales separados de permisos:** `PerfilMusical` pertenece a `Membership` y nunca otorga permisos administrativos o editoriales.
5. **Inmutabilidad y sucesión de versiones:** `SetlistVersion` y `SetlistVersionItem` son inmutables. `Setlist.version_vigente_id` referencia a `SetlistVersion`. `version_anterior_id` pertenece al mismo `Setlist` y `Team`, sin autorreferencias ni ciclos, y con `numero_version` estrictamente creciente.
6. **Independencia del borrador y publicación atómica:** Editar `SetlistDraftItem` nunca altera una `SetlistVersion`. La publicación es atómica.
7. **Restauración de archivados:** Restaurar un `Setlist` `'archivado'` requiere operación explícita autorizada y registrada en `AuditLog`, sin modificar `SetlistVersion`.
8. **Consistencia estricta en `Assignment` y `Participation`:**
   - `Participation.membership_id == Assignment.membership_id`
   - `Participation.service_id == Assignment.service_id`
   - `Participation.team_id == Assignment.team_id == Service.team_id == Membership.team_id`
   - Ningún usuario puede responder la asignación de otra persona.
9. **Cancelación de `Service`:** Cambiar `Service.estado = 'cancelado'` conserva `Assignment` y `Participation`, no modifica `Setlist` ni sus versiones, y anula la vigencia de compromiso por regla derivada (sin campo booleano redundante).
10. **Propuestas append-only:** `ProposalDecisionEvent` es inmutable y acumulativo; las propuestas conservan `revision_borrador_base`, `valor_anterior` y `valor_propuesto`.
11. **Modelo musical sin duplicación y transponible:** `Song` conserva datos generales; `Arrangement` define estructura y tonalidad base; `ChordPlacement` guarda raíz, calidad, extensiones, alteraciones y bajo estructurados.
12. **Sin sobrescrituras silenciosas offline:** Toda escritura local encolada lleva `revision_base`; cualquier divergencia genera `SyncConflict` con preservación de versiones local, remota y base.

---

## 6. Índices Conceptuales Necesarios

- `User.email` (único global)
- `Membership(user_id, team_id)` (unicidad para estados `'pendiente' | 'activa' | 'suspendida'`)
- `Membership(team_id, estado)`
- `PerfilMusical(membership_id, instrumento, funcion)` (único)
- `Invitation.token_hash` (único) y `Invitation(team_id, estado, expira_en)`
- `JoinRequest(team_id, estado)` y `JoinRequest(solicitante_user_id, team_id)`
- `Song(team_id, titulo)` y `Song(team_id, activa)`
- `Arrangement(song_id)` y `SongSection(arrangement_id, orden)` (único)
- `SectionLine(section_id, orden)` (único) y `ChordPlacement(line_id, orden_en_linea)`
- `SongResource(team_id, song_id)` y `Tag(team_id, nombre, tipo)` (único)
- `Setlist(team_id, estado)` y `SetlistVersion(setlist_id, numero_version)` (único)
- `SetlistVersionItem(setlist_version_id, posicion)` (único)
- `SetlistCollaborator(setlist_id, membership_id)` (único para estado `'activo'`)
- `ChangeProposal(setlist_id, estado)` y `ProposalDecisionEvent(proposal_id, created_at)`
- `Service(team_id, fecha, estado)` y `Service(setlist_version_id)`
- `Assignment(service_id, membership_id)` y `Participation(assignment_id, es_respuesta_vigente)`
- `Announcement(team_id, visible_desde, visible_hasta, activo)`
- `Notification(membership_id, leida, created_at)`
- `AuditLog(team_id, entidad_tipo, entidad_id, created_at)`
- `PendingSyncOperation(estado, created_at_local)` y `SyncConflict(estado, entidad_tipo, entidad_id)`

---

## 7. Estados y Enums Oficiales

- **`Membership.rol`:** `'administrador'`, `'director_musical'`, `'lider'`, `'integrante'`
- **`Membership.estado`:** `'pendiente'`, `'activa'`, `'suspendida'`, `'retirada'`, `'revocada'`
- **`Membership.origen`:** `'creador'`, `'invitacion'`, `'solicitud_directa'`, `'registro_local'`
- **`PerfilMusical.habilidad_nivel`:** `'beginner'`, `'intermediate'`, `'advanced'`, `'expert'`
- **`Invitation.canal`:** `'enlace'`, `'codigo'`, `'email'`
- **`Invitation.estado`:** `'pendiente'`, `'aceptada'`, `'expirada'`, `'revocada'`
- **`JoinRequest.estado`:** `'pendiente'`, `'aprobada'`, `'rechazada'`, `'cancelada'`
- **`Arrangement.preferencia_alteraciones`:** `'sostenidos'`, `'bemoles'`, `'auto'`
- **`SongSection.tipo_seccion`:** `'introduccion'`, `'estrofa'`, `'preestribillo'`, `'coro'`, `'puente'`, `'instrumental'`, `'solo'`, `'final'`, `'otro'`
- **`SectionLine.tipo_linea`:** `'letra'`, `'instrumental'`, `'indicacion'`
- **`ChordPlacement.calidad`:** `'maj'`, `'min'`, `'dim'`, `'aug'`, `'sus2'`, `'sus4'`, `'5'`, `'dom'`
- **`SongResource.tipo_recurso`:** `'pdf'`, `'audio'`, `'documento'`, `'imagen'`, `'enlace_referencia'`
- **`Tag.tipo`:** `'etiqueta'`, `'categoria'`
- **`Setlist.estado`:** `'borrador'`, `'en_revision'`, `'publicado'`, `'archivado'`
- **`SetlistVersion.estado_publicacion`:** `'instantanea_local'`, `'publicada_oficial'`
- **`SetlistCollaborator.nivel_acceso`:** `'proponer_cambios'`, `'editar_borrador'`
- **`SetlistCollaborator.estado`:** `'activo'`, `'revocado'`
- **`ChangeProposal.estado`:** `'pendiente'`, `'aprobada'`, `'rechazada'`, `'retirada'`, `'obsoleta'`
- **`ProposalDecisionEvent.accion`:** `'creada'`, `'comentario'`, `'aprobada'`, `'rechazada'`, `'retirada'`, `'marcada_obsoleta'`
- **`Service.tipo_evento`:** `'servicio'`, `'ensayo'`, `'evento_especial'`
- **`Service.estado`:** `'planificado'`, `'confirmado'`, `'en_curso'`, `'finalizado'`, `'cancelado'`
- **`Assignment.estado`:** `'pendiente'`, `'aceptada'`, `'rechazada'`, `'tentativa'`, `'cancelada_admin'`
- **`Participation.respuesta`:** `'aceptado'`, `'rechazado'`, `'disponible_tentativa'`
- **`Announcement.prioridad`:** `'normal'`, `'importante'`, `'urgente'`
- **`Notification.tipo`:** `'asignacion'`, `'servicio'`, `'propuesta'`, `'membresia'`, `'anuncio'`
- **`PendingSyncOperation.estado`:** `'pendiente'`, `'sincronizando'`, `'sincronizada'`, `'conflicto'`, `'rechazada'`
- **`SyncConflict.estado`:** `'pendiente'`, `'resuelto_local'`, `'resuelto_remoto'`, `'resuelto_fusionado'`

---

## 8. Ciclos de Vida Principales

### 8.1. Incorporación y Ciclo de Vida de Membresía
1. **Con invitación (Opción D):** Administrador (`invitado_por`) genera `Invitation` con `token_hash` y `expira_en` en estado `'pendiente'`. El usuario receptor inicia sesión (con conexión), presenta el código/enlace, la invitación pasa a `'aceptada'` y se crea una `JoinRequest` vinculada (`invitation_id`) + `Membership` en estado `'pendiente'` (sin acceso privado aún). Un Administrador (`revisada_por`) aprueba o rechaza: si aprueba, `Membership` pasa a `'activa'` con su `rol`; si rechaza, `JoinRequest` pasa a `'rechazada'` y no se concede acceso.
2. **Sin invitación (solicitud directa):** Un `User` solicita acceso al `Team` generando `JoinRequest` con `invitation_id = NULL` y estado `'pendiente'` (sin acceso privado). Si el Administrador aprueba, se crea/activa `Membership` con `estado = 'activa'` y `rol` asignado; si rechaza, `JoinRequest.estado = 'rechazada'`.
3. **Suspensión, retirada voluntaria y revocación:**
   - **Suspensión:** Administrador cambia `Membership.estado` de `'activa'` a `'suspendida'` (reversible a `'activa'`).
   - **Retirada voluntaria:** El propio `User` cambia su `Membership.estado` a `'retirada'` (conserva historial en auditoría, versiones, asignaciones y participaciones).
   - **Revocación administrativa:** Administrador cambia `Membership.estado` a `'revocada'` (revoca acceso y colaboraciones activas en setlists; conserva historial).

### 8.2. Preparación y Publicación de Setlist y Servicio
1. `Service` se crea en estado `'planificado'` para una fecha/hora y ubicación, con un responsable (`Membership` activa).
2. `Director musical` (o colaborador autorizado) trabaja el `Setlist` en estado `'borrador'` editando `SetlistDraftItem`.
3. Colaboradores autorizados (`SetlistCollaborator`) envían `ChangeProposal` sobre `revision_borrador_base`; el `Director musical` registra decisiones en `ProposalDecisionEvent` (*append-only*).
4. Al finalizar la preparación, el `Director musical` ejecuta la **publicación atómica**: crea `SetlistVersion` + `SetlistVersionItem` inmutables (con `version_anterior_id` apuntando a la versión previa si existía), actualiza `Setlist.version_vigente_id` y `Setlist.estado = 'publicado'`.
5. `Service` referencia la `SetlistVersion` publicada concreta (`setlist_version_id`) y se asignan integrantes mediante `Assignment` (estado inicial `'pendiente'`).
6. Cada integrante convocado responde únicamente su propia `Assignment` creando su `Participation` (actualizando `Assignment.estado`).
7. Modo Escenario consume de forma offline la `SetlistVersion` publicada descargada en IndexedDB.

### 8.3. Cancelación de Servicio
1. Administrador o responsable autorizado (con conexión) cambia `Service.estado = 'cancelado'`, registrando `cancelado_por`, `cancelado_en`, `motivo_cancelacion` y entrada en `AuditLog`.
2. `Setlist` y `SetlistVersion` **no cambian de estado ni se archivan**.
3. `Assignment` y `Participation` **se conservan intactas** en el historial; el estado `'cancelado'` del servicio determina que esas convocatorias ya no representan compromisos vigentes.

---

## 9. Estrategia Offline-First y Sincronización

### 9.1. Clasificación de Operaciones
1. **Lectura disponible offline (IndexedDB):**
   - Biblioteca de canciones del equipo (`Song`, `Arrangement`, `SongSection`, `SectionLine`, `ChordPlacement`, `Tag`, `SongTag`).
   - `SongResource` descargados explícitamente por el usuario para uso offline (`checksum_sha256` verificado).
   - `Setlist` y sus `SetlistVersion` / `SetlistVersionItem` publicados (para Modo Escenario offline).
   - `Service`, `Assignment`, `Participation`, `Announcement`, `Notification` y `PerfilMusical` previamente sincronizados.
   - Transposición y ajuste visual en tiempo real en Modo Escenario (cálculo en memoria sin alterar la versión publicada).
2. **Escritura local encolable (`PendingSyncOperation`):**
   - Ediciones autorizadas sobre `SetlistDraftItem`, `Song` y `Arrangement` con `revision_base` registrada.
   - Creación de `ChangeProposal` sobre `revision_borrador_base`.
   - Edición del propio `PerfilMusical`.
   - Respuesta a `Assignment` propia (`Participation`) cuando el usuario tiene sesión local válida y el `Service` no figuraba cancelado en la última sincronización (sujeta a revalidación en servidor al reconectar).
3. **Operaciones que EXIGEN conexión obligatoria:**
   - Publicación oficial de `SetlistVersion` (operación atómica).
   - Restauración de `Setlist` archivado.
   - Aprobación/rechazo de `ChangeProposal` y gestión de `SetlistCollaborator`.
   - Creación, aceptación y revocación de `Invitation`.
   - Creación, aprobación y rechazo de `JoinRequest`.
   - Activación, suspensión, retirada voluntaria, revocación y cambio de rol de `Membership`.
   - Creación o cancelación oficial de `Service` y gestión de `Assignment` de otros integrantes.
   - Exportaciones completas del equipo y operaciones administrativas sensibles.

### 9.2. Resolución de Conflictos (Sin Último Cambio Ganador)
- Se **prohíbe** resolver conflictos concurrentes mediante *último cambio ganador* automático.
- Al reconectar, cada `PendingSyncOperation` envía su `revision_base`. Si la revisión remota avanzó (`revision_remota != revision_base`), el sistema detiene la aplicación automática y crea un `SyncConflict` preservando `datos_base`, `datos_locales` y `datos_remotos`.
- El usuario autorizado resuelve explícitamente el conflicto eligiendo conservar remoto, aplicar local o fusionar manualmente; la decisión se registra en `AuditLog`.

### 9.3. Aislamiento de Caché vs Datos Privados y Recuperación
- **Service Worker (Cache API):** Almacena **solo** activos estáticos públicos del shell de la PWA (HTML, JS, CSS, fuentes, íconos). **Prohibido** almacenar datos privados de equipos, canciones privadas, tokens o respuestas autenticadas en cachés públicas del Service Worker.
- **IndexedDB:** Almacena los datos privados del usuario/equipo, la cola `PendingSyncOperation` y los conflictos `SyncConflict`; se limpia explícitamente al cerrar sesión o revocar membresía.
- **Pérdida de almacenamiento local:** Dado que el navegador puede eviccionar datos *best-effort* ante presión de disco o el usuario puede limpiar el sitio, se contempla advertencia de operaciones pendientes no sincronizadas, exportación manual local de respaldo de borradores/cambios pendientes y recuperación completa desde el respaldo remoto del servidor para versiones publicadas y biblioteca sincronizada.
