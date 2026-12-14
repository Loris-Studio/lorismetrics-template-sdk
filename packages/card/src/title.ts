// A chart's name for headers and menus. Charts have no name of their own: the config's title, if any,
// else what the chart shows, read from the keys the first-party templates use (a field's label, or its
// items' labels), else the field itself.

const MAX_NAMES = 3;

const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** "CPU and memory"; "Latency"; "CPU, Memory, Disk +2"; "cpu"; or `fallback`. */
export function chartTitle(config: unknown, fallback = 'Chart'): string {
  if (!config || typeof config !== 'object') return fallback;
  const c = config as Record<string, unknown>;
  const own = text(c.title) ?? text(c.label);
  if (own) return own;
  if (Array.isArray(c.items)) {
    const names = c.items.flatMap((i) => {
      const item = (i && typeof i === 'object' ? i : {}) as Record<string, unknown>;
      const name = text(item.label) ?? text(item.field);
      return name ? [name] : [];
    });
    if (names.length) {
      const more = names.length - MAX_NAMES;
      return names.slice(0, MAX_NAMES).join(', ') + (more > 0 ? ` +${more}` : '');
    }
  }
  return text(c.field) ?? fallback;
}
