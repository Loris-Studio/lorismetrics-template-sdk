import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { build, checkDist, init, preview, test, validate } from '../commands.js';

const quiet = () => {};

describe.each(['layout', 'code'] as const)('a new %s template', (kind) => {
  it('builds, validates, tests and previews', async () => {
    const dir = join(await mkdtemp(join(tmpdir(), 'lm-cli-')), 'my-card');
    await init(dir, { kind, publisher: 'lmp_abcdefghij' }, quiet);
    await build(dir);
    const s = await validate(dir, quiet);
    expect(s.kind).toBe(kind);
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
