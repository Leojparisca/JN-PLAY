import { FormEvent, useEffect, useRef, useState } from 'react';
import { useMorphFeedback } from '../hooks/useMorphFeedback';
import { compressProfileImage } from '../../domain/profileImage';
import { createTeamService } from '../../application/teamService';
import { getHumanRoleLabel } from '../../domain/labels';
import { Membership, Service, Team, TeamMemberDetails, User } from '../../domain/models';
import { TeamActivityPanel } from '../components/TeamActivityPanel';
import { DEFAULT_DB_NAME } from '../../infrastructure/idb/db';
import { canPerformPermissionAction } from '../../domain/permissions';
import { RemoteBackendGateway, RemoteTeamMembershipSummary } from '../../infrastructure/remote/backendGateway';
import { AppIcon, Button, InlineNotice, Surface, TextField, UserAvatar } from '../design-system';
import { PushSettings } from '../components/PushSettings';
import { requireRateLimit } from '../../domain/rateLimit';
import {
  invalidateProfilePhotoCache,
  seedProfilePhotoCache,
} from '../hooks/useProfilePhoto';

interface Props {
  dbName?: string;
  services?: Service[];
  team: Team | null;
  membership: Membership | null;
  user: User | null;
  teams: RemoteTeamMembershipSummary[];
  service: ReturnType<typeof createTeamService>;
  gateway: RemoteBackendGateway | null;
  online: boolean;
  authenticated?: boolean;
  onSelectTeam: (id: string) => Promise<void>;
  onUpdated: (user: User) => void;
  onAdmin: () => void;
  onAccount: () => void;
  onDataChanged: () => Promise<void>;
}

const WEEKDAYS_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function formatServiceDateParts(isoDate: string): { dayLabel: string; dateLabel: string } {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return { dayLabel: '', dateLabel: isoDate };
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const parsed = new Date(year, month, day);
  if (Number.isNaN(parsed.getTime())) return { dayLabel: '', dateLabel: isoDate };
  return {
    dayLabel: WEEKDAYS_SHORT[parsed.getDay()] ?? '',
    dateLabel: `${day} ${MONTHS_SHORT[month] ?? ''}`.trim(),
  };
}

