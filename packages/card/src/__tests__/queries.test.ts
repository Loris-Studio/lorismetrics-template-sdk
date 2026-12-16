import { describe, it, expect } from 'vitest';
import { planQueries, numericFields, resolveSettings } from '../queries.js';
import type { FieldType, View } from '../types.js';
import { fitInterval, intervalsFor, windowsFor } from '../view.js';
import { ctx, template } from './fixtures.js';

const view: View = { interval: '15m', func: 'mean', window: '24h' };
const types: Record<string, FieldType> = { cpu: 'double', mem: 'double', n: 'int', status: 'text' };

describe('settings', () => {
  it('follows, fixes and floors', () => {
    expect(resolveSettings({ fields: [] }, view)).toEqual({ agg: 'mean', interval: '15m', window: '24h' });
    expect(resolveSettings({ fields: [], agg: 'max', interval: '1h', range: '7d' }, view)).toEqual({ agg: 'max', interval: '1h', window: '7d' });
    expect(resolveSettings({ fields: [], interval: { view: true, min: '1h' } }, view).interval).toBe('1h');
    expect(resolveSettings({ fields: [], interval: { view: true, min: '1h' } }, { ...view, interval: '6h' }).interval).toBe('6h');
  });
  it('never uses 15s and stays under the bucket cap', () => {
    expect(resolveSettings({ fields: [] }, { ...view, interval: '15s', window: '1h' }).interval).toBe('1m');
    expect(resolveSettings({ fields: [], interval: '1m', range: '30d' }, view).interval).toBe('30m'); // 1440 buckets
  });
  it('keeps 15s and 30s for a Tier 3 webhook, on the 1h window', () => {
    expect(resolveSettings({ fields: [] }, { ...view, interval: '15s', window: '1h' }, true).interval).toBe('15s');
    expect(resolveSettings({ fields: [] }, { ...view, interval: '30s', window: '1h' }, true).interval).toBe('30s');
    expect(resolveSettings({ fields: [] }, { ...view, interval: '30s', window: '1h' }).interval).toBe('1m');
    expect(resolveSettings({ fields: [], range: '6h' }, { ...view, interval: '15s', window: '1h' }, true).interval).toBe('1m');
  });
});

describe('sub-minute intervals', () => {
  it('are offered only on Tier 3 and with the 1h window', () => {
    expect(intervalsFor('1h')).not.toContain('15s');
    expect(intervalsFor('1h', true).slice(0, 3)).toEqual(['15s', '30s', '1m']);
    expect(intervalsFor('1h')).not.toContain('30s');
    expect(intervalsFor('6h', true)).not.toContain('15s');
    expect(intervalsFor('6h', true)).not.toContain('30s');
    expect(windowsFor('15s')).toEqual(['1h']);
    expect(windowsFor('30s')).toEqual(['1h']);
    expect(fitInterval('24h', '15s')).toBe('1m');
    expect(fitInterval('1h', '15s')).toBe('15s');
  });
});

describe('plans for first-party templates', () => {
  it('line: drops unset fields and follows the board without a label', () => {
    const plan = planQueries(template('line'), ctx({ field: 'cpu', field3: 'mem' }), view, types);
    expect(plan.requests).toEqual([{ fields: ['cpu', 'mem'], agg: 'mean', interval: '15m', window: '24h' }]);
    expect(plan.label).toBeUndefined();
  });

  it('total-trend: an interval floor labels the chart', () => {
    const plan = planQueries(template('total-trend'), ctx({ field: 'n' }), view, types);
    expect(plan.requests).toEqual([{ fields: ['n'], agg: 'max', interval: '1h', window: '24h' }]);
    expect(plan.label).toBe('max · 1h');
    expect(planQueries(template('total-trend'), ctx({ field: 'n' }), { ...view, interval: '1h', func: 'max' }, types).label).toBeUndefined();
  });

  it('big-number: the current-value query does not label the chart', () => {
    const plan = planQueries(template('big-number'), ctx({ field: 'cpu' }), view, types);
    expect(plan.requests).toHaveLength(2);
    expect(plan.queries.now[0].agg).toBe('last');
    expect(plan.label).toBeUndefined();
    // Its last value comes from the webhook's latest values, not from the buckets.
    expect(plan.currentValues).toEqual(['now']);
    expect(planQueries(template('line'), ctx({ field: 'cpu' }), view, types).currentValues).toEqual([]);
  });

  it('status: text fields get a request of their own with last', () => {
    const plan = planQueries(template('status'), ctx({ items: [{ field: 'status' }, { field: 'cpu' }, { field: 'gone' }] }), { ...view, func: 'p95' }, types);
    expect(plan.queries.now).toEqual([
      { fields: ['cpu'], agg: 'last', interval: '15m', window: '24h' },
      { fields: ['status'], agg: 'last', interval: '15m', window: '24h' },
    ]);
  });

  it('shares identical requests between queries', () => {
    const doc = template('big-number');
    doc.queries.again = { ...doc.queries.trend };
    const plan = planQueries(doc, ctx({ field: 'cpu' }), view, types);
    expect(plan.requests).toHaveLength(2);
    expect(plan.queries.again[0]).toBe(plan.queries.trend[0]);
  });
});

describe('numericFields', () => {
  it('lists each numeric field once, in request order, skipping text and bool', () => {
    const plan = {
      queries: {},
      currentValues: [],
      requests: [
        { fields: ['b', 'a'], agg: 'last', interval: '1h', window: '7d' },
        { fields: ['a', 'c', 'note', 'ok'], agg: 'mean', interval: '1h', window: '7d' },
      ],
    } as never;
    expect(numericFields(plan, { a: 'double', b: 'int', c: 'double', note: 'text', ok: 'bool' })).toEqual(['b', 'a', 'c']);
  });
});
