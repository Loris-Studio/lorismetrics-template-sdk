# @lorismetrics/card

The card engine of [Loris Metrics](https://lorismetrics.com): the card format's types, validation,
bindings and expansion, and the queries a card asks for. It is the same code the app uses to draw a
template's card, so a check that passes here passes on the phone. Plain TypeScript, no dependencies.

Most template authors want [`@lorismetrics/template-sdk`](https://www.npmjs.com/package/@lorismetrics/template-sdk)
and the [`lm-template`](https://www.npmjs.com/package/@lorismetrics/cli) CLI instead.

```ts
import { validateCard, expandCard } from '@lorismetrics/card';
```

Source, the card schema and the authoring guide: [https://github.com/Loris-Studio/lorismetrics-template-sdk](https://github.com/Loris-Studio/lorismetrics-template-sdk). MIT.
