// template.json: its type and the checks Loris Metrics runs when it fetches a version. These mirror
// the server's (a version that passes here can still fail there on a rule this copy lacks; the server
// is the judge), so `lm-template validate` catches most mistakes before a push.
import { validateCard, type CardDoc, type Json, type JsonObject } from '@lorismetrics/card';

export const LIMITS = {
  sourceFile: 64 * 1024, // template.json, README, icon, card.json
  renderModule: 64 * 1024, // dist/render.js
  version: 256 * 1024, // every served file of a version together
  distFiles: 20,
  tags: 5,
  defaultRules: 10,
} as const;

export type QuerySource = {
  fields: Json;
  agg?: string;
  interval?: string | { view: true; min: string };
  range?: string;
};

export type TemplateSource = {
  $schema?: string;
  name: string;
  version: string;
  kind: 'layout' | 'code';
  description?: string;
  tags?: string[];
  icon?: string;
  readme?: string;
  license?: string;
  minAppVersion?: string;
  publisher: { code: string };
  dist: string;
  entry: 'card.json' | 'render.js';
  config: JsonObject;
  queries: Record<string, QuerySource>;
  alerts?: JsonObject[];
};

export class SourceError extends Error {
  constructor(
    readonly pointer: string,
    message: string,
  ) {
    super(`${pointer}: ${message}`);
    this.name = 'SourceError';
  }
}

const KEYS = new Set(['$schema', 'name', 'version', 'kind', 'description', 'tags', 'icon', 'readme', 'license', 'minAppVersion', 'publisher', 'dist', 'entry', 'config', 'queries', 'alerts']);
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const TAG = /^[a-z0-9][a-z0-9-]{0,23}$/;
const PUBLISHER = /^lmp_[a-z0-9]{10}$/;
const SEGMENT = /^[A-Za-z0-9._-]{1,100}$/;
const QUERY_NAME = /^[a-z][A-Za-z0-9_]{0,31}$/;
const ROOTS = ['config', 'item', 'meta', 'alerts'];
export const INTERVALS = ['15s', '30s', '1m', '15m', '30m', '1h', '6h', '12h', '1d'];
export const FUNCS = ['first', 'last', 'min', 'max', 'mean', 'median', 'p75', 'p95', 'p99'];
export const WINDOWS = ['1h', '6h', '24h', '7d', '30d'];

