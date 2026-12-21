import { Membership } from '../domain/models';
import { smartAlerts } from '../domain/teamInsights';
import { getJnPlayDb } from '../infrastructure/idb/db';
import { RemoteBackendGateway } from '../infrastructure/remote/backendGateway';

export async function publishTeamInsightAlerts(dbName: string, member: Membership, gateway: RemoteBackendGateway) {
  if (!gateway.emitTeamInsights) return;
  const db = await getJnPlayDb(dbName);
  const team = member.team_id;
  const [services, assignments, attendance, checks, proposals, members, participations, items] = await Promise.all([
    db.getAllFromIndex('services', 'by-team', team), db.getAllFromIndex('assignments', 'by-team', team),
    db.getAllFromIndex('rehearsal_attendance', 'by-team', team), db.getAllFromIndex('song_practice_checks', 'by-team', team),
    db.getAllFromIndex('monthly_schedule_proposals', 'by-team', team), db.getAllFromIndex('memberships', 'by-team', team),
    db.getAll('participations').then(rows => rows.filter(r => r.team_id === team)), db.getAll('setlist_version_items'),
  ]);
  const songs = Object.fromEntries(services.map(s => [s.id, items.filter(i =>
    i.setlist_version_id === s.setlist_version_id).map(i => i.song_id)]));
  const alerts = smartAlerts(new Date(), member, { services, assignments, attendance, checks, participations }, proposals, songs, members)
    .filter(a => a.kind !== 'ready').map(({ kind, subject }) => ({ kind, subject }));
  // The server independently validates every alert and only writes to the caller's inbox.
  for (let i = 0; i < alerts.length; i += 100) await gateway.emitTeamInsights(team, alerts.slice(i, i + 100));
}
