# JN PLAY - ESPECIFICACIÓN FUNCIONAL v0.2

**Versión:** 0.2  
**Estado:** CORREGIDO — PENDIENTE DE REVISIÓN INDEPENDIENTE (Fase 2)  
**Última actualización:** 2026-12-16

## Historial de Cambios

| Versión | Fecha | Resumen de cambios |
|---------|-------|--------------------|
| 0.1 | 2026-12-11 | Borrador inicial de la especificación funcional (9 módulos, roles iniciales, offline-first). |
| 0.2 | 2026-12-16 | Alineación con `MODELO_DATOS.md` v0.2: unificación de los 4 roles de equipo y separación de `SetlistCollaborator` por setlist; matriz completa de permisos de 12 dimensiones con decisiones pendientes explícitas; ciclo completo de incorporación y estados de `Membership`; modelo musical estructurado y aislado por `Team`; entidades `Service`, `SetlistVersion` / `SetlistVersionItem` y `Announcement`; clasificación offline-first en 3 categorías sin sobrescrituras silenciosas; corrección de referencia de documento en Sección 8. |
| 0.2 (Fase 3.3) | 2026-12-16 | Registro de alcance implementado del Módulo 4 (Modo escenario) sobre instantáneas locales inmutables (`SetlistVersion` / `SetlistVersionItem`), con límites reales (sin publicación oficial remota ni audio). |
| 0.2 (Fase 3.4) | 2026-12-16 | Registro de implementación local de los Módulos 5 (Equipo e Integrantes), 6 (Agenda y Servicios) y 7 (Asignaciones y Participación) en IndexedDB, distinguiendo funciones locales de capacidades que exigen autenticación y backend. |
| 0.2 (Finalización Fase 4) | 2026-12-16 | Cierre operativo de Fase 4: adopción conservadora de mínimo privilegio en permisos (`allowDirectorSelfApproval: false`, `Líder` sin permisos administrativos ni de edición sin colaboración, publicación exclusiva de `Director musical` y respaldo JSON remoto exclusivo de `Administrador`), UI completa de gobernanza y migraciones aplicadas en `jn-play-dev`. |

---

## 1. Visión del Producto
JN PLAY debe convertirse en un espacio de trabajo centralizado para los equipos de alabanza. No debe limitarse a mostrar letras de canciones, sino que debe ayudar a organizar la preparación musical, coordinar integrantes, preparar servicios y facilitar el desarrollo de cada presentación.

La experiencia prioriza: facilidad de uso, rapidez, claridad, organización, colaboración, fiabilidad, acceso desde teléfonos y computadoras, y disponibilidad de información importante sin conexión a Internet.

## 2. Módulos Funcionales

### Módulo 1. Inicio y Panel Principal
- Vista personalizada según el rol activo (`Membership.rol`) y contexto del equipo (`Team`) seleccionado
- Próximo servicio (`Service`), fecha, hora y ubicación
- Setlist asignado (`SetlistVersion` concreta) y estado del servicio
- Participación del usuario (`Assignment` y `Participation` propias)
- Accesos rápidos
- Actividad reciente
- Anuncios importantes (`Announcement`) y notificaciones (`Notification`)
- Estado de conexión y sincronización (incluyendo operaciones en `PendingSyncOperation` y alertas de `SyncConflict`)
- Acciones pendientes

### Módulo 2. Biblioteca de Canciones
- Crear, editar, consultar y organizar canciones dentro de la biblioteca del `Team` (aislada por equipo para preservar privacidad y evitar colisiones; un catálogo público compartido queda como decisión pendiente de evaluación futura)
- Buscar por título, artista, tonalidad, etiquetas y categorías (`Tag`, `SongTag`)
- Registrar título, artista, autores, tonalidad original, compás y BPM (`Song`)
- Organizar letras y acordes en secciones estructuradas (`SongSection`: introducción, estrofa, preestribillo, coro, puente, instrumental, solo, final, otro), líneas (`SectionLine`) y acordes posicionados (`ChordPlacement` con raíz, calidad, extensiones, alteraciones y bajo invertido, sin depender de `numero_puerta` ni texto plano sin estructura)
- Cambiar la tonalidad mediante transposición automática de raíz y bajo respetando la preferencia de alteraciones (`Arrangement.preferencia_alteraciones`)
- Ajustar tamaño de letra en visualización
- Gestionar diferentes arreglos (`Arrangement`) de una misma canción sin duplicar sus datos generales
- Adjuntar recursos (`SongResource`): PDF, audio, documentos, imágenes y enlaces de referencia

