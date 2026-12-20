// lm-template preview --web: serves one template folder to the web app's preview page
// (app.lorismetrics.com/dev/preview), which draws it with the app's own renderer.
//
// The server is reachable from this machine only and answers one thing: GET /<token>/preview.json, the
// template's document (as Loris Metrics stores it) with its fixtures. No path in the URL names a file,
// so nothing else on the disk can be asked for. Each run makes a new random token. Host is checked
// (DNS rebinding), and CORS headers go to the app's origin only.
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, watch, type FSWatcher } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, relative, sep } from 'node:path';

import { build, readSource, validate, type Log } from './commands.js';

export const DEFAULT_APP = 'https://app.lorismetrics.com';
export const DEFAULT_PORT = 8080;

/** What the CLI serves; the page checks it again, since anything may answer on a local port. */
export const SERVE_LIMITS = { fixtures: 20, fixtureBytes: 256 * 1024 };

export type Served = { url: string; port: number; token: string; close: () => Promise<void> };

type Bundle = { format: 1; revision: string; problem: string | null; doc: unknown; fixtures: { name: string; fixture: unknown }[] };

/** The app's origin from --app: http(s), no path. */
export function appOrigin(app: string): string {
  let u: URL;
  try {
    u = new URL(app);
  } catch {
    throw new Error(`--app is not a URL: ${app}`);
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('--app must be an http or https address');
  return u.origin;
}

/** The template's document as the app reads it, or the reason it cannot be drawn. */
async function readBundle(dir: string, buildError: string | null): Promise<Omit<Bundle, 'revision' | 'format'>> {
  const fixtures = await readFixtures(dir);
  if (buildError) return { problem: buildError, doc: null, fixtures };
  try {
    const s = await validate(dir, () => {});
    const entry = await readFile(join(dir, s.dist, s.entry), 'utf8');
    const manifest = {
      name: s.name,
      version: s.version,
      kind: s.kind,
      description: s.description,
      tags: s.tags,
      license: s.license,
      minAppVersion: s.minAppVersion,
      entry: s.kind === 'code' ? `${s.dist}/${s.entry}` : undefined,
      samples: s.samples,
    };
    const doc = {
      manifest,
      config: s.config,
      queries: s.queries,
      ...(s.kind === 'code' ? { code: entry } : { card: JSON.parse(entry) }),
      ...(s.alerts?.length ? { alerts: s.alerts } : {}),
    };
    return { problem: null, doc, fixtures };
  } catch (e) {
    return { problem: (e as Error).message, doc: null, fixtures };
  }
}

async function readFixtures(dir: string): Promise<Bundle['fixtures']> {
  const fdir = join(dir, 'fixtures');
  const found = existsSync(fdir) ? (await readdir(fdir)).filter((n) => n.endsWith('.json')).sort().map((n) => `fixtures/${n}`) : [];
  // The samples template.json names come first, in its order (the Preview in the app opens on the first).
  const samples = await readSource(dir).then((s) => s.samples ?? [], () => [] as string[]);
  const names = [...samples, ...found.filter((n) => !samples.includes(n))].slice(0, SERVE_LIMITS.fixtures);
  const out: Bundle['fixtures'] = [];
  for (const rel of names) {
    const path = join(dir, rel);
    const st = await stat(path).catch(() => null);
    if (!st || st.size > SERVE_LIMITS.fixtureBytes) continue;
    try {
      const name = rel.startsWith('fixtures/') && !rel.slice(9).includes('/') ? rel.slice(9) : rel;
      out.push({ name, fixture: JSON.parse(await readFile(path, 'utf8')) });
    } catch {
      // A fixture that is not JSON is left out; `lm-template test` reports it.
    }
  }
  return out;
}

/** Files whose change needs a new build (the rest only change what is served). */
const needsBuild = (rel: string) => rel === 'template.json' || rel === 'card.yaml' || rel === 'card.json' || rel.startsWith('src' + sep);

export async function serve(dir: string, opts: { app?: string; port?: number; open?: boolean }, log: Log): Promise<Served> {
  const origin = appOrigin(opts.app ?? DEFAULT_APP);
  const token = randomBytes(16).toString('base64url');
  const s0 = await validate(dir, () => {}).catch(() => null);
  const distDir = s0?.dist ?? 'dist';

  let buildError: string | null = null;
  const rebuild = async () => {
    try {
      await build(dir);
      buildError = null;
    } catch (e) {
      buildError = (e as Error).message;
    }
  };
  await rebuild();
  if (buildError) log(`✗ ${buildError}`);

  let cached: Bundle | null = null;
  const bundle = async (): Promise<Bundle> => {
    if (cached) return cached;
    const b = await readBundle(dir, buildError);
    const revision = createHash('sha256').update(JSON.stringify(b)).digest('hex').slice(0, 16);
    cached = { format: 1, revision, ...b };
    return cached;
  };

  // Watch the folder: a source change rebuilds; any other change is served on the next poll.
  let timer: NodeJS.Timeout | null = null;
  let changedSource = false;
  let watcher: FSWatcher | null = null;
  try {
    watcher = watch(dir, { recursive: true }, (_event, file) => {
      if (!file) return;
      const rel = String(file);
      if (rel.startsWith(distDir + sep) || rel.startsWith('node_modules') || rel.startsWith('.git')) return;
      changedSource ||= needsBuild(rel);
      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => {
        timer = null;
        if (changedSource) {
          changedSource = false;
          await rebuild();
          log(buildError ? `✗ ${buildError}` : `✓ rebuilt (${rel})`);
        }
        cached = null;
      }, 200);
    });
  } catch {
    log('(this system cannot watch the folder: restart the preview after a change)');
  }

  let port = 0;
  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      res.statusCode = 500;
      res.end();
    });
  });

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    // DNS rebinding: a page on another name that resolves to 127.0.0.1 sends its own Host.
    const host = req.headers.host ?? '';
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return end(res, 421);
    const reqOrigin = req.headers.origin;
    if (reqOrigin !== undefined && reqOrigin !== origin) return end(res, 403);
    if (reqOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    if (req.url !== `/${token}/preview.json`) return end(res, 404);
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET');
      res.setHeader('Access-Control-Max-Age', '600');
      // Chrome's preflight for a public site reaching the local machine.
      if (req.headers['access-control-request-private-network']) res.setHeader('Access-Control-Allow-Private-Network', 'true');
      return end(res, 204);
    }
    if (req.method !== 'GET') return end(res, 405);
    const body = JSON.stringify(await bundle());
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(body);
  };

  const wanted = opts.port ?? DEFAULT_PORT;
  await new Promise<void>((ok, fail) => {
    server.once('error', (e: NodeJS.ErrnoException) => {
      watcher?.close();
      if (e.code === 'EADDRINUSE') fail(new Error(`port ${wanted} is in use on 127.0.0.1: pick another with --port`));
      else if (e.code === 'EACCES') fail(new Error(`port ${wanted} needs other permissions: pick another with --port`));
      else fail(e);
    });
    server.listen(wanted, '127.0.0.1', () => ok());
  });
  port = (server.address() as AddressInfo).port;
  const src = `http://127.0.0.1:${port}/${token}/`;
  const url = `${origin}/dev/preview?src=${encodeURIComponent(src)}`;

  log(`Preview: ${url}`);
  log(`Watching ${relative(process.cwd(), dir) || '.'} for changes. Ctrl-C to stop.`);
  if (opts.open !== false) openBrowser(url);

  return {
    url,
    port,
    token,
    close: () =>
      new Promise((ok) => {
        watcher?.close();
        if (timer) clearTimeout(timer);
        server.closeAllConnections();
        server.close(() => ok());
      }),
  };
}

function end(res: ServerResponse, status: number) {
  res.statusCode = status;
  res.end();
}

/** Opens the address in the default browser; the address is printed anyway. */
function openBrowser(url: string) {
  const [cmd, args] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['explorer.exe', [url]]
        : process.env.WSL_DISTRO_NAME
          ? ['explorer.exe', [url]]
          : ['xdg-open', [url]];
  try {
    const child = spawn(cmd, args as string[], { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    // No opener: the printed address is enough.
  }
}
