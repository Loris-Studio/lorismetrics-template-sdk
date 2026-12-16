// Turns a card into a tree of resolved elements: bindings replaced by values, `each` repeated once per
// entry (exposing it as `item`), columns normalised. The renderer draws this tree.
import { parsePath, resolveDeep, resolvePath } from './bindings.js';
import { isBinding, type CardDoc, type Context, type Element, type FieldData, type Json, type JsonObject } from './types.js';

export type ResolvedColumn = { weight: number; align?: string; body: ResolvedElement[] };
export type ResolvedElement = {
  type: string;
  props: Record<string, unknown>;
  children?: ResolvedElement[];
  columns?: ResolvedColumn[];
};
export type ResolvedCard = { title?: string; subtitle?: string; body: ResolvedElement[] };

const STRUCTURAL = new Set(['type', 'body', 'columns', 'column', 'each']);

function column(c: Json | undefined, ctx: Context): ResolvedColumn {
  const col = (c && typeof c === 'object' && !Array.isArray(c) ? c : {}) as JsonObject;
  const weight = Number(resolveDeep(col.weight, ctx));
  return {
    weight: Number.isFinite(weight) && weight > 0 ? weight : 1,
    align: (resolveDeep(col.align, ctx) as string | undefined) ?? undefined,
    body: list(col.body, ctx),
  };
}

function list(body: Json | undefined, ctx: Context): ResolvedElement[] {
  return Array.isArray(body) ? body.map((e) => element(e as Element, ctx)) : [];
}

/** Where a chart series comes from: its field and its buckets' start and step, so alerts can be drawn on it. */
export type SeriesSource = { field: string; start: string; step: number; detailFrom?: string } | null;

/** For a series bound to `<query>[<field>].series` (or `.name.series`): the field and its time axis. */
export function seriesSource(data: unknown, ctx: Context): SeriesSource {
  if (!isBinding(data) || !data.$.endsWith('.series')) return null;
  try {
    const { segs } = parsePath(data.$);
    const seg = segs[segs.length - 2];
    if (!seg || segs[segs.length - 1].kind !== 'name') return null;
    const field = seg.kind === 'name' ? seg.name : seg.kind === 'lookup' ? resolvePath(seg.path, ctx) : undefined;
    const fd = resolvePath(data.$.slice(0, -'.series'.length), ctx) as FieldData | undefined;
    if (typeof field !== 'string' || !fd || typeof fd.start !== 'string' || typeof fd.step !== 'number') return null;
    return fd.detailFrom === undefined ? { field, start: fd.start, step: fd.step } : { field, start: fd.start, step: fd.step, detailFrom: fd.detailFrom };
  } catch {
    return null;
  }
}

function element(el: Element, ctx: Context): ResolvedElement {
  const props: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(el)) if (!STRUCTURAL.has(k)) props[k] = resolveDeep(v, ctx);
  if (el.type === 'chart' && Array.isArray(el.series)) {
    props.sources = el.series.map((s) => (s && typeof s === 'object' && !Array.isArray(s) ? seriesSource((s as JsonObject).data, ctx) : null));
  }
  const out: ResolvedElement = { type: el.type, props };
  const items = el.each !== undefined ? resolveDeep(el.each, ctx) : undefined;
  const entries = Array.isArray(items) ? items : el.each !== undefined ? [] : undefined;
  if (el.type === 'columns') {
    out.columns = entries
      ? entries.map((item) => column(el.column, { ...ctx, item: item as Json }))
      : Array.isArray(el.columns)
        ? el.columns.map((c) => column(c, ctx))
        : [];
  } else if (entries) {
    out.children = entries.flatMap((item) => list(el.body, { ...ctx, item: item as Json }));
  } else if (el.body !== undefined) {
    out.children = list(el.body, ctx);
  }
  return out;
}

export function expandCard(card: CardDoc, ctx: Context): ResolvedCard {
  const header = (card.header ? resolveDeep(card.header, ctx) : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : undefined);
  return { title: str(header.title), subtitle: str(header.subtitle), body: list(card.body as Json, ctx) };
}