export function ProfilePage({
  dbName = DEFAULT_DB_NAME,
  services = [],
  team,
  membership,
  user,
  teams,
  service,
  gateway,
  online,
  authenticated,
  onSelectTeam,
  onUpdated,
  onAdmin,
  onAccount,
  onDataChanged,
}: Props) {
  const [details, setDetails] = useState<TeamMemberDetails>();
  const [assignments, setAssignments] = useState<Awaited<ReturnType<typeof service.getMemberAssignments>>>([]);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [photo, setPhoto] = useState<File | null | undefined>();
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | undefined>();
  const photoMorph = useMorphFeedback();
  const photoRequest = useRef(0);

  useEffect(() => {
    if (!(photo instanceof File)) {
      setPhotoPreviewUrl(undefined);
      return;
    }
    const objectUrl = URL.createObjectURL(photo);
    setPhotoPreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [photo]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [musicEdit, setMusicEdit] = useState<string | null>(null);
  const [instrument, setInstrument] = useState('');
  const [functionName, setFunctionName] = useState('');
  const canAdmin = canPerformPermissionAction('team:admin_config', { membership });
  const canEdit = canPerformPermissionAction('profile:edit_own', { membership });
  const canEditIdentity = Boolean(authenticated || canEdit);

  useEffect(() => {
    let active = true;
    setDetails(undefined);
    setAssignments([]);
    if (team && membership) {
      void Promise.all([
        service.getMemberDetails(membership.id, team.id),
        service.getMemberAssignments(membership.id, team.id),
      ])
        .then(([d, a]) => {
          if (active) {
            setDetails(d);
            setAssignments(a);
          }
        })
        .catch(() => {
          if (active) setError('No se pudo cargar la actividad.');
        });
    }
    return () => {
      active = false;
    };
  }, [team, membership, service]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!canEditIdentity || !online || preparingPhoto || !gateway?.updateOwnProfile) return;
    setBusy(true);
    setError('');
    try {
      if (photo !== undefined) requireRateLimit('profile-photo', user?.id ?? 'own', 15000);
      const prevAvatar = user?.avatar_url;
      const updated = await gateway.updateOwnProfile({ nombre: name, telefono: phone, photo });
      if (prevAvatar && prevAvatar !== updated.avatar_url) {
        await invalidateProfilePhotoCache(prevAvatar);
      }
      if (photo instanceof File && updated.avatar_url) {
        await seedProfilePhotoCache(updated.avatar_url, photo);
      } else if (photo === null || !updated.avatar_url) {
        await invalidateProfilePhotoCache(updated.avatar_url ?? prevAvatar);
      }
      onUpdated(updated);
      setEditing(false);
      setPhoto(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el perfil.');
    } finally {
      setBusy(false);
    }
  }

  async function saveMusic(event: FormEvent) {
    event.preventDefault();
    if (!canEdit || !team || !membership || musicEdit === null) return;
    setError('');
    try {
      await service.saveMusicalProfile(
        team.id,
        {
          ...details?.perfiles.find(p => p.id === musicEdit),
          membership_id: membership.id,
          instrumento: instrument,
          funcion: functionName,
        },
        musicEdit || undefined,
      );
      setDetails(await service.getMemberDetails(membership.id, team.id));
      await onDataChanged();
      setMusicEdit(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la información musical.');
    }
  }

  const upcoming = assignments.filter(
    a =>
      a.assignment.estado !== 'cancelada_admin' &&
      a.service.estado !== 'cancelado' &&
      a.service.fecha >= new Date().toLocaleDateString('sv-SE'),
  );
  const activeTeams = teams.filter(t => t.membership.estado === 'activa');

  return (
    <div className="jn-profile-page">
      <header className="jn-profile-topbar">
        <span className="jn-profile-topbar-spacer" aria-hidden="true" />
        <h1 className="jn-profile-title">Perfil</h1>
        <button
          type="button"
          className="jn-profile-gear-btn"
          aria-label="Cuenta y conexión"
          title="Cuenta y conexión"
          onClick={onAccount}
        >
          <AppIcon name="settings" size={20} />
        </button>
      </header>

      {error && (
        <InlineNotice tone="danger" role="alert">
          {error}
        </InlineNotice>
      )}

      {!user ? (
        <Surface className="jn-profile-card jn-profile-empty-auth">
          <p>Inicia sesión para consultar tu perfil personal.</p>
          <Button variant="primary" onClick={onAccount}>
            Ir a mi cuenta
          </Button>
        </Surface>
      ) : (
        <>
          <section className="jn-profile-hero" aria-label="Identidad del perfil">
            <div className="jn-profile-hero-identity">
              <div className="jn-profile-avatar-wrap">
                <UserAvatar
                  name={user.nombre}
                  avatarUrl={user.avatar_url ?? user.imagen_perfil}
                  gateway={gateway}
                  online={online}
                  size="xl"
                  alt="Tu fotografía"
                  decorative={false}
                  className="jn-profile-avatar"
                />
              </div>

              <div className="jn-profile-hero-meta">
                <h2 className="jn-profile-name">{user.nombre}</h2>
                <p className="jn-profile-email">{user.email}</p>
                {membership && (
                  <span className="jn-profile-role-pill">
                    {getHumanRoleLabel(membership.rol)}
                  </span>
                )}
              </div>

              {canEditIdentity && (
                <button
                  type="button"
                  className="jn-profile-edit-btn"
                  aria-label={editing ? 'Cancelar' : 'Editar perfil'}
                  title={editing ? 'Cancelar' : 'Editar perfil'}
                  disabled={!online || !gateway?.updateOwnProfile}
                  onClick={() => {
                    setName(user.nombre);
                    setPhone(user.telefono ?? '');
                    setPhoto(undefined);
                    setError('');
                    setEditing(!editing);
                  }}
                >
                  <AppIcon name={editing ? 'close' : 'edit'} size={16} />
                </button>
              )}
            </div>

            {membership && (
              <div className="jn-profile-hero-progress">
                <TeamActivityPanel
                  dbName={dbName}
                  member={membership}
                  services={services}
                  mode="progress"
                  onChanged={onDataChanged}
                />
              </div>
            )}
          </section>

          {editing && (
            <form className="jn-profile-card jn-profile-edit-form jn-reveal" onSubmit={save}>
              <div className="jn-profile-edit-header">
                <strong className="jn-profile-edit-title">Editar perfil</strong>
                <button
                  type="button"
                  className="jn-profile-edit-close"
                  aria-label="Cerrar edición"
                  onClick={() => setEditing(false)}
                >
                  <AppIcon name="close" size={16} />
                </button>
              </div>

              <div
                className={`jn-profile-photo-picker jn-upload-pill${
                  photoMorph.feedback !== 'idle' ? ` is-${photoMorph.feedback}` : ''
                }`}
              >
                <span className="jn-upload-fill" aria-hidden="true" />
                {photoPreviewUrl ? (
                  <img
                    src={photoPreviewUrl}
                    alt="Vista previa de fotografía"
                    className="jn-profile-photo-preview"
                  />
                ) : (
                  <UserAvatar
                    name={user.nombre}
                    avatarUrl={photo === null ? undefined : (user.avatar_url ?? user.imagen_perfil)}
                    gateway={gateway}
                    online={online}
                    size="lg"
                    decorative
                    className="jn-profile-photo-avatar"
                  />
                )}
                <div className="jn-profile-photo-controls">
                  <div className="jn-profile-photo-actions">
                    <label className="jn-profile-photo-trigger">
                      <span>Cambiar foto</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="sr-only"
                        onChange={async e => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          try {
                            requireRateLimit('profile-photo-select', user?.id ?? 'own', 15000);
                          } catch (err) {
                            setError((err as Error).message);
                            e.target.value = '';
                            return;
                          }
                          const request = ++photoRequest.current;
                          setPhoto(undefined);
                          setPreparingPhoto(true);
                          photoMorph.startLoading();
                          setError('');
                          try {
                            const optimized = await compressProfileImage(file);
                            if (request === photoRequest.current) {
                              setPhoto(optimized);
                              photoMorph.triggerSuccess(1200);
                            }
                          } catch (err) {
                            if (request === photoRequest.current) {
                              photoMorph.triggerError(450);
                              setError(err instanceof Error ? err.message : 'No se pudo preparar la foto.');
                              e.target.value = '';
                            }
                          } finally {
                            if (request === photoRequest.current) setPreparingPhoto(false);
                          }
                        }}
                      />
                    </label>
                    {user.avatar_url && photo !== null && (
                      <button
                        type="button"
                        className="jn-profile-photo-delete"
                        onClick={() => {
                          ++photoRequest.current;
                          setPreparingPhoto(false);
                          photoMorph.reset();
                          setPhoto(null);
                        }}
                      >
                        Eliminar
                      </button>
                    )}
                    {photoMorph.feedback === 'success' && (
                      <span className="jn-upload-done" role="status">
                        ✓ Guardado
                      </span>
                    )}
                  </div>
                  <span className="jn-profile-photo-hint">JPG, PNG o WebP</span>
                </div>
              </div>

              {preparingPhoto && <p role="status">Optimizando fotografía…</p>}
              {photo instanceof File && (
                <p role="status">Fotografía preparada · {Math.ceil(photo.size / 1024)} KB</p>
              )}
              {photo === null && <p>La fotografía se eliminará al guardar.</p>}

              <TextField
                id="own-name"
                label="Nombre"
                required
                maxLength={120}
                value={name}
                onChange={e => setName(e.target.value)}
              />
              <TextField
                id="own-phone"
                label="Teléfono"
                value={phone}
                maxLength={40}
                placeholder="Ej. 0414-1234567"
                onChange={e => setPhone(e.target.value)}
              />
              <Button type="submit" variant="primary" loading={busy} disabled={preparingPhoto}>
                Guardar cambios
              </Button>
            </form>
          )}

          <div className="jn-profile-push-wrap">
            <PushSettings membership={membership} gateway={gateway} online={online} compact />
          </div>

          <section className="jn-profile-group-card" aria-label="Equipo y perfil musical">
            <div className="jn-profile-group-section">
              <span className="jn-micro-label">Mi equipo</span>
              {activeTeams.length ? (
                <div className="jn-profile-team-list">
                  {activeTeams.map(t => (
                    <div className="jn-profile-team-row" key={t.team.id}>
                      <div className="jn-profile-team-main">
                        <strong className="jn-profile-team-name">{t.team.nombre}</strong>
                        <span className="jn-profile-inline-pill">
                          {getHumanRoleLabel(t.membership.rol)}
                        </span>
                      </div>
                      {team?.id === t.team.id ? (
                        <span className="jn-profile-active-mark" title="Equipo activo">
                          Activo
                        </span>
                      ) : (
                        <Button variant="secondary" onClick={() => void onSelectTeam(t.team.id)}>
                          Usar equipo
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="empty-hint">Todavía no perteneces a un equipo activo.</p>
              )}
            </div>

            <div className="jn-profile-divider" aria-hidden="true" />

            <div className="jn-profile-group-section">
              <div className="jn-profile-section-head">
                <span className="jn-micro-label">Perfil musical</span>
                {canEdit && musicEdit === null && (
                  <button
                    type="button"
                    className="jn-profile-add-link"
                    onClick={() => {
                      setMusicEdit('');
                      setInstrument('');
                      setFunctionName('');
                    }}
                  >
                    Añadir instrumento
                  </button>
                )}
              </div>

              {details?.perfiles.length ? (
                <ul className="jn-profile-music-list">
                  {details.perfiles.map(p => (
                    <li className="jn-profile-music-row" key={p.id}>
                      <span className="jn-profile-music-text">
                        <strong>{p.instrumento}</strong>
                        {p.funcion ? ` · ${p.funcion}` : ''}
                      </span>
                      {canEdit && (
                        <button
                          type="button"
                          className="jn-icon-bare jn-profile-row-edit"
                          aria-label="Editar"
                          title="Editar instrumento"
                          onClick={() => {
                            setMusicEdit(p.id);
                            setInstrument(p.instrumento);
                            setFunctionName(p.funcion ?? '');
                          }}
                        >
                          <AppIcon name="edit" size={18} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-hint">No hay instrumentos registrados para este equipo.</p>
              )}

              {musicEdit !== null && (
                <form className="form-stack jn-profile-music-form" onSubmit={saveMusic}>
                  <TextField
                    id="own-instrument"
                    label="Instrumento o voz"
                    required
                    value={instrument}
                    onChange={e => setInstrument(e.target.value)}
                  />
                  <TextField
                    id="own-function"
                    label="Función musical"
                    value={functionName}
                    onChange={e => setFunctionName(e.target.value)}
                  />
                  <div className="form-actions">
                    <Button type="submit" variant="primary">
                      Guardar
                    </Button>
                    <Button variant="secondary" onClick={() => setMusicEdit(null)}>
                      Cancelar
                    </Button>
                  </div>
                </form>
              )}
            </div>
          </section>

          <section className="jn-profile-card jn-profile-upcoming-card" aria-label="Próximas participaciones">
            <span className="jn-micro-label">Próximas participaciones</span>
            {upcoming.length ? (
              <ul className="jn-profile-upcoming-list">
                {upcoming.map(a => {
                  const { dayLabel, dateLabel } = formatServiceDateParts(a.service.fecha);
                  return (
                    <li className="jn-profile-upcoming-row" key={a.assignment.id}>
                      <div className="jn-profile-upcoming-info">
                        <strong className="jn-profile-upcoming-title">{a.service.titulo}</strong>
                        <div className="jn-profile-upcoming-meta">
                          {dayLabel && <span className="jn-profile-day-pill">{dayLabel}</span>}
                          <span>
                            {dateLabel} · {a.service.hora_inicio} · {a.assignment.funcion_musical}
                          </span>
                        </div>
                      </div>
                      <span className="jn-profile-row-chevron" aria-hidden="true">
                        <AppIcon name="chevron_right" size={18} />
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="empty-hint">Todavía no tienes asignaciones próximas.</p>
            )}
          </section>
        </>
      )}

      <div className="jn-profile-footer-actions">
        {canAdmin && (
          <Button variant="secondary" onClick={onAdmin}>
            Administrar equipo
          </Button>
        )}
        <Button variant="secondary" onClick={onAccount}>
          Cuenta y conexión
        </Button>
      </div>
    </div>
  );
}
