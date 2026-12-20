import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { init } from '../commands.js';
import { appOrigin, DEFAULT_PORT, serve, type Served } from '../serve.js';

const APP = 'https://app.lorismetrics.com';

function get(port: number, path: string, headers: Record<string, string> = {}, method = 'GET') {
  return new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }>((ok, fail) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => ok({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', fail);
    req.end();
  });
}

describe('preview --web server', () => {
  let dir: string;
  let s: Served;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'lm-serve-'));
    await init(join(dir, 't'), { kind: 'code', name: 'Served' }, () => {});
    s = await serve(join(dir, 't'), { open: false, port: 0 }, () => {});
  }, 30_000);
  afterAll(async () => {
    await s.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('serves the document and fixtures at the token path, to the app origin', async () => {
    const r = await get(s.port, `/${s.token}/preview.json`, { origin: APP });
    expect(r.status).toBe(200);
    expect(r.headers['access-control-allow-origin']).toBe(APP);
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    const b = JSON.parse(r.body);
    expect(b.format).toBe(1);
    expect(b.problem).toBeNull();
    expect(b.doc.manifest).toMatchObject({ name: 'Served', kind: 'code', entry: 'dist/render.js', samples: ['fixtures/sample.json'] });
    expect(b.doc.code).toContain('export');
    expect(b.fixtures[0]).toMatchObject({ name: 'sample.json', fixture: { title: 'Sample' } });
    expect(s.url).toBe(`${APP}/dev/preview?src=${encodeURIComponent(`http://127.0.0.1:${s.port}/${s.token}/`)}`);
  });

  it('answers nothing else', async () => {
    expect((await get(s.port, `/${s.token}/../template.json`)).status).toBe(404);
    expect((await get(s.port, '/template.json')).status).toBe(404);
    expect((await get(s.port, `/wrong-token/preview.json`)).status).toBe(404);
    expect((await get(s.port, `/${s.token}/preview.json`, {}, 'POST')).status).toBe(405);
  });

  it('refuses other origins and other host names', async () => {
    const other = await get(s.port, `/${s.token}/preview.json`, { origin: 'https://evil.example' });
    expect(other.status).toBe(403);
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
    expect((await get(s.port, `/${s.token}/preview.json`, { host: `rebind.example:${s.port}` })).status).toBe(421);
  });

  it('answers the private network preflight for the app only', async () => {
    const r = await get(s.port, `/${s.token}/preview.json`, { origin: APP, 'access-control-request-private-network': 'true', 'access-control-request-method': 'GET' }, 'OPTIONS');
    expect(r.status).toBe(204);
    expect(r.headers['access-control-allow-private-network']).toBe('true');
  });

  it('reports a broken build as the problem and recovers', async () => {
    await writeFile(join(dir, 't', 'src', 'render.ts'), 'export default (() => {');
    await new Promise((r) => setTimeout(r, 1500));
    const bad = JSON.parse((await get(s.port, `/${s.token}/preview.json`)).body);
    expect(bad.problem).toBeTruthy();
    expect(bad.doc).toBeNull();
    await writeFile(join(dir, 't', 'src', 'render.ts'), "export default () => ({ body: [{ type: 'text', text: 'fixed' }] });\n");
    await new Promise((r) => setTimeout(r, 1500));
    const good = JSON.parse((await get(s.port, `/${s.token}/preview.json`)).body);
    expect(good.problem).toBeNull();
    expect(good.doc.code).toContain('fixed');
    expect(good.revision).not.toBe(bad.revision);
  }, 15_000);

  it('uses the port asked for, and says so when it is taken', async () => {
    const t = await serve(join(dir, 't'), { open: false, port: s.port }, () => {}).catch((e: Error) => e);
    expect(t).toBeInstanceOf(Error);
    expect((t as Error).message).toBe(`port ${s.port} is in use on 127.0.0.1: pick another with --port`);
  });

  it('defaults to port 8080', () => {
    expect(DEFAULT_PORT).toBe(8080);
  });

  it('takes an http(s) app origin only', () => {
    expect(appOrigin('http://localhost:8081/x')).toBe('http://localhost:8081');
    expect(() => appOrigin('file:///etc')).toThrow();
    expect(() => appOrigin('nope')).toThrow();
  });
});
