#!/usr/bin/env node
/*
 * Solves the Cloudflare Turnstile demo with Puppeteer, a stealth plugin and
 * DeathByCaptcha.
 *
 * Stealth is the browser side, not the solver: it keeps the page from
 * refusing the headless session before the widget renders. The token comes
 * from DeathByCaptcha (type 12, `turnstile_params`) and is written into
 * `input[name="cf-turnstile-response"]`; the form is submitted by the page
 * itself, and the sample asserts that the server accepted it.
 *
 * The default target is Cloudflare's own dummy-login demo. It uses
 * Cloudflare's testing keys: the widget issues its own placeholder token and
 * the demo's siteverify always passes, so the run proves the solve, the
 * injection and the submit, not that the site refused a bad token. A
 * production key validates for real.
 *
 * For a production site, the token is bound to the exit IP: pass the same
 * proxy to the browser and to the service (DBC_TURNSTILE_PROXY).
 *
 * Set DBC_USERNAME and DBC_PASSWORD (or DBC_AUTHTOKEN) in the environment
 * or in a .env file. The token is never printed.
 */

const DEFAULT_CAPTCHA_URL = 'https://demo.turnstile.workers.dev/';
const DEFAULT_TIMEOUT_MS = 30000;
const TOKEN_TIMEOUT_MS = 120000;

const FAILURE_MARKERS = [
  'check failed',
  'invalid-input-response',
  'missing-input-response',
  'the provided turnstile token was not valid',
];

function loadClient() {
  try {
    return require('deathbycaptcha-lib');
  } catch (_) {
    return require('../../deathbycaptcha');
  }
}

function createDefaultLauncher({ headless, executablePath }) {
  let puppeteer;
  let addExtra;
  let StealthPlugin;
  try {
    puppeteer = require('puppeteer');
    ({ addExtra } = require('puppeteer-extra'));
    StealthPlugin = require('puppeteer-extra-plugin-stealth');
  } catch (error) {
    throw new Error(
      'This sample needs puppeteer-extra and puppeteer-extra-plugin-stealth: ' +
        'run `npm install` in the repository root first.'
    );
  }

  return async () => {
    const instance = addExtra(puppeteer);
    instance.use(StealthPlugin());
    return instance.launch({
      headless,
      executablePath: executablePath || undefined,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
  };
}

function decodeAsync(client, payload) {
  return new Promise((resolve, reject) => {
    try {
      client.decode(payload, (solution) => resolve(solution));
    } catch (error) {
      reject(error);
    }
  });
}

function getBalanceAsync(client) {
  return new Promise((resolve, reject) => {
    try {
      client.get_balance((balance) => resolve(balance));
    } catch (error) {
      reject(error);
    }
  });
}

function turnstileParams({ sitekey, pageurl, proxy, proxytype }) {
  const params = { sitekey, pageurl };
  if (proxy) {
    params.proxy = proxy;
    params.proxytype = proxytype || 'HTTP';
  }
  return JSON.stringify(params);
}

async function readSitekey(page, timeoutMs) {
  const selector = '.cf-turnstile';
  await page.waitForSelector(selector, { timeout: timeoutMs });
  const sitekey = await page.$eval(
    selector,
    (element) => element.getAttribute('data-sitekey')
  );
  if (!sitekey) {
    throw new Error('The Turnstile widget has no data-sitekey.');
  }
  return sitekey;
}

/*
 * Writes the token where Turnstile reads it and submits the form in the same
 * call, so the widget cannot overwrite the value between the two steps.
 * Returns the submitted form body, or null when the page exposes no form.
 */
async function injectAndSubmit(page, token) {
  return page.evaluate((solvedToken) => {
    const widget = document.querySelector('.cf-turnstile');
    const form = widget ? widget.closest('form') : null;
    const input = document.querySelector('input[name="cf-turnstile-response"]');
    if (!form) {
      return { submitted: false, body: null };
    }

    let field = input;
    if (!field) {
      field = document.createElement('input');
      field.type = 'hidden';
      field.name = 'cf-turnstile-response';
      form.appendChild(field);
    }
    field.value = solvedToken;
    field.innerHTML = solvedToken;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));

    if (widget && widget.getAttribute('data-callback')) {
      const name = widget.getAttribute('data-callback');
      const callback = window[name];
      if (typeof callback === 'function') {
        callback(solvedToken);
      }
    }

    const body = new URLSearchParams(new FormData(form)).toString();
    if (typeof form.requestSubmit === 'function') {
      form.requestSubmit();
    } else {
      form.submit();
    }
    return { submitted: true, body };
  }, token);
}

