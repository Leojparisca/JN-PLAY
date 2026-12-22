import { FormEvent, useEffect, useRef, useState } from 'react';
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

export function ProfilePage({ dbName = DEFAULT_DB_NAME, services = [], team, membership, user, teams, service, gateway, online, authenticated,
  onSelectTeam, onUpdated, onAdmin, onAccount, onDataChanged }: Props) {
  const [details, setDetails] = useState<TeamMemberDetails>();
  const [assignments, setAssignments] = useState<Awaited<ReturnType<typeof service.getMemberAssignments>>>([]);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [photo, setPhoto] = useState<File | null | undefined>();
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const photoRequest = useRef(0);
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
      void Promise.all([service.getMemberDetails(membership.id, team.id),
        service.getMemberAssignments(membership.id, team.id)]).then(([d, a]) => {
        if (active) { setDetails(d); setAssignments(a); }
      }).catch(() => { if (active) setError('No se pudo cargar la actividad.'); });
    }
    return () => { active = false; };
  }, [team, membership, service]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!canEditIdentity || !online || preparingPhoto || !gateway?.updateOwnProfile) return;
    setBusy(true); setError('');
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
      onUpdated(updated); setEditing(false); setPhoto(undefined);
    } catch (err) { setError(err instanceof Error ? err.message : 'No se pudo guardar el perfil.'); }
    finally { setBusy(false); }
  }
  async function saveMusic(event: FormEvent) {
    event.preventDefault();
    if (!canEdit || !team || !membership || musicEdit === null) return;
    setError('');
    try {
      await service.saveMusicalProfile(team.id, {
        ...details?.perfiles.find(p => p.id === musicEdit),
        membership_id: membership.id, instrumento: instrument, funcion: functionName,
      }, musicEdit || undefined);
      setDetails(await service.getMemberDetails(membership.id, team.id));
      await onDataChanged(); setMusicEdit(null);
    } catch (err) { setError(err instanceof Error ? err.message : 'No se pudo guardar la información musical.'); }
  }

  const upcoming = assignments.filter(a => a.assignment.estado !== 'cancelada_admin' &&
    a.service.estado !== 'cancelado' && a.service.fecha >= new Date().toLocaleDateString('sv-SE'));
  return <div className="page-stack profile-page">
    <header className="page-header"><div><span className="mmw-field-hint">JN PLAY · Mi espacio</span>
      <h1>Perfil</h1></div></header>
    {error && <InlineNotice tone="danger" role="alert">{error}</InlineNotice>}
    <PushSettings membership={membership} gateway={gateway} online={online} />
    {membership && <TeamActivityPanel dbName={dbName} member={membership} services={services}
      mode="progress" onChanged={onDataChanged} />}
    {!user ? <Surface><p>Inicia sesión para consultar tu perfil personal.</p>
      <Button variant="primary" onClick={onAccount}>Ir a mi cuenta</Button></Surface> : <>
      <Surface variant="spotlight" className="profile-identity">
        <UserAvatar
          name={user.nombre}
          avatarUrl={user.avatar_url ?? user.imagen_perfil}
          gateway={gateway}
          online={online}
          size="xl"
          alt="Tu fotografía"
          decorative={false}
          className="profile-avatar"
        />
        <div><h2>{user.nombre}</h2><p>{user.email}</p>
          {membership && <p>{getHumanRoleLabel(membership.rol)} · {team?.nombre}</p>}</div>
        {canEditIdentity && <Button variant="secondary" disabled={!online || !gateway?.updateOwnProfile}
          onClick={() => { setName(user.nombre); setPhone(user.telefono ?? ''); setPhoto(undefined); setError(''); setEditing(!editing); }}>
          {editing ? 'Cancelar' : 'Editar perfil'}</Button>}
      </Surface>
      {editing && <form className="form-stack surface-well" onSubmit={save}>
        <TextField id="own-name" label="Nombre" required maxLength={120} value={name} onChange={e => setName(e.target.value)} />
        <TextField id="own-phone" label="Teléfono" value={phone} maxLength={40} onChange={e => setPhone(e.target.value)} />
        <label>Fotografía JPG, PNG o WebP. Se optimizará automáticamente.
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={async e => {
            const file = e.target.files?.[0];
            if (!file) return;
            try { requireRateLimit('profile-photo-select', user?.id ?? 'own', 15000); }
            catch (err) { setError((err as Error).message); e.target.value = ''; return; }
            const request = ++photoRequest.current;
            setPhoto(undefined); setPreparingPhoto(true); setError('');
            try {
              const optimized = await compressProfileImage(file);
              if (request === photoRequest.current) setPhoto(optimized);
            } catch (err) {
              if (request === photoRequest.current) {
                setError(err instanceof Error ? err.message : 'No se pudo preparar la foto.');
                e.target.value = '';
              }
            } finally {
              if (request === photoRequest.current) setPreparingPhoto(false);
            }
          }} /></label>
        {preparingPhoto && <p role="status">Optimizando fotografía…</p>}
        {photo instanceof File && <p role="status">Fotografía preparada · {Math.ceil(photo.size / 1024)} KB</p>}
        {user.avatar_url && <Button variant="secondary" onClick={() => {
          ++photoRequest.current; setPreparingPhoto(false); setPhoto(null);
        }}>Eliminar fotografía</Button>}
        {photo === null && <p>La fotografía se eliminará al guardar.</p>}
        <Button type="submit" variant="primary" loading={busy} disabled={preparingPhoto}>Guardar cambios</Button>
      </form>}
      <section className="field-band"><h2>Mi equipo</h2>
        {teams.filter(t => t.membership.estado === 'activa').map(t => <div className="profile-team" key={t.team.id}>
          <div><strong>{t.team.nombre}</strong><p>{getHumanRoleLabel(t.membership.rol)}</p></div>
          {team?.id === t.team.id ? <span>Activo</span> :
            <Button variant="secondary" onClick={() => void onSelectTeam(t.team.id)}>Usar equipo</Button>}
        </div>)}
      </section>
      <section className="field-band"><h2>Mi información musical</h2>
        {details?.perfiles.length ? <ul>{details.perfiles.map(p => <li key={p.id}>{p.instrumento}{p.funcion ? ' · ' + p.funcion : ''}
          {canEdit && (
            <button
              type="button"
              className="jn-icon-bare"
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
        </li>)}</ul>
          : <p className="empty-hint">No hay instrumentos registrados para este equipo.</p>}
        {canEdit && musicEdit === null && <Button variant="secondary" onClick={() => {
          setMusicEdit(''); setInstrument(''); setFunctionName('');
        }}>Añadir instrumento</Button>}
        {musicEdit !== null && <form className="form-stack" onSubmit={saveMusic}>
          <TextField id="own-instrument" label="Instrumento o voz" required value={instrument} onChange={e => setInstrument(e.target.value)} />
          <TextField id="own-function" label="Función musical" value={functionName} onChange={e => setFunctionName(e.target.value)} />
          <div className="form-actions"><Button type="submit" variant="primary">Guardar</Button>
            <Button variant="secondary" onClick={() => setMusicEdit(null)}>Cancelar</Button></div>
        </form>}
      </section>
      <section className="field-band"><h2>Próximas participaciones</h2>
        {upcoming.length ? <ul className="mmw-list">{upcoming.map(a => <li className="mmw-list-row" key={a.assignment.id}>
          <strong>{a.service.titulo}</strong><p>{a.service.fecha} · {a.service.hora_inicio} · {a.assignment.funcion_musical}</p>
        </li>)}</ul> : <p className="empty-hint">Todavía no tienes asignaciones próximas.</p>}
      </section>
    </>}
    <div className="form-actions">
      {canAdmin && <Button variant="secondary" onClick={onAdmin}>Administrar equipo</Button>}
      <Button variant="secondary" onClick={onAccount}>Cuenta y conexión</Button>
    </div>
  </div>;
}
