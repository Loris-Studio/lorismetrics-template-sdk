#!/usr/bin/env node
// lm-template <command> [folder] [options]
import { resolve } from 'node:path';

import { SourceError } from '@lorismetrics/template-sdk';

import { build, checkDist, init, preview, test, validate } from './commands.js';
import { serve } from './serve.js';

const HELP = `lm-template: create, check, build, test and preview Loris Metrics templates.

Usage: lm-template <command> [folder] [options]   (folder: the one holding template.json, default .)

  init <folder> [--kind layout|code] [--name "Name"] [--publisher lmp_…]   a new template folder
  build [folder]                 card.yaml → dist/card.json, or src/render.ts → dist/render.js
  validate [folder]              the checks Loris Metrics runs when it fetches a version
  test [folder] [--check-dist]   draw the card for every fixtures/*.json (and compare dist/ with a fresh build)
  preview [folder] [--fixture name]   print the drawn card as an outline
  preview [folder] --web [--app URL] [--port N (8080)] [--no-open]
                                 draw it in the browser with the app's renderer, redrawn on every change

Publishing: bump version in template.json, build, commit dist/, tag <folder>@<version>, push,
then in Loris Metrics: Gallery → My templates → Publish from GitHub.`;

const log = (line: string) => console.log(line);

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  const flags = new Map<string, string | true>();
  const args: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a.startsWith('--')) {
      const next = rest[i + 1];
      if (next !== undefined && !next.startsWith('--') && ['--kind', '--name', '--publisher', '--fixture', '--app', '--port'].includes(a)) {
        flags.set(a.slice(2), next);
        i++;
      } else flags.set(a.slice(2), true);
    } else args.push(a);
  }
  const dir = resolve(args[0] ?? '.');
  const str = (k: string) => (typeof flags.get(k) === 'string' ? (flags.get(k) as string) : undefined);
  switch (cmd) {
    case 'init': {
      if (!args[0]) throw new Error('init needs a folder');
      const kind = str('kind') ?? 'layout';
      if (kind !== 'layout' && kind !== 'code') throw new Error('--kind is layout or code');
      await init(dir, { kind, name: str('name'), publisher: str('publisher') }, log);
      return 0;
    }
    case 'build': {
      const files = await build(dir);
      files.forEach((f) => log(`built ${f}`));
      await validate(dir, log);
      return 0;
    }
    case 'validate':
      await validate(dir, log);
      log('✓ valid');
      return 0;
    case 'test':
      await validate(dir, log);
      if (flags.has('check-dist')) {
        await checkDist(dir);
        log('✓ dist/ is a fresh build');
      }
      log(`✓ ${await test(dir, log)} fixtures`);
      return 0;
    case 'preview': {
      if (!flags.has('web')) {
        await preview(dir, str('fixture'), log);
        return 0;
      }
      const port = str('port') !== undefined ? Number(str('port')) : undefined;
      if (port !== undefined && !(Number.isInteger(port) && port > 0 && port < 65536)) throw new Error('--port is a number from 1 to 65535');
      const served = await serve(dir, { app: str('app'), port, open: !flags.has('no-open') }, log);
      await new Promise<void>((done) => {
        const stop = () => void served.close().then(done);
        process.once('SIGINT', stop);
        process.once('SIGTERM', stop);
      });
      return 0;
    }
    case undefined:
    case 'help':
    case '--help':
      log(HELP);
      return 0;
    default:
      console.error(`unknown command "${cmd}"\n\n${HELP}`);
      return 2;
  }
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof SourceError ? `✗ ${e.message}` : `✗ ${(e as Error).message ?? String(e)}`);
    process.exit(1);
  },
);
