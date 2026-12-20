// The lm-template commands, as functions (main.ts parses the command line). Each works on one template
// folder: the folder that holds template.json.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative } from 'node:path';

import type { ResolvedElement } from '@lorismetrics/card';
import { checkLayoutCard, checkRenderModule, checkSample, checkSource, LIMITS, SourceError, type TemplateSource } from '@lorismetrics/template-sdk';
import { runTemplate, type Fixture } from '@lorismetrics/template-sdk/test';
import { build as esbuild } from 'esbuild';
import { parse as parseYaml } from 'yaml';

export type Log = (line: string) => void;

// The SDK's ES module entry, found from this package (createRequire reads its package.json, which
// require.resolve cannot do for an import-only export).
const SDK_ENTRY = join(dirname(createRequire(import.meta.url).resolve('@lorismetrics/template-sdk/package.json')), 'dist/index.js');

export async function readSource(dir: string): Promise<TemplateSource> {
  const path = join(dir, 'template.json');
  if (!existsSync(path)) throw new SourceError('/', `no template.json in ${dir}`);
  return checkSource(await readFile(path, 'utf8'));
}

/** Builds dist/: card.yaml or card.json → dist/card.json; src/render.ts (or .js) → dist/render.js, one module. */
export async function build(dir: string, out?: string): Promise<string[]> {
  const s = await readSource(dir);
  const dist = out ?? join(dir, s.dist);
  await mkdir(dist, { recursive: true });
  if (s.kind === 'layout') {
    const yaml = join(dir, 'card.yaml');
    const json = join(dir, 'card.json');
    const from = existsSync(yaml) ? yaml : existsSync(json) ? json : null;
    if (!from) throw new SourceError('/entry', 'a layout template needs card.yaml or card.json next to template.json');
    const text = await readFile(from, 'utf8');
    const card = from.endsWith('.yaml') ? parseYaml(text) : JSON.parse(text);
    checkLayoutCard(card, s);
    await writeFile(join(dist, 'card.json'), JSON.stringify(card, null, 2) + '\n');
    return [join(dist, 'card.json')];
  }
  const entry = ['src/render.ts', 'src/render.js'].map((p) => join(dir, p)).find((p) => existsSync(p));
  if (!entry) throw new SourceError('/entry', 'a code template needs src/render.ts');
  await esbuild({
    entryPoints: [entry],
    outfile: join(dist, 'render.js'),
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2020',
    // Readable on purpose: reviewers and users read dist/render.js on the template's Files tab.
    minify: false,
    legalComments: 'none',
    charset: 'utf8',
    logLevel: 'silent',
    // The SDK this CLI ships with, so a template builds the same way wherever it lives, and the
    // builders match the checks above.
    alias: { '@lorismetrics/template-sdk': SDK_ENTRY },
    // File markers relative to the template's folder ("// src/render.ts").
    absWorkingDir: dir,
  });
  // The SDK's markers name where it is installed, which differs between machines and CI: name the
  // package instead, so a build is the same everywhere and --check-dist can compare it.
  const raw = await readFile(join(dist, 'render.js'), 'utf8');
  const code = raw.replace(/^\/\/ \S*?(?:@lorismetrics\/|packages\/)template-sdk\/(\S+)$/gm, '// @lorismetrics/template-sdk/$1');
  await writeFile(join(dist, 'render.js'), code);
  checkRenderModule(code);
  return [join(dist, 'render.js')];
}

