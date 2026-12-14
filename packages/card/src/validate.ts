// Card limits: at most 8 levels and 200 elements, only elements this app knows.
// A card that breaks a rule shows an error for that chart only.
import type { CardDoc, Json, JsonObject } from './types.js';

export const ELEMENTS = [
  'columns', 'stack', 'stat', 'text', 'badge', 'chart', 'gauge', 'progress', 'statusGrid', 'table',
  'divider', 'spacer', 'icon',
] as const;
export const MAX_DEPTH = 8;
export const MAX_ELEMENTS = 200;

export function validateCard(card: CardDoc | undefined): string | null {
  if (!card || !Array.isArray(card.body) || card.body.length === 0) return 'The card has no body.';
  let count = 0;
  const walk = (list: Json, depth: number): string | null => {
    if (!Array.isArray(list)) return 'A body must be a list of elements.';
    if (depth > MAX_DEPTH) return `Elements are nested deeper than ${MAX_DEPTH} levels.`;
    for (const e of list) {
      if (!e || typeof e !== 'object' || Array.isArray(e)) return 'An element must be an object.';
      const el = e as JsonObject;
      if (++count > MAX_ELEMENTS) return `A card has at most ${MAX_ELEMENTS} elements.`;
      if (!ELEMENTS.includes(el.type as (typeof ELEMENTS)[number])) {
        return `This app version cannot show the element "${String(el.type)}". Update the app.`;
      }
      if (el.body !== undefined) {
        const err = walk(el.body, depth + 1);
        if (err) return err;
      }
      const cols = [...(Array.isArray(el.columns) ? el.columns : []), ...(el.column ? [el.column] : [])];
      for (const c of cols) {
        const body = c && typeof c === 'object' && !Array.isArray(c) ? (c as JsonObject).body : undefined;
        if (body !== undefined) {
          const err = walk(body, depth + 1);
          if (err) return err;
        }
      }
    }
    return null;
  };
  return walk(card.body as Json, 1);
}
