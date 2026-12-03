# Crawlee example

Solve CAPTCHAs from a [Crawlee](https://crawlee.dev) crawler through
DeathByCaptcha. The solve runs in a **navigation hook** — the point
Crawlee's own documentation marks for CAPTCHA checks — so the crawler
keeps its own rhythm: detect, solve, hand the token to the page, keep
crawling.

It is an example to copy, not a published plugin: nothing here is
installed as an npm package.

## Files

| File | What it is |
| --- | --- |
| `deathbycaptcha.solve.js` | the solvers: promises that talk to the official client, testable without a browser |
| `crawler.js` | the Crawlee cookbook: a `PlaywrightCrawler` with the hooks and the handler |
| `README.md` | this file |

## How the hooks split the work

| Hook | What it does |
| --- | --- |
| `preNavigationHooks` | `blockRequests()` — the run does not fetch images, styles or fonts the solve does not need; the challenge script still loads |
| `postNavigationHooks` | the CAPTCHA walk: if `#recaptcha-demo` is on the page, read its `data-sitekey`, ask for a token, write it into the widget and submit |
| `requestHandler` | waits for `.recaptcha-success`, pushes the outcome to the dataset and prints `CRAWL_OK` |

The token never reaches the log: it travels as a value from the solver
to `page.evaluate` and nothing else echoes it.

## Setup

```bash
npm install deathbycaptcha-lib crawlee
export DBC_USERNAME=your_username
export DBC_PASSWORD=your_password
# or: export DBC_AUTHTOKEN=your_authtoken
```

## Run

```bash
node crawler.js
```

The crawler writes its storage (datasets, request queues) under the
current working directory; point `CRAWLEE_STORAGE_DIR` somewhere else to
keep it out of a project.

## Version

The example runs on **Crawlee v3**. Version 4 requires Node 22.15 or
newer and this repository supports Node 20; v3 runs on both.

## What the crawler does

1. Visits [Google's reCAPTCHA demo](https://www.google.com/recaptcha/api2/demo)
   — the vendor's own page, not a third party's production site.
2. The pre-navigation hook blocks the static assets.
3. The post-navigation hook reads the `data-sitekey` from the page
   instead of typing it in and calls
   `solver.recaptchaV2({ sitekey, pageurl })`.
4. It writes the token into `#g-recaptcha-response` and calls the
   widget's callback — the same walk as the Playwright, Puppeteer,
   Cypress and WebdriverIO samples in this repository, so a team can
   compare the five.
5. Submits and waits for `.recaptcha-success`.

## The two balance guards

- **One token per URL.** The solved map is keyed by page: a retried
  request re-injects the token it already bought instead of paying for
  the same solve twice.
- **`maxRequestRetries: 1`.** Crawlee retries failed requests three
  times by default; a failed solve must not burn the balance on three
  more attempts.

## Limits

- **QA on your own pages.** These crawls are for flows you are allowed
  to automate — staging, a demo, a page you own. See `RESPONSIBLE_USE.md`.
- **reCAPTCHA v3** needs the `action` and the `min_score` the site
  expects; a mismatch is a token the site refuses.
- **HTTP crawlers cannot inject.** `HttpCrawler` has no page: the token
  is handed to the site as a parameter or a header instead of written
  into the widget. This example uses `PlaywrightCrawler` because the
  widget walk is the part readers need to see.
- **Never print the token**: the solvers return it as a value and
  nothing else should echo it.

## Tests

```bash
npm run test:unit                                       # solver tests, no network
DBC_USERNAME=... DBC_PASSWORD=... npm run test:integration:crawlee
```

The unit tests replace the client with a fake. The integration test
runs the real crawler in a temporary directory against the live API,
checks that it reported a verified page and fails if anything in the
output looks like a token.
