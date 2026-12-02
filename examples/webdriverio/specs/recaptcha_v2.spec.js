'use strict';

/**
 * Solve Google's reCAPTCHA v2 demo with DeathByCaptcha and submit it.
 *
 * The page is the vendor's own demo, not a third party's production site,
 * and the sitekey is read from the page instead of being typed in. The
 * token is the value of a command: it is never printed.
 */

const DEMO_URL = 'https://www.google.com/recaptcha/api2/demo';

describe('reCAPTCHA v2 with DeathByCaptcha', () => {
  it('solves the demo challenge and submits the form', async () => {
    await browser.url(DEMO_URL);

    const sitekey = await browser
      .$('#recaptcha-demo')
      .getAttribute('data-sitekey');
    expect(sitekey).toBeTruthy();

    const token = await browser.dbcSolveRecaptchaV2(sitekey, DEMO_URL);
    expect(token).toBeTruthy();

    // Hand the token to the widget, the same walk as the Playwright and
    // Puppeteer samples in this repository.
    await browser.execute((value) => {
      const textarea = document.getElementById('g-recaptcha-response');
      if (!textarea) {
        throw new Error('The page has no g-recaptcha-response field.');
      }
      textarea.style.display = 'block';
      textarea.value = value;
      textarea.innerHTML = value;
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      textarea.dispatchEvent(new Event('change', { bubbles: true }));

      const cfg = window.___grecaptcha_cfg;
      if (!cfg || !cfg.clients) {
        return;
      }
      for (const clientKey of Object.keys(cfg.clients)) {
        const widget = cfg.clients[clientKey];
        for (const key of Object.keys(widget)) {
          const item = widget[key];
          if (item && typeof item.callback === 'function') {
            item.callback(value);
            return;
          }
          if (item && item.W && typeof item.W.callback === 'function') {
            item.W.callback(value);
            return;
          }
        }
      }
    }, token);

    await browser.$('#recaptcha-demo-submit').click();

    const success = await browser.$('.recaptcha-success');
    await success.waitForDisplayed({ timeout: 30000 });
    expect(await success.isDisplayed()).toBe(true);
  });
});