### Módulo 3. Setlists
- Crear setlists (`Setlist`) por equipo
- Editar el borrador actual (`SetlistDraftItem`) de manera independiente a las versiones publicadas
- Ordenar canciones, seleccionar arreglos (`Arrangement`), establecer tonalidad, BPM y notas de interpretación
- Autorizar colaboradores específicos por setlist (`SetlistCollaborator`) sin crear roles globales adicionales
- Enviar y revisar propuestas de modificación (`ChangeProposal` y `ProposalDecisionEvent` con historial *append-only*)
- Publicar versiones oficiales inmutables (`SetlistVersion` y `SetlistVersionItem`) mediante operación atómica con conexión
- Archivar y restaurar setlists

**Regla fundamental de versiones:**
- Una versión publicada (`SetlistVersion` y sus `SetlistVersionItem`) es inmutable. No se puede modificar ni eliminar.
- Para modificar tras publicar: trabajar sobre un borrador independiente (`SetlistDraftItem`) → revisar propuestas si corresponde → publicar una nueva `SetlistVersion` de forma atómica → la versión anterior permanece conservada sin cambiar de contenido ni estado.
- `Setlist` mantiene un puntero mutable (`version_vigente_id`) hacia la `SetlistVersion` vigente sin alterar las históricas.
- Un setlist archivado es de solo lectura. Para volver a trabajar con él requiere operación explícita de restauración autorizada, con conexión y registrada en `AuditLog`.

### Módulo 4. Modo Escenario
- Experiencia de visualización independiente para utilizarse durante ensayos y servicios *(implementado en Fase 3.3 sobre instantáneas inmutables `SetlistVersion` / `SetlistVersionItem`)*
- Pantalla completa opcional mediante detección de capacidades (`Fullscreen API`) y bloqueo opcional de pantalla activa (`Screen Wake Lock API`) sin simular soporte cuando el navegador no lo permite
- Letras y acordes legibles a distancia mediante `SongSheet` reutilizado con ajuste fluido por palabra sin scroll horizontal y preservación de líneas vacías e indicaciones
- Transposición en memoria (por tonalidad destino, semitonos y preferencia de alteraciones) sin modificar los snapshots ni la biblioteca original
- Tamaño de texto ajustable, autodesplazamiento sobre el área musical (iniciar, pausar, reanudar, detener, 5 velocidades comprensibles, pausa por interacción manual, respeto a `prefers-reduced-motion`) y preferencias locales por dispositivo en `localStorage`
- Controles táctiles y atajos de teclado (`ArrowLeft`, `ArrowRight`, `Space`, `Escape`) con opción de ocultar/mostrar controles y selector rápido de canciones
- Funcionamiento sin conexión garantizado para instantáneas locales almacenadas en IndexedDB; distingue explícitamente `instantanea_local` de `publicada_oficial`
- No es una interfaz administrativa y no incluye todavía publicación oficial remota ni reproducción de audio (`SongResource`)

### Módulo 5. Equipo e Integrantes
- **Implementado localmente en Fase 3.4 (IndexedDB):**
  - Consultar información y resumen musical del equipo local activo (`Team`)
  - Crear, editar, buscar, filtrar por instrumento/función y archivar registros locales de integrantes (`User` + `Membership` con `origen = 'registro_local'`, `rol = null`, sin simular cuentas verificadas ni permisos)
  - Registrar y editar múltiples perfiles musicales (`PerfilMusical`) por membresía (instrumento, función, nivel de habilidad, perfil principal y notas), estrictamente separados de autorización
  - Consultar perfil individual del integrante con sus asignaciones e historial de participación
- **Pendiente de backend y autenticación (Fase 4):**
  - Asignar roles reales (`Administrador`, `Director musical`, `Líder`, `Integrante`), activar membresías verificadas, suspender/revocar acceso remoto, emitir `Invitation` y revisar `JoinRequest`

