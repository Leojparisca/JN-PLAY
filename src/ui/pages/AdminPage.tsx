import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  AdminOverview,
  createAdminAndBackupService,
} from '../../application/adminAndBackupService';
import { createAuthAndGovernanceService } from '../../application/authAndGovernanceService';
import { createCommunicationsService } from '../../application/communicationsService';
import { DomainValidationError } from '../../application/workspaceService';
import { AuditLog, Membership, Service } from '../../domain/models';
import { canPerformPermissionAction } from '../../domain/permissions';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';
import { BackupsPanel } from '../components/BackupsPanel';
import { CommunicationsPanel } from '../components/CommunicationsPanel';

export type AdminSectionTab =
  | 'resumen'
  | 'comunicaciones'
  | 'auditoria'
  | 'equipo'
  | 'respaldos';

interface AdminPageProps {
  teamId: string | null;
  initialTab?: AdminSectionTab;
  services: Service[];
  adminService: ReturnType<typeof createAdminAndBackupService>;
  communicationsService: ReturnType<typeof createCommunicationsService>;
  authService?: ReturnType<typeof createAuthAndGovernanceService>;
  gateway?: RemoteBackendGateway | null;
  isOnline?: boolean;
  activeRemoteMembership?: Membership | null;
  onNavigateMain: (
    section: 'inicio' | 'canciones' | 'setlists' | 'agenda' | 'equipo',
  ) => void;
  onWorkspaceChanged: (nextActiveTeamId?: string | null) => Promise<void>;
  onBackHome: () => void;
}

