'use strict';

/**
 * Live test for the Stagehand example helpers.
 *
 * Runs the half that does not need a model: Playwright opens Google's
 * reCAPTCHA v2 demo, `examples/stagehand/run.js` reads the sitekey, asks
 * DeathByCaptcha for a type 4 token, injects it, submits and checks the
 * page's own success element. The Stagehand agent script is documented
 * in the README and needs the reader's model key.
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { run } = require('../../examples/stagehand/run');

const ROOT_DIR = path.resolve(__dirname, '../..');
const ENV_PATH = path.join(ROOT_DIR, '.env');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  raw.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      return;
    }
    const splitAt = trimmed.indexOf('=');
    if (splitAt <= 0) {
      return;
    }
    const key = trimmed.slice(0, splitAt).trim();
    const value = trimmed.slice(splitAt + 1).trim();
    if (!process.env[key]) {
      process.env[key] = value;
    }
  });
}

async function main() {
  loadEnvFile(ENV_PATH);

  const username = process.env.DBC_USERNAME;
  const password = process.env.DBC_PASSWORD;
  const authtoken = process.env.DBC_AUTHTOKEN;

  if ((!username || !password || username === 'your_dbc_username'
      || password === 'your_dbc_password') && !authtoken) {
    console.error('Missing valid credentials. Copy .env.sample to .env and fill DBC_USERNAME/DBC_PASSWORD or DBC_AUTHTOKEN.');
    process.exit(1);
  }

  const lines = [];
  const logger = {
    log: (...args) => {
      lines.push(args.join(' '));
      console.log(...args);
    },
  };

  console.log('Running the Stagehand helpers against the live API.');

  const result = await run({
    timeout: Number(process.env.DBC_STAGEHAND_SOLVE_TIMEOUT || 0) || undefined,
    logger,
  });

  assert.ok(result && result.verified, 'The run did not report a verified page');
  assert.ok(result.sitekey, 'The run did not read the sitekey');

  // The token is a value the solver never prints: the helper does not log
  // it, the runner does not log it, so nothing that looks like one may
  // appear in the captured output. Separators of dashes are ignored: a
  // token has letters and digits, a rule does not.
  const output = lines.join('\n');
  const longWords = output.match(/[0-9A-Za-z_-]{60,}/g) || [];
  const suspicious = longWords.filter(
    (word) => /[0-9]/.test(word) && /[A-Za-z]/.test(word)
  );
  assert.deepStrictEqual(suspicious, [],
    `The Stagehand helper output leaked a token: ${suspicious[0]}`);

  assert.ok(/STAGEHAND_OK/.test(output),
    'The runner did not report a verified page');

  console.log('Integration test passed: the Stagehand solve-and-inject helpers solved the challenge and verified the page.');
}

main().catch((error) => {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
});
