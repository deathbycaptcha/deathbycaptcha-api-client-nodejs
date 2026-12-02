'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { spawnSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '../..');
const PROJECT_DIR = path.join(ROOT_DIR, 'examples', 'webdriverio');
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

  console.log('Running the WebdriverIO example against the live API.');

  const wdioBin = path.join(ROOT_DIR, 'node_modules', '@wdio', 'cli',
    'bin', 'wdio.js');
  const result = spawnSync(process.execPath, [
    wdioBin, 'run', 'wdio.conf.js',
  ], {
    cwd: PROJECT_DIR,
    env: process.env,
    encoding: 'utf8',
    timeout: Number(process.env.WDIO_TIMEOUT_MS || 420000),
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

  // The spec returns the token as a value; the solver never prints it and
  // the driver runs at warn level, so nothing that looks like one may
  // appear here. Separators of dashes are ignored: a token has letters
  // and digits, a rule does not.
  const longWords = output.match(/[0-9A-Za-z_-]{60,}/g) || [];
  const suspicious = longWords.filter(
    (word) => /[0-9]/.test(word) && /[A-Za-z]/.test(word));
  assert.deepStrictEqual(suspicious, [],
    `The WebdriverIO output leaked a token: ${suspicious[0]}`);

  assert.ok(/1 passing/.test(output),
    'WebdriverIO did not report the spec as passing');
  assert.ok(/solves the demo challenge/.test(output),
    'The demo spec did not run');

  console.log('Integration test passed: the WebdriverIO spec solved the challenge and submitted the form.');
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