### Módulo 6. Agenda y Servicios
- **Implementado localmente en Fase 3.4 (IndexedDB):**
  - Calendario mensual con fechas locales (navegación mensual y selección por día) y vista cronológica con filtros por tipo de evento y estado
  - Creación, edición y consulta de servicios, ensayos y eventos (`Service`) con validación de fechas/horas, responsable local, funciones requeridas y asociación a una `SetlistVersion` concreta (con acceso directo al Modo escenario)
  - Cancelación local de `Service` (`estado = 'cancelado'`) conservando asignaciones, respuestas y sin modificar ni archivar el `Setlist` asociado

### Módulo 7. Asignaciones y Participación
- **Implementado localmente en Fase 3.4 (IndexedDB):**
  - Asignar integrantes locales a funciones musicales de un `Service` (`Assignment`, estado inicial `'pendiente'`)
  - Calcular cobertura de `funciones_requeridas` distinguiendo puestos sin asignar, pendientes/tentativos y cubiertos (y 0 vigentes si el servicio está cancelado)
  - Registrar respuestas de participación (`Participation`: `'aceptado'`, `'rechazado'`, `'disponible_tentativa'`) exigiendo `Participation.membership_id === Assignment.membership_id` y coincidencia de equipo y servicio, conservando el historial completo (`es_respuesta_vigente`)
- **Pendiente de backend y autenticación (Fase 4):**
  - Respuesta autenticada exclusivamente desde la sesión del propio integrante y notificaciones reales de convocatoria

### Módulo 8. Comunicaciones
- **Implementado localmente en Fase 3.5 (IndexedDB v4):**
  - Gestión local de anuncios (`Announcement` / `Anuncio`) con título, contenido, prioridad (`normal`, `importante`, `urgente`), estado (`borrador`, `activo`, `archivado`), ventana (`visible_desde`, `visible_hasta`), archivado no destructivo y asociación verificada a un `Service` del mismo equipo
  - Clasificación de vigencia local (`borrador`, `programado`, `visible`, `vencido`, `archivado`) y vista resumida de anuncios vigentes desde Inicio
  - Bandeja local de notificaciones (`Notification`) con alcance de dispositivo (`alcance = 'equipo_local'`, `membership_id = null`), deduplicación por `clave_idempotencia`, contador de no leídas y acciones de marcar leída / marcar todas como leídas
- **Pendiente de Fase 4:**
  - Entrega remota entre integrantes, destinatarios autenticados por `Membership` y notificaciones *push* (Web Push / FCM)
  - No implementar chat complejo en esta etapa; evaluar incorporación futura sin dependencia del producto inicial

### Módulo 9. Administración y Configuración
- **Implementado localmente en Fase 3.5 (IndexedDB v4):**
  - Panel de Administración accesible desde Inicio/barra lateral (sin alterar las 5 pestañas principales), con contadores reales desde IndexedDB (integrantes, canciones, setlists, servicios, anuncios, notificaciones no leídas, cola pendiente y auditoría)
  - Edición de configuración general del `Team` local (`nombre`, `descripcion`, `direccion`, `telefono`) preservando inmutable el identificador del equipo
  - Monitorización real de almacenamiento (`StorageManager.estimate()` y `persisted()` cuando están disponibles) con advertencia visible de riesgo de pérdida de datos locales
  - Historial de actividad *append-only* (`AuditLog`) filtrable por búsqueda, entidad y periodo, sin opciones de edición ni eliminación
  - Exportación completa de respaldo JSON (`jn-play-backup`, 23 stores de IndexedDB + preferencias de escenario + hash `SHA-256`), validación integral previa y restauración atómica con descarga de seguridad obligatoria y confirmación explícita en dos pasos
- **Pendiente de backend y autenticación (Fase 4):**
  - Invitaciones (`Invitation`), aprobación/rechazo de solicitudes (`JoinRequest`), gestión verificada de roles/estados de `Membership`, autorización multiusuario real y respaldos remotos en servidor

---

## 3. Roles, Estados, Incorporación y Colaboración

### 3.1. Roles de Equipo y Colaboración por Setlist
Se conservan exclusivamente **cuatro roles globales de equipo** en `Membership.rol`:
1. **`Administrador`**: Gobierno del equipo, membresías, invitaciones, aprobaciones, configuración, auditoría y respaldos.
2. **`Director musical`**: Dirección del repertorio, setlists, revisión de propuestas, autorización de colaboradores por setlist, publicación oficial de versiones y coordinación musical de servicios.
3. **`Líder`**: Coordinación operativa de servicios/ensayos y apoyo en repertorio y convocatorias (alcance específico frente a Director musical sujeto a decisiones pendientes marcadas en la matriz).
4. **`Integrante`**: Participación operativa, lectura de repertorio/setlists publicados, uso de Modo Escenario, gestión de su `PerfilMusical` y respuesta a sus propias `Assignment`.

