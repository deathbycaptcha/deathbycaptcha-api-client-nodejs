#!/usr/bin/env node
'use strict';

/**
 * Runs the solve-and-inject half of the Stagehand example.
 *
 * Stagehand drives a page with a model. This runner drives the same
 * helpers with Playwright alone, so the part that decides the outcome —
 * read the sitekey, solve type 4, write the token, submit, check the
 * page — is proven without a model key. The agent script that wraps the
 * helpers is `agent.js`.
 *
 *     DBC_USERNAME=... DBC_PASSWORD=... node run.js
 *     # or: export DBC_AUTHTOKEN=...
 */

const { chromium } = require('playwright');
const {
  createSolver,
  solveAndInjectRecaptchaV2,
  pageRefused,
} = require('./solver');

const DEMO_URL = 'https://www.google.com/recaptcha/api2/demo';
const SUBMIT_SELECTOR = '#recaptcha-demo-submit';
const SUCCESS_SELECTOR = '.recaptcha-success';

async function run({
  url = process.env.DBC_STAGEHAND_URL || DEMO_URL,
  headless = process.env.DBC_STAGEHAND_HEADLESS !== 'false',
  submitSelector = SUBMIT_SELECTOR,
  successSelector = SUCCESS_SELECTOR,
  timeout,
  logger = console,
} = {}) {
  const solver = createSolver();
  const browser = await chromium.launch({
    headless,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  try {
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('#recaptcha-demo', { timeout: 30000 });

    const { sitekey, tokenLength } = await solveAndInjectRecaptchaV2(page, solver, { timeout });
    logger.log(`Token received (${tokenLength} characters) and injected`);

    await page.click(submitSelector);

    let accepted = false;
    try {
      await page.waitForSelector(successSelector, { timeout: 30000 });
      accepted = true;
    } catch (error) {
      accepted = false;
    }
    const refused = await pageRefused(page);
    if (!accepted || refused) {
      throw new Error(
        'The page did not confirm the submission. Check the credentials and the balance.'
      );
    }

    // Only the outcome is printed: the token stays a value passed to the page.
    logger.log(`STAGEHAND_OK sitekey=${sitekey} verified=true`);
    return { sitekey, verified: true };
  } finally {
    await browser.close();
  }
}

if (require.main === module) {
  run().catch((error) => {
    console.error(
      `STAGEHAND_FAILED ${error && error.message ? error.message : error}`
    );
    process.exit(1);
  });
}

module.exports = { run, DEMO_URL, SUBMIT_SELECTOR, SUCCESS_SELECTOR };
