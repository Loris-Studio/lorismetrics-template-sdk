// Applies a template config schema's defaults to a chart config (stored configs may omit them).
import type { Json, JsonObject } from './types.js';

export function withDefaults(schema: JsonObject | undefined, value: Json | undefined): Json | undefined {
  if (!schema) return value;
  if (value === undefined && schema.default !== undefined) return schema.default;
  if (schema.type === 'object' && schema.properties && typeof schema.properties === 'object') {
    const obj: JsonObject = value && typeof value === 'object' && !Array.isArray(value) ? { ...value } : {};
    for (const [k, sub] of Object.entries(schema.properties as Record<string, JsonObject>)) {
      const v = withDefaults(sub, obj[k]);
      if (v !== undefined) obj[k] = v;
    }
    return obj;
  }
  if (schema.type === 'array' && Array.isArray(value) && schema.items && typeof schema.items === 'object') {
    return value.map((e) => withDefaults(schema.items as JsonObject, e) ?? e);
  }
  return value;
}
