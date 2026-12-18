import { ChangeEvent, useState } from 'react';
import { createAdminAndBackupService } from '../../application/adminAndBackupService';
import { BackupValidationResult, JnPlayBackupFile } from '../../domain/backup';
import { LastBackupMeta } from '../../infrastructure/idb/communicationsAndAuditRepository';
import { Button, InlineNotice, SectionHeader, Surface } from '../design-system';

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
      <Surface variant="elevated">
        <SectionHeader title="Respaldos y restauración completa" />
        <InlineNotice tone="danger" role="alert">
          La exportación y restauración completa del equipo está restringida al rol de{' '}
          <strong>Administrador activo</strong> para proteger la privacidad de los datos y los
          registros de auditoría del equipo.
        </InlineNotice>
      </Surface>
    );
  }

  return (
    <div className="page-stack">
      <Surface variant="elevated" className="form-stack">
        <SectionHeader
          title="Exportar respaldo completo"
          subtitle="Descarga un archivo JSON versionado con todos los datos locales de JN PLAY en este navegador."
          action={
            <Button
              variant="primary"
              loading={exporting}
              onClick={() => void handleExportBackup(false)}
            >
              {exporting ? 'Generando archivo…' : 'Descargar respaldo JSON'}
            </Button>
          }
        />

        <InlineNotice tone="warning" title="Advertencia de privacidad y almacenamiento:" role="status">
          El archivo de respaldo incluye datos privados del equipo (como nombres, teléfonos o
          correos de integrantes locales y registros de actividad). No incluye credenciales de
          servidor ni la caché estática del Service Worker. Guárdalo en un lugar seguro: el
          navegador puede liberar almacenamiento local si falta espacio o si borras datos del sitio.
        </InlineNotice>

        <dl className="status-grid">
          <div className="status-metric">
            <dt>Último respaldo exportado</dt>
            <dd className="num">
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
          <InlineNotice tone="info" role="status">
            {exportMessage}
          </InlineNotice>
        )}
        {error && (
          <InlineNotice tone="danger" role="alert">
            {error}
          </InlineNotice>
        )}
      </Surface>

      <Surface variant="elevated" className="form-stack">
        <SectionHeader
          title="Restaurar desde un archivo de respaldo"
          subtitle="La restauración se valida antes de tocar IndexedDB. Al confirmar, reemplaza atómicamente el almacenamiento local actual con el contenido del respaldo."
        />

        <div className="mmw-field">
          <label htmlFor="backup-file-input" className="mmw-label">
            Seleccionar archivo JSON de respaldo
          </label>
          <input
            id="backup-file-input"
            type="file"
            accept=".json,application/json"
            className="mmw-input"
            onChange={(e) => void handleFileSelected(e)}
          />
        </div>

        {selectedFilename && validationResult && !validationResult.ok && (
          <InlineNotice
            tone="danger"
            title={`El archivo «${selectedFilename}» no puede restaurarse:`}
            role="alert"
          >
            <ul className="mmw-error-list">
              {validationResult.errors.map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          </InlineNotice>
        )}

        {selectedFilename && validationResult && validationResult.ok && (
          <div className="sub-form form-stack">
            <InlineNotice tone="info" role="status">
              <strong>Respaldo válido ({selectedFilename}):</strong> formato v
              {validationResult.preview.formatVersion}, esquema v
              {validationResult.preview.schemaVersion}, exportado el{' '}
              {new Date(validationResult.preview.exportedAt).toLocaleString('es')}.
            </InlineNotice>

            <dl className="status-grid">
              <div className="status-metric">
                <dt>Equipos</dt>
                <dd className="num">{validationResult.preview.teamsCount}</dd>
              </div>
              <div className="status-metric">
                <dt>Canciones / Arreglos</dt>
                <dd className="num">
                  {validationResult.preview.songsCount} /{' '}
                  {validationResult.preview.arrangementsCount}
                </dd>
              </div>
              <div className="status-metric">
                <dt>Setlists / Versiones</dt>
                <dd className="num">
                  {validationResult.preview.setlistsCount} /{' '}
                  {validationResult.preview.setlistVersionsCount}
                </dd>
              </div>
              <div className="status-metric">
                <dt>Integrantes / Servicios</dt>
                <dd className="num">
                  {validationResult.preview.membersCount} /{' '}
                  {validationResult.preview.servicesCount}
                </dd>
              </div>
              <div className="status-metric">
                <dt>Anuncios / Auditoría</dt>
                <dd className="num">
                  {validationResult.preview.announcementsCount} /{' '}
                  {validationResult.preview.auditLogsCount}
                </dd>
              </div>
              <div className="status-metric">
                <dt>Cola pendiente</dt>
                <dd className="num">{validationResult.preview.pendingOpsCount}</dd>
              </div>
            </dl>

            <InlineNotice tone="warning" title="Paso obligatorio antes de restaurar:" role="status">
              Genera primero un respaldo de seguridad de tus datos actuales para evitar pérdidas
              accidentales.
            </InlineNotice>

            <div className="form-actions">
              <Button
                variant="secondary"
                disabled={exporting}
                onClick={() => void handleExportBackup(true)}
              >
                {safetyBackupGenerated
                  ? 'Respaldo de seguridad generado ✓'
                  : '1. Descargar respaldo de seguridad actual'}
              </Button>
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
                <Button variant="danger" onClick={() => setConfirmStepTwo(true)}>
                  2. Continuar con confirmación final
                </Button>
              </div>
            )}

            {confirmStepTwo && (
              <div className="form-actions">
                <Button
                  variant="danger"
                  disabled={restoring || exporting}
                  onClick={() => void handleConfirmRestore(validationResult.normalized)}
                >
                  {restoring ? 'Restaurando datos…' : 'Confirmar restauración definitiva'}
                </Button>
                <Button variant="secondary" onClick={() => setConfirmStepTwo(false)}>
                  Cancelar
                </Button>
              </div>
            )}
          </div>
        )}
      </Surface>
    </div>
  );
}
