#!/usr/bin/env node
'use strict';

/**
 * Stagehand agent script: the model drives the page, DeathByCaptcha
 * answers the challenge.
 *
 * Stagehand v3 exposes its page as `stagehand.context.pages()[0]`. The
 * model drives navigation and reading with `stagehand.act()` and
 * `stagehand.extract()`; while a reCAPTCHA v2 widget is on the page this
 * script runs the deterministic helper from `solver.js` instead of
 * letting the model describe the puzzle. The short window between
 * injecting the token and submitting stays in code, so the page sent to
 * the model never carries the token in its response field.
 *
 * Stagehand needs an LLM provider key (`OPENAI_API_KEY` for the default
 * model) and a local Chromium; the solve-and-inject helper is tested
 * without either in tests/integration/stagehand.integration.test.js.
 *
 *     DBC_USERNAME=... DBC_PASSWORD=... OPENAI_API_KEY=... node agent.js
 *     # or: export DBC_AUTHTOKEN=...
 *     # optional: DBC_STAGEHAND_MODEL (default gpt-4.1-mini)
 *     # optional: DBC_STAGEHAND_HEADLESS=false to watch the browser
 */

const { Stagehand } = require('@browserbasehq/stagehand');
const {
  createSolver,
  solveAndInjectRecaptchaV2,
} = require('./solver');

const DEMO_URL = 'https://www.google.com/recaptcha/api2/demo';

async function runAgent({
  url = process.env.DBC_STAGEHAND_URL || DEMO_URL,
  modelName = process.env.DBC_STAGEHAND_MODEL || 'gpt-4.1-mini',
  headless = process.env.DBC_STAGEHAND_HEADLESS !== 'false',
  solverOptions = {},
} = {}) {
  const solver = createSolver(solverOptions);
  const stagehand = new Stagehand({
    env: 'LOCAL',
    verbose: 0,
    model: modelName,
    localBrowserLaunchOptions: { headless },
  });

  await stagehand.init();
  try {
    // Stagehand launches with one blank tab; reuse it.
    const page = stagehand.context.pages()[0]
      || await stagehand.context.newPage();

    await page.goto(url);
    await page.waitForSelector('#recaptcha-demo', { timeout: 30000 });

    // The deterministic half: detect the widget, buy one token, inject it
    // into the response field and the widget callback.
    const { sitekey, tokenLength } = await solveAndInjectRecaptchaV2(page, solver, {
      timeout: Number(process.env.DBC_STAGEHAND_SOLVE_TIMEOUT || 0) || undefined,
    });

    // Submit in code straight away. Stagehand sends the page to the model
    // on every act()/extract(): calling one here would show the model the
    // response field while it holds the token, so the model is kept out
    // of the short window between injecting and submitting.
    await page.locator('#recaptcha-demo-submit').click();
    const verified = await page.waitForSelector('.recaptcha-success', {
      timeout: 30000,
    });
    if (!verified) {
      throw new Error('The page did not reach the success state after solving.');
    }

    // With the token submitted and the page changed, the model can read
    // the confirmation again.
    const { extraction } = await stagehand.extract(
      'read the confirmation message shown on the page'
    );

    // The token is never printed: only the outcome and the visible message.
    console.log(
      `STAGEHAND_OK sitekey=${sitekey} token_length=${tokenLength} verified=true result=${JSON.stringify(extraction)}`
    );
    return {
      sitekey, tokenLength, verified: true, extraction,
    };
  } finally {
    await stagehand.close();
  }
}

if (require.main === module) {
  if (!process.env.OPENAI_API_KEY) {
    console.error(
      'Set OPENAI_API_KEY (or configure another Stagehand model provider) for the agent step. '
      + 'The solve-and-inject path runs without a key in tests/integration/stagehand.integration.test.js.'
    );
    process.exit(1);
  }
  runAgent().catch((error) => {
    console.error(
      `STAGEHAND_FAILED ${error && error.message ? error.message : error}`
    );
    process.exit(1);
  });
}

module.exports = { runAgent, DEMO_URL };
