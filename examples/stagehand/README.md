# Stagehand example

Solve reCAPTCHA v2 inside a [Stagehand](https://stagehand.dev) workflow
through DeathByCaptcha. Stagehand v3 drives the browser with natural
language and code over its own page object; the example keeps the model
on navigation and reading, and puts the solve in a deterministic helper
over `stagehand.context.pages()[0]`.

It is an example to copy, not a published package: nothing here is
installed on npm.

## Files

| File | What it is |
| --- | --- |
| `solver.js` | the solvers and page helpers: promises over the official client, testable without a model or a browser |
| `run.js` | the Playwright runner for the tested half — no model, no key |
| `agent.js` | the Stagehand agent script; needs a model provider key |
| `README.md` | this file |

## What is tested and what needs your key

The split is deliberate, the same way the Crawl4AI guide documents its
LLM strategies without spending on a model:

- **Tested here, live**: reading `data-sitekey` off the page, solving
  type 4, writing the token into `#g-recaptcha-response`, firing the
  events and the widget callback, submitting the form and checking the
  page's own success element. `run.js` and the integration test drive
  it with Playwright against Google's own reCAPTCHA v2 demo; CI runs it
  with the DeathByCaptcha credentials, no other secret.
- **Documented, needs your model key**: the Stagehand agent loop in
  `agent.js`. The script and the pinned API are in the repository; the
  run itself needs an LLM provider key and is not in CI.

## Setup

```bash
npm install
npx playwright install chromium
export DBC_USERNAME=your_username
export DBC_PASSWORD=your_password
# or: export DBC_AUTHTOKEN=your_authtoken
```

The Stagehand half also needs `OPENAI_API_KEY` for the default model
(`gpt-4.1-mini`); set `DBC_STAGEHAND_MODEL` to another model name and
configure its provider key instead.

## Run the tested half

```bash
node examples/stagehand/run.js
```

It opens Google's reCAPTCHA v2 demo (the vendor's own page, not a third
party's production site), solves it, submits it and exits zero only
when the page shows `.recaptcha-success` and no refusal wording. The
token is never printed. To point it at another challenge page set
`DBC_STAGEHAND_URL`; the submit button and success selector are the
demo's (`#recaptcha-demo-submit` and `.recaptcha-success`).

## Run the Stagehand agent

```bash
OPENAI_API_KEY=your_key node examples/stagehand/agent.js
```

`agent.js` initialises Stagehand with `env: "LOCAL"` and the model in
`DBC_STAGEHAND_MODEL` (default `gpt-4.1-mini`), takes the page as
`stagehand.context.pages()[0]`, calls the same
`solveAndInjectRecaptchaV2(page, solver)` helper, submits the form in
code, and only after the page has accepted the token asks the model to
read the confirmation with `stagehand.extract()`. Set
`DBC_STAGEHAND_HEADLESS=false` to watch the browser.

The constructor block, with the key read from the environment by
Stagehand, never written into the file:

```javascript
const { Stagehand } = require('@browserbasehq/stagehand');

const stagehand = new Stagehand({
  env: 'LOCAL',
  verbose: 0,
  model: process.env.DBC_STAGEHAND_MODEL || 'gpt-4.1-mini',
  localBrowserLaunchOptions: {
    headless: process.env.DBC_STAGEHAND_HEADLESS !== 'false',
  },
});

await stagehand.init();
try {
  const page = stagehand.context.pages()[0]
    || await stagehand.context.newPage();
  // navigate, solve, submit and check in code, then extract with the model
} finally {
  await stagehand.close();
}
```

The key point is the split over the page:

```js
const page = stagehand.context.pages()[0];
await page.goto('https://www.google.com/recaptcha/api2/demo');

const { sitekey, tokenLength } = await solveAndInjectRecaptchaV2(page, solver);
await page.locator('#recaptcha-demo-submit').click();
await page.waitForSelector('.recaptcha-success', { timeout: 30000 });

// The token has been submitted and the page changed: the model can read it again.
const { extraction } = await stagehand.extract(
  'read the confirmation message shown on the page'
);
```

`stagehand.act()` and `stagehand.extract()` send page text and
screenshots to the model, and the injected token is in the response
field until the form is submitted. Do not call either one between
injecting and submitting: submit in code, wait for the page's own
success signal, then resume the model. The token is an argument of
`page.evaluate()`, never part of the printed output, and it is gone from
the page before the model reads it again.

## Version

The example depends on **Stagehand v3** (`@browserbasehq/stagehand`
`^3.7.5`): it runs on Node 20.19 or newer as well as Node 22 and 24,
which is what this repository's unit jobs run. Stagehand v4 requires
Node 22.18 or newer. The upstream README recommends the latest patched
Node 24 for production use of v3; CI for the live half runs on Node 24.

## The IP rule

reCAPTCHA tokens are bound to the page URL and the address that solved
them. The demo is a plain reCAPTCHA v2 token, so no proxy is required;
for an IP-bound challenge pass the same proxy to the browser and to the
service. Do not send a token solved from another address.

## Limitations

- The widget must be **reCAPTCHA v2** (`data-sitekey` on the page,
  `#g-recaptcha-response` in the form). v3 and Turnstile have their own
  `*_params` keys in the client README; `solver.js` carries those
  solvers too, the page helper covers v2.
- The demo page is the vendor's; on your own site the site's own success
  check decides, so read the page after the action. The helper never
  submits or guesses success.
- One solve per call: there is no retry loop inside the helper.
