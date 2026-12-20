import { describe, expect, it } from 'vitest';

import { checkLayoutCard, checkRenderModule, checkSample, checkSource, type TemplateSource } from '../source.js';

const base = {
  name: 'Uptime strip', version: '1.0.0', kind: 'layout', publisher: { code: 'lmp_abcdefghij' }, dist: 'dist', entry: 'card.json',
  config: { type: 'object', properties: { field: { 'x-lm-field': { types: ['bool'] } } } },
  queries: { day: { fields: [{ $: 'config.field' }], agg: 'last', interval: '1h', range: '24h' } },
};
const src = (over: Record<string, unknown>) => JSON.stringify({ ...base, ...over });

describe('checkSource', () => {
  it('accepts a valid template.json and cleans its paths', () => {
    const s = checkSource(src({ dist: '/dist/', icon: 'icon.svg', readme: 'README.md', tags: ['uptime'] }));
    expect(s.dist).toBe('dist');
  });

  it.each([
    [{ publisher: { code: 'lmp_short' } }, '/publisher/code'],
    [{ entry: 'render.js' }, '/entry'],
    [{ kind: 'code' }, '/entry'],
    [{ version: '1.0' }, '/version'],
    [{ tags: ['Has Space'] }, '/tags/0'],
    [{ tags: ['a', 'b', 'c', 'd', 'e', 'f'] }, '/tags'],
    [{ dist: '../out' }, '/dist'],
    [{ dist: '' }, '/dist'],
    [{ icon: 'dist/icon.svg' }, '/icon'],
    [{ icon: 'icon.gif' }, '/icon'],
    [{ unknown: 1 }, '/unknown'],
    [{ queries: {} }, '/queries'],
    [{ queries: { config: { fields: [] } } }, '/queries/config'],
    [{ queries: { day: { fields: [], agg: 'sum' } } }, '/queries/day/agg'],
    [{ queries: { day: { fields: [], interval: { view: true, min: '2h' } } } }, '/queries/day/interval'],
    [{ samples: 'fixtures/a.json' }, '/samples'],
    [{ samples: ['a', 'b', 'c', 'd', 'e', 'f'].map((n) => `fixtures/${n}.json`) }, '/samples'],
    [{ samples: ['fixtures/a.yaml'] }, '/samples/0'],
    [{ samples: ['../a.json'] }, '/samples/0'],
    [{ samples: ['dist/a.json'] }, '/samples/0'],
    [{ samples: ['fixtures/a.json', '/fixtures/a.json'] }, '/samples'],
  ])('refuses %j at %s', (over, pointer) => {
    expect(() => checkSource(src(over))).toThrow(pointer + ':');
  });
});

describe('samples', () => {
  const s = checkSource(src({ samples: ['/fixtures/up.json'] }));
  const sample = (v: unknown) => JSON.stringify(v);

  it('cleans the paths', () => {
    expect(s.samples).toEqual(['fixtures/up.json']);
  });

  it('accepts a sample with settings and data for the queries', () => {
    expect(() => checkSample(sample({ title: 'Flaky', config: { field: 'up' }, data: { day: { up: [true, false, null] } }, step: 3600 }), s)).not.toThrow();
    expect(() => checkSample(sample({ config: {} }), s)).not.toThrow();
  });

  it.each([
    ['[]', '/'],
    ['{', '/'],
    [sample({ data: {} }), '/config'],
    [sample({ config: { other: 'x' } }), '/config/other'],
    [sample({ config: {}, extra: 1 }), '/extra'],
    [sample({ config: {}, title: '' }), '/title'],
    [sample({ config: {}, title: 'x'.repeat(41) }), '/title'],
    [sample({ config: {}, step: 0 }), '/step'],
    [sample({ config: {}, asOf: 'yesterday' }), '/asOf'],
    [sample({ config: {}, data: { week: {} } }), '/data/week'],
    [sample({ config: {}, data: { day: { up: 1 } } }), '/data/day/up'],
    [sample({ config: {}, data: { day: { up: [1, { x: 1 }] } } }), '/data/day/up/1'],
    [sample({ config: {}, data: { day: { up: Array(5001).fill(1) } } }), '/data/day/up'],
  ])('refuses %s at %s', (text, pointer) => {
    expect(() => checkSample(text, s)).toThrow(pointer + ':');
  });
});

describe('checkLayoutCard', () => {
  const s = checkSource(src({})) as TemplateSource;
  it('accepts known elements and binding roots', () => {
    expect(() => checkLayoutCard({ body: [{ type: 'text', text: { $: 'day[config.field].last' } }] }, s)).not.toThrow();
  });
  it('refuses unknown elements and roots', () => {
    expect(() => checkLayoutCard({ body: [{ type: 'video' }] }, s)).toThrow(/video/);
    expect(() => checkLayoutCard({ body: [{ type: 'text', text: { $: 'week.x' } }] }, s)).toThrow(/unknown binding root "week"/);
  });
});

describe('checkRenderModule', () => {
  it('wants one bundled module with a default export', () => {
    expect(() => checkRenderModule('export default function render() {}')).not.toThrow();
    expect(() => checkRenderModule('function r() {}\nexport { r as default };')).not.toThrow();
    expect(() => checkRenderModule('import x from "y";\nexport default x')).toThrow(/imports/);
    expect(() => checkRenderModule('const m = await import("y"); export default m')).toThrow(/imports/);
    expect(() => checkRenderModule('const m = require("y"); export default m')).toThrow(/imports/);
    expect(() => checkRenderModule('const x = 1')).toThrow(/default export/);
  });
});
