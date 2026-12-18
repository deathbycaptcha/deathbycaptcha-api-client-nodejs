'use strict';

/**
 * Unit tests for the Stagehand example helpers.
 *
 * No network, no browser and no model: the client and the page are
 * fakes, so these tests check the arguments that reach the client, the
 * order of the solve-and-inject walk and that the token is never
 * printed. The live path is tests/integration/stagehand.integration.test.js.
 */

const {
  createSolver,
  detectRecaptchaV2,
  solveRecaptchaV2,
  injectRecaptchaToken,
  solveAndInjectRecaptchaV2,
  pageRefused,
} = require('../../examples/stagehand/solver');

function fakeClient({ solution, balance = 1234 } = {}) {
  const calls = { decode: [], balance: 0 };
  return {
    calls,
    decode(payload, cb) {
      calls.decode.push(payload);
      setImmediate(() => cb(solution === undefined
        ? { captcha: 7, text: 'TOKEN', is_correct: true }
        : solution));
    },
    get_balance(cb) {
      calls.balance += 1;
      setImmediate(() => cb(balance));
    },
  };
}

function fakePage({
  widget = { sitekey: '6Lf-site', pageurl: 'https://example.test/' },
  injectResult = true,
  body = 'Verification Success',
} = {}) {
  const calls = { evaluate: [], click: 0 };
  return {
    calls,
    url: () => 'https://example.test/',
    async evaluate(fn, arg) {
      calls.evaluate.push({ fn, arg });
      if (fn && fn.name === 'INJECT_TOKEN') {
        return injectResult;
      }
      if (fn && fn.name === 'BODY_TEXT') {
        return body;
      }
      return widget;
    },
    async click() {
      calls.click += 1;
    },
  };
}

describe('createSolver', () => {
  test('asks for a reCAPTCHA v2 token with the page values', async () => {
    const client = fakeClient();
    const solver = createSolver({ client });

    const token = await solver.recaptchaV2({
      sitekey: '6Le-site', pageurl: 'https://example.test/',
    });

    expect(token).toBe('TOKEN');
    expect(client.calls.decode).toHaveLength(1);
    const payload = client.calls.decode[0];
    expect(payload.captcha).toBeNull();
    expect(payload.extra.type).toBe(4);
    expect(JSON.parse(payload.extra.token_params)).toEqual({
      googlekey: '6Le-site', pageurl: 'https://example.test/',
    });
    expect(payload.timeout).toBeUndefined();
  });

  test('passes a timeout only when one was asked for', async () => {
    const client = fakeClient();
    const solver = createSolver({ client });

    await solver.recaptchaV2({
      sitekey: 'k', pageurl: 'https://x.test', timeout: 45,
    });

    expect(client.calls.decode[0].timeout).toBe(45);
  });

  test('refuses a reCAPTCHA v2 without a sitekey', async () => {
    const solver = createSolver({ client: fakeClient() });

    await expect(solver.recaptchaV2({ sitekey: '', pageurl: 'https://x.test' }))
      .rejects.toThrow('sitekey is required');
    await expect(solver.recaptchaV2({ sitekey: 'k', pageurl: ' ' }))
      .rejects.toThrow('pageurl is required');
  });

  test('sends the v3 action and score only when they were given', async () => {
    const client = fakeClient();
    const solver = createSolver({ client });

    await solver.recaptchaV3({
      sitekey: 'k', pageurl: 'https://x.test', action: 'login', minScore: '0.6',
    });

    expect(JSON.parse(client.calls.decode[0].extra.token_params)).toEqual({
      googlekey: 'k', pageurl: 'https://x.test', action: 'login', min_score: 0.6,
    });
  });

  test('uses its own parameter key for Turnstile', async () => {
    const client = fakeClient();
    const solver = createSolver({ client });

    await solver.turnstile({ sitekey: '0x4A', pageurl: 'https://x.test' });

    const payload = client.calls.decode[0];
    expect(payload.extra.type).toBe(12);
    expect(payload.extra.token_params).toBeUndefined();
    expect(JSON.parse(payload.extra.turnstile_params)).toEqual({
      sitekey: '0x4A', pageurl: 'https://x.test',
    });
  });

  test('fails with a message when the service returns no solution', async () => {
    const solver = createSolver({
      client: fakeClient({ solution: { captcha: 7, text: '', is_correct: false } }),
    });

    await expect(solver.recaptchaV2({ sitekey: 'k', pageurl: 'https://x.test' }))
      .rejects.toThrow('no solution');
  });

  test('fails when there are no credentials', async () => {
    const solver = createSolver({ username: '', password: '', authtoken: '' });

    await expect(solver.balance()).rejects.toThrow('DBC_AUTHTOKEN');
  });

  test('returns the balance as a number', async () => {
    const solver = createSolver({ client: fakeClient({ balance: 5678 }) });

    await expect(solver.balance()).resolves.toBe(5678);
  });

  test('never prints the solved token', async () => {
    const spy = jest.spyOn(console, 'log').mockImplementation(() => {});
    const solver = createSolver({ client: fakeClient() });

    await solver.recaptchaV2({ sitekey: 'k', pageurl: 'https://x.test' });
    await solver.balance().catch(() => {});

    const printed = spy.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(printed).not.toContain('TOKEN');
    spy.mockRestore();
  });
});

