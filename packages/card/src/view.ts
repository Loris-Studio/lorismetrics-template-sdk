// Interval, function and window helpers.
import { INTERVALS, WINDOWS, type Interval, type Window } from './types.js';

export const INTERVAL_SECONDS: Record<Interval, number> = {
  '15s': 15, '30s': 30, '1m': 60, '15m': 900, '30m': 1800, '1h': 3600, '6h': 21600, '12h': 43200, '1d': 86400,
};
export const WINDOW_SECONDS: Record<Window, number> = {
  '1h': 3600, '6h': 21600, '24h': 86400, '7d': 604800, '30d': 2592000,
};

/** The server's per-request bucket cap (query.max-buckets). */
export const MAX_BUCKETS = 1500;

export function bucketCount(window: Window, interval: Interval): number {
  return Math.ceil(WINDOW_SECONDS[window] / INTERVAL_SECONDS[interval]);
}

/** 15s and 30s: only a Tier 3 webhook has them (every push of its last hour). */
export const subMinute = (interval: string): boolean => interval === '15s' || interval === '30s';

/**
 * Whether a window and interval may go together: under the cap, and a sub-minute interval only with the
 * 1h window (beyond its last hour a Tier 3 webhook keeps one push a minute).
 */
function fits(window: Window, interval: Interval): boolean {
  return (!subMinute(interval) || window === '1h') && bucketCount(window, interval) <= MAX_BUCKETS;
}

/** Intervals a board may pair with window: under the cap, and 15s and 30s only with a Tier 3 chart and the 1h window. */
export function intervalsFor(window: Window, realtime = false): Interval[] {
  return INTERVALS.filter((i) => (!subMinute(i) || realtime) && fits(window, i));
}

/** Windows a board may pair with interval. */
export function windowsFor(interval: Interval): Window[] {
  return WINDOWS.filter((w) => fits(w, interval));
}

/** The finest interval at or above `interval` that fits `window` under the cap (15s and 30s only on 1h). */
export function fitInterval(window: Window, interval: Interval): Interval {
  const start = INTERVALS.indexOf(interval);
  for (let i = start; i < INTERVALS.length; i++) {
    if (fits(window, INTERVALS[i])) return INTERVALS[i];
  }
  return '1d';
}

export function maxInterval(a: Interval, b: Interval): Interval {
  return INTERVAL_SECONDS[a] >= INTERVAL_SECONDS[b] ? a : b;
}
