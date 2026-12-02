'use strict';

/**
 * Minimal WebdriverIO configuration for the DeathByCaptcha example.
 *
 * Credentials come from the environment of the machine that runs the
 * test: DBC_AUTHTOKEN, or DBC_USERNAME and DBC_PASSWORD.
 *
 *     DBC_USERNAME=... DBC_PASSWORD=... npx wdio run wdio.conf.js
 */

const DeathByCaptchaService = require('./deathbycaptcha.service').default;

exports.config = {
  runner: 'local',
  specs: ['./specs/**/*.spec.js'],
  maxInstances: 1,
  // 'warn' on purpose: at info level the driver prints the RESULT of
  // every command, and the result of the injection is the token
  logLevel: 'warn',
  waitforTimeout: 20000,
  connectionRetryTimeout: 120000,
  connectionRetryCount: 2,
  capabilities: [{
    browserName: 'chrome',
    'goog:chromeOptions': {
      // headless by default; drop the flag to watch the run
      args: process.env.WDIO_HEADED === 'true'
        ? []
        : ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage'],
    },
  }],
  services: [
    // the class itself: the path form is resolved as an npm package by
    // the launcher, and options are optional - the service falls back to
    // the environment
    [DeathByCaptchaService, {}],
  ],
  framework: 'mocha',
  mochaOpts: {
    ui: 'bdd',
    timeout: 120000,
  },
  reporters: ['spec'],
};
