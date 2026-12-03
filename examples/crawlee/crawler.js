'use strict';

/**
 * Crawlee cookbook: solve the challenge from a navigation hook.
 *
 * Crawlee runs two hooks around every navigation. The post-navigation
 * hook is the point its own documentation marks for CAPTCHA checks: the
 * page is loaded and the widget, if there is one, is in the DOM. This
 * example detects the widget there, asks DeathByCaptcha for a token,
 * hands it to the page and submits; the request handler then reads the
 * result and pushes it to the dataset.
 *
 * The solve runs in the worker process, not in the browser: the
 * credentials never reach the page and the token is returned as a
 * value, so it stays out of the log.
 *
 *     DBC_USERNAME=... DBC_PASSWORD=... node crawler.js
 *     # or: export DBC_AUTHTOKEN=...
 */

const { PlaywrightCrawler } = require('crawlee');
const { createSolver } = require('./deathbycaptcha.solve');

const DEMO_URL = 'https://www.google.com/recaptcha/api2/demo';

// The same walk as the Playwright, Puppeteer, Cypress and WebdriverIO
// samples in this repository: write the token into the field the widget
// reads, then call the widget's own callback.
const INJECT_TOKEN = (value) => {
  const textarea = document.getElementById('g-recaptcha-response');
  if (!textarea) {
    throw new Error('The page has no g-recaptcha-response field.');
  }
  textarea.style.display = 'block';
  textarea.value = value;
  textarea.innerHTML = value;
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  textarea.dispatchEvent(new Event('change', { bubbles: true }));

  const cfg = window.___grecaptcha_cfg;
  if (!cfg || !cfg.clients) {
    return;
  }
  for (const clientKey of Object.keys(cfg.clients)) {
    const widget = cfg.clients[clientKey];
    for (const key of Object.keys(widget)) {
      const item = widget[key];
      if (item && typeof item.callback === 'function') {
        item.callback(value);
        return;
      }
      if (item && item.W && typeof item.W.callback === 'function') {
        item.W.callback(value);
        return;
      }
    }
  }
};

function createCrawler(options = {}) {
  const {
    solver: solverOptions = {},
    headless = true,
    urls = [DEMO_URL],
  } = options;

  const solver = createSolver(solverOptions);

  // One token per URL: a retried request injects the token it already
  // bought instead of paying for the same solve twice.
  const solved = new Map();

  const crawler = new PlaywrightCrawler({
    maxRequestsPerCrawl: urls.length,
    // A failed solve must not burn the balance on three more attempts.
    maxRequestRetries: 1,
    headless,

    preNavigationHooks: [
      async ({ blockRequests }) => {
        // The pre-navigation hook: keep the run fast by not fetching
        // what the solve does not need. The default patterns block
        // images, styles and fonts; the challenge script still loads.
        await blockRequests();
      },
    ],

    postNavigationHooks: [
      async ({ page, request, log }) => {
        const widget = await page.$('#recaptcha-demo');
        if (!widget) {
          // No challenge on this page: nothing to solve, keep crawling.
          return;
        }

        const sitekey = await widget.getAttribute('data-sitekey');
        const pageurl = request.url;
        let token = solved.get(pageurl);

        if (!token) {
          log.info(`Solving the challenge for ${pageurl}`);
          token = await solver.recaptchaV2({ sitekey, pageurl });
          solved.set(pageurl, token);
        }

        await page.evaluate(INJECT_TOKEN, token);
        await page.click('#recaptcha-demo-submit');
        log.info('Token injected, form submitted');
      },
    ],

    requestHandler: async ({ page, request, log, pushData }) => {
      const success = await page.waitForSelector('.recaptcha-success', {
        timeout: 30000,
      });
      const text = (await success.innerText()).trim();

      // The token is never pushed, printed or logged: only the outcome.
      await pushData({ url: request.url, verified: true, result: text });
      log.info(`Verified ${request.url}`);
      console.log(`CRAWL_OK url=${request.url} verified=true`);
    },
  });

  return { crawler, solver, solved };
}

async function main(urls) {
  const { crawler } = createCrawler();
  await crawler.run(urls || [DEMO_URL]);
  const data = await crawler.getData();
  return data.items;
}

if (require.main === module) {
  main()
    .then((items) => {
      if (!items.length) {
        console.error('CRAWL_EMPTY the crawler finished without a result');
        process.exit(1);
      }
    })
    .catch((error) => {
      console.error(
        `CRAWL_FAILED ${error && error.message ? error.message : error}`
      );
      process.exit(1);
    });
}

module.exports = { createCrawler, main, DEMO_URL, INJECT_TOKEN };
