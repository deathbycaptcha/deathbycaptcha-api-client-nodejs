'use strict';

/**
 * WebdriverIO service that adds the DeathByCaptcha commands to the browser.
 *
 * Register it in wdio.conf.js:
 *
 *     services: [['./deathbycaptcha.service.js', { /* options *\/ }]]
 *
 * and use the commands from any spec:
 *
 *     const token = await browser.dbcSolveRecaptchaV2(sitekey, pageurl)
 *
 * The solve runs in the worker process, not in the browser: the
 * credentials never reach the page and the token is returned to the test
 * instead of printed, so it stays out of the command log.
 */

const { createSolver } = require('./deathbycaptcha.solve');

class DeathByCaptchaService {
  constructor(options) {
    this.options = options || {};
  }

  async before(config, capabilities, browser) {
    const solver = createSolver(this.options);

    browser.addCommand('dbcBalance', () => solver.balance());

    browser.addCommand('dbcSolveImage', (imagePath, options) =>
      solver.image(imagePath, options && options.timeout));

    browser.addCommand('dbcSolveRecaptchaV2', (sitekey, pageurl, options) =>
      solver.recaptchaV2(Object.assign({ sitekey, pageurl }, options)));

    browser.addCommand('dbcSolveRecaptchaV3', (sitekey, pageurl, options) =>
      solver.recaptchaV3(Object.assign({ sitekey, pageurl }, options)));

    browser.addCommand('dbcSolveTurnstile', (sitekey, pageurl, options) =>
      solver.turnstile(Object.assign({ sitekey, pageurl }, options)));
  }
}

exports.default = DeathByCaptchaService;