async function runStealthTurnstileSample({
  username = process.env.DBC_USERNAME,
  password = process.env.DBC_PASSWORD,
  authtoken = process.env.DBC_AUTHTOKEN,
  headless = process.env.DBC_PUPPETEER_HEADLESS !== 'false',
  captchaUrl = process.env.DBC_TURNSTILE_URL || DEFAULT_CAPTCHA_URL,
  proxy = process.env.DBC_TURNSTILE_PROXY,
  proxytype = process.env.DBC_TURNSTILE_PROXYTYPE,
  timeoutMs = Number(process.env.DBC_PUPPETEER_TIMEOUT_MS || DEFAULT_TIMEOUT_MS),
  executablePath = process.env.CHROME_BIN,
  logger = console,
  launch = null,
  clientFactory = null,
} = {}) {
  if (!authtoken && (!username || !password)) {
    throw new Error('Set DBC_USERNAME and DBC_PASSWORD (or DBC_AUTHTOKEN) first.');
  }

  const { HttpClient } = loadClient();
  const client = clientFactory
    ? clientFactory()
    : authtoken
      ? new HttpClient('authtoken', authtoken)
      : new HttpClient(username, password);
  const launchBrowser = launch || createDefaultLauncher({ headless, executablePath });
  let browser;

  try {
    browser = await launchBrowser();
    const page = await browser.newPage();
    await page.goto(captchaUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });

    const sitekey = await readSitekey(page, timeoutMs);
    logger.log(`sitekey: ${sitekey}`);

    const balance = await getBalanceAsync(client);
    logger.log(`Balance: ${balance}`);

    const solution = await decodeAsync(client, {
      extra: {
        type: 12,
        turnstile_params: turnstileParams({ sitekey, pageurl: captchaUrl, proxy, proxytype }),
      },
      timeout: TOKEN_TIMEOUT_MS,
    });

    if (!solution || !solution.text) {
      throw new Error('No Turnstile token received.');
    }
    logger.log(`Token received (${solution.text.length} characters)`);

    const submitted = await injectAndSubmit(page, solution.text);
    if (!submitted.submitted) {
      throw new Error('The page has no form around the Turnstile widget.');
    }

    const submittedToken = new URLSearchParams(submitted.body).get('cf-turnstile-response');
    await page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: timeoutMs }).catch(() => {});
    const body = await page.evaluate(() => document.body.innerText || '');
    const failed = FAILURE_MARKERS.some((marker) => body.toLowerCase().includes(marker));
    const accepted = /successfuly validated/i.test(body) || /"success":\s*true/i.test(body);

    logger.log(`Injection: submitted=${submitted.submitted} tokenMatches=${submittedToken === solution.text}`);

    return {
      success: !failed && accepted,
      captchaId: solution.captcha,
      token: solution.text,
      tokenLength: solution.text.length,
      submittedTokenMatches: submittedToken === solution.text,
      responseSnippet: body.trim().slice(0, 200),
    };
  } finally {
    if (browser) {
      await browser.close();
    }
  }
}

if (require.main === module) {
  runStealthTurnstileSample()
    .then((result) => {
      process.exit(result.success ? 0 : 1);
    })
    .catch((error) => {
      console.error(error && error.message ? error.message : error);
      process.exit(1);
    });
}

module.exports = {
  runStealthTurnstileSample,
  injectAndSubmit,
  turnstileParams,
};