function formatBytes(bytes?: number): string {
  if (bytes === undefined || !Number.isFinite(bytes)) return 'No disponible';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function AdminPage({
  teamId,
  initialTab = 'resumen',
  services,
  adminService,
  communicationsService,
  authService,
  gateway = null,
  isOnline = true,
  activeRemoteMembership = null,
  onNavigateMain,
  onWorkspaceChanged,
  onBackHome,
}: AdminPageProps) {
  const [tab, setTab] = useState<AdminSectionTab>(initialTab);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [auditQuery, setAuditQuery] = useState('');
  const [auditEntityFilter, setAuditEntityFilter] = useState('');
  const [auditDaysFilter, setAuditDaysFilter] = useState<number>(0);

  const [teamNombre, setTeamNombre] = useState('');
  const [teamDescripcion, setTeamDescripcion] = useState('');
  const [teamDireccion, setTeamDireccion] = useState('');
  const [teamTelefono, setTeamTelefono] = useState('');
  const [teamSaveErrors, setTeamSaveErrors] = useState<string[]>([]);
  const [teamSaveFeedback, setTeamSaveFeedback] = useState<string | null>(null);
  const [savingTeam, setSavingTeam] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadOverviewAndLogs = useCallback(async () => {
    if (!teamId) {
      setOverview(null);
      setAuditLogs([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [ov, logs] = await Promise.all([
        adminService.getAdminOverview(teamId),
        adminService.listAuditLogs(teamId, {
          query: auditQuery,
          entityType: auditEntityFilter,
          days: auditDaysFilter,
        }),
      ]);
      setOverview(ov);
      setAuditLogs(logs);
      setTeamNombre(ov.team.nombre);
      setTeamDescripcion(ov.team.descripcion ?? '');
      setTeamDireccion(ov.team.direccion ?? '');
      setTeamTelefono(ov.team.telefono ?? '');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar el panel de administración.',
      );
    } finally {
      setLoading(false);
    }
  }, [adminService, auditDaysFilter, auditEntityFilter, auditQuery, teamId]);

  useEffect(() => {
    void loadOverviewAndLogs();
  }, [loadOverviewAndLogs]);

  async function handleSaveTeamConfig(e: FormEvent) {
    e.preventDefault();
    if (!teamId) return;
    setSavingTeam(true);
    setTeamSaveErrors([]);
    setTeamSaveFeedback(null);
    try {
      if (activeRemoteMembership && authService) {
        await authService.updateTeamSettingsRemote(gateway, isOnline, {
          teamId,
          nombre: teamNombre,
          descripcion: teamDescripcion,
          direccion: teamDireccion,
          telefono: teamTelefono,
          expectedUpdatedAt: overview?.team.updated_at,
          actorMembership: activeRemoteMembership,
        });
        setTeamSaveFeedback('Configuración del equipo actualizada oficialmente en servidor.');
      } else {
        await adminService.updateTeamConfig(teamId, {
          nombre: teamNombre,
          descripcion: teamDescripcion,
          direccion: teamDireccion,
          telefono: teamTelefono,
        });
        setTeamSaveFeedback('Configuración del equipo actualizada localmente.');
      }
      await loadOverviewAndLogs();
      await onWorkspaceChanged(teamId);
    } catch (err) {
      if (err instanceof DomainValidationError) {
        setTeamSaveErrors(err.errors);
      } else {
        setTeamSaveErrors([
          err instanceof Error
            ? err.message
            : 'No se pudo guardar la configuración del equipo.',
        ]);
      }
    } finally {
      setSavingTeam(false);
    }
  }

  const storageUsagePercent =
    overview?.storageInfo.usageBytes !== undefined &&
    overview.storageInfo.quotaBytes !== undefined &&
    overview.storageInfo.quotaBytes > 0
      ? (overview.storageInfo.usageBytes / overview.storageInfo.quotaBytes) * 100
      : undefined;

  return (
    <div className="page-stack">
      <div className="page-header">
        <div>
          <p className="eyebrow">Espacio de trabajo local</p>
          <h1>Administración, Comunicaciones y Respaldos</h1>
          <p className="page-subtitle">
            Operaciones administrativas locales en este dispositivo. La autenticación y
            autorización multiusuario llegarán en la Fase 4.
          </p>
        </div>
        <button type="button" className="btn-secundario" onClick={onBackHome}>
          Volver a Inicio
        </button>
      </div>

      <div className="badge-row" role="tablist" aria-label="Secciones de administración">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'resumen'}
          className={tab === 'resumen' ? 'btn-primario btn-compact' : 'btn-secundario btn-compact'}
          onClick={() => setTab('resumen')}
        >
          Resumen y almacenamiento
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'comunicaciones'}
          className={
            tab === 'comunicaciones' ? 'btn-primario btn-compact' : 'btn-secundario btn-compact'
          }
          onClick={() => setTab('comunicaciones')}
        >
          Comunicaciones ({overview?.counts.notificationsUnread ?? 0} sin leer)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'auditoria'}
          className={tab === 'auditoria' ? 'btn-primario btn-compact' : 'btn-secundario btn-compact'}
          onClick={() => setTab('auditoria')}
        >
          Actividad ({overview?.counts.auditLogs ?? 0})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'equipo'}
          className={tab === 'equipo' ? 'btn-primario btn-compact' : 'btn-secundario btn-compact'}
          onClick={() => setTab('equipo')}
        >
          Configuración del equipo
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'respaldos'}
          className={tab === 'respaldos' ? 'btn-primario btn-compact' : 'btn-secundario btn-compact'}
          onClick={() => setTab('respaldos')}
        >
          Respaldos y restauración
        </button>
      </div>

      {error && (
        <div className="form-alert alert-error" role="alert">
          {error}
        </div>
      )}

      {!teamId && tab !== 'respaldos' && (
        <section className="panel-card">
          <h2>Sin equipo local activo</h2>
          <p className="empty-hint">
            Selecciona o crea un equipo en Inicio para administrar anuncios, actividad o
            configuración. Si tienes un archivo de respaldo JSON, puedes restaurarlo desde la
            pestaña «Respaldos y restauración».
          </p>
        </section>
      )}

      {loading && teamId && (
        <section className="panel-card" aria-busy="true">
          <p className="empty-hint">Cargando información real de IndexedDB…</p>
        </section>
      )}

      {tab === 'resumen' && overview && (
        <div className="page-stack">
          <section className="panel-card">
            <div className="panel-header">
              <h2>Contadores reales del equipo: {overview.team.nombre}</h2>
              <span className="badge-local">Modo local sin servidor</span>
            </div>

            <dl className="status-grid">
              <div className="status-metric">
                <dt>Integrantes activos / total</dt>
                <dd>
                  {overview.counts.membersActive} / {overview.counts.membersTotal}
                </dd>
              </div>
              <div className="status-metric">
                <dt>Canciones activas</dt>
                <dd>{overview.counts.songsActive}</dd>
              </div>
              <div className="status-metric">
                <dt>Setlists activos</dt>
                <dd>{overview.counts.setlistsActive}</dd>
              </div>
              <div className="status-metric">
                <dt>Servicios y eventos</dt>
                <dd>{overview.counts.servicesTotal}</dd>
              </div>
              <div className="status-metric">
                <dt>Anuncios visibles / total</dt>
                <dd>
                  {overview.counts.announcementsVisible} / {overview.counts.announcementsTotal}
                </dd>
              </div>
              <div className="status-metric">
                <dt>Notificaciones sin leer</dt>
                <dd>{overview.counts.notificationsUnread}</dd>
              </div>
              <div className="status-metric">
                <dt>Operaciones pendientes de sync</dt>
                <dd>{overview.counts.pendingSyncOps}</dd>
              </div>
              <div className="status-metric">
                <dt>Eventos en auditoría</dt>
                <dd>{overview.counts.auditLogs}</dd>
              </div>
            </dl>

            <div className="form-actions">
              <button
                type="button"
                className="btn-secundario btn-compact"
                onClick={() => onNavigateMain('equipo')}
              >
                Ir a Equipo e Integrantes
              </button>
              <button
                type="button"
                className="btn-secundario btn-compact"
                onClick={() => onNavigateMain('agenda')}
              >
                Ir a Agenda y Servicios
              </button>
              <button
                type="button"
                className="btn-secundario btn-compact"
                onClick={() => setTab('comunicaciones')}
              >
                Abrir Comunicaciones
              </button>
              <button
                type="button"
                className="btn-secundario btn-compact"
                onClick={() => setTab('auditoria')}
              >
                Ver Historial de Actividad
              </button>
            </div>
          </section>

          <section className="panel-card">
            <h2>Estado del almacenamiento del navegador</h2>
            <dl className="status-grid">
              <div className="status-metric">
                <dt>Uso estimado</dt>
                <dd>
                  {overview.storageInfo.supported
                    ? formatBytes(overview.storageInfo.usageBytes)
                    : 'API no disponible'}
                </dd>
              </div>
              <div className="status-metric">
                <dt>Cuota estimada</dt>
                <dd>
                  {overview.storageInfo.supported
                    ? formatBytes(overview.storageInfo.quotaBytes)
                    : 'No informada'}
                </dd>
              </div>
              <div className="status-metric">
                <dt>Porcentaje aproximado</dt>
                <dd>
                  {storageUsagePercent !== undefined
                    ? `${storageUsagePercent.toFixed(1)} %`
                    : 'No calculable'}
                </dd>
              </div>
              <div className="status-metric">
                <dt>Persistencia del navegador</dt>
                <dd>
                  {overview.storageInfo.persisted === true
                    ? 'Concedida por el navegador'
                    : overview.storageInfo.persisted === false
                      ? 'Mejor esfuerzo (puede limpiarse bajo presión)'
                      : 'No consultable'}
                </dd>
              </div>
              <div className="status-metric">
                <dt>Último respaldo exportado</dt>
                <dd>
                  {overview.lastBackup
                    ? new Date(overview.lastBackup.generated_at).toLocaleString('es')
                    : 'Sin respaldos exportados'}
                </dd>
              </div>
            </dl>

            {storageUsagePercent !== undefined && storageUsagePercent >= 80 && (
                <div className="form-alert alert-error" role="alert">
                  El uso estimado supera el 80 % de la cuota reportada. Exporta un respaldo cuanto
                  antes.
                </div>
              )}

            <div className="form-alert alert-warning">
              <strong>Riesgo de pérdida de datos locales:</strong> Las estimaciones del navegador
              no son límites garantizados y actualmente no existe respaldo en la nube. Si limpias
              los datos del sitio o el navegador reclama espacio, puedes perder la información local.
              Genera respaldos JSON periódicos en «Respaldos y restauración».
            </div>
          </section>

          <section className="panel-card">
            <h2>Diseño previsto de roles y permisos (Fase 4)</h2>
            <p className="label-muted">
              Referencia documental v0.2: los roles futuros serán <strong>Administrador</strong>,{' '}
              <strong>Director musical</strong>, <strong>Líder</strong> e{' '}
              <strong>Integrante</strong> (más colaboradores por setlist). Actualmente no hay
              autenticación multiusuario ni cuentas verificadas, por lo que todas las acciones
              ejecutadas aquí son acciones locales del dispositivo.
            </p>
          </section>
        </div>
      )}

      {tab === 'comunicaciones' && teamId && (
        <CommunicationsPanel
          teamId={teamId}
          services={services}
          communicationsService={communicationsService}
          onNavigateToService={() => onNavigateMain('agenda')}
          onDataChanged={async () => {
            await loadOverviewAndLogs();
            await onWorkspaceChanged(teamId);
          }}
        />
      )}

      {tab === 'auditoria' && teamId && (
        <section className="panel-card">
          <div className="panel-header">
            <div>
              <h2>Historial de actividad local (append-only)</h2>
              <p className="label-muted">
                Registro acumulativo de eventos de negocio locales. Los registros históricos no se
                pueden editar ni eliminar.
              </p>
            </div>
            <span className="meta-pill">{auditLogs.length} evento(s)</span>
          </div>

          <div className="form-grid-3">
            <div className="form-field">
              <label htmlFor="audit-search">Buscar</label>
              <input
                id="audit-search"
                className="input-control"
                placeholder="Acción, tipo, ID o detalle…"
                value={auditQuery}
                onChange={(e) => setAuditQuery(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label htmlFor="audit-entity">Tipo de entidad</label>
              <select
                id="audit-entity"
                className="input-control"
                value={auditEntityFilter}
                onChange={(e) => setAuditEntityFilter(e.target.value)}
              >
                <option value="">Todos</option>
                <option value="announcement">Anuncios</option>
                <option value="service">Servicios</option>
                <option value="assignment">Asignaciones</option>
                <option value="participation">Participaciones</option>
                <option value="membership">Integrantes</option>
                <option value="perfil_musical">Perfiles musicales</option>
                <option value="team">Configuración de equipo</option>
                <option value="backup">Respaldos</option>
              </select>
            </div>

            <div className="form-field">
              <label htmlFor="audit-period">Periodo</label>
              <select
                id="audit-period"
                className="input-control"
                value={String(auditDaysFilter)}
                onChange={(e) => setAuditDaysFilter(Number(e.target.value))}
              >
                <option value="0">Todo el historial</option>
                <option value="7">Últimos 7 días</option>
                <option value="30">Últimos 30 días</option>
              </select>
            </div>
          </div>

          {auditLogs.length === 0 ? (
            <p className="empty-hint">
              No hay eventos registrados que coincidan con los filtros seleccionados.
            </p>
          ) : (
            <ul className="song-list">
              {auditLogs.map((entry) => (
                <li key={entry.id} className="panel-card audit-entry">
                  <div className="panel-header">
                    <strong>{entry.accion}</strong>
                    <span className="meta-pill">{entry.entidad_tipo}</span>
                  </div>
                  <p className="label-muted">
                    {new Date(entry.created_at).toLocaleString('es')} · Origen:{' '}
                    {entry.origen_evento} · Autor:{' '}
                    {entry.actor_membership_id ?? 'Sin sesión autenticada (dispositivo local)'}
                  </p>
                  {Object.keys(entry.contexto).length > 0 && (
                    <p className="label-muted">Detalle: {JSON.stringify(entry.contexto)}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === 'equipo' && overview && (
        <section className="panel-card">
          <h2>Configuración local del equipo</h2>
          <p className="label-muted">
            Edita la ficha general del equipo activo. Su identificador permanece inmutable para
            preservar relaciones locales.
          </p>

          {teamSaveErrors.length > 0 && (
            <div className="form-alert alert-error" role="alert">
              <ul>
                {teamSaveErrors.map((msg) => (
                  <li key={msg}>{msg}</li>
                ))}
              </ul>
            </div>
          )}
          {teamSaveFeedback && (
            <div className="form-alert alert-info" role="status">
              {teamSaveFeedback}
            </div>
          )}

          <form className="form-stack" onSubmit={handleSaveTeamConfig} noValidate>
            <div className="form-field">
              <label htmlFor="cfg-team-id">Identificador local (solo lectura)</label>
              <input
                id="cfg-team-id"
                className="input-control"
                value={overview.team.id}
                readOnly
                disabled
              />
            </div>

            <div className="form-field">
              <label htmlFor="cfg-team-name">Nombre del equipo *</label>
              <input
                id="cfg-team-name"
                className="input-control"
                value={teamNombre}
                onChange={(e) => setTeamNombre(e.target.value)}
                maxLength={100}
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="cfg-team-desc">Descripción</label>
              <textarea
                id="cfg-team-desc"
                className="input-control"
                rows={3}
                value={teamDescripcion}
                onChange={(e) => setTeamDescripcion(e.target.value)}
              />
            </div>

            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="cfg-team-dir">Dirección / sede</label>
                <input
                  id="cfg-team-dir"
                  className="input-control"
                  value={teamDireccion}
                  onChange={(e) => setTeamDireccion(e.target.value)}
                  maxLength={180}
                />
              </div>

              <div className="form-field">
                <label htmlFor="cfg-team-tel">Teléfono de contacto</label>
                <input
                  id="cfg-team-tel"
                  className="input-control"
                  value={teamTelefono}
                  onChange={(e) => setTeamTelefono(e.target.value)}
                  maxLength={40}
                />
              </div>
            </div>

            <div className="form-actions">
              <button type="submit" className="btn-primario" disabled={savingTeam}>
                {savingTeam ? 'Guardando…' : 'Guardar configuración'}
              </button>
            </div>
          </form>
        </section>
      )}

      {tab === 'respaldos' && (
        <BackupsPanel
          activeTeamId={teamId}
          lastBackup={overview?.lastBackup ?? null}
          adminService={adminService}
          canFullBackup={
            !activeRemoteMembership ||
            canPerformPermissionAction('team:full_backup', {
              membership: activeRemoteMembership,
            })
          }
          onBackupChanged={loadOverviewAndLogs}
          onRestored={async (nextActiveTeamId) => {
            await onWorkspaceChanged(nextActiveTeamId);
            await loadOverviewAndLogs();
          }}
        />
      )}
    </div>
  );
}
