# WebdriverIO example

Solve CAPTCHAs from a WebdriverIO test through DeathByCaptcha. The solve
runs in the **worker process**, not in the browser, so the credentials
never reach the page and the token is returned to the test instead of
printed.

It is an example to copy, not a published plugin: nothing here is
installed as an npm package.

## Files

| File | What it is |
| --- | --- |
| `deathbycaptcha.solve.js` | the solvers: promises that talk to the official client, testable without a browser |
| `deathbycaptcha.service.js` | the WebdriverIO service that turns them into commands |
| `wdio.conf.js` | a configuration that registers the service |
| `specs/recaptcha_v2.spec.js` | a spec that solves Google's reCAPTCHA demo and submits it |

## Commands

| Command | Type | Returns |
| --- | --- | --- |
| `browser.dbcSolveRecaptchaV2(sitekey, pageurl)` | 4 | the token |
| `browser.dbcSolveRecaptchaV3(sitekey, pageurl, { action, minScore })` | 5 | the token |
| `browser.dbcSolveTurnstile(sitekey, pageurl)` | 12 | the token |
| `browser.dbcSolveImage(imagePath)` | 0 | the text to type |
| `browser.dbcBalance()` | — | balance in US cents |

`sitekey` and `pageurl` have to be the ones of the page under test: the
service answers a token for the pair it is given, and the site rejects it
for any other. An optional `timeout` in seconds can be passed as the
third argument; an empty value keeps the client's own default.

## Setup

```bash
npm install deathbycaptcha-lib @wdio/cli @wdio/local-runner @wdio/mocha-framework @wdio/spec-reporter
export DBC_USERNAME=your_username
export DBC_PASSWORD=your_password
# or: export DBC_AUTHTOKEN=your_authtoken
```

Register the service in your `wdio.conf.js`:

```js
const DeathByCaptchaService = require('./deathbycaptcha.service').default;

exports.config = {
  // ...
  services: [[DeathByCaptchaService, {}]],
};
```

Passing the class is deliberate: a path string such as
`'./deathbycaptcha.service.js'` is resolved by the launcher as an npm
package name (`@wdio/...-service`) and fails.

## Run

```bash
npx wdio run wdio.conf.js                 # headless by default
WDIO_HEADED=true npx wdio run wdio.conf.js
npm run test:integration:webdriverio       # from the repository
```

## Version

The example runs on **WebdriverIO v9**. Version 10 needs Node 22 or
newer (`undici` uses `zstd`), and this repository supports Node 20; v9
runs on both.

## What the spec does

1. Visits [Google's reCAPTCHA demo](https://www.google.com/recaptcha/api2/demo)
   — the vendor's own page, not a third party's production site.
2. Reads the `data-sitekey` from the page instead of typing it in.
3. `browser.dbcSolveRecaptchaV2(sitekey, pageurl)` asks for a token.
4. Writes it into `#g-recaptcha-response` and calls the widget's
   callback.
5. Submits and waits for `.recaptcha-success`.

## Limits

- **QA on your own pages.** These tests are for flows you are allowed to
  automate — staging, a demo, a page you own. See `RESPONSIBLE_USE.md`.
- **Turnstile tokens are bound to the exit IP.** The solve runs on the
  machine that runs the test, so the solve and the request the token is
  pasted into leave from the same machine.
- **The configuration runs at `logLevel: 'warn'` on purpose.** At
  `info`, the driver prints the `RESULT` of every command, and the result
  of the injection is the token.
- **Never print the token** in a spec: the commands return it as a value
  and nothing else should echo it.

## Tests

```bash
npm run test:unit                                       # solver tests, no network
DBC_USERNAME=... DBC_PASSWORD=... npm run test:integration:webdriverio
```

The unit tests replace the client with a fake. The integration test runs
the real spec in Chrome against the live API, checks that it passed and
fails if anything in the output looks like a token. It skips itself when
the credentials are not in the environment.
