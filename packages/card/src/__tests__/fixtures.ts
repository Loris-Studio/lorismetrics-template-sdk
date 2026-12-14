// The six first-party templates Loris Metrics ships, as copies in firstparty/.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { fieldData } from '../bindings.js';
import type { Context, FieldData, TemplateDoc } from '../types.js';

// Copies of the first-party templates Loris Metrics ships (kept in step by hand).
const DIR = join(dirname(fileURLToPath(import.meta.url)), 'firstparty');
export const SLUGS = ['big-number', 'gauge', 'line', 'stat-columns', 'status', 'total-trend'] as const;

export function template(slug: (typeof SLUGS)[number]): TemplateDoc {
  return JSON.parse(readFileSync(join(DIR, slug + '.json'), 'utf8')) as TemplateDoc;
}

export function fd(series: (number | string | null)[]): FieldData {
  return fieldData(series, '2026-12-05T10:00:00Z', 900);
}

export function ctx(config: Record<string, unknown>, queries: Record<string, Record<string, FieldData>> = {}): Context {
  return { config: config as Context['config'], meta: { asOf: '2026-12-05T12:00:00Z' }, alerts: {}, ...queries };
}
