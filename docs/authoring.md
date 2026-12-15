# Writing a Loris Metrics template

A template decides how a chart looks. Users pick one in the chart editor, choose a webhook's fields in
its settings, and the app draws its card with the chart's data and the board's view.

## The folder

```
my-card/
├── template.json      ← read by Loris Metrics: name, version, kind, settings, queries, default rules
├── README.md          ← read: shown on the template's Overview tab
├── icon.svg           ← read: .svg or .png
├── src/render.ts      not read: your source (code templates)
├── card.yaml          not read: your source (layout templates)
├── fixtures/*.json    not read: sample data for test and preview
└── dist/              ← read: the build output, committed
    └── render.js  or  card.json
```

Everything else in the repository (tests, tooling, other folders) is never read. A repository may hold
many templates, each in its own folder.

## template.json

| Field | Notes |
| :--- | :--- |
| `name`, `version`, `kind` | 1–60 characters; `MAJOR.MINOR.PATCH` (a version is published once); `layout` or `code` |
| `description`, `tags`, `license` | up to 500 characters; up to 5 lower-case tags; up to 60 characters |
| `icon`, `readme` | paths in the folder, outside `dist/` |
| `publisher.code` | your publisher code from the app |
| `dist`, `entry` | the build folder; `card.json` for layout, `render.js` for code |
| `config` | a JSON Schema (`type: object`) of the settings a user fills in |
| `queries` | the data the card needs, by name |
| `alerts` | up to 10 default alert rules, created switched off |

### Settings (`config`)

A plain JSON Schema object. A property with `x-lm-field` is a field picker:
`{"x-lm-field": {"types": ["double", "int"]}}` (types: `double`, `int`, `timestamp`, `text`, `bool`).
Arrays of objects (`items`) let users add several entries, such as one per field.

### Queries

```json
"queries": {
  "now":   { "fields": [{ "$": "config.field" }], "agg": "last", "interval": "view" },
  "trend": { "fields": [{ "$": "config.field" }], "agg": "view", "interval": "view", "range": "view" },
  "day":   { "fields": [{ "$": "config.errors" }], "agg": "max", "interval": "1h", "range": "24h" }
}
```

Each of `agg` (`first`, `last`, `min`, `max`, `mean`, `median`, `p75`, `p95`, `p99`), `interval` (`15s` to
`1d`) and `range` (`1h` to `30d`) follows the board's view (`"view"` or left out), is fixed, or, for
`interval`, sets a floor: `{"view": true, "min": "1h"}`. A chart whose query differs from the board's view
is labelled ("max · 1h"). The server aggregates; the app never downloads raw history.

Each field of a query arrives as `{series, start, step, first, last, min, max, mean}`: `series` holds one
value per bucket, oldest first, `null` where nothing was pushed.

## Layout templates

The card is JSON (write YAML if you prefer: `card.yaml` builds to `dist/card.json`). A binding is
`{"$": "path", "format": {...}, "thresholds": [...]}`. Paths start with `config`, `item` (inside `each`),
`meta`, `alerts` or a query name: `now[config.field].last`, `trend[item.field].series`.

## Code templates

```ts
import { card, chart, defineRender, round, stack, stat, sum } from '@lorismetrics/template-sdk';

type Config = { errors: string; requests: string; slo: number };

export default defineRender<Config>((config, data) => {
  const day = data.day ?? {};
  const errors = sum(day[config.errors]?.series ?? []);
  const requests = sum(day[config.requests]?.series ?? []);
  const ok = requests ? round(100 * (1 - errors / requests), 2) : null;
  return card([
    stack([
      stat({ label: 'Success, 24 h', value: ok, unit: '%', size: 'xl', color: ok !== null && ok < config.slo ? 'critical' : 'ok' }),
      chart({ kind: 'bar', height: 48, series: [{ data: day[config.errors]?.series ?? [], color: 'critical' }] }),
    ]),
  ]);
});
```

`render(config, data, view)` gets the settings (with defaults applied), `data` (one entry per query, plus
`alerts` and `meta`) and `view.asOf` (now, or the time-travel moment). It must return a card. It runs:

