// Code templates: `export default defineRender(...)` in src/render.ts, bundled to dist/render.js.
import type { CardDoc, FieldData, Json } from '@lorismetrics/card';

export type { CardDoc, FieldData, Json };

/** One query's answer: each field's buckets over the window, with first, last, min, max and mean. */
export type QueryData = Record<string, FieldData>;

/**
 * What render receives as `data`: one entry per query in template.json (`data.day.errors.series`),
 * plus `alerts` (the chart's rules by key) and `meta` (`asOf`, the moment drawn).
 */
export type RenderData = { [query: string]: QueryData } & { alerts?: Record<string, Json>; meta?: { asOf: string } };

/** The board's moment: `asOf` is now, or the time-travel moment. */
export type RenderView = { asOf: string };

export type Render<C> = (config: C, data: RenderData, view: RenderView) => CardDoc;

/**
 * Types a render function. It runs on the user's device in a sandbox: no network, storage, timers or
 * imports, 50 ms and 16 MB per call, and it must return a card (at most 200 elements, 8 levels).
 */
export function defineRender<C = Record<string, Json>>(render: Render<C>): Render<C> {
  return render;
}

/** A number for display, or null for a missing value. */
export function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** The sum of a series, skipping missing buckets. */
export function sum(series: readonly unknown[]): number {
  let s = 0;
  for (const v of series) if (typeof v === 'number' && Number.isFinite(v)) s += v;
  return s;
}

/** Rounds to `decimals` places: `round(99.94321, 2)` is 99.94. */
export function round(v: number, decimals = 0): number {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
}
