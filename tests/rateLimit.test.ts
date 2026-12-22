import { describe, expect, it } from 'vitest';
import { acquireRateLimit, friendlyRateLimitError } from '../src/domain/rateLimit';

describe('Límites de acciones', () => {
  it('libera el cooldown al vencer y separa ámbitos', () => {
    const scope = crypto.randomUUID();
    expect(acquireRateLimit('participation', scope, 5000, 1, 1000)).toBe(true);
    expect(acquireRateLimit('participation', scope, 5000, 1, 5999)).toBe(false);
    expect(acquireRateLimit('participation', scope, 5000, 1, 6000)).toBe(true);
    expect(acquireRateLimit('other', scope, 5000, 1, 6000)).toBe(true);
  });
  it('respeta una ventana deslizante y traduce el error del servidor', () => {
    const scope = crypto.randomUUID();
    expect(acquireRateLimit('test', scope, 1000, 2, 10)).toBe(true);
    expect(acquireRateLimit('test', scope, 1000, 2, 20)).toBe(true);
    expect(acquireRateLimit('test', scope, 1000, 2, 30)).toBe(false);
    expect(acquireRateLimit('test', scope, 1000, 2, 1010)).toBe(true);
    expect(friendlyRateLimitError('RATE_LIMIT_EXCEEDED: error')).toContain('Espera');
    expect(friendlyRateLimitError('Otro error')).toBe('Otro error');
  });
});