describe('page helpers', () => {
  test('reads the sitekey and URL off the page widget', async () => {
    const page = fakePage();

    await expect(detectRecaptchaV2(page)).resolves.toEqual({
      sitekey: '6Lf-site',
      pageurl: 'https://example.test/',
    });
  });

  test('returns null when the page carries no widget or no sitekey', async () => {
    await expect(detectRecaptchaV2(fakePage({ widget: null }))).resolves.toBeNull();
    await expect(detectRecaptchaV2(fakePage({
      widget: { sitekey: '', pageurl: 'https://example.test/' },
    }))).resolves.toBeNull();
  });

  test('falls back to the page URL when the widget result has none', async () => {
    const page = fakePage({ widget: { sitekey: '6Lf-site', pageurl: '' } });

    await expect(detectRecaptchaV2(page)).resolves.toEqual({
      sitekey: '6Lf-site',
      pageurl: 'https://example.test/',
    });
  });

  test('returns the token without touching the page', async () => {
    const client = fakeClient();
    const solver = createSolver({ client });
    const page = fakePage();

    const token = await solveRecaptchaV2(page, solver);

    expect(token).toBe('TOKEN');
    expect(client.calls.decode).toHaveLength(1);
    expect(JSON.parse(client.calls.decode[0].extra.token_params)).toEqual({
      googlekey: '6Lf-site',
      pageurl: 'https://example.test/',
    });
    expect(page.calls.evaluate).toHaveLength(1);
  });

  test('refuses to solve when the page has no widget', async () => {
    const solver = createSolver({ client: fakeClient() });
    const page = fakePage({ widget: null });

    await expect(solveRecaptchaV2(page, solver)).rejects.toThrow('No reCAPTCHA v2 widget');
  });

  test('injects the token through the page evaluate and never clicks', async () => {
    const page = fakePage();

    await expect(injectRecaptchaToken(page, 'TOKEN')).resolves.toBe(true);

    expect(page.calls.evaluate).toHaveLength(1);
    expect(page.calls.evaluate[0].arg).toBe('TOKEN');
    expect(page.calls.click).toBe(0);
  });

  test('rejects an empty token or a page without the response field', async () => {
    await expect(injectRecaptchaToken(fakePage(), ''))
      .rejects.toThrow('token is required');
    await expect(injectRecaptchaToken(fakePage({ injectResult: false }), 'TOKEN'))
      .rejects.toThrow('no g-recaptcha-response field');
  });

  test('solves and injects without submitting or guessing success', async () => {
    const client = fakeClient();
    const solver = createSolver({ client });
    const page = fakePage();

    await expect(solveAndInjectRecaptchaV2(page, solver)).resolves.toEqual({
      sitekey: '6Lf-site',
      pageurl: 'https://example.test/',
      tokenLength: 5,
    });

    expect(client.calls.decode).toHaveLength(1);
    expect(page.calls.evaluate.map((call) => call.fn.name))
      .toEqual(['DETECT_WIDGET', 'INJECT_TOKEN']);
    expect(page.calls.click).toBe(0);
  });

  test('does not inject when the solve failed', async () => {
    const solver = createSolver({
      client: fakeClient({ solution: { captcha: 7, text: '', is_correct: false } }),
    });
    const page = fakePage();

    await expect(solveAndInjectRecaptchaV2(page, solver))
      .rejects.toThrow('no solution');
    expect(page.calls.evaluate.map((call) => call.fn.name))
      .toEqual(['DETECT_WIDGET']);
  });

  test('flags the wording of a refused token', async () => {
    await expect(pageRefused(fakePage({ body: 'Verification Success' })))
      .resolves.toBe(false);
    await expect(pageRefused(fakePage({ body: 'Verification failed' })))
      .resolves.toBe(true);
  });
});
