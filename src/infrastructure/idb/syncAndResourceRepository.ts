import {
  Announcement,
  Arrangement,
  Assignment,
  AuditLog,
  ChangeProposal,
  ChordPlacement,
  Invitation,
  JoinRequest,
  LocalResourceBlob,
  Membership,
  Notification,
  Participation,
  RehearsalAttendance,
  SongPracticeCheck,
  MonthlyScheduleProposal,
  PendingSyncOperation,
  PerfilMusical,
  ProposalDecisionEvent,
  SectionLine,
  Service,
  Setlist,
  SetlistCollaborator,
  SetlistDraftItem,
  SetlistVersion,
  SetlistVersionItem,
  Song,
  SongResource,
  SongSection,
  SongTag,
  SyncConflict,
  SyncCursorState,
  Tag,
  Team,
  User,
} from '../../domain/models';
import { DEFAULT_DB_NAME, PersistenceError, getJnPlayDb, mapStorageError } from './db';

export interface PullDeltaPayload {
  rehearsal_attendance?: RehearsalAttendance[];
  song_practice_checks?: SongPracticeCheck[];
  monthly_schedule_proposals?: MonthlyScheduleProposal[];
  next_cursor: number;
  teams?: Team[];
  users?: User[];
  memberships?: Membership[];
  perfiles_musicales?: PerfilMusical[];
  songs: Song[];
  arrangements: Arrangement[];
  song_sections?: SongSection[];
  section_lines?: SectionLine[];
  chord_placements?: ChordPlacement[];
  tags?: Tag[];
  song_tags?: SongTag[];
  song_resources?: SongResource[];
  setlists: Setlist[];
  setlist_draft_items?: SetlistDraftItem[];
  setlist_versions: Array<{ version: SetlistVersion; items: SetlistVersionItem[] }>;
  setlist_collaborators?: SetlistCollaborator[];
  change_proposals?: ChangeProposal[];
  proposal_decision_events?: ProposalDecisionEvent[];
  invitations?: Invitation[];
  join_requests?: JoinRequest[];
  services: Service[];
  assignments: Assignment[];
  participations: Participation[];
  announcements: Announcement[];
  notifications: Notification[];
  sync_conflicts: SyncConflict[];
  deleted_entities?: Array<{
    entidad_tipo: 'song' | 'setlist' | 'service';
    entidad_id: string;
    sync_cursor?: number;
  }>;
}

function stripNullish<T extends object>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== null) {
      out[k] = v;
    }
  }
  return out as T;
}

