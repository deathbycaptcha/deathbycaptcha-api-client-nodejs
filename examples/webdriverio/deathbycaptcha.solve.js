'use strict';

/**
 * Solvers for the WebdriverIO service.
 *
 * Plain functions that return promises, so they can be tested without a
 * browser and reused from a spec, a service or a plain Node script. The
 * official client is loaded here: `deathbycaptcha-lib` when the package is
 * installed, the repository copy otherwise.
 *
 * Credentials come from the options of the service or from the
 * environment of the machine that runs the tests: `DBC_AUTHTOKEN`, or
 * `DBC_USERNAME` and `DBC_PASSWORD`.
 */

function loadClient() {
  try {
    return require('deathbycaptcha-lib');
  } catch (error) {
    return require('../../deathbycaptcha');
  }
}

function createSolver(options = {}) {
  const {
    username = process.env.DBC_USERNAME,
    password = process.env.DBC_PASSWORD,
    authtoken = process.env.DBC_AUTHTOKEN,
    timeout = 0,
    client: injected,
  } = options;

  function client() {
    if (injected) {
      return injected;
    }
    const { HttpClient } = loadClient();
    if (authtoken) {
      return new HttpClient('authtoken', authtoken);
    }
    if (username && password) {
      return new HttpClient(username, password);
    }
    throw new Error(
      'Set DBC_AUTHTOKEN or DBC_USERNAME and DBC_PASSWORD before running the tests.'
    );
  }

  function decode(extra, captcha = null, seconds = timeout) {
    return new Promise((resolve, reject) => {
      let instance;
      try {
        instance = client();
      } catch (error) {
        reject(error);
        return;
      }

      const payload = { captcha };
      if (extra) {
        payload.extra = extra;
      }
      const secs = Number(seconds || 0);
      if (secs > 0) {
        payload.timeout = secs;
      }

      try {
        instance.decode(payload, (solution) => {
          if (!solution || !solution.text) {
            // No token in the message: a failed run must not print one.
            reject(new Error(
              'DeathByCaptcha returned no solution. Check the balance and the type parameters, then run the test again.'
            ));
            return;
          }
          resolve(solution);
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  function text(promise) {
    return promise.then((solution) => solution.text);
  }

  function requireArg(value, name) {
    const out = String(value || '').trim();
    if (!out) {
      throw new Error(`DeathByCaptcha: ${name} is required.`);
    }
    return out;
  }

  return {
    /** Image CAPTCHA (type 0) from a file on disk. Returns the text. */
    async image(imagePath, seconds) {
      const file = requireArg(imagePath, 'imagePath');
      return text(decode(null, file, seconds));
    },

    /** reCAPTCHA v2 (type 4). Returns the token. */
    async recaptchaV2({ sitekey, pageurl, timeout: seconds } = {}) {
      const key = requireArg(sitekey, 'sitekey');
      const page = requireArg(pageurl, 'pageurl');
      return text(decode({
        type: 4,
        token_params: JSON.stringify({ googlekey: key, pageurl: page }),
      }, null, seconds));
    },

    /** reCAPTCHA v3 (type 5). Returns the token. */
    async recaptchaV3({
      sitekey, pageurl, action, minScore, timeout: seconds,
    } = {}) {
      const key = requireArg(sitekey, 'sitekey');
      const page = requireArg(pageurl, 'pageurl');
      const fields = { googlekey: key, pageurl: page };
      if (action) {
        fields.action = String(action);
      }
      if (Number(minScore) > 0) {
        fields.min_score = Number(minScore);
      }
      return text(decode({
        type: 5,
        token_params: JSON.stringify(fields),
      }, null, seconds));
    },

    /** Cloudflare Turnstile (type 12). Returns the token. */
    async turnstile({ sitekey, pageurl, timeout: seconds } = {}) {
      const key = requireArg(sitekey, 'sitekey');
      const page = requireArg(pageurl, 'pageurl');
      return text(decode({
        type: 12,
        turnstile_params: JSON.stringify({ sitekey: key, pageurl: page }),
      }, null, seconds));
    },

    /** Account balance in US cents. */
    async balance() {
      return new Promise((resolve, reject) => {
        let instance;
        try {
          instance = client();
        } catch (error) {
          reject(error);
          return;
        }
        try {
          instance.get_balance((value) => {
            if (value === null || value === undefined) {
              reject(new Error(
                'DeathByCaptcha did not return a balance. Check the credentials.'
              ));
              return;
            }
            resolve(value);
          });
        } catch (error) {
          reject(error);
        }
      });
    },
  };
}

module.exports = { createSolver, loadClient };
