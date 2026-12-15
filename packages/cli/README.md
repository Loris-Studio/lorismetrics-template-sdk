# @lorismetrics/cli

`lm-template`, the command line for [Loris Metrics](https://lorismetrics.com) templates.

```bash
npx @lorismetrics/cli init my-template            # a layout template; --kind code for a code template
npx lm-template build my-template                 # card.yaml → dist/card.json, src/render.ts → dist/render.js
npx lm-template test my-template --check-dist     # validate, draw every fixture, check dist/ is fresh
npx lm-template preview my-template --fixture x   # print the drawn card as a tree
npx lm-template preview my-template --web         # draw it in the browser with the app's renderer, live
```

Loris Metrics reads only `template.json`, its README and icon, and `dist/`; commit `dist/`, tag, and
publish the folder from the app. See the [authoring guide](https://github.com/Loris-Studio/lorismetrics-template-sdk/blob/main/docs/authoring.md). MIT.
