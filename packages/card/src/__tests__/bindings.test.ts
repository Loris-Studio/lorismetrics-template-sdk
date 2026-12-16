import { describe, it, expect } from 'vitest';
import { fieldData, formatValue, parsePath, resolveDeep, resolvePath, thresholdColor } from '../bindings.js';
import { ctx, fd } from './fixtures.js';

describe('paths', () => {
  it('parses names, lookups, literals and [*]', () => {
    expect(parsePath('now[item.field].last')).toEqual({
      root: 'now',
      segs: [{ kind: 'lookup', path: 'item.field' }, { kind: 'name', name: 'last' }],
    });
    expect(parsePath('config.items[*].field').segs).toEqual([{ kind: 'name', name: 'items' }, { kind: 'all' }, { kind: 'name', name: 'field' }]);
    expect(parsePath('now["cpu"].series').segs[0]).toEqual({ kind: 'name', name: 'cpu' });
    expect(() => parsePath('now[item.field')).toThrow();
  });

  it('resolves lookups, maps and missing values', () => {
    const c = { ...ctx({ field: 'cpu', items: [{ field: 'a' }, { field: 'b' }, {}] }, { now: { cpu: fd([1, null, 3]) } }), item: { field: 'cpu' } };
    expect(resolvePath('now[config.field].last', c)).toBe(3);
    expect(resolvePath('now[item.field].first', c)).toBe(1);
    expect(resolvePath('now.cpu.max', c)).toBe(3);
    expect(resolvePath('config.items[*].field', c)).toEqual(['a', 'b', undefined]);
    expect(resolvePath('now[config.missing].last', c)).toBeUndefined();
    expect(resolvePath('nope.x', c)).toBeUndefined();
  });
});

describe('field data', () => {
  it('computes single numbers over non-null buckets', () => {
    const d = fieldData([null, 2, null, 4, 6, null], 's', 60);
    expect(d).toMatchObject({ first: 2, last: 6, min: 2, max: 6, mean: 4 });
    expect(fieldData([], 's', 60)).toMatchObject({ first: null, last: null, min: null, mean: null });
    expect(fieldData(['ok', null, 'down'], 's', 60)).toMatchObject({ first: 'ok', last: 'down', min: null });
  });
});

describe('thresholds and format', () => {
  const th = [[null, 'ok'], [80, 'warning'], [95, 'critical']];
  it('maps numbers to the last threshold at or below them', () => {
    expect(thresholdColor(10, th)).toBe('ok');
    expect(thresholdColor(80, th)).toBe('warning');
    expect(thresholdColor(99, th)).toBe('critical');
    expect(thresholdColor(null, th)).toBeUndefined();
    expect(thresholdColor(99, [[null, 'ok'], [undefined, 'warning']])).toBe('ok'); // an unset threshold is skipped
  });
  it('formats', () => {
    expect(formatValue(41.456, { decimals: 1 })).toBe('41.5');
    expect(formatValue(1534000, { compact: true })).toBe('1.5M');
    expect(formatValue(1000, { compact: true })).toBe('1k');
    expect(formatValue(0.123, { percent: true, decimals: 1 })).toBe('12.3%');
    expect(formatValue(12, { unit: 'ms' })).toBe('12 ms');
    expect(formatValue(null)).toBeNull();
    expect(formatValue('ok')).toBe('ok');
  });
  it('resolves bindings deeply, with bound format and thresholds', () => {
    const c = ctx({ field: 'cpu', decimals: 2, warn: 50 }, { now: { cpu: fd([12.3456, 60]) } });
    expect(
      resolveDeep(
        {
          value: { $: 'now[config.field].last', format: { decimals: { $: 'config.decimals' } } },
          color: { $: 'now[config.field].last', thresholds: [[null, 'ok'], [{ $: 'config.warn' }, 'warning'], [{ $: 'config.crit' }, 'critical']] },
          series: [{ data: { $: 'now[config.field].series' } }],
        },
        c,
      ),
    ).toEqual({ value: '60.00', color: 'warning', series: [{ data: [12.3456, 60] }] });
  });
});

describe('fieldData detailFrom', () => {
  it('carries the start of full detail only when given', () => {
    expect(fieldData([1, 2], '2026-12-05T10:00:00Z', 15)).not.toHaveProperty('detailFrom');
    expect(fieldData([1, 2], '2026-12-05T10:00:00Z', 15, '2026-12-05T10:00:15Z').detailFrom).toBe('2026-12-05T10:00:15Z');
  });
});