**Colaboradores por Setlist (`SetlistCollaborator`):**
- No es un quinto rol global de equipo. Es una autorización específica otorgada por un `Director musical` o `Administrador` sobre un `Setlist` concreto a una `Membership` activa, con nivel `'proponer_cambios'` o `'editar_borrador'`.

### 3.2. Separación entre Rol y Estado de Membresía
- `Membership.estado` (`pendiente`, `activa`, `suspendida`, `retirada`, `revocada`) es completamente independiente de `Membership.rol`.
- Únicamente una membresía en estado **`activa`** habilita los permisos del rol asignado.
- Una persona con solicitud o membresía `pendiente`, `suspendida`, `retirada` o `revocada` **no obtiene acceso** al contenido privado del equipo ni puede crear/editar datos operativos.

### 3.3. Matriz de Permisos por Rol

| Operación / Capacidad | Administrador | Director musical | Líder | Integrante |
|---|---|---|---|---|
| **Lectura** (canciones, setlists publicados, agenda, anuncios propios del equipo) | Sí | Sí | Sí | Sí |
| **Creación** (canciones, arreglos, borradores de setlist, servicios, anuncios) | Sí *(servicios, anuncios; repertorio/setlists según config. — Pendiente confirmar)* | Sí *(canciones, arreglos, setlists, servicios, anuncios)* | Parcial *(anuncios/ensayos; canciones y setlists: Pendiente)* | No *(salvo su propio `PerfilMusical`)* |
| **Edición** (canciones, borradores de setlist, servicios, perfiles) | Sí *(equipo, servicios, anuncios; perfiles de equipo)* | Sí *(canciones, arreglos, borradores de setlist, servicios)* | Parcial *(servicios asignados; repertorio: Pendiente)* | Solo su `PerfilMusical`, su `Participation` propia y borrador si es `SetlistCollaborator('editar_borrador')` |
| **Eliminación lógica** (canciones, borradores/archivado de setlists, anuncios) | Sí | Sí *(canciones, setlists, borradores)* | No *(Pendiente para anuncios/ensayos propios)* | No |
| **Propuestas** (`ChangeProposal` sobre borrador de setlist) | Sí | Sí | Sí si es `SetlistCollaborator` *(o nativo: Pendiente)* | Sí únicamente si es `SetlistCollaborator` en ese setlist |
| **Aprobación** (propuestas de cambio en setlists / solicitudes de ingreso) | Solicitudes `JoinRequest`: Sí. Propuestas setlist: *(Pendiente)* | Propuestas setlist: Sí *(autoaprobación propia: Pendiente)* | No | No |
| **Publicación** (publicar `SetlistVersion` oficial y restaurar setlists archivados) | Restauración/respaldo: Sí. Publicación musical: *(Pendiente si no es Director)* | Sí *(control principal de publicación oficial)* | No | No |
| **Invitaciones** (emitir, consultar y revocar `Invitation`) | Sí | No *(Pendiente si puede invitar con aprobación)* | No | No |
| **Gestión de miembros** (activar, asignar rol, suspender, revocar `Membership`) | Sí | No | No | No *(solo su propia retirada voluntaria)* |
| **Administración** (configuración de `Team`, auditoría `AuditLog`, estadísticas) | Sí | Solo estadísticas musicales *(config./auditoría: No)* | No | No |
| **Exportación y respaldos** (exportación completa del equipo vs personal) | Exportación completa del equipo y respaldos | Exportación de repertorio/setlists *(Pendiente)* | Lectura/descarga offline personal | Solo descarga offline permitida y exportación de sus borradores locales |
| **Operaciones sensibles** (cambio de roles admin, revocaciones, restauración archivados, publicación, resolución de conflictos críticos) | Sí *(requiere conexión)* | Publicación/restauración setlist y conflictos musicales *(requiere conexión)* | No | No |

#### Decisiones Pendientes sobre Permisos y sus Implicaciones
1. **¿Puede el `Director musical` aprobar sus propias `ChangeProposal`?**
   - *Si SÍ:* agiliza equipos pequeños con un solo director, pero reduce la revisión por pares.
   - *Si NO:* el Director edita directamente el borrador (registrado en `AuditLog`) o requiere aprobación de otro Director/Administrador cuando formaliza una propuesta.
