import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { contextOf, runRender, runTemplate, SANDBOX } from '../test.js';

async function folder(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'lm-template-'));
  for (const [p, text] of Object.entries(files)) {
    await mkdir(join(dir, p, '..'), { recursive: true });
    await writeFile(join(dir, p), text);
  }
  return dir;
}

const source = (kind: 'layout' | 'code') =>
  JSON.stringify({
    name: 'T', version: '1.0.0', kind, publisher: { code: 'lmp_abcdefghij' }, dist: 'dist', entry: kind === 'code' ? 'render.js' : 'card.json',
    config: { type: 'object', properties: { field: { 'x-lm-field': { types: ['int'] } }, label: { type: 'string', default: 'Errors' } } },
    queries: { day: { fields: [{ $: 'config.field' }], agg: 'max', interval: '1h', range: '24h' } },
  });

const ctx = contextOf({ config: {} });

describe('runRender', () => {
  it('stops long renders and keeps nothing between calls', async () => {
    await runRender('export default () => ({ body: [] })', ctx, { ...SANDBOX, ms: 10_000 });
    await expect(runRender('export default () => { for (;;) {} }', ctx)).rejects.toThrow('longer than 50 ms');
    await expect(runRender('import x from "y"; export default x', ctx)).rejects.toThrow(/import/);
    const src = 'globalThis.n = (globalThis.n ?? 0) + 1; export default () => ({ body: [], n: globalThis.n })';
    expect(((await runRender(src, ctx)).card as unknown as { n: number }).n).toBe(1);
    expect(((await runRender(src, ctx)).card as unknown as { n: number }).n).toBe(1);
  });
});

describe('runTemplate', () => {
  it('draws a layout template from its fixture', async () => {
    const dir = await folder({
      'template.json': source('layout'),
      'dist/card.json': JSON.stringify({ body: [{ type: 'stat', label: { $: 'config.label' }, value: { $: 'day[config.field].max' } }] }),
    });
    const drawn = await runTemplate(dir, { config: { field: 'errors' }, data: { day: { errors: [1, 9, 4] } } });
    expect(drawn.resolved.body[0]).toMatchObject({ type: 'stat', props: { label: 'Errors', value: 9 } });
  });

  it('draws a code template from its fixture', async () => {
    const dir = await folder({
      'template.json': source('code'),
      'dist/render.js': `export default function render(config, data) {
        const s = data.day[config.field].series;
        return { body: [{ type: 'stat', label: config.label, value: s.reduce((a, b) => a + (b ?? 0), 0) }] };
      }`,
    });
    const drawn = await runTemplate(dir, { config: { field: 'errors' }, data: { day: { errors: [1, null, 4] } } });
    expect(drawn.resolved.body[0]).toMatchObject({ type: 'stat', props: { label: 'Errors', value: 5 } });
    expect(drawn.ms).toBeLessThan(50);
  });

  it('refuses a code template whose card the app cannot show', async () => {
    const dir = await folder({ 'template.json': source('code'), 'dist/render.js': 'export default () => ({ body: [{ type: "video" }] })' });
    await expect(runTemplate(dir, { config: { field: 'errors' } })).rejects.toThrow(/cannot show/);
  });
});
