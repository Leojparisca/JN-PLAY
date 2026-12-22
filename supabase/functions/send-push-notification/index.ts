import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const secret = Deno.env.get('PUSH_WEBHOOK_SECRET');
const publicKey = Deno.env.get('VAPID_PUBLIC_KEY');
const privateKey = Deno.env.get('VAPID_PRIVATE_KEY');
const subject = Deno.env.get('VAPID_SUBJECT');
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

// A scheduled invocation creates inbox entries. The INSERT webhook delivers their pushes.
async function createPracticeReminders() {
  const now = Date.now();
  const until = now + 48 * 3600000;
  const { data: services, error } = await db.from('services').select('id,team_id,fecha,hora_inicio,setlist_version_id')
    .gte('fecha', new Date(now).toISOString().slice(0, 10)).lte('fecha', new Date(until).toISOString().slice(0, 10))
    .neq('estado', 'cancelado').not('setlist_version_id', 'is', null);
  if (error) throw error;
  let created = 0;
  for (const service of services ?? []) {
    const starts = Date.parse(`${service.fecha}T${service.hora_inicio}Z`);
    if (!Number.isFinite(starts) || starts < now || starts > until) continue;
    const [assignments, songs, checks] = await Promise.all([
      db.from('assignments').select('membership_id').eq('team_id', service.team_id).eq('service_id', service.id)
        .not('estado', 'in', '(rechazada,cancelada_admin)'),
      db.from('setlist_version_items').select('song_id').eq('team_id', service.team_id).eq('setlist_version_id', service.setlist_version_id),
      db.from('song_practice_checks').select('membership_id,song_id').eq('team_id', service.team_id).eq('service_id', service.id).eq('practicada', true),
    ]);
    if (assignments.error || songs.error || checks.error) throw assignments.error ?? songs.error ?? checks.error;
    if (!songs.data?.length) continue;
    const ids = [...new Set((assignments.data ?? []).map(a => a.membership_id))];
    if (!ids.length) continue;
    const { data: members, error: memberError } = await db.from('memberships').select('id').eq('team_id', service.team_id)
      .eq('estado', 'activa').in('id', ids);
    if (memberError) throw memberError;
    for (const member of members ?? []) {
      if (songs.data.every(s => checks.data?.some(c => c.membership_id === member.id && c.song_id === s.song_id))) continue;
      const { error: insertError } = await db.from('notifications').insert({
        id: crypto.randomUUID(), team_id: service.team_id, membership_id: member.id, alcance: 'membresia', tipo: 'servicio',
        titulo: 'Preparación del repertorio', mensaje: 'Tu próximo servicio tiene canciones por practicar.',
        referencia_tipo: 'service', referencia_id: service.id,
        clave_idempotencia: `insight:${service.team_id}:${member.id}:practice:${service.id}`,
      });
      if (insertError && insertError.code !== '23505') throw insertError;
      if (!insertError) created++;
    }
  }
  return created;
}

Deno.serve(async req => {
  if (req.method !== 'POST' || !secret || req.headers.get('x-webhook-secret') !== secret)
    return new Response('Unauthorized', { status: 401 });
  if (!publicKey || !privateKey || !subject) return new Response('Push not configured', { status: 503 });
  let body: { record?: { id?: string }; notification_id?: string; mode?: string };
  try { body = await req.json(); } catch { return new Response('Invalid JSON', { status: 400 }); }
  if (body.mode === 'scheduled') {
    try { return Response.json({ created: await createPracticeReminders() }); }
    catch { return new Response('Scheduled reminders failed', { status: 500 }); }
  }
  const id = body.record?.id ?? body.notification_id;
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return new Response('Invalid id', { status: 400 });
  const { data: notification, error } = await db.from('notifications').select('*').eq('id', id).single();
  if (error || !notification) return new Response('Not found', { status: 404 });
  let query = db.from('push_subscriptions').select('*').eq('team_id', notification.team_id).eq('activo', true);
  if (notification.membership_id) query = query.eq('membership_id', notification.membership_id);
  else if (notification.alcance !== 'equipo_local') return new Response('Invalid audience', { status: 400 });
  const { data: subscriptions, error: subError } = await query;
  if (subError) return new Response('Query failed', { status: 500 });
  if (!subscriptions?.length) return Response.json({ failed: 0 });
  const { data: members, error: memberError } = await db.from('memberships').select('id')
    .eq('team_id', notification.team_id).eq('estado', 'activa')
    .in('id', [...new Set(subscriptions.map(s => s.membership_id))]);
  if (memberError) return new Response('Membership query failed', { status: 500 });
  const activeIds = new Set((members ?? []).map(m => m.id));
  const eligible = subscriptions.filter(s => activeIds.has(s.membership_id));
  if (!eligible.length) return Response.json({ failed: 0 });
  const { data: slots, error: limitError } = await db.rpc('rpc_reserve_push_slots', {
    p_team_id: notification.team_id, p_requested: eligible.length,
  });
  if (limitError) return new Response('Push rate limit unavailable', { status: 503 });
  if (!slots) return Response.json({ skipped: 'rate_limited' });
  webpush.setVapidDetails(subject, publicKey, privateKey);
  let failed = 0;
  for (const sub of eligible.slice(0, slots as number)) {
    // Restrict destinations to browser push providers to prevent server-side requests to arbitrary hosts.
    let host = '';
    try { const url = new URL(sub.endpoint); if (url.protocol === 'https:') host = url.hostname; } catch { /* invalid */ }
    if (!['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'].includes(host) &&
      !host.endsWith('.notify.windows.com')) continue;
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify({ title: notification.titulo, body: notification.mensaje,
          url: './#notificaciones', tag: notification.clave_idempotencia ?? notification.id }));
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await db.from('push_subscriptions').update({ activo: false }).eq('id', sub.id);
      else failed++;
    }
  }
  return Response.json({ failed }, { status: failed ? 503 : 200 });
});
