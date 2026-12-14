import { describe, it, expect } from 'vitest';
import { withDefaults } from '../defaults.js';
import { expandCard, seriesSource } from '../expand.js';
import type { JsonObject } from '../types.js';
import { validateCard } from '../validate.js';
import { ctx, fd, SLUGS, template } from './fixtures.js';

describe('first-party cards', () => {
  it.each(SLUGS)('%s validates', (slug) => {
    expect(validateCard(template(slug).card)).toBeNull();
  });

  it('stat-columns repeats a column per item', () => {
    const doc = template('stat-columns');
    const config = withDefaults(doc.config, { items: [{ field: 'a', label: 'A', warn: 5 }, { field: 'b' }] }) as JsonObject;
    const card = expandCard(doc.card, ctx(config, { now: { a: fd([1, 7]), b: fd([null]) } }));
    const cols = card.body[0].columns!;
    expect(cols).toHaveLength(2);
    expect(cols[0].body[0].props).toMatchObject({ label: 'A', value: '7.0', color: 'warning' });
    expect(cols[1].body[0].props).toMatchObject({ value: null, color: undefined });
  });

  it('status repeats the stack body per item', () => {
    const doc = template('status');
    const card = expandCard(doc.card, ctx({ items: [{ field: 'state', label: 'State' }, { field: 'n', label: 'N' }] }, { now: { state: fd(['up', 'down']), n: fd([3]) } }));
    const rows = card.body[0].children!;
    expect(rows).toHaveLength(2);
    expect(rows[0].columns![0].body[0].props.text).toBe('State');
    expect(rows[0].columns![1].body[0].props.text).toBe('down');
  });

  it('line has a header from config and series data', () => {
    const doc = template('line');
    const card = expandCard(doc.card, ctx(withDefaults(doc.config, { field: 'cpu', title: 'CPU' }) as JsonObject, { data: { cpu: fd([1, 2]) } }));
    expect(card.title).toBe('CPU');
    const chart = card.body[0];
    expect(chart.props.kind).toBe('line');
    expect((chart.props.series as { data: unknown }[])[0].data).toEqual([1, 2]);
    expect((chart.props.series as { data: unknown }[])[1].data).toBeUndefined();
  });

  it('applies schema defaults (big-number decimals 1)', () => {
    const doc = template('big-number');
    const card = expandCard(doc.card, ctx(withDefaults(doc.config, { field: 'cpu' }) as JsonObject, { now: { cpu: fd([3.14159]) }, trend: { cpu: fd([1]) } }));
    expect(card.body[0].children![0].props.value).toBe('3.1');
  });
});

describe('limits', () => {
  it('refuses unknown elements, depth and count', () => {
    expect(validateCard({ body: [{ type: 'video' }] })).toMatch(/cannot show/);
    let deep: JsonObject = { type: 'text' };
    for (let i = 0; i < 8; i++) deep = { type: 'stack', body: [deep] };
    expect(validateCard({ body: [deep as never] })).toMatch(/deeper/);
    expect(validateCard({ body: Array.from({ length: 201 }, () => ({ type: 'divider' })) })).toMatch(/at most 200/);
    expect(validateCard({ body: [] })).toMatch(/no body/);
  });
});

describe('seriesSource', () => {
  const c = ctx({ field: 'f' }, { now: { f: fd([1, 2]) } });

  it('names the field and time axis of a series binding', () => {
    expect(seriesSource({ $: 'now[config.field].series' }, c)).toEqual({ field: 'f', start: '2026-12-05T10:00:00Z', step: 900 });
    expect(seriesSource({ $: 'now.f.series' }, c)).toEqual({ field: 'f', start: '2026-12-05T10:00:00Z', step: 900 });
  });

  it('is null for anything else', () => {
    expect(seriesSource({ $: 'now.f.last' }, c)).toBeNull();
    expect(seriesSource([1, 2], c)).toBeNull();
    expect(seriesSource({ $: 'now.missing.series' }, c)).toBeNull();
  });
});