2. **Alcance operativo exacto del rol `Líder`:**
   - Definir si `Líder` puede crear/editar canciones, servicios y asignaciones o proponer cambios en cualquier setlist sin autorización explícita previa de `SetlistCollaborator`. Implicación: determina la frontera entre coordinación de ensayos y dirección musical.
3. **¿Puede el `Administrador` publicar `SetlistVersion` o aprobar propuestas musicales cuando no hay `Director musical` activo?**
   - Implicación: evita bloqueos operativos en equipos pequeños donde el administrador cumple ambos roles, aunque conviene mantener `rol = 'director_musical'` o permitir respaldo explícito auditado.

**Resolución conservadora adoptada para Fase 4 (mínimo privilegio):**
- No se permite la autoaprobación de `ChangeProposal` por su propio autor (`allowDirectorSelfApproval = false`).
- `Líder` conserva únicamente lectura de equipo y las acciones que reciba explícitamente mediante `SetlistCollaborator`, sin permisos implícitos de administración ni de edición de repertorio/servicios.
- La publicación oficial de `SetlistVersion` (`rpc_publish_setlist_version`) y la aprobación/rechazo de `ChangeProposal` permanecen restringidas al `Director musical` activo; el `Administrador` conserva gestión de membresías, invitaciones, configuración, servicios, cancelaciones oficiales, restauración de setlists archivados (`rpc_restore_setlist_official`) y respaldos completos del equipo.
- Cuando la sesión está vinculada a un equipo remoto, la exportación/restauración JSON completa del espacio de trabajo queda restringida a `Administrador` activo.

### 3.4. Modelo de Incorporación y Ciclo de Vida de Membresía (Opción D)
1. **Creación del equipo:** Un `User` autenticado crea un `Team` y obtiene automáticamente una `Membership` con `rol = 'administrador'`, `estado = 'activa'` y `origen = 'creador'`.
2. **Emisión de invitación:** Un Administrador genera una `Invitation` (`estado = 'pendiente'`, `invitado_por`, `expira_en`). El código/enlace se entrega al destinatario, pero en base de datos solo se persiste `token_hash` (nunca en claro).
3. **Aceptación de invitación (requiere conexión):** El `User` receptor presenta el código/enlace; el sistema verifica el hash, vigencia (`expira_en`) y correo si aplica, cambia `Invitation.estado = 'aceptada'`, registra `aceptada_por_user_id` y `aceptada_en`, y crea una `JoinRequest` vinculada + `Membership` en estado `'pendiente'` (sin acceso privado aún).
4. **Solicitud directa sin invitación (requiere conexión):** Un `User` sin invitación solicita unirse creando una `JoinRequest` (`invitation_id = NULL`, `estado = 'pendiente'`) y `Membership` `'pendiente'` sin acceso al contenido del equipo.
5. **Revisión administrativa (requiere conexión):** Un Administrador (`revisada_por`) evalúa la `JoinRequest`:
   - *Aprobación:* `JoinRequest.estado = 'aprobada'`, `Membership.estado = 'activa'`, se asigna `Membership.rol` definitivo y `aprobada_por`/`aprobada_en`.
   - *Rechazo:* `JoinRequest.estado = 'rechazada'`, no se activa la membresía ni se otorga acceso.
6. **Ciclo posterior:**
   - *Suspensión:* Administrador pasa `Membership.estado` de `'activa'` a `'suspendida'` (bloqueo temporal reversible).
   - *Retirada voluntaria:* El propio usuario pasa su `Membership.estado` a `'retirada'`, conservando historial.
   - *Revocación administrativa:* Administrador pasa `Membership.estado` a `'revocada'` y revoca sus `SetlistCollaborator` activos, conservando historial.

### 3.5. Colaboración en Setlists (Opción C)
- El `Director musical` (o `Administrador`) autoriza colaboradores explícitos por setlist mediante `SetlistCollaborator`.
- Los colaboradores autorizados crean `ChangeProposal` referenciando `revision_borrador_base`, el elemento objetivo (`Setlist` o `SetlistDraftItem`), `valor_anterior` y `valor_propuesto`.
- El `Director musical` revisa y registra su decisión en `ProposalDecisionEvent` (*append-only*, nunca sobrescribiendo eventos previos).
- Solo el `Director musical` (salvo decisión pendiente para Administrador de respaldo) ejecuta la publicación oficial atómica de `SetlistVersion`.

