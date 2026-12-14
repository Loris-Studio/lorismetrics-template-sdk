// Card builders: plain functions that return the card JSON the app draws. They are what a code
// template's render uses; esbuild bundles them into dist/render.js, so render.js imports nothing.
import type { Binding, CardDoc, Element, Json, JsonObject } from '@lorismetrics/card';

/** A value, or a binding the app resolves (layout templates; a code template computes values). */
export type Value<T extends Json = Json> = T | Binding;

export type StatSize = 's' | 'm' | 'l' | 'xl';

/** Colours the app knows: semantic tokens adapt to light and dark mode. */
export type Color =
  | 'ok' | 'warning' | 'critical' | 'info' | 'muted' | 'accent' | 'danger' | 'text' | 'textMuted'
  | 'red' | 'orange' | 'yellow' | 'green' | 'teal' | 'blue' | 'purple' | 'pink' | 'gray';

const clean = (o: Record<string, unknown>): JsonObject =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as JsonObject;

const el = (type: string, props: Record<string, unknown>): Element => ({ type, ...clean(props) }) as Element;

/** A binding: `bind('now[config.field].last', { format: { decimals: 1 } })`. */
export function bind(path: string, opts: { format?: Json; thresholds?: Json } = {}): Binding {
  return clean({ $: path, ...opts }) as Binding;
}

export function card(body: Element[], header?: { title?: Value<string>; subtitle?: Value<string> }): CardDoc {
  return header ? { header: clean(header), body } : { body };
}

export type ColumnSpec = { body: Element[]; weight?: number; align?: 'start' | 'center' | 'end' };

/** Side by side. With `minColumnWidth`, as many columns as fit per row, then wrapped. */
export function columns(cols: (ColumnSpec | Element[])[], opts: { gap?: number; minColumnWidth?: number; collapseBelow?: number } = {}): Element {
  return el('columns', { ...opts, columns: cols.map((c) => (Array.isArray(c) ? { body: c } : clean(c))) });
}

export function stack(body: Element[], opts: { gap?: number } = {}): Element {
  return el('stack', { ...opts, body });
}

/** A number with its label. `trend` is a number (drawn ▲ or ▼) or text, `sublabel` a line under it. */
export function stat(opts: { value: Value; label?: Value<string>; unit?: Value<string>; color?: Value; size?: StatSize; trend?: Value; sublabel?: Value<string> }): Element {
  return el('stat', opts);
}

export function text(value: Value, opts: { style?: 'title' | 'body' | 'caption'; color?: Value; align?: 'start' | 'center' | 'end' } = {}): Element {
  return el('text', { text: value, ...opts });
}

export function badge(value: Value, color: Value = 'info'): Element {
  return el('badge', { text: value, color });
}

export type Series = { data: Value; color?: Value; label?: Value<string> };

export function chart(opts: { kind?: 'line' | 'area' | 'bar' | 'step' | 'sparkline'; series: Series[]; height?: number | 'fill'; yAxis?: { unit?: string; min?: number; max?: number }; alerts?: Json }): Element {
  return el('chart', { ...opts, series: opts.series.map((s) => clean(s)) });
}

export function gauge(opts: { value: Value; min?: Value; max?: Value; label?: Value<string>; unit?: Value<string>; color?: Value }): Element {
  return el('gauge', opts);
}

export function progress(opts: { value: Value; min?: Value; max?: Value; label?: Value<string>; color?: Value }): Element {
  return el('progress', opts);
}

/** Small coloured cells, one per item. */
export function statusGrid(items: { label: Value; color?: Value }[]): Element {
  return el('statusGrid', { items: items.map((i) => clean(i)) });
}

/** A table: column headings, then rows of cells. */
export function table(cols: (string | { label: string })[], rows: Value[][]): Element {
  return el('table', { columns: cols, rows });
}

export const divider = (): Element => el('divider', {});
export const spacer = (size = 8): Element => el('spacer', { size });
export const icon = (name: string, opts: { color?: Value; size?: number } = {}): Element => el('icon', { name, ...opts });
