# @lorismetrics/template-sdk

Write templates for [Loris Metrics](https://lorismetrics.com): card builders, `defineRender` for code
templates, the server's `template.json` checks, and `runTemplate` to draw a template against sample data
in the same QuickJS sandbox and limits as the app (`@lorismetrics/template-sdk/test`).

```ts
import { defineRender, card, stat } from '@lorismetrics/template-sdk';

// template.json declares a field setting `field` and a query `now` (agg last on config.field)
export default defineRender<{ field: string }>((config, data) =>
  card([stat({ label: 'Now', value: data.now?.[config.field]?.last ?? null, size: 'l' })]),
);
```

Start a template with `npx @lorismetrics/cli init my-template` (with pnpm: `pnpm dlx @lorismetrics/cli init my-template`). The
[authoring guide](https://github.com/Loris-Studio/lorismetrics-template-sdk/blob/main/docs/authoring.md) covers the folder, `template.json`, bindings and
publishing from GitHub; [Loris-Studio/lorismetrics-templates](https://github.com/Loris-Studio/lorismetrics-templates)
has four templates to copy. MIT.
