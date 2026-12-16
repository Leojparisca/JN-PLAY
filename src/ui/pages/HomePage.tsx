import { FormEvent, useState } from 'react';
import { AnnouncementView } from '../../application/communicationsService';
import { WorkspaceSnapshot } from '../../application/workspaceService';
import { AdminSectionTab } from './AdminPage';

interface HomePageProps {
  workspace: WorkspaceSnapshot;
  isOnline: boolean;
  onCreateTeam: (nombre: string, descripcion?: string) => Promise<void>;
  onSelectTeam: (teamId: string) => Promise<void>;
  onNavigateToSongs: () => void;
  unreadNotificationsCount?: number;
  visibleAnnouncements?: AnnouncementView[];
  remoteSyncLabel?: string;
  onOpenCommunications?: () => void;
  onOpenAdmin?: (tab?: AdminSectionTab) => void;
  onOpenAccountAndSync?: () => void;
}

function formatBytes(bytes?: number): string {
  if (bytes === undefined) return 'No disponible';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const HomePage = ({
  workspace,
  isOnline,
  onCreateTeam,
  onSelectTeam,
  onNavigateToSongs,
  unreadNotificationsCount = 0,
  visibleAnnouncements = [],
  remoteSyncLabel,
  onOpenCommunications,
  onOpenAdmin,
  onOpenAccountAndSync,
}: HomePageProps) => {
  const [teamName, setTeamName] = useState('');
  const [teamDesc, setTeamDesc] = useState('');
  const [showNewTeamForm, setShowNewTeamForm] = useState(workspace.teams.length === 0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!teamName.trim()) {
      setError('El nombre del equipo local es obligatorio.');
      return;
    }
    try {
      setSaving(true);
      await onCreateTeam(teamName, teamDesc);
      setTeamName('');
      setTeamDesc('');
      setShowNewTeamForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el equipo local.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">JN PLAY · Fase 3.1</p>
          <h1>Inicio</h1>
          <p className="page-subtitle">
            Espacio de trabajo local para organizar tu biblioteca musical sin depender de conexión.
          </p>
        </div>
      </header>

      <section className="panel-card">
        <div className="panel-header">
          <h2>Contexto local de equipo</h2>
          {workspace.teams.length > 0 && (
            <button
              type="button"
              className="btn-secundario btn-compact"
              onClick={() => setShowNewTeamForm((v) => !v)}
            >
              {showNewTeamForm ? 'Cerrar' : '+ Nuevo equipo local'}
            </button>
          )}
        </div>

        {workspace.activeTeam ? (
          <div className="team-context-box">
            <div>
              <p className="label-muted">Equipo activo</p>
              <h3>{workspace.activeTeam.nombre}</h3>
              {workspace.activeTeam.descripcion && <p>{workspace.activeTeam.descripcion}</p>}
            </div>

            {workspace.teams.length > 1 && (
              <div className="form-field">
                <label htmlFor="active-team-select">Cambiar equipo local</label>
                <select
                  id="active-team-select"
                  className="input-control"
                  value={workspace.activeTeam.id}
                  onChange={(e) => onSelectTeam(e.target.value)}
                >
                  {workspace.teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nombre}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="form-actions">
              <button type="button" className="btn-primario" onClick={onNavigateToSongs}>
                Abrir biblioteca de canciones
              </button>
              {onOpenCommunications && (
                <button
                  type="button"
                  className="btn-secundario"
                  onClick={onOpenCommunications}
                >
                  Comunicaciones{' '}
                  {unreadNotificationsCount > 0 && (
                    <span className="notif-badge">{unreadNotificationsCount}</span>
                  )}
                </button>
              )}
              {onOpenAdmin && (
                <button
                  type="button"
                  className="btn-secundario"
                  onClick={() => onOpenAdmin('resumen')}
                >
                  Administración y respaldos
                </button>
              )}
              {onOpenAccountAndSync && (
                <button
                  type="button"
                  className="btn-secundario"
                  onClick={onOpenAccountAndSync}
                >
                  Cuenta y sincronización
                </button>
              )}
            </div>
            {visibleAnnouncements.length > 0 && (
              <div className="sub-form">
                <h3>Anuncios locales vigentes ({visibleAnnouncements.length})</h3>
                <ul className="song-list">
                  {visibleAnnouncements.slice(0, 3).map(({ announcement, expiringSoon }) => (
                    <li key={announcement.id} className="panel-card">
                      <div className="panel-header">
                        <strong>{announcement.titulo}</strong>
                        <div className="badge-row">
                          <span className="badge-local">{announcement.prioridad}</span>
                          {expiringSoon && <span className="badge-rojo">Próximo a vencer</span>}
                        </div>
                      </div>
                      <p className="label-muted">{announcement.contenido}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <p className="empty-hint">
            Aún no hay un equipo local configurado. Crea un equipo local para comenzar a guardar
            canciones aisladas por equipo en IndexedDB.
          </p>
        )}

        {(showNewTeamForm || !workspace.activeTeam) && (
          <form className="form-stack sub-form" onSubmit={handleCreate} noValidate>
            {error && (
              <div className="alert-rojo form-alert" role="alert">
                {error}
              </div>
            )}
            <div className="form-field">
              <label htmlFor="new-team-name">Nombre del equipo local *</label>
              <input
                id="new-team-name"
                type="text"
                className="input-control"
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="Ej. Alabanza Iglesia Central"
                required
              />
            </div>
            <div className="form-field">
              <label htmlFor="new-team-desc">Descripción (opcional)</label>
              <input
                id="new-team-desc"
                type="text"
                className="input-control"
                value={teamDesc}
                onChange={(e) => setTeamDesc(e.target.value)}
                placeholder="Contexto local sin cuentas ni autenticación"
              />
            </div>
            <div className="form-actions">
              <button type="submit" className="btn-primario" disabled={saving}>
                {saving ? 'Creando...' : 'Crear equipo local'}
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="panel-card">
        <div className="panel-header">
          <h2>Almacenamiento local y estado de sincronización</h2>
        </div>
        <dl className="status-grid">
          <div className="status-metric">
            <dt>Conexión actual</dt>
            <dd>{isOnline ? 'En línea' : 'Sin conexión (modo local activo)'}</dd>
          </div>
          <div className="status-metric">
            <dt>Persistencia local</dt>
            <dd>IndexedDB (datos guardados en este navegador)</dd>
          </div>
          <div className="status-metric">
            <dt>Operaciones pendientes</dt>
            <dd>
              {workspace.pendingSyncCount}{' '}
              {workspace.pendingSyncCount === 1
                ? 'operación local en cola'
                : 'operaciones locales en cola'}
            </dd>
          </div>
          <div className="status-metric">
            <dt>Sincronización remota</dt>
            <dd>{remoteSyncLabel ?? 'No configurada todavía (Fase 4)'}</dd>
          </div>
          {workspace.storageInfo.supported && (
            <div className="status-metric">
              <dt>Cuota estimada del navegador</dt>
              <dd>
                Usado: {formatBytes(workspace.storageInfo.usageBytes)} · Cuota:{' '}
                {formatBytes(workspace.storageInfo.quotaBytes)}
              </dd>
            </div>
          )}
        </dl>
        <p className="field-help">
          Aviso: los datos residen únicamente en IndexedDB de este dispositivo y navegador. El
          almacenamiento local puede ser limpiado por el usuario o por políticas del navegador si
          falta espacio; el respaldo remoto en servidor se implementará en la Fase 4.
        </p>
        {onOpenAdmin && (
          <div className="form-actions">
            <button
              type="button"
              className="btn-secundario btn-compact"
              onClick={() => onOpenAdmin('respaldos')}
            >
              Exportar o restaurar respaldo JSON
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
