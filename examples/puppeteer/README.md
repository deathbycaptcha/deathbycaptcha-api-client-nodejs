# Puppeteer reCAPTCHA v2 sample

Solves Google's reCAPTCHA v2 demo with Puppeteer and DeathByCaptcha.

The sample extracts the `data-sitekey`, requests a `type=4` token, injects
it into `g-recaptcha-response`, calls the widget callback when it exists,
and submits the form. The token is never printed.

## Requirements

- Node.js 20 or newer
- A DeathByCaptcha account
- Chrome for Puppeteer (`npm install` downloads it; or set `CHROME_BIN`)

## Setup

From the repository root:

```bash
npm install
cp .env.sample .env
# edit .env with DBC_USERNAME and DBC_PASSWORD
```

## Run

```bash
node examples/puppeteer/recaptcha_v2_puppeteer.js
```

Headless is the default. To watch the browser:

```bash
DBC_PUPPETEER_HEADLESS=false node examples/puppeteer/recaptcha_v2_puppeteer.js
```

If Chrome is not the one Puppeteer downloaded, point to it:

```bash
CHROME_BIN=/path/to/chrome node examples/puppeteer/recaptcha_v2_puppeteer.js
```

## Notes

- `DBC_USERNAME` and `DBC_PASSWORD` are the only credentials the sample
  reads. Nothing is written to the repository.
- Token types other than reCAPTCHA v2 (Turnstile, WAF, v3) follow the
  same `decode` call with their own `*_params` and injection step; see the
  per-type examples in `examples/`.
- For IP-bound tokens, pass the same proxy to the browser and to the
  service, or the token will not be accepted by the target site.

## Stealth + Turnstile sample

`stealth_turnstile.js` solves a Cloudflare Turnstile widget with a stealth
Puppeteer session and DeathByCaptcha (`type=12`, `turnstile_params`).

The sample launches `puppeteer-extra` with
`puppeteer-extra-plugin-stealth`, reads the `data-sitekey` from the widget,
requests the token from DeathByCaptcha, writes it into
`input[name="cf-turnstile-response"]` and submits the form the page already
has. The token is never printed.

The public sample ships a placeholder target
(`https://example.com/turnstile-demo`): point `DBC_TURNSTILE_URL` at a page
with a Turnstile widget, a demo page or your own form. The sample reads the
widget's `data-sitekey`, solves, injects and submits, and reports success when
the page answers without a failure marker and the token sent in the form is
the solved one. `FAILURE_MARKERS` holds the wording the sample looks for; add
your site's rejected answer to it.

### Run

```bash
npm install
node examples/puppeteer/stealth_turnstile.js
```

The stealth plugin and `puppeteer-extra` are development dependencies of
this repository; `npm install` is enough.

### Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `DBC_USERNAME` / `DBC_PASSWORD` | — | account credentials |
| `DBC_AUTHTOKEN` | — | authtoken instead of username and password |
| `DBC_TURNSTILE_URL` | a placeholder | page with the widget |
| `DBC_TURNSTILE_PROXY` | — | proxy for the solve, sent as `proxy` |
| `DBC_TURNSTILE_PROXYTYPE` | `HTTP` | `HTTP`, `HTTPS`, `SOCKS4` or `SOCKS5` |
| `DBC_PUPPETEER_HEADLESS` | `true` | set to `false` to watch the browser |
| `DBC_PUPPETEER_TIMEOUT_MS` | `30000` | wait for the widget and the response |
| `CHROME_BIN` | Puppeteer's Chrome | path to another Chrome |

### What stealth does, and what it does not

Stealth patches the fingerprint a headless browser exposes; it keeps the
page from refusing the session before the widget renders. It does not solve
the challenge: the token comes from DeathByCaptcha, and the sample asserts
that the server accepted it.

For a production site, Turnstile tokens are bound to the exit IP. Pass the
same proxy to the browser and to the service, or the widget's validation
will reject a token solved from another address.
