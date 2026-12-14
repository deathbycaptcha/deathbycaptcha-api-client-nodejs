const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { runStealthTurnstileSample } = require('../../examples/puppeteer/stealth_turnstile');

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

async function run() {
  loadEnvFile(ENV_PATH);

  const username = process.env.DBC_USERNAME;
  const password = process.env.DBC_PASSWORD;
  const headless = process.env.DBC_PUPPETEER_HEADLESS !== 'false';
  const captchaUrl = process.env.DBC_TURNSTILE_URL;
  const timeoutMs = Number(process.env.DBC_PUPPETEER_TIMEOUT_MS || '30000');

  if (!username || !password || username === 'your_dbc_username' || password === 'your_dbc_password') {
    console.error('Missing valid credentials. Copy .env.sample to .env and fill DBC_USERNAME/DBC_PASSWORD.');
    process.exit(1);
  }

  if (!captchaUrl) {
    // The page with the widget is not in the repository: the public sample
    // ships a placeholder, the live run reads the real one from the
    // environment.
    console.log('SKIP: DBC_TURNSTILE_URL is not set; the live Turnstile test needs a page with a widget.');
    return;
  }

  const result = await runStealthTurnstileSample({
    username,
    password,
    headless,
    captchaUrl,
    timeoutMs,
    logger: console,
  });

  assert.ok(result && result.success, 'The page did not confirm the submission');
  assert.ok(result.token, 'The sample did not return a token');
  assert.ok(result.submittedTokenMatches, 'The submitted token is not the solved one');
  console.log('Integration test passed: Turnstile sample solved and the page did not reject the token.');
}

run().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