- on the user's device, in QuickJS, once per data update and only for cards on screen;
- with no network, storage, timers or imports: `lm-template build` bundles everything into one module;
- with 50 ms, 16 MB and 128 KB of output per render (`runTemplate` uses the same limits).

A render that throws, runs too long or returns a card the app cannot show draws an error on that chart
only.

## Elements

| Element | Properties |
| :--- | :--- |
| `columns` | `columns: [{body, weight?, align?}]`, `gap`, `minColumnWidth` (wrap), `collapseBelow`; or `each` + `column` |
| `stack` | `body`, `gap`; or `each` + `body` |
| `stat` | `value`, `label`, `unit`, `color`, `size` (`s`, `m`, `l`, `xl`), `trend` (number or text), `sublabel` |
| `text` | `text`, `style` (`title`, `body`, `caption`), `color`, `align` |
| `badge` | `text`, `color` |
| `chart` | `kind` (`line`, `area`, `bar`, `step`, `sparkline`), `series: [{data, color?, label?}]`, `height` (or `"fill"`), `yAxis: {unit, min, max}`, `alerts` |
| `gauge`, `progress` | `value`, `min`, `max`, `label`, `color` (gauge: `unit`) |
| `statusGrid` | `items: [{label, color}]` |
| `table` | `columns: [label]`, `rows: [[cell]]` |
| `divider`, `spacer`, `icon` | `spacer.size`; `icon.name`, `icon.color`, `icon.size` |

Colours: `ok`, `warning`, `critical`, `info`, `muted`, `accent`, `text`, `textMuted`, and `red`, `orange`,
`yellow`, `green`, `teal`, `blue`, `purple`, `pink`, `gray`. A card has at most 200 elements, 8 levels deep.

## Default alert rules

Plain data, created switched off on each new chart; the user turns on the ones they want.

```json
{ "key": "high", "name": "High", "field": { "$": "config.field" }, "mode": "push",
  "comparison": "above", "threshold": { "$": "config.warn", "default": 80 }, "severity": "warning" }
```

## Fixtures, test and preview

`fixtures/*.json` give settings and sample series per query:

```json
{ "config": { "errors": "errors", "requests": "requests" },
  "data": { "day": { "errors": [3, 0, 12], "requests": [900, 1020, 1100] } },
  "step": 3600 }
```

`lm-template test` draws the card for each fixture with the app's engine and limits. `--check-dist` also
fails when the committed `dist/` differs from a fresh build (use it in CI). `lm-template preview` prints the
drawn card as an outline.

### In the browser

```bash
npx lm-template preview my-template --web
# or, with pnpm:
pnpm exec lm-template preview my-template --web
```

builds the template, serves it from your computer and opens the preview page of the Loris Metrics web app,
which draws it with the app's own renderer: pick a fixture, Phone or Wide, Light or Dark. Saving a source
file or a fixture rebuilds it and the page redraws within a second; a build error shows on the page. You
need no Loris Metrics account.

- Nothing is uploaded: the page reads the template from `127.0.0.1` and draws it in your browser tab.
- The server listens on `127.0.0.1` port 8080 (`--port` for another), under a random path that changes
  every run, and answers only the web app. Stop it with Ctrl-C.
- Your browser may ask whether app.lorismetrics.com may reach devices on your computer or local network:
  allow it for the preview to connect.
- `--app http://localhost:8081` uses a web app you run yourself, `--port 9000` serves on another port (if
  8080 is taken, the command says so), and `--no-open` prints the address instead of opening it.

## Publishing

1. Bump `version` in `template.json`, run `lm-template build`, commit `dist/`.
2. Tag `<folder>@<version>` and push.
3. In Loris Metrics: Gallery → My templates → Publish from GitHub (repository, folder, tag).

Loris Metrics pins the commit, copies the served files and checks them. You can use the version on your
own charts at once. To list it in the Gallery for everyone (Pro and up), choose Request listing: Loris
Studio reviews each listed version before other people get it.
