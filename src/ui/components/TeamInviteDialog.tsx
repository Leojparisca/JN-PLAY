import { FormEvent, useEffect, useState } from 'react';
import { createAuthAndGovernanceService } from '../../application/authAndGovernanceService';
import { TEAM_ROLE_DESCRIPTIONS, getHumanRoleLabel } from '../../domain/labels';
import { Invitation, Membership, TEAM_ROLES, TeamRole } from '../../domain/models';
import { buildInvitationUrl } from '../../domain/syncAndConflict';
import { RemoteBackendGateway } from '../../infrastructure/remote/backendGateway';
import { requireRateLimit } from '../../domain/rateLimit';
import {
  AppIcon,
  Button,
  InlineNotice,
  OverlayDialog,
  SelectField,
  Surface,
  TextField,
} from '../design-system';

interface TeamInviteDialogProps {
  open: boolean;
  teamId: string;
  teamName: string;
  actorMembership: Membership;
  gateway: RemoteBackendGateway | null;
  isOnline: boolean;
  authService: ReturnType<typeof createAuthAndGovernanceService>;
  onCreated: (invitation: Invitation) => Promise<void> | void;
  onClose: () => void;
}

export function TeamInviteDialog({
  open,
  teamId,
  teamName,
  actorMembership,
  gateway,
  isOnline,
  authService,
  onCreated,
  onClose,
}: TeamInviteDialogProps) {
  const [rolSugerido, setRolSugerido] = useState<TeamRole>('integrante');
  const [expiresHours, setExpiresHours] = useState<number>(168);
  const [emailDestino, setEmailDestino] = useState('');
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);
  const [generatedExpiraEn, setGeneratedExpiraEn] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (!open) return null;

  async function handleGenerate(e: FormEvent) {
    e.preventDefault();
    if (creating) return;
    setError(null);
    setCopied(false);
    setCreating(true);
    try {
      requireRateLimit('invitation', teamId, 10000);
      const { invitation, rawToken } = await authService.createInvitationWithOneTimeToken(
        gateway,
        isOnline,
        {
          teamId,
          rolSugerido,
          expiresInHours: expiresHours,
          emailDestino: emailDestino.trim() || undefined,
          actorMembership,
        },
      );
      setGeneratedUrl(buildInvitationUrl(rawToken));
      setGeneratedExpiraEn(invitation.expira_en);
      await onCreated(invitation);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar el enlace de invitación.');
    } finally {
      setCreating(false);
    }
  }

  async function handleCopy() {
    if (!generatedUrl) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(generatedUrl);
        setCopied(true);
        return;
      }
      setError('No se pudo copiar automáticamente. Selecciona el enlace y cópialo manualmente.');
    } catch {
      setError('No se pudo copiar al portapapeles. Selecciona el enlace y cópialo manualmente.');
    }
  }

  async function handleShare() {
    if (!generatedUrl) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: `Invitación a ${teamName} en JN PLAY`,
          text: `Únete al equipo ${teamName} en JN PLAY con este enlace:`,
          url: generatedUrl,
        });
        return;
      }
      await handleCopy();
    } catch {
      // Cancelación del diálogo nativo o falta de soporte: no mostrar error agresivo.
    }
  }

  function handleResetAndClose() {
    setGeneratedUrl(null);
    setGeneratedExpiraEn(null);
    setError(null);
    setCopied(false);
    setEmailDestino('');
    onClose();
  }

  return (
    <OverlayDialog
      open={open}
      title="Invita a alguien de tu equipo"
      variant="sheet"
      onClose={handleResetAndClose}
    >
      <div className="form-stack">
        <p className="field-help">
          Comparte un enlace seguro para que pueda solicitar su ingreso a {teamName}.
        </p>
        {error && (
          <InlineNotice tone="danger" role="alert">
            {error}
          </InlineNotice>
        )}

        {!generatedUrl ? (
          <form className="form-stack" onSubmit={(e) => void handleGenerate(e)} noValidate>
            <SelectField
              id="invite-dialog-role"
              label="Rol sugerido al entrar"
              value={rolSugerido}
              onChange={(e) => setRolSugerido(e.target.value as TeamRole)}
              hint={TEAM_ROLE_DESCRIPTIONS[rolSugerido]}
            >
              {TEAM_ROLES.map((r) => (
                <option key={r} value={r}>
                  {getHumanRoleLabel(r)}
                </option>
              ))}
            </SelectField>

            <SelectField
              id="invite-dialog-expiry"
              label="Duración del enlace"
              value={String(expiresHours)}
              onChange={(e) => setExpiresHours(Number(e.target.value))}
            >
              <option value="24">24 horas</option>
              <option value="48">48 horas</option>
              <option value="168">7 días (recomendado)</option>
              <option value="336">14 días</option>
            </SelectField>

            <details>
              <summary className="mmw-field-hint" style={{ cursor: 'pointer' }}>
                Opcional: restringir este enlace a un correo específico
              </summary>
              <div style={{ marginTop: 'var(--space-2)' }}>
                <TextField
                  id="invite-dialog-email"
                  label="Correo de la persona (opcional)"
                  type="email"
                  value={emailDestino}
                  onChange={(e) => setEmailDestino(e.target.value)}
                  placeholder="integrante@correo.com"
                  hint="Si lo dejas vacío, cualquier persona con este enlace podrá enviar su solicitud."
                />
              </div>
            </details>

            <div className="form-actions">
              <Button type="button" variant="secondary" onClick={handleResetAndClose}>
                Cancelar
              </Button>
              <Button type="submit" variant="primary" disabled={!isOnline || creating}>
                <AppIcon name="link" size={16} />
                <span>{creating ? 'Generando enlace…' : 'Generar enlace de invitación'}</span>
              </Button>
            </div>
          </form>
        ) : (
          <div className="form-stack">
            <InlineNotice tone="success" role="status">
              Enlace listo. Compártelo con tu integrante; cuando lo abra e inicie sesión, recibirás su
              solicitud aquí mismo para aprobarla.
            </InlineNotice>

            <Surface variant="subtle" className="form-stack">
              <label htmlFor="generated-invite-link" className="mmw-field-label">
                Enlace de invitación ({getHumanRoleLabel(rolSugerido)})
              </label>
              <input
                id="generated-invite-link"
                type="text"
                readOnly
                value={generatedUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="mmw-input mono"
              />
              {generatedExpiraEn && (
                <p className="mmw-field-hint">
                  Válido hasta:{' '}
                  {new Date(generatedExpiraEn).toLocaleDateString('es-ES', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })}
                </p>
              )}
            </Surface>

            <div className="form-actions">
              <Button
                type="button"
                variant="primary"
                className={copied ? 'jn-copy-btn--copied' : undefined}
                onClick={() => void handleCopy()}
              >
                <AppIcon name={copied ? 'check' : 'content_copy'} size={16} />
                <span>{copied ? 'Copiado' : 'Copiar enlace'}</span>
              </Button>
              <Button type="button" variant="secondary" onClick={() => void handleShare()}>
                <AppIcon name="share" size={16} />
                <span>Compartir enlace</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setGeneratedUrl(null);
                  setCopied(false);
                }}
              >
                Crear otro
              </Button>
            </div>
          </div>
        )}
      </div>
    </OverlayDialog>
  );
}