/** Everything Loris Metrics would check when fetching this folder, without the network. */
export async function validate(dir: string, log: Log): Promise<TemplateSource> {
  const s = await readSource(dir);
  log(`template.json: ${s.name} ${s.version} (${s.kind})`);
  let total = 0;
  for (const p of ['template.json', s.readme, s.icon].filter((p): p is string => !!p)) {
    const st = await stat(join(dir, p)).catch(() => null);
    if (!st) throw new SourceError(p === s.readme ? '/readme' : p === s.icon ? '/icon' : '/', `${p} is missing`);
    if (st.size > LIMITS.sourceFile) throw new SourceError('/', `${p} is larger than ${LIMITS.sourceFile} bytes`);
    total += st.size;
  }
  const distDir = join(dir, s.dist);
  const files = existsSync(distDir) ? (await readdir(distDir, { withFileTypes: true })).filter((f) => f.isFile()) : [];
  if (files.length === 0) throw new SourceError('/dist', `${s.dist}/ is empty: run lm-template build`);
  if (files.length > LIMITS.distFiles) throw new SourceError('/dist', `at most ${LIMITS.distFiles} files in ${s.dist}/`);
  for (const f of files) total += (await stat(join(distDir, f.name))).size;
  if (total > LIMITS.version) throw new SourceError('/', `the served files add up to more than ${LIMITS.version / 1024} KB`);
  const entry = join(distDir, s.entry);
  if (!existsSync(entry)) throw new SourceError('/entry', `${s.dist}/${s.entry} is missing: run lm-template build`);
  const text = await readFile(entry, 'utf8');
  if (s.kind === 'code') checkRenderModule(text);
  else checkLayoutCard(JSON.parse(text), s);
  for (const [i, p] of (s.samples ?? []).entries()) {
    const path = join(dir, p);
    if (!existsSync(path)) throw new SourceError(`/samples/${i}`, `${p} is missing`);
    const sample = await readFile(path, 'utf8');
    try {
      checkSample(sample, s, p);
    } catch (e) {
      if (e instanceof SourceError) throw new SourceError(`/samples/${i}`, `${p}: ${e.message}`);
      throw e;
    }
    total += Buffer.byteLength(sample);
  }
  if (total > LIMITS.version) throw new SourceError('/', `the served files add up to more than ${LIMITS.version / 1024} KB`);
  log(`${s.dist}/: ${files.map((f) => f.name).join(', ')} · ${(total / 1024).toFixed(1)} KB served`);
  if (s.samples?.length) log(`samples: ${s.samples.join(', ')} (the Preview opens on the first)`);
  else log('samples: none (the Preview makes up data from the settings; name fixtures in "samples" to show your own)');
  return s;
}

