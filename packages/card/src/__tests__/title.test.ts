import { describe, it, expect } from 'vitest';
import { chartTitle } from '../title.js';

describe('chartTitle', () => {
  it('prefers the title, then the label', () => {
    expect(chartTitle({ title: 'CPU and memory', label: 'CPU', field: 'cpu' })).toBe('CPU and memory');
    expect(chartTitle({ title: '  ', label: 'Latency', field: 'latency_ms' })).toBe('Latency');
  });

  it('names up to three items, then counts the rest', () => {
    expect(chartTitle({ items: [{ field: 'humidity', label: 'Humidity' }] })).toBe('Humidity');
    expect(chartTitle({ items: [{ label: 'CPU' }, { field: 'mem' }, { label: 'Disk' }, { label: 'Temp' }, { label: 'Load' }] })).toBe('CPU, mem, Disk +2');
  });

  it('falls back to the field, then to the fallback', () => {
    expect(chartTitle({ kind: 'line', field: 'cpu' })).toBe('cpu');
    expect(chartTitle({ items: [] })).toBe('Chart');
    expect(chartTitle(null, 'Untitled')).toBe('Untitled');
  });
});
