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
import { TeamDeleteSection } from '../components/TeamDeleteSection';
import {
  Button,
  Chip,
  EmptyState,
  FormSection,
  InlineNotice,
  ListRow,
  LoadingState,
  PageHeader,
  SearchField,
  SectionHeader,
  SelectField,
  Surface,
  TextAreaField,
  TextField,
  UnderlineTabs,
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
      <PageHeader
        title="Administración, Comunicaciones y Respaldos"
        subtitle="Operaciones administrativas y comunicaciones del equipo activo en este dispositivo."
        action={
          <Button variant="secondary" size="sm" onClick={onBackHome}>
            Volver a Inicio
          </Button>
        }
      />

      <UnderlineTabs<AdminSectionTab>
        label="Secciones de administración"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'resumen', label: 'Resumen y almacenamiento' },
          {
            id: 'comunicaciones',
            label: `Comunicaciones (${overview?.counts.notificationsUnread ?? 0} sin leer)`,
          },
          { id: 'auditoria', label: `Actividad (${overview?.counts.auditLogs ?? 0})` },
          { id: 'equipo', label: 'Configuración del equipo' },
          { id: 'respaldos', label: 'Respaldos y restauración' },
        ]}
      />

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
        <div className="page-stack">
          <Surface variant="elevated">
            <SectionHeader
              title={`Contadores reales del equipo: ${overview.team.nombre}`}
              action={<Chip tone="accent">Modo local sin servidor</Chip>}
            />

            <dl className="status-grid">
              <div className="status-metric">
                <dt>Integrantes activos / total</dt>
                <dd className="num">
                  {overview.counts.membersActive} / {overview.counts.membersTotal}
                </dd>
              </div>
              <div className="status-metric">
                <dt>Canciones activas</dt>
                <dd className="num">{overview.counts.songsActive}</dd>
              </div>
              <div className="status-metric">
                <dt>Setlists activos</dt>
                <dd className="num">{overview.counts.setlistsActive}</dd>
              </div>
              <div className="status-metric">
                <dt>Servicios y eventos</dt>
                <dd className="num">{overview.counts.servicesTotal}</dd>
              </div>
              <div className="status-metric">
                <dt>Anuncios visibles / total</dt>
                <dd className="num">
                  {overview.counts.announcementsVisible} / {overview.counts.announcementsTotal}
                </dd>
              </div>
              <div className="status-metric">
                <dt>Notificaciones sin leer</dt>
                <dd className="num">{overview.counts.notificationsUnread}</dd>
              </div>
              <div className="status-metric">
                <dt>Operaciones pendientes de sync</dt>
                <dd className="num">{overview.counts.pendingSyncOps}</dd>
              </div>
              <div className="status-metric">
                <dt>Eventos en auditoría</dt>
                <dd className="num">{overview.counts.auditLogs}</dd>
              </div>
            </dl>

            <div className="form-actions">
              <Button variant="secondary" size="sm" onClick={() => onNavigateMain('equipo')}>
                Ir a Equipo e Integrantes
              </Button>
              <Button variant="secondary" size="sm" onClick={() => onNavigateMain('agenda')}>
                Ir a Agenda y Servicios
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setTab('comunicaciones')}>
                Abrir Comunicaciones
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setTab('auditoria')}>
                Ver Historial de Actividad
              </Button>
            </div>
          </Surface>

          <Surface variant="elevated">
            <SectionHeader title="Estado del almacenamiento del navegador" />
            <dl className="status-grid">
              <div className="status-metric">
                <dt>Uso estimado</dt>
                <dd className="num">
                  {overview.storageInfo.supported
                    ? formatBytes(overview.storageInfo.usageBytes)
                    : 'API no disponible'}
                </dd>
              </div>
              <div className="status-metric">
                <dt>Cuota estimada</dt>
                <dd className="num">
                  {overview.storageInfo.supported
                    ? formatBytes(overview.storageInfo.quotaBytes)
                    : 'No informada'}
                </dd>
              </div>
              <div className="status-metric">
                <dt>Porcentaje aproximado</dt>
                <dd className="num">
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
                <dd className="num">
                  {overview.lastBackup
                    ? new Date(overview.lastBackup.generated_at).toLocaleString('es')
                    : 'Sin respaldos exportados'}
                </dd>
              </div>
            </dl>

            {storageUsagePercent !== undefined && storageUsagePercent >= 80 && (
              <InlineNotice tone="danger" role="alert">
                El uso estimado supera el 80 % de la cuota reportada. Exporta un respaldo cuanto
                antes.
              </InlineNotice>
            )}

            <InlineNotice tone="warning" title="Riesgo de pérdida de datos locales:" role="status">
              Las estimaciones del navegador no son límites garantizados y actualmente no existe
              respaldo en la nube. Si limpias los datos del sitio o el navegador reclama espacio,
              puedes perder la información local. Genera respaldos JSON periódicos en «Respaldos y
              restauración».
            </InlineNotice>
          </Surface>

          <Surface variant="subtle">
            <SectionHeader title="Diseño previsto de roles y permisos (Fase 4)" />
            <p className="label-muted">
              Referencia documental v0.2: los roles futuros serán <strong>Administrador</strong>,{' '}
              <strong>Director musical</strong>, <strong>Líder</strong> e{' '}
              <strong>Integrante</strong> (más colaboradores por setlist). Actualmente no hay
              autenticación multiusuario ni cuentas verificadas, por lo que todas las acciones
              ejecutadas aquí son acciones locales del dispositivo.
            </p>
          </Surface>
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
        <Surface variant="elevated" className="form-stack">
          <SectionHeader
            title="Historial de actividad local (append-only)"
            subtitle="Registro acumulativo de eventos de negocio locales. Los registros históricos no se pueden editar ni eliminar."
            action={<Chip className="num">{auditLogs.length} evento(s)</Chip>}
          />

          <div className="form-grid-3">
            <SearchField
              id="audit-search"
              label="Buscar"
              placeholder="Acción, tipo, ID o detalle…"
              value={auditQuery}
              onChange={(e) => setAuditQuery(e.target.value)}
              onClear={() => setAuditQuery('')}
            />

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

          {auditLogs.length === 0 ? (
            <EmptyState
              title="Sin eventos coincidentes"
              description="No hay eventos registrados que coincidan con los filtros seleccionados."
            />
          ) : (
            <ul className="mmw-list">
              {auditLogs.map((entry) => (
                <ListRow
                  key={entry.id}
                  title={entry.accion}
                  subtitle={
                    Object.keys(entry.contexto).length > 0
                      ? `Detalle: ${JSON.stringify(entry.contexto)}`
                      : undefined
                  }
                  meta={
                    <span className="num">
                      {new Date(entry.created_at).toLocaleString('es')} · Origen:{' '}
                      {entry.origen_evento} · Autor:{' '}
                      {entry.actor_membership_id ?? 'Sin sesión autenticada (dispositivo local)'}
                    </span>
                  }
                  trailing={<Chip>{entry.entidad_tipo}</Chip>}
                />
              ))}
            </ul>
          )}
        </Surface>
      )}

      {tab === 'equipo' && overview && (
        <Surface variant="elevated" className="mmw-form-surface">
          <SectionHeader
            title="Configuración local del equipo"
            subtitle="Edita la ficha general del equipo activo. Su identificador permanece inmutable para preservar relaciones locales."
          />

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

          <form className="form-stack" onSubmit={handleSaveTeamConfig} noValidate>
            <FormSection title="Identidad del equipo">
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
            </FormSection>

            <FormSection title="Contacto y sede">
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
            </FormSection>

            <div className="form-actions">
              <Button type="submit" variant="primary" loading={savingTeam}>
                {savingTeam ? 'Guardando…' : 'Guardar configuración'}
              </Button>
            </div>
          </form>
        </Surface>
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
      {tab === 'equipo' && overview && onDeleteTeam && activeRemoteMembership?.team_id === teamId &&
        canPerformPermissionAction('team:delete', { membership: activeRemoteMembership }) &&
        <TeamDeleteSection teamName={overview.team.nombre} onDelete={onDeleteTeam} />}
    </div>
  );
}
