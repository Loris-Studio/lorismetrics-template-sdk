# Loris Metrics template SDK

Write templates for [Loris Metrics](https://lorismetrics.com): the cards that draw a webhook's metrics on
a board. A template lives in a folder of a public GitHub repository. Loris Metrics reads only its
`template.json`, README, icon and built `dist/` folder at one commit, and nothing else.

| Package | What it is |
| :--- | :--- |
| [`@lorismetrics/card`](packages/card) | The card format and engine (bindings, queries, defaults, expansion, validation). The app draws cards with this same package, so a preview matches the phone. |
| [`@lorismetrics/template-sdk`](packages/template-sdk) | Card builders and `defineRender` for code templates, `template.json` types and checks, and `runTemplate` (from `@lorismetrics/template-sdk/test`) for tests. |
| [`@lorismetrics/cli`](packages/cli) | `lm-template`: `init`, `build`, `validate`, `test`, `preview`. |

The schemas are in [`schema/`](schema): [`template.v1.json`](schema/template.v1.json) for `template.json`
(also at `https://lorismetrics.com/schema/template.v1.json`) and [`card.v1.json`](schema/card.v1.json).
The authoring guide is [`docs/authoring.md`](docs/authoring.md). Example templates, and the folder layout
to copy, are in [Loris-Studio/lorismetrics-templates](https://github.com/Loris-Studio/lorismetrics-templates).

## Quick start

```bash
npm i -D @lorismetrics/cli @lorismetrics/template-sdk
npx lm-template init templates/my-card --kind code --publisher lmp_xxxxxxxxxx
npx lm-template build templates/my-card
npx lm-template test templates/my-card
npx lm-template preview templates/my-card
```

With pnpm (no npm or npx needed):

```bash
pnpm add -D @lorismetrics/cli @lorismetrics/template-sdk
pnpm exec lm-template init templates/my-card --kind code --publisher lmp_xxxxxxxxxx
pnpm exec lm-template build templates/my-card
pnpm exec lm-template test templates/my-card
pnpm exec lm-template preview templates/my-card
```

Your publisher code is in Loris Metrics under Gallery → My templates. It shows the folder is yours; it is
not a secret.

To publish: bump `version` in `template.json`, build, commit `dist/`, tag `<folder>@<version>` (for example
`my-card@1.0.0`), push, then in Loris Metrics choose Gallery → My templates → Publish from GitHub.

## Two kinds of template

- **Layout**: the card is data (`card.yaml` or `card.json`, built to `dist/card.json`) with bindings such as
  `{"$": "now[config.field].last"}` that the app fills in. No code runs.
- **Code**: `src/render.ts` exports `render(config, data, view)`, built into one module, `dist/render.js`.
  The app runs it on the user's device in a QuickJS sandbox with no network, storage, timers or imports,
  50 ms and 16 MB per render. Queries and default alert rules stay data in `template.json`: the server
  reads them and never runs template code.

## Developing this repository

```bash
pnpm install
pnpm build && pnpm typecheck && pnpm test
```

Releases: a tag `v<version>` publishes the three packages to npm (`.github/workflows/release.yml`).

MIT licensed.

## Releasing

1. Set the same `version` in the three `packages/*/package.json` (dependencies between them are
   `workspace:^`, written as `^<version>` when packed).
2. Commit, tag `v<version>` and push the tag. `release.yml` builds, tests, checks the tag against the
   versions, and publishes the three packages to npm through npm's trusted publishing (no token).
