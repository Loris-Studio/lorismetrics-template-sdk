// runTemplate: draws a template's card from a fixture the way the app does. A code template's
// dist/render.js runs in QuickJS with the app's limits; a layout template's dist/card.json is resolved
// against the fixture's data. For tests (`vitest`, `node --test`) and `lm-template test` / `preview`.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expandCard, fieldData, validateCard, withDefaults, type CardDoc, type Context, type FieldData, type Json, type JsonObject, type ResolvedCard } from '@lorismetrics/card';
import { getQuickJS, shouldInterruptAfterDeadline, type QuickJSHandle, type QuickJSWASMModule } from 'quickjs-emscripten';

import { checkLayoutCard, checkRenderModule, checkSource, type TemplateSource } from './source.js';

/** The app's sandbox limits per render (estimates the app may tune). */
export const SANDBOX = { ms: 50, memory: 16 * 1024 * 1024, stack: 512 * 1024, output: 128 * 1024 };

/**
 * Sample data for a template. `data` gives each query's fields as plain series, oldest first:
 * `{ "day": { "errors": [3, 0, 12], "requests": [900, 1020, 1100] } }`.
 */
export type Fixture = {
  /** A short name for the template page's Preview menu (samples only). */
  title?: string;
  config: JsonObject;
  data?: Record<string, Record<string, (number | string | boolean | null)[]>>;
  /** Seconds per bucket (default 3600) and the moment drawn (default now). */
  step?: number;
  asOf?: string;
  alerts?: JsonObject;
};

export type Drawn = { source: TemplateSource; card: CardDoc; resolved: ResolvedCard; ms?: number };

export class RenderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RenderError';
  }
}

let qjs: Promise<QuickJSWASMModule> | null = null;

/** The fixture as the binding context: each query's fields as the app's FieldData. */
export function contextOf(fixture: Fixture, source?: TemplateSource): Context {
  const asOf = fixture.asOf ?? new Date().toISOString();
  const step = fixture.step ?? 3600;
  const queries: Record<string, Record<string, FieldData>> = {};
  for (const [q, fields] of Object.entries(fixture.data ?? {})) {
    queries[q] = {};
    for (const [f, series] of Object.entries(fields)) {
      const start = new Date(Date.parse(asOf) - series.length * step * 1000).toISOString();
      queries[q][f] = fieldData(series, start, step);
    }
  }
  const config = (source ? withDefaults(source.config, fixture.config) : fixture.config) as JsonObject;
  return { config, meta: { asOf }, alerts: fixture.alerts ?? {}, ...queries };
}

/** Runs a render module in QuickJS with the app's limits and returns its card. */
export async function runRender(code: string, ctx: Context, limits = SANDBOX): Promise<{ card: CardDoc; ms: number }> {
  qjs ??= getQuickJS();
  const mod = await qjs;
  const { config, meta, alerts, item: _item, ...queries } = ctx;
  const input = { config, data: { ...(queries as Record<string, Json>), alerts, meta }, view: { asOf: meta.asOf } };
  const rt = mod.newRuntime();
  rt.setMemoryLimit(limits.memory);
  rt.setMaxStackSize(limits.stack);
  rt.setModuleLoader(() => ({ error: new Error('templates cannot import modules') }));
  const vm = rt.newContext();
  const handles: QuickJSHandle[] = [];
  const keep = <T extends QuickJSHandle>(h: T): T => (handles.push(h), h);
  const fail = (h: QuickJSHandle): never => {
    const e = vm.dump(keep(h)) as { name?: string; message?: string } | null;
    const msg = String(e?.message ?? e);
    if (/interrupted/.test(msg)) throw new RenderError(`render took longer than ${limits.ms} ms`);
    if (/out of memory/i.test(msg) || e === null) throw new RenderError('render used too much memory');
    throw new RenderError(e?.name ? `${e.name}: ${msg}` : msg);
  };
  const t0 = performance.now();
  try {
    rt.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + limits.ms));
    const m = vm.evalCode(code, 'render.js', { type: 'module' });
    const ns = m.error ? fail(m.error) : keep(m.value);
    let exportsHandle = ns;
    const state = vm.getPromiseState(ns);
    if (state.type === 'rejected') fail(state.error);
    else if (state.type === 'pending') throw new RenderError('render.js must not wait at the top level');
    else if (!state.notAPromise) exportsHandle = keep(state.value);
    const render = keep(vm.getProp(exportsHandle, 'default'));
    if (vm.typeof(render) !== 'function') throw new RenderError('render.js has no default export function');
    const parsed = vm.evalCode(`JSON.parse(${JSON.stringify(JSON.stringify(input))})`);
    const args = parsed.error ? fail(parsed.error) : keep(parsed.value);
    const call = vm.callFunction(render, vm.undefined, keep(vm.getProp(args, 'config')), keep(vm.getProp(args, 'data')), keep(vm.getProp(args, 'view')));
    const result = call.error ? fail(call.error) : keep(call.value);
    const json = keep(vm.getProp(vm.global, 'JSON'));
    const out = vm.callFunction(keep(vm.getProp(json, 'stringify')), json, result);
    const textHandle = out.error ? fail(out.error) : keep(out.value);
    if (vm.typeof(textHandle) !== 'string') throw new RenderError('render must return a card object');
    const text = vm.getString(textHandle);
    if (text.length > limits.output) throw new RenderError(`render returned more than ${limits.output / 1024} KB`);
    const card = JSON.parse(text) as CardDoc;
    if (!card || typeof card !== 'object' || Array.isArray(card)) throw new RenderError('render must return a card object');
    return { card, ms: performance.now() - t0 };
  } finally {
    for (const h of handles.reverse()) if (h.alive) h.dispose();
    vm.dispose();
    rt.dispose();
  }
}

/** Reads a template folder's template.json and built entry, and draws it for a fixture. */
export async function runTemplate(dir: string, fixture: Fixture): Promise<Drawn> {
  const source = checkSource(await readFile(join(dir, 'template.json'), 'utf8'));
  const entry = join(dir, source.dist, source.entry);
  const ctx = contextOf(fixture, source);
  let card: CardDoc;
  let ms: number | undefined;
  if (source.kind === 'code') {
    const code = await readFile(entry, 'utf8');
    checkRenderModule(code);
    // The first call into a fresh module is slow; the app warms it up the same way.
    await runRender('export default () => ({ body: [{ type: "text", text: "ok" }] })', contextOf({ config: {} }), { ...SANDBOX, ms: 10_000 });
    ({ card, ms } = await runRender(code, ctx));
    const problem = validateCard(card);
    if (problem) throw new RenderError(`render returned a card the app cannot show: ${problem}`);
  } else {
    card = checkLayoutCard(JSON.parse(await readFile(entry, 'utf8')), source);
  }
  return { source, card, resolved: expandCard(card, ctx), ms };
}
