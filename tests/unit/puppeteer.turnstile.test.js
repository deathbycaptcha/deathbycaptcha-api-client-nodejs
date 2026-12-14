'use strict';

/**
 * Unit tests for the stealth + Turnstile sample.
 *
 * No network and no browser: the page is a fake and the client is a fake, so
 * these tests check the sitekey read, the solve payload, the injection body
 * and the verdict. The live path is tests/integration/puppeteer.turnstile.
 */

const {
  runStealthTurnstileSample,
  turnstileParams,
} = require('../../examples/puppeteer/stealth_turnstile');

function fakePage({ sitekey = '0x4AAAAAAAGlwMzq_9z6S9Mh', body = 'Turnstile token successfuly validated. {"success":true}' } = {}) {
  const seen = { goto: [], evaluate: [] };
  const page = {
    seen,
    async goto(url, options) {
      seen.goto.push({ url, options });
    },
    async waitForSelector(selector, options) {
      seen.selector = { selector, options };
    },
    async $eval(selector, fn) {
      seen.evalSelector = selector;
      return fn({ getAttribute: () => sitekey });
    },
    async evaluate(fn, arg) {
      seen.evaluate.push(arg);
      if (arg === undefined) {
        return body;
      }
      return {
        submitted: true,
        body: 'field1=value&cf-turnstile-response=' + encodeURIComponent(arg),
      };
    },
    async waitForNavigation() {},
  };
  return page;
}

function fakeBrowser(page) {
  return {
    async newPage() {
      return page;
    },
    async close() {
      this.closed = true;
    },
  };
}

function fakeClient({ solution = { captcha: 42, text: 'TOKEN-FROM-DBC' } } = {}) {
  const calls = { decode: [], balance: 0 };
  return {
    calls,
    decode(payload, cb) {
      calls.decode.push(payload);
      setImmediate(() => cb(solution));
    },
    get_balance(cb) {
      calls.balance += 1;
      setImmediate(() => cb(987));
    },
  };
}

function logger() {
  const lines = [];
  return {
    lines,
    log: (line) => lines.push(String(line)),
  };
}

describe('turnstileParams', () => {
  test('sends sitekey and pageurl, and the proxy only when given', () => {
    expect(JSON.parse(turnstileParams({ sitekey: 'k', pageurl: 'https://page.test/' }))).toEqual({
      sitekey: 'k',
      pageurl: 'https://page.test/',
    });
    expect(JSON.parse(turnstileParams({
      sitekey: 'k', pageurl: 'https://page.test/', proxy: 'http://proxy.test:3128',
    }))).toEqual({
      sitekey: 'k',
      pageurl: 'https://page.test/',
      proxy: 'http://proxy.test:3128',
      proxytype: 'HTTP',
    });
  });
});

describe('runStealthTurnstileSample', () => {
  test('reads the sitekey, solves type 12 and injects the token', async () => {
    const page = fakePage();
    const client = fakeClient();
    const log = logger();

    const result = await runStealthTurnstileSample({
      username: 'user',
      password: 'pass',
      captchaUrl: 'https://page.test/',
      launch: async () => fakeBrowser(page),
      clientFactory: () => client,
      logger: log,
    });

    expect(client.calls.decode).toHaveLength(1);
    const payload = client.calls.decode[0];
    expect(payload.extra.type).toBe(12);
    expect(JSON.parse(payload.extra.turnstile_params)).toEqual({
      sitekey: '0x4AAAAAAAGlwMzq_9z6S9Mh',
      pageurl: 'https://page.test/',
    });
    expect(payload.timeout).toBe(120000);

    expect(result.success).toBe(true);
    expect(result.submittedTokenMatches).toBe(true);
    expect(result.token).toBe('TOKEN-FROM-DBC');
    expect(page.seen.evaluate).toContain('TOKEN-FROM-DBC');
  });

  test('does not put the token in the log lines', async () => {
    const log = logger();
    await runStealthTurnstileSample({
      username: 'user',
      password: 'pass',
      captchaUrl: 'https://page.test/',
      launch: async () => fakeBrowser(fakePage()),
      clientFactory: () => fakeClient({ solution: { captcha: 1, text: 'SECRET-TOKEN' } }),
      logger: log,
    });

    expect(log.lines.join('\n')).not.toContain('SECRET-TOKEN');
    expect(log.lines.join('\n')).toContain('sitekey:');
  });

  test('reports a refused token as a failure', async () => {
    const result = await runStealthTurnstileSample({
      username: 'user',
      password: 'pass',
      captchaUrl: 'https://page.test/',
      launch: async () => fakeBrowser(fakePage({
        body: 'Cloudflare Turnstile check failed. Error codes: invalid-input-response',
      })),
      clientFactory: () => fakeClient(),
      logger: logger(),
    });

    expect(result.success).toBe(false);
    expect(result.responseSnippet).toContain('check failed');
  });

  test('does not call an answer without the success marker a pass', async () => {
    const result = await runStealthTurnstileSample({
      username: 'user',
      password: 'pass',
      captchaUrl: 'https://page.test/',
      launch: async () => fakeBrowser(fakePage({ body: 'Something else entirely' })),
      clientFactory: () => fakeClient(),
      logger: logger(),
    });

    expect(result.success).toBe(false);
  });

  test('passes the proxy to the service when one is configured', async () => {
    const client = fakeClient();
    await runStealthTurnstileSample({
      username: 'user',
      password: 'pass',
      captchaUrl: 'https://page.test/',
      proxy: 'http://proxy.test:3128',
      proxytype: 'SOCKS5',
      launch: async () => fakeBrowser(fakePage()),
      clientFactory: () => client,
      logger: logger(),
    });

    expect(JSON.parse(client.calls.decode[0].extra.turnstile_params)).toEqual({
      sitekey: '0x4AAAAAAAGlwMzq_9z6S9Mh',
      pageurl: 'https://page.test/',
      proxy: 'http://proxy.test:3128',
      proxytype: 'SOCKS5',
    });
  });

  test('fails fast without credentials and does not launch a browser', async () => {
    let launched = false;
    await expect(runStealthTurnstileSample({
      username: undefined,
      password: undefined,
      authtoken: undefined,
      launch: async () => {
        launched = true;
        return fakeBrowser(fakePage());
      },
      clientFactory: () => fakeClient(),
      logger: logger(),
    })).rejects.toThrow(/DBC_USERNAME/);
    expect(launched).toBe(false);
  });

  test('fails when the service returns no token and closes the browser', async () => {
    const browser = fakeBrowser(fakePage());
    await expect(runStealthTurnstileSample({
      username: 'user',
      password: 'pass',
      captchaUrl: 'https://page.test/',
      launch: async () => browser,
      clientFactory: () => fakeClient({ solution: null }),
      logger: logger(),
    })).rejects.toThrow(/No Turnstile token/);
    expect(browser.closed).toBe(true);
  });

  test('fails when the page has no form around the widget', async () => {
    const page = fakePage();
    page.evaluate = async (fn, arg) => (arg === undefined ? '' : { submitted: false, body: null });
    await expect(runStealthTurnstileSample({
      username: 'user',
      password: 'pass',
      captchaUrl: 'https://page.test/',
      launch: async () => fakeBrowser(page),
      clientFactory: () => fakeClient(),
      logger: logger(),
    })).rejects.toThrow(/no form/);
  });
});
