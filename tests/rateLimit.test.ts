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

  it('consolida bajo jn-play:rate y poda entradas expiradas de localStorage', () => {
    localStorage.clear();
    expect(acquireRateLimit('participation', 'm1:asg-old', 5000, 1, 1000)).toBe(true);
    expect(localStorage.getItem('jn-play:rate:participation:m1:asg-old')).toBeNull();
    expect(localStorage.getItem('jn-play:rate')).not.toBeNull();

    expect(acquireRateLimit('participation', 'm1:asg-new', 5000, 1, 7000)).toBe(true);
    const stored = JSON.parse(localStorage.getItem('jn-play:rate') ?? '{}') as Record<string, unknown>;
    expect(stored['participation:m1:asg-old']).toBeUndefined();
    expect(stored['participation:m1:asg-new']).toBeDefined();
  });
});
