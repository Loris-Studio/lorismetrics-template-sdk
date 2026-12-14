import { validateCard } from '@lorismetrics/card';
import { describe, expect, it } from 'vitest';

import { badge, bind, card, chart, columns, gauge, progress, round, stack, stat, statusGrid, sum, table, text } from '../index.js';

describe('builders', () => {
  it('build cards the engine accepts, without undefined keys', () => {
    const c = card(
      [
        columns([[stat({ value: 42, label: 'Errors', color: 'critical' })], { body: [gauge({ value: 0.7, max: 1 })], align: 'end' }], { gap: 8 }),
        stack([text('Hello', { style: 'caption' }), badge('up', 'ok'), progress({ value: 3, max: 10 })]),
        chart({ kind: 'bar', series: [{ data: [1, 2, 3] }] }),
        statusGrid([{ label: 'a', color: 'ok' }]),
        table(['Name', 'Value'], [['a', 1]]),
      ],
      { title: 'Demo' },
    );
    expect(validateCard(c)).toBeNull();
    expect(JSON.stringify(c)).not.toContain('undefined');
    expect(c.body[0]).toEqual({ type: 'columns', gap: 8, columns: [{ body: [{ type: 'stat', value: 42, label: 'Errors', color: 'critical' }] }, { body: [{ type: 'gauge', value: 0.7, max: 1 }], align: 'end' }] });
  });

  it('makes bindings', () => {
    expect(bind('now[config.field].last', { format: { decimals: 1 } })).toEqual({ $: 'now[config.field].last', format: { decimals: 1 } });
  });

  it('has small helpers', () => {
    expect(sum([1, null, 2, 'x'])).toBe(3);
    expect(round(99.94321, 2)).toBe(99.94);
  });
});