---

## 4. Modelo de Datos (Resumen)
Ver [MODELO_DATOS.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/MODELO_DATOS.md) para el detalle completo de campos, diagramas ER, cardinalidades e índices.

El modelo normalizado v0.2 consta de **29 entidades (27 entidades de dominio y auditoría + 2 entidades técnicas de sincronización offline-first)**:
- **Identidad, equipos e incorporación (6):** `User`, `Team`, `Membership`, `PerfilMusical`, `Invitation`, `JoinRequest`.
- **Biblioteca musical y recursos (8):** `Song`, `Arrangement`, `SongSection`, `SectionLine`, `ChordPlacement`, `SongResource`, `Tag`, `SongTag`.
- **Setlists, versiones y colaboración (7):** `Setlist`, `SetlistDraftItem`, `SetlistVersion`, `SetlistVersionItem`, `SetlistCollaborator`, `ChangeProposal`, `ProposalDecisionEvent`.
- **Servicios y participación (3):** `Service`, `Assignment`, `Participation`.
- **Comunicaciones y auditoría (3):** `Announcement` (`Anuncio`), `Notification`, `AuditLog`.
- **Sincronización offline-first (2):** `PendingSyncOperation`, `SyncConflict`.

---

## 5. Funcionamiento Offline-First
Característica esencial del producto desde el inicio de la arquitectura.

### 5.1. Reglas Fundamentales
1. **Nunca sobrescribir silenciosamente** cambios de otro usuario; prohibida la resolución automática tipo *último cambio ganador*.
2. Toda escritura local encolable almacena su `revision_base` en `PendingSyncOperation`.
3. Ante divergencia (`revision_remota != revision_base`), preservar íntegramente `datos_base`, `datos_locales` y `datos_remotos` en `SyncConflict` para resolución explícita del usuario autorizado.
4. Registrar actor, fecha, estado y contexto de cada resolución en `AuditLog`.
5. **Separación estricta de almacenamiento:** Los activos estáticos del shell PWA (HTML, JS, CSS, íconos públicos) van al caché del Service Worker; los datos privados de equipos, letras, setlists, cola pendiente y conflictos residen exclusivamente en **IndexedDB**, nunca en cachés públicas del Service Worker.

### 5.2. Clasificación de Operaciones
1. **Lectura disponible offline:** Biblioteca de canciones y arreglos del equipo sincronizados, `SongResource` descargados explícitamente, `SetlistVersion` publicadas (Modo Escenario), agenda (`Service`), `Assignment`, `Participation`, `Announcement` y `PerfilMusical` ya sincronizados, además de transposición en memoria en Modo Escenario.
2. **Escritura local encolable (`PendingSyncOperation`):** Edición autorizada de `SetlistDraftItem`, `Song` y `Arrangement` con `revision_base`, creación de `ChangeProposal`, edición del propio `PerfilMusical` y respuesta a `Assignment` propia (`Participation`) sujeta a revalidación estricta en servidor al reconectar.
3. **Operación que exige conexión obligatoria:** Publicación atómica de `SetlistVersion`, restauración de `Setlist` archivado, aprobación/rechazo de `ChangeProposal` sobre borrador oficial, gestión de `SetlistCollaborator`, creación/aceptación/revocación de `Invitation`, creación/revisión de `JoinRequest`, activación/suspensión/retirada/revocación/cambio de rol de `Membership`, creación/cancelación oficial de `Service`, asignación de terceros y exportación completa del equipo.

### 5.3. Riesgos de Almacenamiento Local y Recuperación
- El almacenamiento del navegador es por defecto *best-effort* y puede sufrir evicción ante falta de espacio o limpieza manual del usuario.
- Mitigación: monitoreo mediante `StorageManager.estimate()`, solicitud condicionada de `StorageManager.persist()`, manejo explícito de `QuotaExceededError`, alerta visible cuando existan `PendingSyncOperation` sin subir, exportación manual de respaldo local (JSON) y recuperación desde el servidor al reautenticarse.

---

