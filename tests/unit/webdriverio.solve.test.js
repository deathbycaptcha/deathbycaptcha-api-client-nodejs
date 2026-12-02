'use strict';

/**
 * Unit tests for the WebdriverIO solver.
 *
 * No network and no browser: the client is replaced by a fake, so these
 * tests check the arguments that reach it and the value the command hands
 * back to the spec. The live path is tests/integration/webdriverio.
 */

const { createSolver } = require('../../examples/webdriverio/deathbycaptcha.solve');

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

  test('sends the image path as the captcha to upload', async () => {
    const client = fakeClient();
    const solver = createSolver({ client });

    const value = await solver.image('/tmp/shot.png');

    expect(value).toBe('TOKEN');
    expect(client.calls.decode[0]).toEqual({
      captcha: '/tmp/shot.png',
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
    await expect(solver.image('/tmp/x.png')).rejects.toThrow('DBC_AUTHTOKEN');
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
