import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const secret = Deno.env.get('PUSH_WEBHOOK_SECRET');
const publicKey = Deno.env.get('VAPID_PUBLIC_KEY');
const privateKey = Deno.env.get('VAPID_PRIVATE_KEY');
const subject = Deno.env.get('VAPID_SUBJECT');
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

function timingSafeEqualUtf8(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const bufA = enc.encode(a);
  const bufB = enc.encode(b);
  if (bufA.length !== bufB.length) return false;
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = Number(part.value);
  }
  const hour = (map.hour ?? 0) === 24 ? 0 : (map.hour ?? 0);
  const asUtc = Date.UTC(map.year, (map.month ?? 1) - 1, map.day ?? 1, hour, map.minute ?? 0, map.second ?? 0);
  return asUtc - date.getTime();
}

function zonedDateTimeToEpochMs(fecha: string, horaInicio: string, timeZone: string): number {
  const [y, m, d] = fecha.split('-').map(Number);
  const [hh = 0, mm = 0, ss = 0] = horaInicio.split(':').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d) || !Number.isFinite(hh) || !Number.isFinite(mm)) {
    return NaN;
  }
  const utcGuess = Date.UTC(y, m - 1, d, hh, mm, Number.isFinite(ss) ? ss : 0);
  const firstPass = utcGuess - getTimeZoneOffsetMs(new Date(utcGuess), timeZone);
  return utcGuess - getTimeZoneOffsetMs(new Date(firstPass), timeZone);
}

// A scheduled invocation creates inbox entries. The INSERT webhook delivers their pushes.
async function createPracticeReminders() {
  const now = Date.now();
  const until = now + 48 * 3600000;
  const timeZone = Deno.env.get('DEFAULT_TEAM_TIMEZONE') ?? 'America/Caracas';
  const minDate = new Date(now - 24 * 3600000).toISOString().slice(0, 10);
  const maxDate = new Date(until + 24 * 3600000).toISOString().slice(0, 10);
  const { data: services, error } = await db.from('services').select('id,team_id,fecha,hora_inicio,setlist_version_id')
    .gte('fecha', minDate).lte('fecha', maxDate)
    .neq('estado', 'cancelado').not('setlist_version_id', 'is', null);
  if (error) throw error;
  let created = 0;
  for (const service of services ?? []) {
    const starts = zonedDateTimeToEpochMs(service.fecha, service.hora_inicio, timeZone);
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
  const providedSecret = req.headers.get('x-webhook-secret') ?? '';
  if (req.method !== 'POST' || !secret || !timingSafeEqualUtf8(providedSecret, secret))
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
  if (!subscriptions?.length) return Response.json({ sent: 0, failed: 0 });
  const { data: members, error: memberError } = await db.from('memberships').select('id')
    .eq('team_id', notification.team_id).eq('estado', 'activa')
    .in('id', [...new Set(subscriptions.map(s => s.membership_id))]);
  if (memberError) return new Response('Membership query failed', { status: 500 });
  const activeIds = new Set((members ?? []).map(m => m.id));
  const eligible = subscriptions.filter(s => activeIds.has(s.membership_id));
  if (!eligible.length) return Response.json({ sent: 0, failed: 0 });
  const { data: slots, error: limitError } = await db.rpc('rpc_reserve_push_slots', {
    p_team_id: notification.team_id, p_requested: eligible.length,
  });
  if (limitError) return new Response('Push rate limit unavailable', { status: 503 });
  if (!slots) return Response.json({ skipped: 'rate_limited' });
  webpush.setVapidDetails(subject, publicKey, privateKey);

  // Restrict destinations to browser push providers to prevent server-side requests to arbitrary hosts.
  const targets = eligible.slice(0, slots as number).filter(sub => {
    try {
      const url = new URL(sub.endpoint);
      if (url.protocol !== 'https:') return false;
      return ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'].includes(url.hostname) ||
        url.hostname.endsWith('.notify.windows.com');
    } catch {
      return false;
    }
  });

  const payload = JSON.stringify({
    title: notification.titulo,
    body: notification.mensaje,
    url: './#notificaciones',
    tag: notification.clave_idempotencia ?? notification.id,
  });

  const outcomes = await Promise.allSettled(targets.map(async sub => {
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload);
      return 'sent' as const;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await db.from('push_subscriptions').update({ activo: false }).eq('id', sub.id);
        return 'expired' as const;
      }
      throw err;
    }
  }));

  let sent = 0;
  let failed = 0;
  for (const outcome of outcomes) {
    if (outcome.status === 'fulfilled') {
      if (outcome.value === 'sent') sent++;
    } else {
      failed++;
    }
  }
  return Response.json({ sent, failed }, { status: sent === 0 && failed > 0 ? 503 : 200 });
});