/** The same import test the server runs on render.js: a bundle imports nothing. */
export const IMPORT_RE = /(^|[;{}\s])import(\s+[{"'*\w]|\s*\()|\brequire\s*\(/m;

function relPath(p: unknown, ptr: string): string {
  if (typeof p !== 'string') throw new SourceError(ptr, 'must be a path');
  const t = p.replace(/^\/+|\/+$/g, '');
  if (t === '') return '';
  const segs = t.split('/');
  if (t.length > 200 || segs.some((s) => !SEGMENT.test(s) || s === '.' || s === '..')) {
    throw new SourceError(ptr, 'a plain path inside the template’s folder');
  }
  return t;
}

/** Parses and checks template.json text. Returns the source with its paths cleaned. */
export function checkSource(text: string): TemplateSource {
  if (new TextEncoder().encode(text).length > LIMITS.sourceFile) throw new SourceError('/', `template.json is larger than ${LIMITS.sourceFile} bytes`);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new SourceError('/', `template.json is not JSON: ${(e as Error).message}`);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new SourceError('/', 'template.json must be an object');
  const s = raw as TemplateSource;
  for (const k of Object.keys(s)) if (!KEYS.has(k)) throw new SourceError(`/${k}`, `unknown field "${k}"`);
  if (typeof s.name !== 'string' || !s.name.trim() || s.name.length > 60) throw new SourceError('/name', 'a name of 1 to 60 characters is required');
  if (typeof s.version !== 'string' || !SEMVER.test(s.version)) throw new SourceError('/version', 'version must be MAJOR.MINOR.PATCH');
  if (s.kind !== 'layout' && s.kind !== 'code') throw new SourceError('/kind', 'kind must be layout or code');
  if (s.description !== undefined && (typeof s.description !== 'string' || s.description.length > 500)) throw new SourceError('/description', 'at most 500 characters');
  if (!s.publisher || typeof s.publisher.code !== 'string' || !PUBLISHER.test(s.publisher.code)) {
    throw new SourceError('/publisher/code', 'the publisher code from the app (lmp_ and 10 letters or digits) is required');
  }
  if (s.kind === 'layout' && s.entry !== 'card.json') throw new SourceError('/entry', 'a layout template’s entry is card.json');
  if (s.kind === 'code' && s.entry !== 'render.js') throw new SourceError('/entry', 'a code template’s entry is render.js');
  const tags = s.tags ?? [];
  if (tags.length > LIMITS.tags) throw new SourceError('/tags', `at most ${LIMITS.tags} tags`);
  tags.forEach((t, i) => {
    if (typeof t !== 'string' || !TAG.test(t)) throw new SourceError(`/tags/${i}`, 'tags are lower-case words with dashes, up to 24 characters');
  });
  if (s.license !== undefined && (typeof s.license !== 'string' || s.license.length > 60)) throw new SourceError('/license', 'at most 60 characters');
  if (s.minAppVersion !== undefined && !SEMVER.test(String(s.minAppVersion))) throw new SourceError('/minAppVersion', 'MAJOR.MINOR.PATCH');
  const dist = relPath(s.dist, '/dist');
  if (!dist) throw new SourceError('/dist', 'the folder of the built files is required');
  s.dist = dist;
  for (const [key, ptr] of [['icon', '/icon'], ['readme', '/readme']] as const) {
    if (s[key] === undefined || s[key] === '') continue;
    const p = relPath(s[key], ptr);
    if (p === dist || p.startsWith(dist + '/')) throw new SourceError(ptr, 'point outside the dist folder');
    s[key] = p;
  }
  if (s.icon && !/\.(svg|png)$/.test(s.icon)) throw new SourceError('/icon', 'the icon is an .svg or .png file');
  if (!s.config || typeof s.config !== 'object' || Array.isArray(s.config) || s.config.type !== 'object') {
    throw new SourceError('/config', 'a config schema of type object is required');
  }
  const queries = Object.entries(s.queries ?? {});
  if (queries.length === 0) throw new SourceError('/queries', 'at least one query is required');
  for (const [name, q] of queries) checkQuery(name, q);
  if ((s.alerts ?? []).length > LIMITS.defaultRules) throw new SourceError('/alerts', `at most ${LIMITS.defaultRules} default alert rules`);
  return s;
}

function checkQuery(name: string, q: QuerySource): void {
  const ptr = `/queries/${name}`;
  if (!QUERY_NAME.test(name) || ROOTS.includes(name)) throw new SourceError(ptr, `query names are short identifiers and not one of ${ROOTS.join(', ')}`);
  if (!q || typeof q !== 'object') throw new SourceError(ptr, 'a query is an object');
  for (const k of Object.keys(q)) if (!['fields', 'agg', 'interval', 'range'].includes(k)) throw new SourceError(`${ptr}/${k}`, 'a query has fields, agg, interval and range only');
  if (q.fields === undefined) throw new SourceError(`${ptr}/fields`, 'fields is required');
  const choice = (v: unknown, p: string, allowed: string[]) => {
    if (v !== undefined && v !== 'view' && !allowed.includes(v as string)) throw new SourceError(p, `must be "view" or one of ${allowed.join(', ')}`);
  };
  choice(q.agg, `${ptr}/agg`, FUNCS);
  choice(q.range, `${ptr}/range`, WINDOWS);
  if (typeof q.interval === 'object' && q.interval !== null) {
    if (q.interval.view !== true || !INTERVALS.includes(q.interval.min)) throw new SourceError(`${ptr}/interval`, 'must be "view", an interval, or {"view": true, "min": <interval>}');
  } else choice(q.interval, `${ptr}/interval`, INTERVALS);
}

/** Checks a built layout card: the app's own limits, plus binding roots (config, item, meta, alerts, the queries). */
export function checkLayoutCard(card: unknown, source: TemplateSource): CardDoc {
  const problem = validateCard(card as CardDoc);
  if (problem) throw new SourceError('/card', problem);
  const roots = new Set([...ROOTS, ...Object.keys(source.queries)]);
  const walk = (v: unknown, ptr: string): void => {
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${ptr}/${i}`));
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if (typeof o.$ === 'string') {
      const root = o.$.split(/[.[]/)[0];
      if (!roots.has(root)) throw new SourceError(`${ptr}/$`, `unknown binding root "${root}" (known: ${[...roots].join(', ')})`);
    }
    for (const [k, x] of Object.entries(o)) walk(x, `${ptr}/${k}`);
  };
  walk(card, '/card');
  return card as CardDoc;
}

/** Checks a built render module the way the server does. */
export function checkRenderModule(code: string): void {
  if (new TextEncoder().encode(code).length > LIMITS.renderModule) throw new SourceError('/entry', `render.js is larger than ${LIMITS.renderModule} bytes`);
  if (IMPORT_RE.test(code)) throw new SourceError('/entry', 'render.js imports another module: bundle it into one file (lm-template build)');
  if (!code.includes('export default') && !code.includes('export {')) throw new SourceError('/entry', 'render.js has no default export');
}
