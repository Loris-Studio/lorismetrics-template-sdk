import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { build, checkDist, fixtures, init, preview, test, validate } from '../commands.js';

const quiet = () => {};

describe.each(['layout', 'code'] as const)('a new %s template', (kind) => {
  it('builds, validates, tests and previews', async () => {
    const dir = join(await mkdtemp(join(tmpdir(), 'lm-cli-')), 'my-card');
    await init(dir, { kind, publisher: 'lmp_abcdefghij' }, quiet);
    await build(dir);
    const s = await validate(dir, quiet);
    expect(s.kind).toBe(kind);
    expect(s.samples).toEqual(['fixtures/sample.json']);
    await checkDist(dir);
    expect(await test(dir, quiet)).toBe(1);
    const lines: string[] = [];
    await preview(dir, undefined, (l) => lines.push(l));
    expect(lines.join('\n')).toContain('stat');
    expect(lines.join('\n')).toContain('value=42');
    if (kind === 'code') {
      const code = await readFile(join(dir, 'dist/render.js'), 'utf8');
      expect(code).not.toMatch(/^import /m);
      expect(code).toMatch(/export \{|export default/);
      // Markers name the package and the template's own files, never a path on this machine.
      expect(code).toContain('// @lorismetrics/template-sdk/dist/builders.js');
      expect(code).toContain('// src/render.ts');
      expect(code).not.toMatch(/^\/\/ .*(\.\.\/|node_modules|packages\/)/m);
    }
  }, 30_000);
});

describe('checkDist', () => {
  it('fails when dist/ is stale', async () => {
    const dir = join(await mkdtemp(join(tmpdir(), 'lm-cli-')), 'stale');
    await init(dir, { kind: 'layout', publisher: 'lmp_abcdefghij' }, quiet);
    await build(dir);
    await writeFile(join(dir, 'dist/card.json'), '{"body":[{"type":"divider"}]}');
    await expect(checkDist(dir)).rejects.toThrow(/not a fresh build/);
  });
});

describe('samples', () => {
  const setup = async () => {
    const dir = join(await mkdtemp(join(tmpdir(), 'lm-cli-')), 'samples');
    await init(dir, { kind: 'layout', publisher: 'lmp_abcdefghij' }, quiet);
    await build(dir);
    return dir;
  };
  const edit = async (dir: string, samples: string[]) => {
    const tj = JSON.parse(await readFile(join(dir, 'template.json'), 'utf8'));
    await writeFile(join(dir, 'template.json'), JSON.stringify({ ...tj, samples }));
  };

  it('validates each named sample, and tests one kept outside fixtures/', async () => {
    const dir = await setup();
    await mkdir(join(dir, 'examples'));
    await writeFile(join(dir, 'examples/busy.json'), JSON.stringify({ title: 'Busy', config: { field: 'value' }, data: { now: { value: [99] } } }));
    await edit(dir, ['fixtures/sample.json', 'examples/busy.json']);
    const lines: string[] = [];
    await validate(dir, (l) => lines.push(l));
    expect(lines.join('\n')).toContain('samples: fixtures/sample.json, examples/busy.json');
    expect((await fixtures(dir)).map((f) => f.name)).toEqual(['sample.json', 'examples/busy.json']);
    expect(await test(dir, quiet)).toBe(2);
  }, 30_000);

  it('refuses a missing or broken sample', async () => {
    const dir = await setup();
    await edit(dir, ['fixtures/none.json']);
    await expect(validate(dir, quiet)).rejects.toThrow('/samples/0: fixtures/none.json is missing');
    await writeFile(join(dir, 'fixtures/bad.json'), JSON.stringify({ config: { field: 'value' }, data: { week: {} } }));
    await edit(dir, ['fixtures/bad.json']);
    await expect(validate(dir, quiet)).rejects.toThrow('/samples/0: fixtures/bad.json: /data/week: no query "week"');
  }, 30_000);
});
