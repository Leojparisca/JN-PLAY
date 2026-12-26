const RATE_STORAGE_KEY = 'jn-play:rate';
interface RateBucket { w: number; ts: number[] }
const memory = new Map<string, RateBucket>();
export const RATE_LIMIT_MESSAGE = 'Espera unos segundos antes de volver a intentarlo.';

export function friendlyRateLimitError(message: string): string {
  return message.includes('RATE_LIMIT_EXCEEDED') ? 'Demasiadas solicitudes. Espera unos minutos antes de volver a intentarlo.' : message;
}

function readPrunedStore(now: number): Record<string, RateBucket> {
  const merged: Record<string, RateBucket> = {};
  for (const [k, v] of memory.entries()) {
    merged[k] = { w: v.w, ts: [...v.ts] };
  }
  try {
    const raw = globalThis.localStorage?.getItem(RATE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, RateBucket>;
      if (parsed && typeof parsed === 'object') {
        for (const [k, entry] of Object.entries(parsed)) {
          if (!entry || !Array.isArray(entry.ts) || !Number.isFinite(entry.w)) continue;
          const prev = merged[k]?.ts ?? [];
          merged[k] = { w: Math.max(entry.w, merged[k]?.w ?? 0), ts: [...new Set([...prev, ...entry.ts])] };
        }
      }
    }
  } catch { /* Memory remains available when storage is blocked. */ }

  const active: Record<string, RateBucket> = {};
  memory.clear();
  for (const [k, entry] of Object.entries(merged)) {
    const win = Math.max(entry.w, 1);
    const valid = entry.ts.filter(t => Number.isFinite(t) && (t > now || now - t < win));
    if (valid.length > 0) {
      active[k] = { w: win, ts: valid };
      memory.set(k, { w: win, ts: valid });
    }
  }
  return active;
}

function persistStore(store: Record<string, RateBucket>): void {
  try {
    globalThis.localStorage?.setItem(RATE_STORAGE_KEY, JSON.stringify(store));
  } catch { /* Memory fallback. */ }
}

export function acquireRateLimit(action: string, scope: string, windowMs: number, max = 1, now = Date.now()): boolean {
  const bucketKey = action + ':' + scope;
  const store = readPrunedStore(now);
  const existing = store[bucketKey]?.ts ?? [];
  const recent = existing.filter(t => Number.isFinite(t) && t <= now && now - t < windowMs);
  if (recent.length >= max) {
    if (recent.length > 0) {
      store[bucketKey] = { w: windowMs, ts: recent };
      memory.set(bucketKey, { w: windowMs, ts: recent });
    } else {
      delete store[bucketKey];
      memory.delete(bucketKey);
    }
    persistStore(store);
    return false;
  }
  recent.push(now);
  store[bucketKey] = { w: windowMs, ts: recent };
  memory.set(bucketKey, { w: windowMs, ts: recent });
  persistStore(store);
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
