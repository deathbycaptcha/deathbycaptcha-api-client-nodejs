'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { spawnSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '../..');
const CRAWLER = path.join(ROOT_DIR, 'examples', 'crawlee', 'crawler.js');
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

function run() {
  loadEnvFile(ENV_PATH);

  const username = process.env.DBC_USERNAME;
  const password = process.env.DBC_PASSWORD;

  if (!username || !password || username === 'your_dbc_username'
      || password === 'your_dbc_password') {
    console.error('Missing valid credentials. Copy .env.sample to .env and fill DBC_USERNAME/DBC_PASSWORD.');
    process.exit(1);
  }

  console.log('Running the Crawlee example against the live API.');

  // The crawler writes its storage under the working directory: run it
  // in a temporary directory so the repository stays clean.
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crawlee-live-'));
  const env = Object.assign({}, process.env, {
    CRAWLEE_STORAGE_DIR: path.join(workDir, 'storage'),
  });

  const result = spawnSync(process.execPath, [CRAWLER], {
    cwd: workDir,
    env,
    encoding: 'utf8',
    timeout: Number(process.env.CRAWLEE_TIMEOUT_MS || 420000),
  });

  const output = `${result.stdout || ''}${result.stderr || ''}`;

  if (result.error) {
    console.error(output);
    throw result.error;
  }

  if (result.status !== 0) {
    console.error(output);
    process.exit(result.status || 1);
  }

  // The token is a value the crawler never prints: the solver does not
  // log it, the hooks do not log it and only the outcome is written, so
  // nothing that looks like one may appear here. Separators of dashes
  // are ignored: a token has letters and digits, a rule does not.
  const longWords = output.match(/[0-9A-Za-z_-]{60,}/g) || [];
  const suspicious = longWords.filter(
    (word) => /[0-9]/.test(word) && /[A-Za-z]/.test(word)
  );
  assert.deepStrictEqual(suspicious, [],
    `The Crawlee output leaked a token: ${suspicious[0]}`);

  assert.ok(/CRAWL_OK/.test(output),
    'The crawler did not report a verified page');
  assert.ok(/verified=true/.test(output),
    'The crawler did not push a verified result');

  console.log('Integration test passed: the Crawlee crawler solved the challenge and verified the page.');
}

if (require.main === module) {
  try {
    run();
  } catch (error) {
    console.error(error && error.message ? error.message : error);
    process.exit(1);
  }
}

module.exports = { run };
