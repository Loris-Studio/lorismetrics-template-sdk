// The template document and card format, as the server stores and serves it.
export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type JsonObject = { [k: string]: Json };

export type Binding = { $: string; format?: Json; thresholds?: Json };

export const INTERVALS = ['15s', '30s', '1m', '15m', '30m', '1h', '6h', '12h', '1d'] as const;
export const FUNCS = ['first', 'last', 'min', 'max', 'mean', 'median', 'p75', 'p95', 'p99'] as const;
export const WINDOWS = ['1h', '6h', '24h', '7d', '30d'] as const;
export type Interval = (typeof INTERVALS)[number];
export type Func = (typeof FUNCS)[number];
export type Window = (typeof WINDOWS)[number];

export type FieldType = 'double' | 'int' | 'timestamp' | 'text' | 'bool';

/** A board's view settings. */
export type View = { interval: Interval; func: Func; window: Window };

/** A template query: each setting follows the board ("view" or absent), is fixed, or (interval) sets a floor. */
export type QuerySpec = {
  fields: Json;
  agg?: Func | 'view';
  interval?: Interval | 'view' | { view: true; min: Interval };
  range?: Window | 'view';
};

export type Element = JsonObject & { type: string };

export type CardDoc = { header?: JsonObject; body: Element[] };

export type TemplateDoc = {
  manifest: {
    name: string;
    version: string;
    kind: string;
    description?: string;
    /** Set for templates published from GitHub: paths in the version's served files. */
    readme?: string;
    icon?: string;
    license?: string;
    /** A code template's render module (dist/render.js); it has no card. */
    entry?: string;
    minAppVersion?: string;
    tags?: string[];
    /** Sample data files in the version's served files, for the template page's Preview (the first by default). */
    samples?: string[];
  };
  config: JsonObject;
  queries: Record<string, QuerySpec>;
  /** A layout template's card; a code template has none, its card comes from `code`. */
  card: CardDoc;
  /** A code template's render module (the text of `manifest.entry`), run in the sandbox. */
  code?: string;
  alerts?: Json[];
};

/** One field's buckets from a query, with the single numbers bindings may ask for over the window. */
export type FieldData = {
  series: (number | string | boolean | null)[];
  start: string;
  step: number;
  /** Sub-minute intervals (Tier 3): buckets before this moment repeat 1-minute values. */
  detailFrom?: string;
  last: number | string | boolean | null;
  first: number | string | boolean | null;
  min: number | null;
  max: number | null;
  mean: number | null;
};

/** What bindings resolve against: config, item (inside `each`), meta, alerts and one entry per query. */
export type Context = {
  config: JsonObject;
  meta: { asOf: string };
  alerts: JsonObject;
  item?: Json;
  [query: string]: unknown;
};

export function isBinding(v: unknown): v is Binding {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && typeof (v as { $?: unknown }).$ === 'string';
}
