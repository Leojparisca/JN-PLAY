const memory = new Map<string, number[]>();
export const RATE_LIMIT_MESSAGE = 'Espera unos segundos antes de volver a intentarlo.';

export function friendlyRateLimitError(message: string): string {
  return message.includes('RATE_LIMIT_EXCEEDED') ? 'Demasiadas solicitudes. Espera unos minutos antes de volver a intentarlo.' : message;
}

export function acquireRateLimit(action: string, scope: string, windowMs: number, max = 1, now = Date.now()): boolean {
  const key = 'jn-play:rate:' + action + ':' + scope;
  let saved = memory.get(key) ?? [];
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (raw) saved = [...new Set([...saved, ...(JSON.parse(raw) as number[])])];
  } catch { /* Memory remains available when storage is blocked. */ }
  const recent = saved.filter(t => Number.isFinite(t) && t <= now && now - t < windowMs);
  if (recent.length >= max) { memory.set(key, recent); return false; }
  recent.push(now);
  memory.set(key, recent);
  try { globalThis.localStorage?.setItem(key, JSON.stringify(recent)); } catch { /* Memory fallback. */ }
  return true;
}

export function requireRateLimit(action: string, scope: string, windowMs: number) {
  if (!acquireRateLimit(action, scope, windowMs)) throw new Error(RATE_LIMIT_MESSAGE);
}

export function guardParticipation<T>(input: { membershipId: string; assignmentId: string; respuesta: string }, submit: () => Promise<T>): Promise<T> {
  if (input.respuesta === 'aceptado' || input.respuesta === 'rechazado')
    requireRateLimit('participation', input.membershipId + ':' + input.assignmentId, 5000);
  return submit();
}
