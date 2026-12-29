import { registerParticipationFromUI } from '../../application/participationActions';
import { useCallback, useEffect, useState } from 'react';
import { createTeamActivityService } from '../../application/teamActivityService';
import { createAgendaService } from '../../application/agendaService';
import { Membership, RehearsalAttendance, Service } from '../../domain/models';
import { isLeadershipRole } from '../../domain/labels';
import { canPerformPermissionAction } from '../../domain/permissions';
import { monthlyInsights, replacementCandidates } from '../../domain/teamInsights';
import { getJnPlayDb } from '../../infrastructure/idb/db';
import { Button, OverlayDialog, Surface } from '../design-system';
import { openAgendaMonth } from '../navigation';

export function TeamActivityPanel({ dbName, member, serviceId, mode, onChanged, agenda, monthIso }: {
  dbName: string; member: Membership; services: Service[]; serviceId?: string;
  mode: 'attendance' | 'practice' | 'month' | 'responses' | 'progress' | 'summary'; onChanged: () => Promise<void>;
  agenda?: ReturnType<typeof createAgendaService>; monthIso?: string;
}) {
  const [data, setData] = useState<Awaited<ReturnType<typeof load>> | null>(null);
  const [open, setOpen] = useState(false);
  const [extra, setExtra] = useState('');
  const [message, setMessage] = useState('');
  const [replacement, setReplacement] = useState<string | null>(null);
  const [declining, setDeclining] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  async function load() {
    const db = await getJnPlayDb(dbName);
    const team = member.team_id;
    const [assignments, attendance, checks, participations, members, proposals, services] = await Promise.all([
      db.getAllFromIndex('assignments', 'by-team', team),
      db.getAllFromIndex('rehearsal_attendance', 'by-team', team),
      db.getAllFromIndex('song_practice_checks', 'by-team', team),
      db.getAll('participations').then(rows => rows.filter(r => r.team_id === team)),
      db.getAllFromIndex('memberships', 'by-team', team),
      db.getAllFromIndex('monthly_schedule_proposals', 'by-team', team),
      db.getAllFromIndex('services', 'by-team', team),
    ]);
    const [users, profiles, versionItems] = await Promise.all([
      db.getAll('users'), db.getAll('perfiles_musicales'), db.getAll('setlist_version_items'),
    ]);
    const service = services.find(s => s.id === serviceId);
    const songs = service?.setlist_version_id
      ? await db.getAllFromIndex('setlist_version_items', 'by-version', service.setlist_version_id) : [];
    return { assignments, attendance, checks, participations, members, proposals, users, songs, profiles, versionItems, services };
  }
  // The caller refreshes workspace after each write or synchronization.
  const refresh = useCallback(async () => { setData(await load()); }, [dbName, member.team_id, serviceId]);
  useEffect(() => {
    const update = () => { void refresh().catch(() => setMessage('No se pudieron cargar los datos.')); };
    update();
    window.addEventListener('jnplay:data-updated', update);
    return () => window.removeEventListener('jnplay:data-updated', update);
  }, [refresh]);
  const activity = createTeamActivityService(dbName);
  async function perform(action: () => Promise<unknown>) {
    try { await action(); await refresh(); await onChanged(); setMessage('Guardado.'); }
    catch (e) { setMessage(e instanceof Error ? e.message : 'No se pudo guardar.'); }
  }
  if (!data) return null;
  const services = data.services;
  const name = (id: string) => data.users.find(u => u.id === data.members.find(m => m.id === id)?.user_id)?.nombre ?? 'Integrante';
  const canManage = canPerformPermissionAction('attendance:manage', { membership: member });
  const service = services.find(s => s.id === serviceId);
  const convocados = [...new Set(data.assignments.filter(a => a.service_id === serviceId && a.estado !== 'cancelada_admin')
    .map(a => a.membership_id).concat(data.attendance.filter(a => a.service_id === serviceId).map(a => a.membership_id), extra ? [extra] : []))];
  const insight = monthlyInsights(month, member.id, data);
  const result = (id: string) => data.attendance.find(a => a.service_id === serviceId && a.membership_id === id);
  const mark = (id: string, state: RehearsalAttendance['estado'], note?: string) =>
    perform(() => activity.attendance(member, serviceId!, id, state, note ?? result(id)?.nota ?? undefined));
  if (mode === 'attendance' && service?.tipo_evento === 'ensayo' && canManage) return <Surface className="form-stack">
    <Button onClick={() => setOpen(true)}>Pasar asistencia · {convocados.filter(id => result(id)).length}/{convocados.length}</Button>
    <OverlayDialog open={open} title="Asistencia al ensayo" onClose={() => setOpen(false)}>
      <div className="form-stack">
        <Button variant="secondary" onClick={() => void perform(async () => {
          for (const id of convocados) await activity.attendance(member, serviceId!, id, 'presente');
        })}>Marcar todos presentes</Button>
        <label>+ Añadir miembro del equipo
          <select value={extra} onChange={e => setExtra(e.target.value)}><option value="">Seleccionar</option>
            {data.members.filter(m => m.estado === 'activa' && !convocados.includes(m.id))
              .map(m => <option key={m.id} value={m.id}>{name(m.id)}</option>)}
          </select>
        </label>
        {convocados.map(id => <div key={id} className="form-stack"><strong>{name(id)}</strong>
          <div className="form-actions">{([
            ['presente','Presente'], ['tardanza','Tarde'], ['justificado','Justif.'], ['ausente','Ausente'],
          ] as const).map(([state, label]) => <Button key={state} variant={result(id)?.estado === state ? 'primary' : 'secondary'}
            onClick={() => void mark(id, state)}>{label}</Button>)}</div>
          <details><summary>Nota</summary><input aria-label={`Nota de ${name(id)}`} defaultValue={result(id)?.nota ?? ''}
            onBlur={e => { if (result(id)) void mark(id, result(id)!.estado, e.target.value); }} /></details>
        </div>)}
      </div>
    </OverlayDialog>{message && <p role="status">{message}</p>}
  </Surface>;
  const assignedHere = data.assignments.filter(a => a.service_id === serviceId && a.estado !== 'rechazada' && a.estado !== 'cancelada_admin');
  const staff = member.rol === 'administrador' || member.rol === 'lider' || member.rol === 'director_musical';
  if (mode === 'practice' && service?.setlist_version_id && (staff || assignedHere.some(a => a.membership_id === member.id))) {
    const checked = (songId: string) => data.checks.some(c => c.service_id === serviceId && c.song_id === songId && c.membership_id === member.id && c.practicada);
    const assignedIds = [...new Set(assignedHere.map(a => a.membership_id))];
    const ready = assignedIds.filter(id => data.songs.length && data.songs.every(s => data.checks.some(c =>
      c.service_id === serviceId && c.membership_id === id && c.song_id === s.song_id && c.practicada))).length;
    const totalAssigned = assignedIds.length;
    const pct = totalAssigned > 0 ? Math.max(0, Math.min(1, ready / totalAssigned)) : 0;
    const isComplete = totalAssigned > 0 && ready === totalAssigned;
    const radius = 26;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference * (1 - pct);
    const isAssigned = assignedHere.some(a => a.membership_id === member.id);
    const practicedCount = data.songs.filter(s => checked(s.song_id)).length;
    return (
      <div className="jn-prep-bento">
        {staff && (
          <div className="jn-prep-bento-head">
            <span className="jn-prep-bento-title">Preparación</span>
            <div className="jn-prep-bento-row">
              <svg className="jn-prep-ring" width="66" height="66" viewBox="0 0 66 66" aria-hidden="true">
                <circle className="jn-prep-ring-track" cx="33" cy="33" r={radius} strokeWidth="5.5" fill="none" />
                <circle
                  className={`jn-prep-ring-fill${isComplete ? ' is-complete' : ''}`}
                  cx="33"
                  cy="33"
                  r={radius}
                  strokeWidth="5.5"
                  fill="none"
                  strokeDasharray={circumference}
                  strokeDashoffset={offset}
                  strokeLinecap="round"
                  transform="rotate(-90 33 33)"
                />
              </svg>
              <div className="jn-prep-bento-metrics">
                <span className="jn-prep-bento-num st-mono">
                  {ready} / {totalAssigned}
                </span>
                <span className="jn-prep-bento-sub">integrantes listos</span>
              </div>
            </div>
          </div>
        )}
        {isAssigned && (() => {
          const allPracticed = data.songs.length > 0 && practicedCount === data.songs.length;
          const progressPct = data.songs.length > 0 ? Math.round((practicedCount / data.songs.length) * 100) : 0;
          return (
            <div className="jn-prep-bento-list">
              <div className="jn-prep-bento-list-head">
                <strong>Tu repertorio</strong>
                <span className="jn-prep-bento-count st-mono">
                  {practicedCount} / {data.songs.length}
                </span>
              </div>
              <div className="jn-prep-bento-progress" aria-hidden="true">
                <span
                  className={`jn-prep-bento-progress-fill${allPracticed ? ' is-complete' : ''}`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="jn-prep-bento-checks">
                {[...data.songs].sort((a, b) => a.posicion - b.posicion).map(s => {
                  const isChecked = checked(s.song_id);
                  return (
                    <label key={s.id} className={`jn-prep-check${isChecked ? ' jn-prep-check--done' : ''}`}>
                      <input
                        type="checkbox"
                        className="jn-prep-checkbox"
                        checked={isChecked}
                        onChange={e => void perform(() => activity.practice(member, serviceId!, s.song_id, e.target.checked))}
                      />
                      <span
                        className={`jn-prep-check-circle${allPracticed && isChecked ? ' is-complete' : ''}`}
                        aria-hidden="true"
                      >
                        {isChecked && (
                          <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
                            <path
                              d="M3.5 8.2L6.5 11.2L12.5 4.8"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        )}
                      </span>
                      <span className={`jn-prep-check-label${isChecked ? ' is-checked' : ''}`}>
                        {s.snapshot_contenido_musical.song_titulo}
                      </span>
                      {s.tonalidad_raiz && (
                        <span className="jn-prep-check-key st-mono">
                          {s.tonalidad_raiz}{s.tonalidad_modo === 'menor' ? 'm' : ''}
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })()}
        {message && (
          <p role="status" className="jn-prep-bento-msg">
            {message === 'Guardado.' ? <><span aria-hidden="true">✓ </span>Guardado</> : message}
          </p>
        )}
      </div>
    );
  }
  if (mode === 'month' || mode === 'responses') {
    const selectedMonth = monthIso ?? month;
    const published = data.proposals.find(p => p.mes_iso === selectedMonth)?.estado === 'publicada';
    const monthServices = services.filter(s => s.estado !== 'cancelado' && (mode === 'responses'
      ? s.fecha >= new Date().toISOString().slice(0, 10) && data.proposals.some(p => p.mes_iso === s.fecha.slice(0, 7) && p.estado === 'publicada')
      : s.fecha.startsWith(selectedMonth)));
    const rejected = data.assignments.filter(a => a.estado === 'rechazada' && monthServices.some(s => s.id === a.service_id) &&
      !data.assignments.some(b => b.reemplaza_a_assignment_id === a.id && b.estado !== 'cancelada_admin' && b.estado !== 'rechazada'));
    const target = rejected.find(a => a.id === replacement);
    const targetService = monthServices.find(s => s.id === target?.service_id);
    const roster = data.members.map(m => ({ membership: m, perfiles: data.profiles.filter(p => p.membership_id === m.id) }));
    const canAssign = canPerformPermissionAction('service:assign', { membership: member });
    const pending = data.assignments.filter(a => a.membership_id === member.id && a.estado === 'pendiente' &&
      monthServices.some(s => s.id === a.service_id));
    if (mode === 'responses' && !pending.length) return null;
    return <Surface className="form-stack"><strong>{mode === 'responses'
      ? `Propuesta mensual · tienes ${new Set(pending.map(a => a.service_id)).size} fechas` : 'Propuesta mensual'}</strong>
    {mode === 'month' && !monthIso && <input aria-label="Mes de propuesta" type="month" value={month} onChange={e => setMonth(e.target.value)} />}
    {mode === 'month' && <div className="panel-header"><span>{published ? 'Propuesta publicada' : 'Propuesta sin publicar'}</span>
      {canPerformPermissionAction('service:write', { membership: member }) &&
      <Button disabled={published} onClick={() => void perform(() => activity.publishMonth(member, selectedMonth))}>Publicar</Button>}</div>}
    {mode === 'month' && <details><summary>Ver cobertura del mes</summary>{monthServices.map(s => {
      const assignments = data.assignments.filter(a => a.service_id === s.id && a.estado !== 'cancelada_admin');
      const missing = s.funciones_requeridas.some(slot => assignments.filter(a => a.funcion_musical.trim().toLowerCase() ===
        slot.funcion.trim().toLowerCase() && a.estado === 'aceptada').length < slot.cantidad);
      const tone = assignments.some(a => rejected.some(r => r.id === a.id)) ? 'danger' :
        missing || assignments.some(a => a.estado !== 'aceptada') || assignments.length === 0 ? 'warning' : 'success';
      return <div key={s.id} className="form-stack"><strong>{s.fecha} · {s.titulo}</strong> <span className={`mmw-chip mmw-chip--${tone}`}>
        {tone === 'danger' ? 'Necesita reemplazo' : tone === 'warning' ? 'Cobertura pendiente' : 'Confirmado'}</span>
        {canAssign && agenda && rejected.filter(a => a.service_id === s.id).map(a => <Button key={a.id} variant="secondary"
          onClick={() => setReplacement(a.id)}>Buscar reemplazo · {a.funcion_musical}</Button>)}
      </div>;
    })}</details>}
    {(published || mode === 'responses') && agenda && data.assignments.filter(a => a.membership_id === member.id && a.estado === 'pendiente' &&
      monthServices.some(s => s.id === a.service_id)).map(a => <div key={a.id} className="form-actions">
      <span>{monthServices.find(s => s.id === a.service_id)?.fecha} · {a.funcion_musical}</span>
      <Button onClick={() => void perform(() => registerParticipationFromUI(agenda, { assignmentId: a.id, serviceId: a.service_id,
        teamId: member.team_id, membershipId: member.id, respuesta: 'aceptado' }))}>Confirmo</Button>
      <Button variant="secondary" onClick={() => { setDeclining(a.id); setReason(''); }}>No puedo</Button>
      {declining === a.id && <div className="form-stack">
        <input aria-label="Motivo opcional" placeholder="Motivo opcional" value={reason} onChange={e => setReason(e.target.value)} />
        <Button onClick={() => void perform(async () => {
          await registerParticipationFromUI(agenda, { assignmentId: a.id, serviceId: a.service_id, teamId: member.team_id,
            membershipId: member.id, respuesta: 'rechazado', comentario: reason });
          setDeclining(null); setReason('');
        })}>Confirmar ausencia</Button>
      </div>}
    </div>)}
    <OverlayDialog open={Boolean(target && targetService)} title="Buscar reemplazo" onClose={() => setReplacement(null)}>
      {target && targetService && agenda && replacementCandidates(roster, targetService, target.funcion_musical,
        { services, assignments: data.assignments }).filter(c => c.available).map(c =>
        <Button key={c.membership.id} variant="secondary" onClick={() => void perform(async () => {
          await agenda.createAssignment({ service_id: target.service_id, team_id: member.team_id,
            membership_id: c.membership.id, funcion_musical: target.funcion_musical, reemplaza_a_assignment_id: target.id });
          setReplacement(null);
        })}>{name(c.membership.id)} · {c.monthlyCount} servicios este mes · Libre este día</Button>)}
    </OverlayDialog>
    {message && <p role="status">{message}</p>}</Surface>;
  }
  if (mode === 'progress') {
    const songIds = Object.fromEntries(services.map(s => [s.id, data.versionItems
      .filter(v => v.setlist_version_id === s.setlist_version_id).map(v => v.song_id)]));
    const next = services.filter(s => s.fecha >= new Date().toISOString().slice(0, 10) && s.estado !== 'cancelado' &&
      data.assignments.some(a => a.service_id === s.id && a.membership_id === member.id && a.estado !== 'rechazada' && a.estado !== 'cancelada_admin'))
      .sort((a,b) => (a.fecha+a.hora_inicio).localeCompare(b.fecha+b.hora_inicio))[0];
    const nextSongIds = next ? songIds[next.id] ?? [] : [];
    const totalSongs = nextSongIds.length;
    const practicedCount = next && totalSongs > 0
      ? nextSongIds.filter(id => data.checks.some(c =>
          c.service_id === next.id && c.membership_id === member.id && c.song_id === id && c.practicada)).length
      : 0;
    const isRepertoireReady = totalSongs > 0 && practicedCount === totalSongs;
    const repertoirePct = totalSongs > 0 ? Math.round((practicedCount / totalSongs) * 100) : 0;
    const monthLabel = new Intl.DateTimeFormat('es', { month: 'long' }).format(new Date()).toUpperCase();

    return (
      <div className="jn-progress-card">
        <div className="jn-progress-head">
          <span className="jn-progress-eyebrow">RESUMEN DE {monthLabel}</span>
          <button type="button" className="jn-progress-agenda-btn" onClick={openAgendaMonth}>
            Agenda ›
          </button>
        </div>

        <div className="jn-progress-metrics">
          <div className="jn-progress-stat">
            <strong className="jn-progress-num">{insight.confirmed}</strong>
            <span className="jn-progress-label">
              {insight.confirmed === 1 ? 'Servicio confirmado' : 'Servicios confirmados'}
            </span>
          </div>
          <div className="jn-progress-stat">
            <strong className="jn-progress-num">{insight.attended}</strong>
            <span className="jn-progress-label">
              {insight.attended === 1 ? 'Ensayo asistido' : 'Ensayos asistidos'}
            </span>
          </div>
        </div>

        <div className="jn-progress-foot">
          {next && totalSongs > 0 ? (
            <button type="button" className="jn-progress-repertoire-btn" onClick={openAgendaMonth}>
              <span className="jn-progress-repertoire-row">
                <span>{isRepertoireReady ? 'Repertorio listo' : 'Repertorio por practicar'}</span>
                <span className="jn-progress-repertoire-count st-mono">
                  {practicedCount} / {totalSongs} ›
                </span>
              </span>
              <span className="jn-progress-bar-track" aria-hidden="true">
                <span
                  className={`jn-progress-bar-fill${isRepertoireReady ? ' is-complete' : ''}`}
                  style={{ width: `${repertoirePct}%` }}
                />
              </span>
            </button>
          ) : (
            <p className="jn-progress-empty">
              {insight.confirmed + insight.attended === 0
                ? 'Tu mes apenas comienza.'
                : 'Sin repertorio pendiente por ahora.'}
            </p>
          )}
        </div>
      </div>
    );
  }
  if (mode === 'summary' && canPerformPermissionAction('attendance:read', { membership: member }) && isLeadershipRole(member.rol)) {
    const activeMembers = data.members.filter(m => m.estado === 'activa');
    return (
      <div className="form-stack">
        <div className="jn-team-bento">
          <div className="jn-team-bento-top">
            <div>
              <span className="jn-team-bento-kicker">Resumen del mes</span>
              <h2 className="jn-team-bento-title">Participación del equipo</h2>
            </div>
            <div className="jn-team-bento-stat">
              <span className="jn-team-bento-num">{activeMembers.length}</span>
              <span className="jn-team-bento-unit">{activeMembers.length === 1 ? 'activo' : 'activos'}</span>
            </div>
          </div>
          <div className="jn-team-bento-foot">
            <input
              type="month"
              className="jn-team-bento-month"
              aria-label="Mes del resumen"
              value={month}
              onChange={e => setMonth(e.target.value)}
            />
          </div>
        </div>
        <span className="jn-micro-label">Actividad</span>
        {activeMembers.length === 0 ? (
          <p className="jn-empty-tile">No hay integrantes activos para este mes.</p>
        ) : (
          <ul className="jn-editorial-list" aria-label="Resumen mensual por integrante">
            {activeMembers.map(m => {
              const stats = monthlyInsights(month, m.id, data);
              const canceled = data.assignments.filter(
                a => a.membership_id === m.id && a.estado === 'rechazada' && services.some(s => s.id === a.service_id && s.fecha.startsWith(month)),
              ).length;
              return (
                <li key={m.id} className="jn-summary-tile">
                  <div className="jn-summary-tile-top">
                    <span className="initial-avatar">{name(m.id).slice(0, 2).toUpperCase()}</span>
                    <strong className="jn-summary-tile-name">{name(m.id)}</strong>
                  </div>
                  <div className="jn-summary-pills">
                    <span className="jn-summary-pill">{stats.assigned} serv.</span>
                    <span className="jn-summary-pill">{stats.attended} ens.</span>
                    <span className="jn-summary-pill">{canceled} canc.</span>
                  </div>
                  {stats.overload && (
                    <p className="jn-summary-overload">Considerar rotación después de tres servicios consecutivos.</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }
  return null;
}
