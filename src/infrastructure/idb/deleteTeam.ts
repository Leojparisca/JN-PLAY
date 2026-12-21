import { DEFAULT_DB_NAME, getJnPlayDb, PersistenceError } from './db';

const stores = [
  'teams','songs','arrangements','song_sections','section_lines','chord_placements','tags','song_tags',
  'song_resources','local_resource_blobs','setlists','setlist_draft_items','setlist_versions','setlist_version_items',
  'setlist_collaborators','change_proposals','proposal_decision_events','services','assignments','participations',
  'rehearsal_attendance','song_practice_checks','monthly_schedule_proposals','announcements','notifications',
  'audit_logs','invitations','join_requests','perfiles_musicales','memberships','pending_sync_operations',
  'sync_conflicts','sync_cursors','app_state',
] as const;

// Some child stores have no team_id. Follow only their owning parent.
const parents: Record<string, [string, string]> = {
  song_sections: ['arrangement_id','arrangements'], section_lines: ['section_id','song_sections'],
  chord_placements: ['line_id','section_lines'], song_tags: ['song_id','songs'],
  setlist_draft_items: ['setlist_id','setlists'], setlist_version_items: ['setlist_version_id','setlist_versions'],
  setlist_collaborators: ['setlist_id','setlists'], proposal_decision_events: ['proposal_id','change_proposals'],
  perfiles_musicales: ['membership_id','memberships'],
};

export async function purgeLocalTeam(teamId: string, dbName = DEFAULT_DB_NAME): Promise<void> {
  const db = await getJnPlayDb(dbName);
  const tx = db.transaction([...stores], 'readwrite');
  const team = await tx.objectStore('teams').get(teamId);
  if (!team) throw new PersistenceError('NOT_FOUND', 'Equipo no encontrado en este dispositivo.');
  const rows = new Map<string, Array<{ key: string; value: Record<string, unknown> }>>();
  for (const name of stores) {
    if (name === 'app_state') continue;
    const store = tx.objectStore(name);
    const keys = await store.getAllKeys();
    const values = await store.getAll();
    rows.set(name, values.map((value, i) => ({ key: keys[i] as string, value: value as unknown as Record<string, unknown> })));
  }
  const removed = new Map<string, Set<string>>();
  for (const name of stores) {
    if (name === 'app_state') continue;
    removed.set(name, new Set((rows.get(name) ?? []).filter(({ key, value }) =>
      name === 'teams' ? key === teamId : value.team_id === teamId).map(row => row.key)));
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const [name, [field, parent]] of Object.entries(parents)) {
      const ids = removed.get(name)!;
      for (const { key, value } of rows.get(name) ?? []) {
        if (value.team_id && value.team_id !== teamId) continue;
        if (!ids.has(key) && removed.get(parent)?.has(value[field] as string)) { ids.add(key); changed = true; }
      }
    }
  }
  const memberships = removed.get('memberships')!;
  for (const name of stores) {
    if (name === 'app_state') continue;
    for (const key of removed.get(name) ?? []) await tx.objectStore(name).delete(key);
  }
  const state = await tx.objectStore('app_state').get('active_team_id');
  if (state?.value === teamId) {
    const next = (rows.get('teams') ?? []).find(row => row.key !== teamId);
    if (next) await tx.objectStore('app_state').put({ key: 'active_team_id', value: next.key, updated_at: new Date().toISOString() });
    else await tx.objectStore('app_state').delete('active_team_id');
  }
  await tx.done;
  try {
    for (const id of memberships) {
      localStorage.removeItem('jn-play:reads:' + id);
      const prefix = 'jnplay:announcement:' + id + ':';
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key?.startsWith(prefix)) localStorage.removeItem(key);
      }
    }
  } catch { /* Browser storage may be disabled. */ }
}
