'use strict';

/**
 * Solvers and page helpers for the Stagehand example.
 *
 * The solvers are plain promises around the official client, and the page
 * helpers work over the page Stagehand exposes
 * (`stagehand.context.pages()[0]`) or any Playwright-compatible page with
 * `evaluate`, `locator` and `url`. That split lets the solve-and-inject
 * half run in tests without a model key.
 *
 * The solve never submits the form and never reads a success check: the
 * caller decides what the page must show after the token is in place.
 * The token is handed back as a value, never printed or logged.
 *
 * Credentials come from the options or from the environment:
 * `DBC_AUTHTOKEN`, or `DBC_USERNAME` and `DBC_PASSWORD`.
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

// Google's reCAPTCHA v2 demo markup uses both: the class is generic for
// the widget and the id is the demo page's own wrapper.
const WIDGET_SELECTOR = '#recaptcha-demo, .g-recaptcha';

const DETECT_WIDGET = () => {
  const widget = document.querySelector('#recaptcha-demo, .g-recaptcha');
  if (!widget) {
    return null;
  }
  return {
    sitekey: widget.getAttribute('data-sitekey') || '',
    pageurl: window.location.href,
  };
};

// The same walk as the Playwright, Puppeteer, Crawlee, Cypress and
// WebdriverIO samples in this repository: write the token into the field
// the widget reads, then call the widget's own callback when present.
const INJECT_TOKEN = (value) => {
  const textarea = document.getElementById('g-recaptcha-response')
    || document.getElementsByName('g-recaptcha-response')[0];
  if (!textarea) {
    return false;
  }
  textarea.style.display = 'block';
  textarea.value = value;
  textarea.innerHTML = value;
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  textarea.dispatchEvent(new Event('change', { bubbles: true }));

  const cfg = window.___grecaptcha_cfg;
  if (!cfg || !cfg.clients) {
    return true;
  }
  for (const clientKey of Object.keys(cfg.clients)) {
    const widget = cfg.clients[clientKey];
    for (const key of Object.keys(widget)) {
      const item = widget[key];
      if (item && typeof item.callback === 'function') {
        item.callback(value);
        return true;
      }
      if (item && item.W && typeof item.W.callback === 'function') {
        item.W.callback(value);
        return true;
      }
    }
  }
  return true;
};

/**
 * Find the reCAPTCHA v2 widget on the page and read its sitekey.
 * Returns null when the page has no widget with a `data-sitekey`.
 */
async function detectRecaptchaV2(page) {
  const widget = await page.evaluate(DETECT_WIDGET);
  if (!widget || !widget.sitekey) {
    return null;
  }
  return {
    sitekey: widget.sitekey,
    pageurl: widget.pageurl || page.url(),
  };
}

/**
 * Ask DeathByCaptcha for a reCAPTCHA v2 token for the widget on the page.
 * Returns the token without touching the page.
 */
async function solveRecaptchaV2(page, solver, options = {}) {
  const detected = await detectRecaptchaV2(page);
  if (!detected) {
    throw new Error('No reCAPTCHA v2 widget with a data-sitekey was found on the page.');
  }
  return solver.recaptchaV2({
    sitekey: detected.sitekey,
    pageurl: detected.pageurl,
    timeout: options.timeout,
  });
}

/**
 * Write the token into the page and call the widget callback. Returns true
 * when the response field was found. Never prints the token.
 */
async function injectRecaptchaToken(page, token) {
  const value = String(token || '').trim();
  if (!value) {
    throw new Error('DeathByCaptcha: token is required.');
  }
  const injected = await page.evaluate(INJECT_TOKEN, value);
  if (injected === false) {
    throw new Error('The page has no g-recaptcha-response field.');
  }
  return true;
}

/**
 * Solve the challenge on the page and inject the token. Does not submit
 * the form and does not decide whether the page accepted it: the caller
 * checks the page's own success signal. Returns the widget values and
 * the token length, never the token.
 */
async function solveAndInjectRecaptchaV2(page, solver, options = {}) {
  const detected = await detectRecaptchaV2(page);
  if (!detected) {
    throw new Error('No reCAPTCHA v2 widget with a data-sitekey was found on the page.');
  }
  const token = await solver.recaptchaV2({
    sitekey: detected.sitekey,
    pageurl: detected.pageurl,
    timeout: options.timeout,
  });
  await injectRecaptchaToken(page, token);
  return { ...detected, tokenLength: token.length };
}

// The wording a page uses when it refuses a token. The demo page answers
// "Verification failed"; the widget's own errors name the response, and
// forms built on the demo repeat "check the captcha".
const FAILURE_MARKERS = [
  'verification failed',
  'check failed',
  'invalid-input-response',
  'missing-input-response',
  'please check the captcha',
];

const BODY_TEXT = () => (document.body ? document.body.innerText || '' : '');

/** True when the page answered with the wording of a refused token. */
async function pageRefused(page) {
  const body = await page.evaluate(BODY_TEXT);
  const text = String(body || '').toLowerCase();
  return FAILURE_MARKERS.some((marker) => text.includes(marker));
}

module.exports = {
  createSolver,
  loadClient,
  detectRecaptchaV2,
  solveRecaptchaV2,
  injectRecaptchaToken,
  solveAndInjectRecaptchaV2,
  pageRefused,
  WIDGET_SELECTOR,
  DETECT_WIDGET,
  INJECT_TOKEN,
  FAILURE_MARKERS,
};
