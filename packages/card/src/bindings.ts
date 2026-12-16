// Binding resolution: {"$": "path", format?, thresholds?} against a Context.
// Paths: a root (config, item, meta, alerts or a query name), then `.name`, `[path]` (look up the
// name the inner path resolves to, e.g. now[item.field]), `["literal"]`, or `[*]` (map over a list).
import { isBinding, type Context, type FieldData, type Json } from './types.js';

type Segment = { kind: 'name'; name: string } | { kind: 'lookup'; path: string } | { kind: 'all' };

const cache = new Map<string, { root: string; segs: Segment[] }>();

export function parsePath(path: string): { root: string; segs: Segment[] } {
  const hit = cache.get(path);
  if (hit) return hit;
  const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(path);
  if (!m) throw new Error(`bad binding path ${JSON.stringify(path)}`);
  const root = m[0];
  const segs: Segment[] = [];
  let i = root.length;
  while (i < path.length) {
    if (path[i] === '.') {
      const n = /^[A-Za-z0-9_\-]+/.exec(path.slice(i + 1));
      if (!n) throw new Error(`bad binding path ${JSON.stringify(path)}`);
      segs.push({ kind: 'name', name: n[0] });
      i += 1 + n[0].length;
    } else if (path[i] === '[') {
      let depth = 1;
      let j = i + 1;
      while (j < path.length && depth > 0) {
        if (path[j] === '[') depth++;
        else if (path[j] === ']') depth--;
        j++;
      }
      if (depth !== 0) throw new Error(`unbalanced [ in ${JSON.stringify(path)}`);
      const inner = path.slice(i + 1, j - 1).trim();
      if (inner === '*') segs.push({ kind: 'all' });
      else if (/^(['"]).*\1$/.test(inner)) segs.push({ kind: 'name', name: inner.slice(1, -1) });
      else if (/^\d+$/.test(inner)) segs.push({ kind: 'name', name: inner });
      else segs.push({ kind: 'lookup', path: inner });
      i = j;
    } else {
      throw new Error(`bad binding path ${JSON.stringify(path)}`);
    }
  }
  const parsed = { root, segs };
  cache.set(path, parsed);
  return parsed;
}

function step(v: unknown, key: string): unknown {
  if (v === null || v === undefined) return undefined;
  if (typeof v === 'object') return (v as Record<string, unknown>)[key];
  return undefined;
}

/** Resolves a path to a raw value; undefined where anything along it is missing. */
export function resolvePath(path: string, ctx: Context): unknown {
  const { root, segs } = parsePath(path);
  const walk = (v: unknown, k: number): unknown => {
    for (let n = k; n < segs.length; n++) {
      const s = segs[n];
      if (s.kind === 'name') v = step(v, s.name);
      else if (s.kind === 'lookup') {
        const key = resolvePath(s.path, ctx);
        v = typeof key === 'string' || typeof key === 'number' ? step(v, String(key)) : undefined;
      } else {
        return Array.isArray(v) ? v.map((e) => walk(e, n + 1)) : undefined;
      }
    }
    return v;
  };
  return walk((ctx as Record<string, unknown>)[root], 0);
}

/** Maps a number to the color of the last threshold at or below it (null means "from the bottom"). */
export function thresholdColor(v: unknown, thresholds: unknown): string | undefined {
  if (typeof v !== 'number' || !Array.isArray(thresholds)) return undefined;
  let color: string | undefined;
  for (const t of thresholds) {
    if (!Array.isArray(t) || t.length < 2 || typeof t[1] !== 'string') continue;
    const [at, c] = t;
    if (at === null || (typeof at === 'number' && v >= at)) color = c;
  }
  return color;
}

export type Format = { decimals?: number; compact?: boolean; unit?: string; percent?: boolean };

const COMPACT: [number, string][] = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'k']];

/** Formats a value for display. Missing values become null (the renderer shows a dash). */
export function formatValue(v: unknown, f: Format = {}): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v !== 'number') return String(v) + (f.unit ? ' ' + f.unit : '');
  let n = f.percent ? v * 100 : v;
  let suffix = '';
  if (f.compact) {
    const hit = COMPACT.find(([d]) => Math.abs(n) >= d);
    if (hit) {
      n /= hit[0];
      suffix = hit[1];
    }
  }
  const fixed = typeof f.decimals === 'number' ? Math.max(0, Math.min(6, Math.round(f.decimals))) : undefined;
  let s: string;
  if (fixed !== undefined) s = n.toFixed(fixed);
  else if (f.compact) s = n.toFixed(1).replace(/\.0$/, '');
  else s = String(Math.round(n * 100) / 100);
  s += suffix;
  if (f.percent) s += '%';
  if (f.unit) s += f.unit === '%' ? '%' : ' ' + f.unit;
  return s;
}

/** Resolves every binding in v (deeply). A binding with thresholds gives a color, with format a string. */
export function resolveDeep(v: unknown, ctx: Context): unknown {
  if (isBinding(v)) {
    const raw = resolvePath(v.$, ctx);
    if (v.thresholds !== undefined) return thresholdColor(raw, resolveDeep(v.thresholds, ctx));
    if (v.format !== undefined) return formatValue(raw, (resolveDeep(v.format, ctx) ?? {}) as Format);
    return raw;
  }
  if (Array.isArray(v)) return v.map((e) => resolveDeep(e, ctx));
  if (v !== null && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, e] of Object.entries(v)) out[k] = resolveDeep(e, ctx);
    return out;
  }
  return v;
}

/** Builds a field's FieldData from one query series. */
export function fieldData(series: (number | string | boolean | null)[], start: string, step: number, detailFrom?: string): FieldData {
  let first: FieldData['first'] = null;
  let last: FieldData['last'] = null;
  let min: number | null = null;
  let max: number | null = null;
  let sum = 0;
  let n = 0;
  for (const v of series) {
    if (v === null || v === undefined) continue;
    if (first === null) first = v;
    last = v;
    if (typeof v === 'number') {
      min = min === null ? v : Math.min(min, v);
      max = max === null ? v : Math.max(max, v);
      sum += v;
      n++;
    }
  }
  const fd: FieldData = { series, start, step, first, last, min, max, mean: n ? sum / n : null };
  return detailFrom === undefined ? fd : { ...fd, detailFrom };
}

export type { Json };