export function createSyncAndResourceRepositories(dbName = DEFAULT_DB_NAME) {
  return {
    async removeActivityAlias(type: string, localId: string, remoteId: string) {
      if (localId === remoteId) return;
      const store = type === 'rehearsal_attendance' ? 'rehearsal_attendance' :
        type === 'song_practice_check' ? 'song_practice_checks' :
        type === 'monthly_schedule_proposal' ? 'monthly_schedule_proposals' : null;
      if (!store) return;
      const db = await getJnPlayDb(dbName);
      const tx = db.transaction([store, 'pending_sync_operations'], 'readwrite');
      const pending = await tx.objectStore('pending_sync_operations').getAll();
      if (!pending.some(op => op.entidad_tipo === type && op.entidad_id === localId && op.estado !== 'sincronizada'))
        await tx.objectStore(store).delete(localId);
      await tx.done;
    },
    async listPendingOperationsByTeam(teamId: string): Promise<PendingSyncOperation[]> {
      try {
        const db = await getJnPlayDb(dbName);
        const list = await db.getAllFromIndex('pending_sync_operations', 'by-team', teamId);
        return list.sort((a, b) => a.created_at_local.localeCompare(b.created_at_local));
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar la cola de sincronización.');
      }
    },

    async putPendingOperation(op: PendingSyncOperation): Promise<void> {
      try {
        const db = await getJnPlayDb(dbName);
        await db.put('pending_sync_operations', op);
      } catch (err) {
        throw mapStorageError(err, 'No se pudo actualizar la operación pendiente.');
      }
    },

    async deletePendingOperation(opId: string, teamId: string): Promise<void> {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction('pending_sync_operations', 'readwrite');
        const store = tx.objectStore('pending_sync_operations');
        const existing = await store.get(opId);
        if (existing && existing.team_id !== teamId) {
          throw new PersistenceError(
            'INTEGRITY_ERROR',
            'La operación pendiente no pertenece al equipo activo.',
          );
        }
        if (existing) {
          await store.delete(opId);
        }
        await tx.done;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo descartar la operación pendiente.');
      }
    },

    async listConflictsByTeam(teamId: string): Promise<SyncConflict[]> {
      try {
        const db = await getJnPlayDb(dbName);
        const list = await db.getAllFromIndex('sync_conflicts', 'by-team', teamId);
        return list.sort((a, b) => b.created_at.localeCompare(a.created_at));
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar conflictos de sincronización.');
      }
    },

    async putConflict(conflict: SyncConflict): Promise<void> {
      try {
        const db = await getJnPlayDb(dbName);
        await db.put('sync_conflicts', conflict);
      } catch (err) {
        throw mapStorageError(err, 'No se pudo guardar el conflicto de sincronización.');
      }
    },

    async getSyncCursor(teamId: string): Promise<SyncCursorState | undefined> {
      try {
        const db = await getJnPlayDb(dbName);
        return await db.get('sync_cursors', teamId);
      } catch (err) {
        throw mapStorageError(err, 'Error al leer el cursor de sincronización.');
      }
    },

    async saveSyncCursor(state: SyncCursorState): Promise<void> {
      try {
        const db = await getJnPlayDb(dbName);
        await db.put('sync_cursors', state);
      } catch (err) {
        throw mapStorageError(err, 'No se pudo actualizar el cursor de sincronización.');
      }
    },

    async applyRemoteDeltaProtectingDirty(
      teamId: string,
      delta: PullDeltaPayload,
    ): Promise<{ appliedCount: number; skippedDirtyCount: number }> {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          [
            'pending_sync_operations',
            'rehearsal_attendance',
            'song_practice_checks',
            'monthly_schedule_proposals',
            'teams',
            'users',
            'memberships',
            'perfiles_musicales',
            'songs',
            'arrangements',
            'song_sections',
            'section_lines',
            'chord_placements',
            'tags',
            'song_tags',
            'song_resources',
            'local_resource_blobs',
            'setlists',
            'setlist_draft_items',
            'setlist_versions',
            'setlist_version_items',
            'setlist_collaborators',
            'change_proposals',
            'proposal_decision_events',
            'invitations',
            'join_requests',
            'services',
            'assignments',
            'participations',
            'announcements',
            'notifications',
            'sync_conflicts',
            'sync_cursors',
          ],
          'readwrite',
        );

        const pendingOps = await tx
          .objectStore('pending_sync_operations')
          .index('by-team')
          .getAll(teamId);

        const dirtyEntityKeys = new Set(
          pendingOps
            .filter((op) => op.estado !== 'sincronizada')
            .map((op) => `${op.entidad_tipo}:${op.entidad_id}`),
        );

        let appliedCount = 0;
        let skippedDirtyCount = 0;

        for (const team of delta.teams ?? []) {
          if (team.id !== teamId) continue;
          await tx.objectStore('teams').put(stripNullish(team));
          appliedCount += 1;
        }

        for (const user of delta.users ?? []) {
          await tx.objectStore('users').put(stripNullish(user));
          appliedCount += 1;
        }

        for (const mem of delta.memberships ?? []) {
          if (mem.team_id !== teamId) continue;
          await tx.objectStore('memberships').put(stripNullish(mem));
          appliedCount += 1;
        }

        for (const pm of delta.perfiles_musicales ?? []) {
          if (dirtyEntityKeys.has(`perfil_musical:${pm.id}`)) {
            skippedDirtyCount += 1;
            continue;
          }
          await tx.objectStore('perfiles_musicales').put(stripNullish(pm));
          appliedCount += 1;
        }

        for (const tag of delta.tags ?? []) {
          if (tag.team_id !== teamId) continue;
          await tx.objectStore('tags').put(stripNullish(tag));
          appliedCount += 1;
        }

        for (const song of delta.songs) {
          if (song.team_id !== teamId) continue;
          if (dirtyEntityKeys.has(`song:${song.id}`)) {
            skippedDirtyCount += 1;
            continue;
          }
          await tx.objectStore('songs').put(stripNullish(song));
          appliedCount += 1;
        }

        for (const st of delta.song_tags ?? []) {
          if (dirtyEntityKeys.has(`song:${st.song_id}`)) continue;
          await tx.objectStore('song_tags').put(stripNullish(st));
        }

        const pulledCleanArrIds = new Set<string>();
        for (const rawArr of delta.arrangements) {
          if (rawArr.team_id !== teamId) continue;
          if (dirtyEntityKeys.has(`arrangement:${rawArr.id}`)) {
            skippedDirtyCount += 1;
            continue;
          }
          const rawAny = rawArr as Arrangement & { nombre?: string };
          const normalizedArr = stripNullish({
            ...rawArr,
            nombre_arreglo: rawArr.nombre_arreglo ?? rawAny.nombre ?? 'Arreglo',
          });
          await tx.objectStore('arrangements').put(normalizedArr);
          pulledCleanArrIds.add(rawArr.id);
          appliedCount += 1;
        }

        if (pulledCleanArrIds.size > 0 && delta.song_sections) {
          const secStore = tx.objectStore('song_sections');
          const lineStore = tx.objectStore('section_lines');
          const chordStore = tx.objectStore('chord_placements');
          const pulledSections = delta.song_sections.filter((s) =>
            pulledCleanArrIds.has(s.arrangement_id),
          );
          const pulledSectionIds = new Set(pulledSections.map((s) => s.id));

          for (const arrId of pulledCleanArrIds) {
            const oldSections = await secStore.index('by-arrangement').getAll(arrId);
            for (const oldSec of oldSections) {
              const oldLines = await lineStore.index('by-section').getAll(oldSec.id);
              for (const oldLine of oldLines) {
                const oldChords = await chordStore.index('by-line').getAll(oldLine.id);
                for (const oldChord of oldChords) {
                  await chordStore.delete(oldChord.id);
                }
                await lineStore.delete(oldLine.id);
              }
              await secStore.delete(oldSec.id);
            }
          }

          for (const sec of pulledSections) {
            await secStore.put(stripNullish(sec));
          }
          for (const line of delta.section_lines ?? []) {
            if (!pulledSectionIds.has(line.section_id)) continue;
            await lineStore.put(stripNullish(line));
          }
          const pulledLineIds = new Set(
            (delta.section_lines ?? [])
              .filter((l) => pulledSectionIds.has(l.section_id))
              .map((l) => l.id),
          );
          for (const chord of delta.chord_placements ?? []) {
            if (!pulledLineIds.has(chord.line_id)) continue;
            await chordStore.put(stripNullish(chord));
          }
        }

        for (const res of delta.song_resources ?? []) {
          if (res.team_id !== teamId) continue;
          if (dirtyEntityKeys.has(`song_resource:${res.id}`)) {
            skippedDirtyCount += 1;
            continue;
          }
          const localBlob = await tx.objectStore('local_resource_blobs').get(res.id);
          await tx.objectStore('song_resources').put(
            stripNullish({
              ...res,
              descargado_offline: Boolean(localBlob),
              estado_subida: 'subido',
            }),
          );
          appliedCount += 1;
        }

        const pulledCleanSetlistIds = new Set<string>();
        for (const setlist of delta.setlists) {
          if (setlist.team_id !== teamId) continue;
          if (dirtyEntityKeys.has(`setlist:${setlist.id}`)) {
            skippedDirtyCount += 1;
            continue;
          }
          await tx.objectStore('setlists').put({
            ...stripNullish(setlist),
            version_vigente_id: setlist.version_vigente_id ?? null,
          });
          pulledCleanSetlistIds.add(setlist.id);
          appliedCount += 1;
        }

        if (pulledCleanSetlistIds.size > 0 && delta.setlist_draft_items) {
          const draftStore = tx.objectStore('setlist_draft_items');
          for (const slId of pulledCleanSetlistIds) {
            const existingDraft = await draftStore.index('by-setlist').getAll(slId);
            for (const oldItem of existingDraft) {
              await draftStore.delete(oldItem.id);
            }
          }
          for (const item of delta.setlist_draft_items) {
            if (!pulledCleanSetlistIds.has(item.setlist_id)) continue;
            await draftStore.put(stripNullish(item));
          }
        }

        for (const verBundle of delta.setlist_versions) {
          if (!verBundle?.version || verBundle.version.team_id !== teamId) continue;
          await tx.objectStore('setlist_versions').put({
            ...stripNullish(verBundle.version),
            version_anterior_id: verBundle.version.version_anterior_id ?? null,
          });
          for (const item of verBundle.items ?? []) {
            await tx.objectStore('setlist_version_items').put(stripNullish(item));
          }
          appliedCount += 1;
        }

        for (const col of delta.setlist_collaborators ?? []) {
          await tx.objectStore('setlist_collaborators').put(stripNullish(col));
          appliedCount += 1;
        }

        for (const prop of delta.change_proposals ?? []) {
          if (prop.team_id !== teamId) continue;
          if (dirtyEntityKeys.has(`change_proposal:${prop.id}`)) {
            skippedDirtyCount += 1;
            continue;
          }
          await tx.objectStore('change_proposals').put(stripNullish(prop));
          appliedCount += 1;
        }

        for (const ev of delta.proposal_decision_events ?? []) {
          await tx.objectStore('proposal_decision_events').put(stripNullish(ev));
        }

        for (const inv of delta.invitations ?? []) {
          if (inv.team_id !== teamId) continue;
          await tx.objectStore('invitations').put(stripNullish(inv));
        }

        for (const req of delta.join_requests ?? []) {
          if (req.team_id !== teamId) continue;
          await tx.objectStore('join_requests').put(stripNullish(req));
        }

        for (const svc of delta.services) {
          if (svc.team_id !== teamId) continue;
          if (dirtyEntityKeys.has(`service:${svc.id}`)) {
            skippedDirtyCount += 1;
            continue;
          }
          await tx.objectStore('services').put(stripNullish(svc));
          appliedCount += 1;
        }

        for (const asg of delta.assignments) {
          if (asg.team_id !== teamId) continue;
          if (dirtyEntityKeys.has(`assignment:${asg.id}`)) {
            skippedDirtyCount += 1;
            continue;
          }
          await tx.objectStore('assignments').put(stripNullish(asg));
          appliedCount += 1;
        }

        for (const part of delta.participations) {
          if (part.team_id !== teamId) continue;
          if (dirtyEntityKeys.has(`participation:${part.assignment_id}`)) {
            skippedDirtyCount += 1;
            continue;
          }
          await tx.objectStore('participations').put(stripNullish(part));
          appliedCount += 1;
        }

        for (const ann of delta.announcements) {
          if (ann.team_id !== teamId) continue;
          if (dirtyEntityKeys.has(`announcement:${ann.id}`)) {
            skippedDirtyCount += 1;
            continue;
          }
          await tx.objectStore('announcements').put(stripNullish(ann));
          appliedCount += 1;
        }

        for (const [store, type] of [
          ['rehearsal_attendance', 'rehearsal_attendance'],
          ['song_practice_checks', 'song_practice_check'],
          ['monthly_schedule_proposals', 'monthly_schedule_proposal'],
        ] as const) {
          for (const row of delta[store] ?? []) {
            if (row.team_id !== teamId || dirtyEntityKeys.has(`${type}:${row.id}`)) continue;
            await tx.objectStore(store).put(row as never);
            appliedCount += 1;
          }
        }

        for (const notif of delta.notifications) {
          if (notif.team_id !== teamId) continue;
          await tx.objectStore('notifications').put({
            ...stripNullish(notif),
            membership_id: notif.membership_id ?? null,
          });
          appliedCount += 1;
        }

        for (const conflict of delta.sync_conflicts) {
          if (conflict.team_id !== teamId) continue;
          await tx.objectStore('sync_conflicts').put({
            ...stripNullish(conflict),
            datos_base: conflict.datos_base ?? null,
          });
          appliedCount += 1;
        }

        // Aplicar eliminaciones permanentes remotas (tombstones)
        let nextCursor = delta.next_cursor;
        for (const deleted of delta.deleted_entities ?? []) {
          if (deleted.entidad_tipo === 'service') {
            if (dirtyEntityKeys.has(`service:${deleted.entidad_id}`)) {
              if (deleted.sync_cursor) nextCursor = Math.min(nextCursor, deleted.sync_cursor - 1);
              skippedDirtyCount++; continue;
            }
            const service = await tx.objectStore('services').get(deleted.entidad_id);
            if (!service || service.team_id !== teamId) continue;
            for (const p of await tx.objectStore('participations').index('by-service').getAll(service.id)) await tx.objectStore('participations').delete(p.id);
            const assignments = await tx.objectStore('assignments').index('by-service').getAll(service.id);
            const removed = new Set(assignments.map(a => a.id));
            for (const a of await tx.objectStore('assignments').index('by-team').getAll(teamId)) {
              if (a.reemplaza_a_assignment_id && removed.has(a.reemplaza_a_assignment_id) && !removed.has(a.id))
                await tx.objectStore('assignments').put({ ...a, reemplaza_a_assignment_id: null });
            }
            for (const a of assignments) await tx.objectStore('assignments').delete(a.id);
            for (const a of await tx.objectStore('rehearsal_attendance').index('by-service').getAll(service.id)) await tx.objectStore('rehearsal_attendance').delete(a.id);
            for (const a of await tx.objectStore('song_practice_checks').index('by-service').getAll(service.id)) await tx.objectStore('song_practice_checks').delete(a.id);
            for (const a of await tx.objectStore('announcements').index('by-service').getAll(service.id)) await tx.objectStore('announcements').put({ ...a, service_id: null });
            await tx.objectStore('services').delete(service.id);
            appliedCount++;
          } else if (deleted.entidad_tipo === 'song') {
            if (dirtyEntityKeys.has(`song:${deleted.entidad_id}`)) {
              skippedDirtyCount += 1;
              continue;
            }
            const existingSong = await tx.objectStore('songs').get(deleted.entidad_id);
            if (!existingSong || existingSong.team_id !== teamId) continue;

            const arrStore = tx.objectStore('arrangements');
            const secStore = tx.objectStore('song_sections');
            const lineStore = tx.objectStore('section_lines');
            const chordStore = tx.objectStore('chord_placements');
            for (const arr of await arrStore.index('by-song').getAll(deleted.entidad_id)) {
              for (const sec of await secStore.index('by-arrangement').getAll(arr.id)) {
                for (const line of await lineStore.index('by-section').getAll(sec.id)) {
                  for (const chord of await chordStore.index('by-line').getAll(line.id)) {
                    await chordStore.delete(chord.id);
                  }
                  await lineStore.delete(line.id);
                }
                await secStore.delete(sec.id);
              }
              await arrStore.delete(arr.id);
            }
            for (const st of await tx.objectStore('song_tags').index('by-song').getAll(deleted.entidad_id)) {
              await tx.objectStore('song_tags').delete(st.id);
            }
            for (const res of await tx.objectStore('song_resources').index('by-song').getAll(deleted.entidad_id)) {
              await tx.objectStore('local_resource_blobs').delete(res.id);
              await tx.objectStore('song_resources').delete(res.id);
            }
            for (const draft of await tx.objectStore('setlist_draft_items').index('by-song').getAll(deleted.entidad_id)) {
              await tx.objectStore('setlist_draft_items').delete(draft.id);
            }
            await tx.objectStore('songs').delete(deleted.entidad_id);
            appliedCount += 1;
          } else if (deleted.entidad_tipo === 'setlist') {
            if (dirtyEntityKeys.has(`setlist:${deleted.entidad_id}`)) {
              skippedDirtyCount += 1;
              continue;
            }
            const existingSl = await tx.objectStore('setlists').get(deleted.entidad_id);
            if (!existingSl || existingSl.team_id !== teamId) continue;

            for (const svc of await tx.objectStore('services').index('by-team').getAll(teamId)) {
              if (svc.setlist_id === deleted.entidad_id) {
                await tx.objectStore('services').put({
                  ...svc,
                  setlist_id: null,
                  setlist_version_id: null,
                });
              }
            }
            for (const item of await tx.objectStore('setlist_draft_items').index('by-setlist').getAll(deleted.entidad_id)) {
              await tx.objectStore('setlist_draft_items').delete(item.id);
            }
            for (const col of await tx.objectStore('setlist_collaborators').index('by-setlist').getAll(deleted.entidad_id)) {
              await tx.objectStore('setlist_collaborators').delete(col.id);
            }
            for (const prop of await tx.objectStore('change_proposals').index('by-setlist').getAll(deleted.entidad_id)) {
              for (const ev of await tx.objectStore('proposal_decision_events').index('by-proposal').getAll(prop.id)) {
                await tx.objectStore('proposal_decision_events').delete(ev.id);
              }
              await tx.objectStore('change_proposals').delete(prop.id);
            }
            for (const ver of await tx.objectStore('setlist_versions').index('by-setlist').getAll(deleted.entidad_id)) {
              for (const vi of await tx.objectStore('setlist_version_items').index('by-version').getAll(ver.id)) {
                await tx.objectStore('setlist_version_items').delete(vi.id);
              }
              await tx.objectStore('setlist_versions').delete(ver.id);
            }
            await tx.objectStore('setlists').delete(deleted.entidad_id);
            appliedCount += 1;
          }
        }

        await tx.objectStore('sync_cursors').put({
          team_id: teamId,
          last_cursor_seq: nextCursor,
          last_synced_at: new Date().toISOString(),
        });

        await tx.done;
        return { appliedCount, skippedDirtyCount };
      } catch (err) {
        throw mapStorageError(err, 'Error al aplicar cambios incrementales remotos en IndexedDB.');
      }
    },

    async listSongResources(songId: string, teamId: string): Promise<SongResource[]> {
      try {
        const db = await getJnPlayDb(dbName);
        const list = await db.getAllFromIndex('song_resources', 'by-song', songId);
        return list
          .filter((r) => r.team_id === teamId && r.activo)
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
      } catch (err) {
        throw mapStorageError(err, 'Error al consultar recursos de la canción.');
      }
    },

    async saveSongResourceAndBlob(
      resource: SongResource,
      blob: LocalResourceBlob | null,
      pendingOp?: PendingSyncOperation,
      auditLog?: AuditLog,
    ): Promise<SongResource> {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(
          [
            'song_resources',
            'local_resource_blobs',
            'pending_sync_operations',
            'audit_logs',
          ],
          'readwrite',
        );
        await tx.objectStore('song_resources').put(resource);
        if (blob) {
          await tx.objectStore('local_resource_blobs').put(blob);
        }
        if (pendingOp) {
          await tx.objectStore('pending_sync_operations').put(pendingOp);
        }
        if (auditLog) {
          await tx.objectStore('audit_logs').put(auditLog);
        }
        await tx.done;
        return resource;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo guardar el recurso musical localmente.');
      }
    },

    async getLocalResourceBlob(resourceId: string): Promise<LocalResourceBlob | undefined> {
      try {
        const db = await getJnPlayDb(dbName);
        return await db.get('local_resource_blobs', resourceId);
      } catch (err) {
        throw mapStorageError(err, 'No se pudo leer el archivo almacenado localmente.');
      }
    },

    async removeLocalResourceBlob(resourceId: string, teamId: string): Promise<void> {
      try {
        const db = await getJnPlayDb(dbName);
        const tx = db.transaction(['song_resources', 'local_resource_blobs'], 'readwrite');
        const res = await tx.objectStore('song_resources').get(resourceId);
        if (!res || res.team_id !== teamId) {
          throw new PersistenceError('INTEGRITY_ERROR', 'El recurso no pertenece al equipo activo.');
        }
        await tx.objectStore('local_resource_blobs').delete(resourceId);
        await tx.objectStore('song_resources').put({
          ...res,
          descargado_offline: false,
          updated_at: new Date().toISOString(),
        });
        await tx.done;
      } catch (err) {
        throw mapStorageError(err, 'No se pudo liberar la copia offline del recurso.');
      }
    },

    async listCollaborators(setlistId: string): Promise<SetlistCollaborator[]> {
      const db = await getJnPlayDb(dbName);
      return db.getAllFromIndex('setlist_collaborators', 'by-setlist', setlistId);
    },

    async putCollaborator(collab: SetlistCollaborator): Promise<void> {
      const db = await getJnPlayDb(dbName);
      await db.put('setlist_collaborators', collab);
    },

    async listProposals(setlistId: string, teamId: string): Promise<ChangeProposal[]> {
      const db = await getJnPlayDb(dbName);
      const list = await db.getAllFromIndex('change_proposals', 'by-setlist', setlistId);
      return list
        .filter((p) => p.team_id === teamId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    },

    async saveProposalWithEvent(
      proposal: ChangeProposal,
      event: ProposalDecisionEvent,
      pendingOp?: PendingSyncOperation,
    ): Promise<void> {
      const db = await getJnPlayDb(dbName);
      const tx = db.transaction(
        ['change_proposals', 'proposal_decision_events', 'pending_sync_operations'],
        'readwrite',
      );
      await tx.objectStore('change_proposals').put(proposal);
      await tx.objectStore('proposal_decision_events').put(event);
      if (pendingOp) {
        await tx.objectStore('pending_sync_operations').put(pendingOp);
      }
      await tx.done;
    },

    async listProposalEvents(proposalId: string): Promise<ProposalDecisionEvent[]> {
      const db = await getJnPlayDb(dbName);
      const list = await db.getAllFromIndex(
        'proposal_decision_events',
        'by-proposal',
        proposalId,
      );
      return list.sort((a, b) => a.created_at.localeCompare(b.created_at));
    },

    async listInvitations(teamId: string): Promise<Invitation[]> {
      const db = await getJnPlayDb(dbName);
      return db.getAllFromIndex('invitations', 'by-team', teamId);
    },

    async putInvitation(invitation: Invitation): Promise<void> {
      const db = await getJnPlayDb(dbName);
      await db.put('invitations', invitation);
    },

    async listJoinRequests(teamId: string): Promise<JoinRequest[]> {
      const db = await getJnPlayDb(dbName);
      return db.getAllFromIndex('join_requests', 'by-team', teamId);
    },

    async putJoinRequest(request: JoinRequest): Promise<void> {
      const db = await getJnPlayDb(dbName);
      await db.put('join_requests', request);
    },

    async saveOfficialSetlistPublication(
      published: SetlistVersion,
      items: SetlistVersionItem[],
    ): Promise<void> {
      const db = await getJnPlayDb(dbName);
      const tx = db.transaction(
        ['setlists', 'setlist_versions', 'setlist_version_items'],
        'readwrite',
      );
      await tx.objectStore('setlist_versions').put(stripNullish(published));
      for (const item of items) {
        await tx.objectStore('setlist_version_items').put({
          ...stripNullish(item),
          setlist_version_id: published.id,
        });
      }
      const existingSetlist = await tx.objectStore('setlists').get(published.setlist_id);
      if (existingSetlist && existingSetlist.team_id === published.team_id) {
        await tx.objectStore('setlists').put({
          ...existingSetlist,
          estado: 'publicado',
          version_vigente_id: published.id,
          revision_borrador: Math.max(existingSetlist.revision_borrador,
            published.snapshot_completo.revision_borrador_origen + 1),
          updated_at: new Date().toISOString(),
        });
      }
      await tx.done;
    },

    async saveRestoredSetlist(restored: Setlist): Promise<void> {
      const db = await getJnPlayDb(dbName);
      await db.put('setlists', stripNullish(restored));
    },

    async saveCancelledService(canceled: Service): Promise<void> {
      const db = await getJnPlayDb(dbName);
      await db.put('services', stripNullish(canceled));
    },

    async saveUpdatedMembership(membership: Membership): Promise<void> {
      const db = await getJnPlayDb(dbName);
      await db.put('memberships', stripNullish(membership));
    },

    async getCachedTeamsForEmail(email: string) {
      const db = await getJnPlayDb(dbName);
      const user = (await db.getAll('users')).find(u => u.email?.toLowerCase() === email.toLowerCase());
      if (!user) return [];
      const memberships = (await db.getAll('memberships')).filter(m => m.user_id === user.id);
      const teams = await db.getAll('teams');
      return memberships.flatMap(membership => {
        const team = teams.find(t => t.id === membership.team_id);
        return team ? [{ team, membership, appUser: user }] : [];
      });
    },

    async upsertRemoteTeamMembershipCache(
      items: Array<{ team: Team; membership: Membership; appUser: User }>,
    ): Promise<void> {
      if (items.length === 0) return;
      const db = await getJnPlayDb(dbName);
      const tx = db.transaction(['teams', 'users', 'memberships'], 'readwrite');
      for (const item of items) {
        await tx.objectStore('teams').put(stripNullish(item.team));
        await tx.objectStore('users').put(stripNullish(item.appUser));
        await tx.objectStore('memberships').put(stripNullish(item.membership));
      }
      await tx.done;
    },

    async cacheGovernanceSnapshot(snapshot: {
      users: User[];
      memberships: Membership[];
      perfiles: PerfilMusical[];
      invitations: Invitation[];
      joinRequests: JoinRequest[];
    }): Promise<void> {
      const db = await getJnPlayDb(dbName);
      const tx = db.transaction(
        ['users', 'memberships', 'perfiles_musicales', 'invitations', 'join_requests'],
        'readwrite',
      );
      for (const u of snapshot.users) {
        await tx.objectStore('users').put(stripNullish(u));
      }
      for (const m of snapshot.memberships) {
        await tx.objectStore('memberships').put(stripNullish(m));
      }
      for (const p of snapshot.perfiles) {
        await tx.objectStore('perfiles_musicales').put(stripNullish(p));
      }
      for (const inv of snapshot.invitations) {
        await tx.objectStore('invitations').put(stripNullish(inv));
      }
      for (const req of snapshot.joinRequests) {
        await tx.objectStore('join_requests').put(stripNullish(req));
      }
      await tx.done;
    },
  };
}