/** Fails when the committed dist/ differs from a fresh build (CI). */
export async function checkDist(dir: string): Promise<void> {
  const s = await readSource(dir);
  const tmp = await mkdtemp(join(tmpdir(), 'lm-dist-'));
  try {
    const built = await build(dir, tmp);
    for (const f of built) {
      const committed = join(dir, s.dist, basename(f));
      const a = existsSync(committed) ? hash(await readFile(committed)) : '';
      if (a !== hash(await readFile(f))) throw new SourceError('/dist', `${s.dist}/${basename(f)} is not a fresh build: run lm-template build and commit it`);
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** fixtures/*.json, and the samples template.json names elsewhere in the folder (named by their path). */
export async function fixtures(dir: string): Promise<{ name: string; fixture: Fixture }[]> {
  const fdir = join(dir, 'fixtures');
  const names = existsSync(fdir) ? (await readdir(fdir)).filter((n) => n.endsWith('.json')).sort() : [];
  const list = names.map((name) => ({ name, path: join(fdir, name) }));
  const source = existsSync(join(dir, 'template.json')) ? await readSource(dir).catch(() => null) : null;
  for (const p of source?.samples ?? []) {
    if (!p.startsWith('fixtures/') || p.slice('fixtures/'.length).includes('/')) list.push({ name: p, path: join(dir, p) });
  }
  return Promise.all(list.map(async ({ name, path }) => ({ name, fixture: JSON.parse(await readFile(path, 'utf8')) as Fixture })));
}

/** Draws the card for each fixture in fixtures/: a render that fails, runs too long or returns a bad card fails. */
export async function test(dir: string, log: Log): Promise<number> {
  const list = await fixtures(dir);
  if (list.length === 0) throw new SourceError('/', 'no fixtures/*.json to test with');
  for (const { name, fixture } of list) {
    const drawn = await runTemplate(dir, fixture);
    log(`✓ ${name}: ${count(drawn.resolved.body)} elements${drawn.ms !== undefined ? ` · render ${drawn.ms.toFixed(1)} ms` : ''}`);
  }
  return list.length;
}

function count(list: ResolvedElement[]): number {
  return list.reduce((n, e) => n + 1 + count(e.children ?? []) + (e.columns ?? []).reduce((m, c) => m + count(c.body), 0), 0);
}

/** The resolved card as an indented outline, for a quick look without the app. */
export async function preview(dir: string, fixtureName: string | undefined, log: Log): Promise<void> {
  const list = await fixtures(dir);
  const pick = fixtureName ? list.find((f) => f.name === fixtureName || f.name === fixtureName + '.json') : list[0];
  if (!pick) throw new SourceError('/', fixtureName ? `no fixtures/${fixtureName}` : 'no fixtures/*.json to preview');
  const { resolved, source } = await runTemplate(dir, pick.fixture);
  log(`${source.name} ${source.version} · ${pick.name}`);
  if (resolved.title) log(`# ${resolved.title}${resolved.subtitle ? ' — ' + resolved.subtitle : ''}`);
  const show = (v: unknown): string => {
    if (Array.isArray(v)) return v.length > 6 ? `[${v.slice(0, 6).map(show).join(', ')}, … ${v.length} items]` : `[${v.map(show).join(', ')}]`;
    if (typeof v === 'number') return String(Math.round(v * 1000) / 1000);
    if (v && typeof v === 'object') return '{…}';
    return JSON.stringify(v);
  };
  const walk = (els: ResolvedElement[], depth: number) => {
    for (const e of els) {
      const props = Object.entries(e.props).filter(([k, v]) => k !== 'sources' && v !== undefined).map(([k, v]) => `${k}=${show(v)}`);
      log(`${'  '.repeat(depth)}${e.type}${props.length ? ' ' + props.join(' ') : ''}`);
      if (e.children) walk(e.children, depth + 1);
      e.columns?.forEach((c, i) => {
        log(`${'  '.repeat(depth + 1)}column ${i + 1}${c.weight !== 1 ? ` weight=${c.weight}` : ''}${c.align ? ` align=${c.align}` : ''}`);
        walk(c.body, depth + 2);
      });
    }
  };
  walk(resolved.body, 0);
}

/** A new template folder: template.json, README, icon, a fixture and the source to build from. */
export async function init(dir: string, opts: { kind: 'layout' | 'code'; name?: string; publisher?: string }, log: Log): Promise<void> {
  if (existsSync(join(dir, 'template.json'))) throw new Error(`${dir} already has a template.json`);
  const name = opts.name ?? basename(dir).replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const publisher = opts.publisher ?? 'lmp_0000000000';
  const source = {
    $schema: 'https://lorismetrics.com/schema/template.v1.json',
    name,
    version: '0.1.0',
    kind: opts.kind,
    description: `${name}: describe what the card shows in one sentence.`,
    tags: [],
    icon: 'icon.svg',
    readme: 'README.md',
    license: 'MIT',
    publisher: { code: publisher },
    dist: 'dist',
    entry: opts.kind === 'code' ? 'render.js' : 'card.json',
    config: {
      type: 'object',
      required: ['field'],
      properties: {
        field: { 'x-lm-field': { types: ['double', 'int'] } },
        label: { type: 'string', maxLength: 40 },
      },
    },
    queries: {
      now: { fields: [{ $: 'config.field' }], agg: 'last', interval: 'view' },
      trend: { fields: [{ $: 'config.field' }], agg: 'view', interval: 'view', range: 'view' },
    },
    samples: ['fixtures/sample.json'],
  };
  const files: Record<string, string> = {
    'template.json': JSON.stringify(source, null, 2) + '\n',
    'README.md': `# ${name}\n\nWhat the card shows, which fields it needs, and its settings.\n`,
    'icon.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="4" fill="#6A4CE0"/></svg>\n',
    'fixtures/sample.json': JSON.stringify({ title: 'Sample', config: { field: 'value', label: name }, data: { now: { value: [42] }, trend: { value: [12, 18, 30, 25, 42] } } }, null, 2) + '\n',
  };
  if (opts.kind === 'code') {
    files['src/render.ts'] = `import { card, chart, stack, stat, defineRender } from '@lorismetrics/template-sdk';

type Config = { field: string; label?: string };

export default defineRender<Config>((config, data) => {
  const now = data.now?.[config.field];
  const trend = data.trend?.[config.field];
  return card([
    stack([
      stat({ value: now?.last ?? null, label: config.label ?? config.field, size: 'xl' }),
      chart({ kind: 'sparkline', height: 32, series: [{ data: trend?.series ?? [], color: 'accent' }] }),
    ], { gap: 4 }),
  ]);
});
`;
  } else {
    files['card.yaml'] = `body:
  - type: stack
    gap: 4
    body:
      - type: stat
        size: xl
        label: { $: config.label }
        value: { $: "now[config.field].last" }
      - type: chart
        kind: sparkline
        height: 32
        series:
          - data: { $: "trend[config.field].series" }
            color: accent
`;
  }
  for (const [p, text] of Object.entries(files)) {
    await mkdir(join(dir, p, '..'), { recursive: true });
    await writeFile(join(dir, p), text);
  }
  log(`Created ${relative(process.cwd(), dir) || '.'}: ${Object.keys(files).join(', ')}`);
  if (!opts.publisher) log('Put your publisher code (Loris Metrics → Gallery → My templates) in template.json → publisher.code.');
}
