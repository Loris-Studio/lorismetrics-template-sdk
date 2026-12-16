// Plans a chart's data requests: each template query follows the board's
// view, fixes a setting, or sets an interval floor. Text fields always use `last` (the server refuses
// other functions on them), so they go in a request of their own. The result is the set of
// POST /query requests to run (window ending now) and the label a chart carries when it differs from
// the board.
import { resolveDeep } from './bindings.js';
import { fitInterval, INTERVAL_SECONDS, maxInterval, subMinute } from './view.js';
import type { Context, FieldType, Func, Interval, QuerySpec, TemplateDoc, View, Window } from './types.js';

export type DataRequest = { fields: string[]; agg: Func; interval: Interval; window: Window };

export type QueryPlan = {
  /** Query name to the requests holding its fields (a query splits when it has text fields). */
  queries: Record<string, DataRequest[]>;
  /** Distinct requests, keyed by `requestKey`. */
  requests: DataRequest[];
  /** "max · 1h" when the chart shows something other than the board's view; undefined otherwise. */
  label?: string;
  /**
   * Queries that read a current value. Their `last` comes from the webhook's latest values (Postgres,
   * current at commit) rather than from ClickHouse, which lags a few seconds.
   */
  currentValues: string[];
};

export function requestKey(r: DataRequest): string {
  return `${r.agg}|${r.interval}|${r.window}|${[...r.fields].sort().join(',')}`;
}

/** The field names a query asks for, after resolving bindings (unset optional fields drop out). */
export function queryFields(spec: QuerySpec, ctx: Context): string[] {
  const v = resolveDeep(spec.fields, ctx);
  const flat = (Array.isArray(v) ? v : [v]).flat(2);
  const names: string[] = [];
  for (const n of flat) if (typeof n === 'string' && n !== '' && !names.includes(n)) names.push(n);
  return names;
}

/** `realtime`: the chart reads a Tier 3 webhook, so it may use 15s and 30s. */
export function resolveSettings(spec: QuerySpec, view: View, realtime = false): { agg: Func; interval: Interval; window: Window } {
  const agg = !spec.agg || spec.agg === 'view' ? view.func : spec.agg;
  const window = !spec.range || spec.range === 'view' ? view.window : spec.range;
  let interval: Interval;
  if (!spec.interval || spec.interval === 'view') interval = view.interval;
  else if (typeof spec.interval === 'object') interval = maxInterval(view.interval, spec.interval.min);
  else interval = spec.interval;
  // A non-Tier-3 chart never uses 15s or 30s, and never more buckets than the cap. A Tier 3 chart keeps
  // them in time travel too: the server repeats 1-minute values beyond the last hour, and the chart marks
  // that part (`detail_from`).
  if (subMinute(interval) && !realtime) interval = '1m';
  return { agg, interval: fitInterval(window, interval), window };
}

/**
 * A query whose function is fixed to `last` and whose interval follows the board reads a current value
 * (a stat, a gauge): it does not make the chart "differ from the board", so it never labels it.
 */
export function isCurrentValue(spec: QuerySpec): boolean {
  return spec.agg === 'last' && (!spec.interval || spec.interval === 'view');
}

export function planQueries(doc: TemplateDoc, ctx: Context, view: View, types: Record<string, FieldType>, realtime = false): QueryPlan {
  const plan: QueryPlan = { queries: {}, requests: [], currentValues: [] };
  const seen = new Map<string, DataRequest>();
  const add = (r: DataRequest) => {
    const k = requestKey(r);
    const hit = seen.get(k);
    if (hit) return hit;
    seen.set(k, r);
    plan.requests.push(r);
    return r;
  };
  const differs: string[] = [];
  for (const name of Object.keys(doc.queries).sort()) {
    const spec = doc.queries[name];
    const fields = queryFields(spec, ctx).filter((f) => types[f] !== undefined);
    const s = resolveSettings(spec, view, realtime);
    const numeric = fields.filter((f) => types[f] !== 'text');
    const text = fields.filter((f) => types[f] === 'text');
    plan.queries[name] = [];
    if (isCurrentValue(spec)) plan.currentValues.push(name);
    if (numeric.length) plan.queries[name].push(add({ fields: numeric, ...s }));
    if (text.length) plan.queries[name].push(add({ fields: text, ...s, agg: s.agg === 'first' ? 'first' : 'last' }));
    if (numeric.length && !isCurrentValue(spec)) {
      const parts: string[] = [];
      if (s.agg !== view.func || s.interval !== view.interval) parts.push(s.agg, s.interval);
      if (s.window !== view.window) parts.push(s.window);
      const label = parts.join(' · ');
      if (label && !differs.includes(label)) differs.push(label);
    }
  }
  if (differs.length) plan.label = differs.join(', ');
  return plan;
}

/** Bucket count of a request (for sanity checks and tests). */
export function buckets(r: DataRequest): number {
  return Math.ceil(({ '1h': 3600, '6h': 21600, '24h': 86400, '7d': 604800, '30d': 2592000 } as const)[r.window] / INTERVAL_SECONDS[r.interval]);
}

/**
 * The numeric fields a plan reads, in the order the card's queries ask for them (each once). A chart
 * colours its series in this order, so the time bar of a fullscreen chart uses it for its lines.
 */
export function numericFields(plan: QueryPlan, types: Record<string, FieldType>): string[] {
  const out: string[] = [];
  for (const r of plan.requests) for (const f of r.fields) if ((types[f] === 'double' || types[f] === 'int') && !out.includes(f)) out.push(f);
  return out;
}