## 6. Arquitectura Técnica Propuesta
Ver [DECISIONES_TECNICAS.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/DECISIONES_TECNICAS.md) para el análisis detallado y fuentes oficiales verificadas.
- **Frontend:** React + TypeScript estricto + Vite (sin Tailwind CSS).
- **PWA y Offline:** Web App Manifest (`manifest.json`), Service Worker con Workbox / `vite-plugin-pwa` solo para activos estáticos, e IndexedDB (`idb` vs `Dexie.js` pendiente de investigación) para datos privados y sincronización.
- **Backend, Auth y Storage remoto:** Pendiente de investigación y aprobación (Supabase como candidato a evaluar junto con alternativas).
- **Hosting:** Pendiente de definición (despliegue de build estático generado por Vite `dist/`).

---

## 7. Experiencia y Navegación
- Identidad visual: `#050505`, `#FFFFFF`, `#004DA8`, `#AA0E1B`
- Estética minimalista, moderna, diseño suizo adaptado a móviles (*mobile-first*)
- Navegación principal: Inicio, Canciones, Setlists, Agenda, Equipo
- Comunicaciones desde anuncios (`Announcement`) y notificaciones (`Notification`)
- Opciones administrativas desde perfil o menú correspondiente según rol activo

---

### 8.2. Estado de Implementación en Fase 4 (Backend Vivo `jn-play-dev`, Cliente y PWA)
- **Implementado en frontend, IndexedDB v5, adaptador Supabase y desplegado en `jn-play-dev` (`aubovgkcyzwoonsyqtcw`):**
  - Pantallas y servicio de autenticación (`AccountAndSyncPanel`, `authAndGovernanceService`): registro, inicio de sesión, recuperación/cambio de contraseña, captura de enlace `?invite=`, selector multi-equipo y cierre de sesión conservando operaciones pendientes sin mezclar sesiones ni exponer `service_role`.
  - Incorporación y gobernanza en línea (`rpc_create_invitation`, `rpc_revoke_invitation`, `rpc_accept_invitation`, solicitud directa en `join_requests`, `rpc_review_join_request`, `rpc_update_membership_access`, retirada voluntaria propia y vinculación de perfiles locales vía `rpc_link_local_member_account`) con hash SHA-256 de un solo uso y regla atómica de último Administrador.
  - Sincronización bidireccional *offline-first* (`syncEngineService`): ordenamiento topológico determinista (inclusive en ráfagas del mismo milisegundo), subida previa de adjuntos `SongResource` a Storage privado, paridad completa de `pull` en 2 dispositivos, limpieza segura de valores `null` remotos, resolución explícita de `SyncConflict` sin *último cambio ganador*, límites estrictos Categoría 3 en línea (`rpc_update_team_settings`, `rpc_cancel_service_official`, `rpc_restore_setlist_official`) y navegación por secciones en Modo Escenario.
  - Despliegue estático preparado con `vercel.json` (fallback SPA y cabeceras `no-cache` para `/sw.js` y `/manifest.json`).
- **Pendiente de acciones externas del propietario antes del piloto con el equipo:** configurar **SMTP propio** y **Site URL / Redirect URLs** en el panel de Supabase (`jn-play-dev`), desplegar `dist/` en hosting HTTPS (por ejemplo Vercel) definiendo `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`, y completar la guía de prueba manual multi-dispositivo y offline en navegador real.

## 8. Documentos de Diseño de la Fase 2
1. [DOCUMENTO_MAESTRO.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/DOCUMENTO_MAESTRO.md)
2. [ESPECIFICACION_FUNCIONAL.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/ESPECIFICACION_FUNCIONAL.md) *(este archivo)*
3. [MODELO_DATOS.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/MODELO_DATOS.md)
4. [DECISIONES_TECNICAS.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/DECISIONES_TECNICAS.md)
5. [BITACORA.md](file:///C:/Users/LP/.jnmusica/JN-PLAY/BITACORA.md)

---

## 9. Límites de la Fase 2
- No implementar funcionalidades ni crear componentes React nuevos
- No modificar archivos `.tsx`, `.ts`, `.css`, `.html`, `package.json` ni lockfiles
- No instalar dependencias
- No crear bases de datos, migraciones ni credenciales
- No conectar servicios externos ni publicar la aplicación
- No realizar commits

---

## 10. Estado de Revisión
La especificación v0.2 incorpora las correcciones de auditoría documental y queda pendiente de revisión independiente posterior antes de aprobar formalmente la Fase 2.
