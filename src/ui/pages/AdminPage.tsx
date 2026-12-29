import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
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
import { TeamDeleteSection } from '../components/TeamDeleteSection';
import {
  AppIcon,
  EmptyState,
  InlineNotice,
  LoadingState,
  SearchField,
  SelectField,
  TextAreaField,
  TextField,
} from '../design-system';

export type AdminSectionTab =
  | 'resumen'
  | 'comunicaciones'
  | 'auditoria'
  | 'equipo'
  | 'respaldos';

interface AdminPageProps {
  onDeleteTeam?: (name: string) => Promise<void>;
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
  onDeleteTeam,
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
  const hasLoadedRef = useRef(false);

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

    if (!hasLoadedRef.current) setLoading(true);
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
      hasLoadedRef.current = true;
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
    <div className="jn-admin-page">
      <header className="jn-admin-topbar">
        <button
          type="button"
          className="jn-admin-back-btn"
          aria-label="Volver a Inicio"
          title="Volver a Inicio"
          onClick={onBackHome}
        >
          <AppIcon name="chevron_left" size={22} />
        </button>
        <h1 className="jn-admin-title">Administración</h1>
        <span className="jn-admin-topbar-spacer" aria-hidden="true" />
      </header>

      <div className="jn-admin-tabs" role="tablist" aria-label="Secciones de administración">
        {(
          [
            { id: 'resumen', label: 'Resumen', ariaLabel: 'Resumen y almacenamiento' },
            { id: 'equipo', label: 'Equipo', ariaLabel: 'Configuración del equipo' },
            {
              id: 'comunicaciones',
              label: 'Avisos',
              ariaLabel: `Comunicaciones (${overview?.counts.notificationsUnread ?? 0} sin leer)`,
            },
            {
              id: 'auditoria',
              label: 'Actividad',
              ariaLabel: `Actividad (${overview?.counts.auditLogs ?? 0})`,
            },
            { id: 'respaldos', label: 'Respaldos', ariaLabel: 'Respaldos y restauración' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            aria-label={item.ariaLabel}
            className={`jn-admin-tab ${tab === item.id ? 'is-active' : ''}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && (
        <InlineNotice tone="danger" role="alert">
          {error}
        </InlineNotice>
      )}

      {!teamId && tab !== 'respaldos' && (
        <EmptyState
          title="Sin equipo local activo"
          description="Selecciona o crea un equipo en Inicio para administrar anuncios, actividad o configuración. Si tienes un archivo de respaldo JSON, puedes restaurarlo desde la pestaña «Respaldos y restauración»."
        />
      )}

      {loading && teamId && <LoadingState label="Cargando información real de IndexedDB…" />}

      {tab === 'resumen' && overview && (
        <div className="jn-admin-stack">
          <section className="jn-admin-hero" aria-label="Resumen del equipo">
            <span className="jn-admin-hero-eyebrow">Equipo activo</span>
            <h2
              className="jn-admin-hero-title"
              aria-label={`Contadores reales del equipo: ${overview.team.nombre}`}
            >
              {overview.team.nombre}
            </h2>
            <div className="jn-admin-hero-divider" aria-hidden="true" />
            <dl className="jn-admin-hero-metrics">
              <div className="jn-admin-hero-metric">
                <dd className="num">{overview.counts.membersActive}</dd>
                <dt>Integrantes</dt>
              </div>
              <div className="jn-admin-hero-metric">
                <dd className="num">{overview.counts.songsActive}</dd>
                <dt>Canciones</dt>
              </div>
              <div className="jn-admin-hero-metric">
                <dd className="num">{overview.counts.servicesTotal}</dd>
                <dt>Servicios</dt>
              </div>
              <div className="jn-admin-hero-metric">
                <dd className="num">{overview.counts.announcementsTotal}</dd>
                <dt>Avisos</dt>
              </div>
            </dl>
          </section>

          <section className="jn-admin-card" aria-label="Accesos rápidos">
            <span className="jn-micro-label jn-admin-card-label">Accesos rápidos</span>
            <ul className="jn-admin-link-list">
              <li className="jn-admin-link-item">
                <button
                  type="button"
                  className="jn-admin-link-btn"
                  onClick={() => onNavigateMain('equipo')}
                >
                  <span className="jn-admin-link-left">
                    <AppIcon name="group" size={19} />
                    <span>Integrantes y roles</span>
                  </span>
                  <AppIcon name="chevron_right" size={18} />
                </button>
              </li>
              <li className="jn-admin-link-item">
                <button
                  type="button"
                  className="jn-admin-link-btn"
                  onClick={() => onNavigateMain('agenda')}
                >
                  <span className="jn-admin-link-left">
                    <AppIcon name="calendar_month" size={19} />
                    <span>Agenda y servicios</span>
                  </span>
                  <AppIcon name="chevron_right" size={18} />
                </button>
              </li>
              <li className="jn-admin-link-item">
                <button
                  type="button"
                  className="jn-admin-link-btn"
                  onClick={() => setTab('comunicaciones')}
                >
                  <span className="jn-admin-link-left">
                    <AppIcon name="bell" size={19} />
                    <span>Comunicaciones</span>
                  </span>
                  <span className="jn-admin-link-right">
                    {overview.counts.notificationsUnread > 0 && (
                      <span className="jn-admin-badge">{overview.counts.notificationsUnread}</span>
                    )}
                    <AppIcon name="chevron_right" size={18} />
                  </span>
                </button>
              </li>
              <li className="jn-admin-link-item">
                <button
                  type="button"
                  className="jn-admin-link-btn"
                  onClick={() => setTab('auditoria')}
                >
                  <span className="jn-admin-link-left">
                    <AppIcon name="history" size={19} />
                    <span>Historial de actividad</span>
                  </span>
                  <AppIcon name="chevron_right" size={18} />
                </button>
              </li>
            </ul>
          </section>

          <section className="jn-admin-card jn-admin-storage-card" aria-label="Almacenamiento local">
            <span className="jn-micro-label">Almacenamiento local</span>
            <div className="jn-admin-storage-row">
              <strong className="jn-admin-storage-used num">
                {overview.storageInfo.supported
                  ? formatBytes(overview.storageInfo.usageBytes)
                  : 'No disponible'}
              </strong>
              {overview.storageInfo.supported && (
                <span className="jn-admin-storage-quota">
                  de {formatBytes(overview.storageInfo.quotaBytes)} disponibles
                </span>
              )}
            </div>
            <div className="jn-admin-progress-track" aria-hidden="true">
              <div
                className="jn-admin-progress-fill"
                style={{
                  width: `${Math.max(
                    storageUsagePercent && storageUsagePercent > 0 ? 4 : 0,
                    Math.min(100, storageUsagePercent ?? 0),
                  )}%`,
                }}
              />
            </div>
            <div className="jn-admin-storage-foot">
              <span className="jn-admin-storage-pill">
                <span
                  className={`jn-admin-storage-dot ${
                    overview.storageInfo.persisted === true ? 'is-ok' : ''
                  }`}
                  aria-hidden="true"
                />
                {overview.storageInfo.persisted === true
                  ? 'Almacenamiento activo'
                  : overview.storageInfo.persisted === false
                    ? 'Mejor esfuerzo'
                    : 'No consultable'}
              </span>
              <span className="jn-admin-storage-backup">
                {overview.lastBackup
                  ? `Respaldo: ${new Date(overview.lastBackup.generated_at).toLocaleDateString('es')}`
                  : 'Sin respaldos aún'}
              </span>
            </div>

            <p className="jn-admin-storage-backup" style={{ margin: 0 }}>
              Riesgo de pérdida de datos locales: exporta respaldos JSON periódicos desde «Respaldos».
            </p>

            {storageUsagePercent !== undefined && storageUsagePercent >= 80 && (
              <InlineNotice tone="danger" role="alert">
                El uso estimado supera el 80 % de la cuota reportada. Exporta un respaldo cuanto
                antes.
              </InlineNotice>
            )}
          </section>
        </div>
      )}

      {tab === 'comunicaciones' && teamId && (
        <div className="jn-admin-subpanel">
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
        </div>
      )}

      {tab === 'auditoria' && teamId && (
        <div className="jn-admin-stack">
          <section className="jn-admin-card jn-admin-audit-filter" aria-label="Filtros de actividad">
            <div className="jn-admin-section-head">
              <span className="jn-micro-label">Historial de actividad</span>
              <span className="jn-admin-count-pill num">{auditLogs.length}</span>
            </div>
            <div className="jn-admin-filter-grid">
              <SearchField
                id="audit-search"
                label="Buscar"
                placeholder="Acción, tipo, ID o detalle…"
                value={auditQuery}
                onChange={(e) => setAuditQuery(e.target.value)}
                onClear={() => setAuditQuery('')}
              />
              <div className="form-grid-2">
                <SelectField
                  id="audit-entity"
                  label="Tipo de entidad"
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
                </SelectField>

                <SelectField
                  id="audit-period"
                  label="Periodo"
                  value={String(auditDaysFilter)}
                  onChange={(e) => setAuditDaysFilter(Number(e.target.value))}
                >
                  <option value="0">Todo el historial</option>
                  <option value="7">Últimos 7 días</option>
                  <option value="30">Últimos 30 días</option>
                </SelectField>
              </div>
            </div>
          </section>

          <section className="jn-admin-card jn-admin-audit-card" aria-label="Eventos registrados">
            {auditLogs.length === 0 ? (
              <EmptyState
                title="Sin eventos coincidentes"
                description="No hay eventos registrados que coincidan con los filtros seleccionados."
              />
            ) : (
              <ul className="jn-admin-audit-list">
                {auditLogs.map((entry) => (
                  <li key={entry.id} className="jn-admin-audit-row">
                    <div className="jn-admin-audit-top">
                      <strong className="jn-admin-audit-action">{entry.accion}</strong>
                      <span className="jn-admin-entity-pill">{entry.entidad_tipo}</span>
                    </div>
                    {Object.keys(entry.contexto).length > 0 && (
                      <p className="jn-admin-audit-detail">
                        {JSON.stringify(entry.contexto)}
                      </p>
                    )}
                    <span className="jn-admin-audit-meta num">
                      {new Date(entry.created_at).toLocaleString('es')} · {entry.origen_evento}
                      {entry.actor_membership_id ? ` · ${entry.actor_membership_id}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === 'equipo' && overview && (
        <div className="jn-admin-stack">
          <section className="jn-admin-card jn-admin-team-card" aria-label="Configuración del equipo">
            <div className="jn-admin-section-head">
              <span className="jn-micro-label">Configuración del equipo</span>
              <span className="jn-admin-id-pill st-mono" title="Identificador local (solo lectura)">
                {overview.team.id.slice(0, 8)}
              </span>
            </div>

            {teamSaveErrors.length > 0 && (
              <InlineNotice tone="danger" role="alert">
                <ul className="mmw-error-list">
                  {teamSaveErrors.map((msg) => (
                    <li key={msg}>{msg}</li>
                  ))}
                </ul>
              </InlineNotice>
            )}
            {teamSaveFeedback && (
              <InlineNotice tone="info" role="status">
                {teamSaveFeedback}
              </InlineNotice>
            )}

            <form className="jn-admin-team-form" onSubmit={handleSaveTeamConfig} noValidate>
              <div className="jn-admin-form-group">
                <span className="jn-micro-label">Identidad</span>
                <TextField
                  id="cfg-team-id"
                  label="Identificador local (solo lectura)"
                  value={overview.team.id}
                  readOnly
                  disabled
                />
                <TextField
                  id="cfg-team-name"
                  label="Nombre del equipo"
                  required
                  value={teamNombre}
                  onChange={(e) => setTeamNombre(e.target.value)}
                  maxLength={100}
                />
                <TextAreaField
                  id="cfg-team-desc"
                  label="Descripción"
                  rows={3}
                  value={teamDescripcion}
                  onChange={(e) => setTeamDescripcion(e.target.value)}
                />
              </div>

              <div className="jn-admin-section-divider" aria-hidden="true" />

              <div className="jn-admin-form-group">
                <span className="jn-micro-label">Contacto y sede</span>
                <div className="form-grid-2">
                  <TextField
                    id="cfg-team-dir"
                    label="Dirección / sede"
                    value={teamDireccion}
                    onChange={(e) => setTeamDireccion(e.target.value)}
                    maxLength={180}
                  />
                  <TextField
                    id="cfg-team-tel"
                    label="Teléfono de contacto"
                    value={teamTelefono}
                    onChange={(e) => setTeamTelefono(e.target.value)}
                    maxLength={40}
                  />
                </div>
              </div>

              <div className="jn-admin-form-actions">
                <button type="submit" className="jn-admin-save-pill" disabled={savingTeam}>
                  {savingTeam ? 'Guardando…' : 'Guardar configuración'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {tab === 'respaldos' && (
        <div className="jn-admin-subpanel">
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
        </div>
      )}
      {tab === 'equipo' && overview && onDeleteTeam && activeRemoteMembership?.team_id === teamId &&
        canPerformPermissionAction('team:delete', { membership: activeRemoteMembership }) && (
          <div className="jn-admin-subpanel">
            <TeamDeleteSection teamName={overview.team.nombre} onDelete={onDeleteTeam} />
          </div>
        )}
    </div>
  );
}
