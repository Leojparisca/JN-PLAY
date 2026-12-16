import { ChangeEvent, useState } from 'react';
import { createAdminAndBackupService } from '../../application/adminAndBackupService';
import { BackupValidationResult, JnPlayBackupFile } from '../../domain/backup';
import { LastBackupMeta } from '../../infrastructure/idb/communicationsAndAuditRepository';

interface BackupsPanelProps {
  activeTeamId: string | null;
  lastBackup: LastBackupMeta | null;
  adminService: ReturnType<typeof createAdminAndBackupService>;
  canFullBackup?: boolean;
  onBackupChanged: () => Promise<void>;
  onRestored: (nextActiveTeamId: string | null) => Promise<void>;
}

function triggerJsonDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function BackupsPanel({
  activeTeamId,
  lastBackup,
  adminService,
  canFullBackup = true,
  onBackupChanged,
  onRestored,
}: BackupsPanelProps) {
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [selectedFilename, setSelectedFilename] = useState<string | null>(null);
  const [validationResult, setValidationResult] = useState<BackupValidationResult | null>(null);
  const [safetyBackupGenerated, setSafetyBackupGenerated] = useState(false);
  const [ackReplaceRisk, setAckReplaceRisk] = useState(false);
  const [confirmStepTwo, setConfirmStepTwo] = useState(false);
  const [restoring, setRestoring] = useState(false);

  async function handleExportBackup(markAsSafety = false) {
    setExporting(true);
    setError(null);
    setExportMessage(null);
    try {
      const pkg = await adminService.generateBackup(activeTeamId);
      triggerJsonDownload(pkg.filename, pkg.json);
      if (markAsSafety) {
        setSafetyBackupGenerated(true);
      }
      setExportMessage(
        `Archivo generado (${pkg.filename}) con ${pkg.file.stores.songs.length} canciones, ${pkg.file.stores.setlists.length} setlists y ${pkg.file.stores.services.length} servicios.`,
      );
      setExporting(false);
      await onBackupChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar el archivo de respaldo.');
    } finally {
      setExporting(false);
    }
  }

  async function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setError(null);
    setExportMessage(null);
    setSafetyBackupGenerated(false);
    setAckReplaceRisk(false);
    setConfirmStepTwo(false);
    if (!file) {
      setSelectedFilename(null);
      setValidationResult(null);
      return;
    }

    setSelectedFilename(file.name);
    try {
      const text = await file.text();
      const result = await adminService.validateBackupFile(text);
      setValidationResult(result);
    } catch {
      setValidationResult({
        ok: false,
        errors: ['No fue posible leer el archivo seleccionado como texto UTF-8.'],
      });
    }
  }

  async function handleConfirmRestore(normalized: JnPlayBackupFile) {
    setRestoring(true);
    setError(null);
    try {
      const res = await adminService.restoreFromBackup(normalized, activeTeamId);
      setValidationResult(null);
      setSelectedFilename(null);
      setSafetyBackupGenerated(false);
      setAckReplaceRisk(false);
      setConfirmStepTwo(false);
      setExportMessage(
        `Restauración completada (${res.teamsCount} equipo(s) restaurado(s)).`,
      );
      await onRestored(res.activeTeamId);
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} Se conservaron los datos locales previos.`
          : 'Error durante la restauración. Se conservaron los datos locales previos.',
      );
    } finally {
      setRestoring(false);
    }
  }

  const ackCheckboxHandler = (checked: boolean) => {
    if (!safetyBackupGenerated) return;
    setAckReplaceRisk(checked);
    if (!checked) setConfirmStepTwo(false);
  };

  if (!canFullBackup) {
    return (
      <section className="panel-card">
        <h2>Respaldos y restauración completa</h2>
        <div className="form-alert alert-error" role="alert">
          La exportación y restauración completa del equipo está restringida al rol de{' '}
          <strong>Administrador activo</strong> para proteger la privacidad de los datos y los
          registros de auditoría del equipo.
        </div>
      </section>
    );
  }

  return (
    <div className="page-stack">
      <section className="panel-card">
        <div className="panel-header">
          <div>
            <h2>Exportar respaldo completo</h2>
            <p className="label-muted">
              Descarga un archivo JSON versionado con todos los datos locales de JN PLAY en este
              navegador.
            </p>
          </div>
          <button
            type="button"
            className="btn-primario"
            disabled={exporting}
            onClick={() => void handleExportBackup(false)}
          >
            {exporting ? 'Generando archivo…' : 'Descargar respaldo JSON'}
          </button>
        </div>

        <div className="form-alert alert-warning">
          <strong>Advertencia de privacidad y almacenamiento:</strong> El archivo de respaldo incluye
          datos privados del equipo (como nombres, teléfonos o correos de integrantes locales y
          registros de actividad). No incluye credenciales de servidor (no hay cuentas remotas en
          esta fase) ni la caché estática del Service Worker. Guárdalo en un lugar seguro: el
          navegador puede liberar almacenamiento local si falta espacio o si borras datos del sitio.
        </div>

        <dl className="status-grid">
          <div className="status-metric">
            <dt>Último respaldo exportado</dt>
            <dd>
              {lastBackup
                ? `${new Date(lastBackup.generated_at).toLocaleString('es')} (${lastBackup.filename})`
                : 'Todavía no se ha exportado ninguno en este dispositivo'}
            </dd>
          </div>
          <div className="status-metric">
            <dt>Incluye</dt>
            <dd>
              Equipos, canciones, arreglos, setlists, versiones inmutables, integrantes, perfiles,
              servicios, asignaciones, participaciones, anuncios, notificaciones, auditoría, cola
              pendiente y preferencias de escenario.
            </dd>
          </div>
        </dl>

        {exportMessage && (
          <div className="form-alert alert-info" role="status">
            {exportMessage}
          </div>
        )}
        {error && (
          <div className="form-alert alert-error" role="alert">
            {error}
          </div>
        )}
      </section>

      <section className="panel-card">
        <h2>Restaurar desde un archivo de respaldo</h2>
        <p className="label-muted">
          La restauración se valida antes de tocar IndexedDB. Al confirmar, reemplaza atómicamente
          el almacenamiento local actual con el contenido del respaldo.
        </p>

        <div className="form-field">
          <label htmlFor="backup-file-input">Seleccionar archivo JSON de respaldo</label>
          <input
            id="backup-file-input"
            type="file"
            accept=".json,application/json"
            className="input-control"
            onChange={(e) => void handleFileSelected(e)}
          />
        </div>

        {selectedFilename && validationResult && !validationResult.ok && (
          <div className="form-alert alert-error" role="alert">
            <strong>El archivo «{selectedFilename}» no puede restaurarse:</strong>
            <ul>
              {validationResult.errors.map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        {selectedFilename && validationResult && validationResult.ok && (
          <div className="sub-form form-stack">
            <div className="form-alert alert-info">
              <strong>Respaldo válido ({selectedFilename}):</strong> formato v
              {validationResult.preview.formatVersion} · esquema v
              {validationResult.preview.schemaVersion} · exportado el{' '}
              {new Date(validationResult.preview.exportedAt).toLocaleString('es')}.
            </div>

            <dl className="status-grid">
              <div className="status-metric">
                <dt>Equipos</dt>
                <dd>{validationResult.preview.teamsCount}</dd>
              </div>
              <div className="status-metric">
                <dt>Canciones / Arreglos</dt>
                <dd>
                  {validationResult.preview.songsCount} /{' '}
                  {validationResult.preview.arrangementsCount}
                </dd>
              </div>
              <div className="status-metric">
                <dt>Setlists / Versiones</dt>
                <dd>
                  {validationResult.preview.setlistsCount} /{' '}
                  {validationResult.preview.setlistVersionsCount}
                </dd>
              </div>
              <div className="status-metric">
                <dt>Integrantes / Servicios</dt>
                <dd>
                  {validationResult.preview.membersCount} /{' '}
                  {validationResult.preview.servicesCount}
                </dd>
              </div>
              <div className="status-metric">
                <dt>Anuncios / Auditoría</dt>
                <dd>
                  {validationResult.preview.announcementsCount} /{' '}
                  {validationResult.preview.auditLogsCount}
                </dd>
              </div>
              <div className="status-metric">
                <dt>Cola pendiente</dt>
                <dd>{validationResult.preview.pendingOpsCount}</dd>
              </div>
            </dl>

            <div className="form-alert alert-warning">
              <strong>Paso obligatorio antes de restaurar:</strong> genera primero un respaldo de
              seguridad de tus datos actuales para evitar pérdidas accidentales.
            </div>

            <div className="form-actions">
              <button
                type="button"
                className="btn-secundario"
                disabled={exporting}
                onClick={() => void handleExportBackup(true)}
              >
                {safetyBackupGenerated
                  ? 'Respaldo de seguridad generado ✓'
                  : '1. Descargar respaldo de seguridad actual'}
              </button>
            </div>

            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={ackReplaceRisk}
                disabled={!safetyBackupGenerated}
                onChange={(e) => ackCheckboxHandler(e.target.checked)}
              />
              Entiendo que la restauración reemplazará los datos locales actuales en IndexedDB.
            </label>

            {ackReplaceRisk && !confirmStepTwo && (
              <div>
                <button
                  type="button"
                  className="btn-peligro"
                  onClick={() => setConfirmStepTwo(true)}
                >
                  2. Continuar con confirmación final
                </button>
              </div>
            )}

            {confirmStepTwo && (
              <div className="form-actions">
                <button
                  type="button"
                  className="btn-peligro"
                  disabled={restoring || exporting}
                  onClick={() => void handleConfirmRestore(validationResult.normalized)}
                >
                  {restoring ? 'Restaurando datos…' : 'Confirmar restauración definitiva'}
                </button>
                <button
                  type="button"
                  className="btn-secundario"
                  onClick={() => setConfirmStepTwo(false)}
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
