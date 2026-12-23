jest.mock('../supabase', () => ({ supabase: {} }));

import { fetchPublicAppConfig, isSiteKey, PUBLIC_APP_CONFIG_OFF, type PublicAppConfigClient } from '../publicAppConfig';

type Answer = { data: unknown; error: { message: string } | null };

function fakeClient(answer: () => Promise<Answer>): { client: PublicAppConfigClient; rpc: jest.Mock } {
  const rpc = jest.fn(() => answer());
  return { client: { rpc } as unknown as PublicAppConfigClient, rpc };
}

const answers = (data: unknown): (() => Promise<Answer>) => () => Promise.resolve({ data, error: null });

const ALL_ON = {
  captcha_site_key: '1x00000000000000000000AA',
  apple_web_sign_in: true,
  studio_photo: true,
  try_on: true,
  connector: true,
  household: true,
  polls: true,
};

describe('fetchPublicAppConfig', () => {
  test("reads the server's site key and flags", async () => {
    const { client, rpc } = fakeClient(answers(ALL_ON));
    expect(await fetchPublicAppConfig(client)).toEqual({
      captchaSiteKey: '1x00000000000000000000AA',
      appleWebSignIn: true,
      studioPhoto: true,
      tryOn: true,
      connector: true,
      household: true,
      polls: true,
    });
    expect(rpc).toHaveBeenCalledWith('public_app_config');
  });

  test('everything off and no site key on the server reads that way', async () => {
    const off = { ...ALL_ON, captcha_site_key: null, apple_web_sign_in: false, studio_photo: false, try_on: false, connector: false, household: false, polls: false };
    expect(await fetchPublicAppConfig(fakeClient(answers(off)).client)).toEqual(PUBLIC_APP_CONFIG_OFF);
    expect(PUBLIC_APP_CONFIG_OFF).toEqual({
      captchaSiteKey: null,
      appleWebSignIn: false,
      studioPhoto: false,
      tryOn: false,
      connector: false,
      household: false,
      polls: false,
    });
  });

  test.each([
    ['an error answer', () => Promise.resolve({ data: null, error: { message: 'PGRST202' } })],
    ['a thrown request', () => Promise.reject(new TypeError('Network request failed'))],
    ['a null answer', answers(null)],
    ['an array', answers([ALL_ON])],
    ['a string', answers(JSON.stringify(ALL_ON))],
  ])('%s turns every flag off with no site key', async (_name, answer) => {
    expect(await fetchPublicAppConfig(fakeClient(answer).client)).toEqual(PUBLIC_APP_CONFIG_OFF);
  });

  test('a flag that is not exactly true is off, and the others keep their value', async () => {
    const config = await fetchPublicAppConfig(fakeClient(answers({ ...ALL_ON, try_on: 'true', connector: 1, household: undefined, polls: 'yes' })).client);
    expect(config).toEqual({
      captchaSiteKey: '1x00000000000000000000AA',
      appleWebSignIn: true,
      studioPhoto: true,
      tryOn: false,
      connector: false,
      household: false,
      polls: false,
    });
  });

  test.each([[''], ['a b c d e f g h'], ['short'], [12345678901], ['x'.repeat(101)]])(
    'a malformed site key (%p) reads as none',
    async (key) => {
      const config = await fetchPublicAppConfig(fakeClient(answers({ ...ALL_ON, captcha_site_key: key })).client);
      expect(config.captchaSiteKey).toBeNull();
      expect(config.tryOn).toBe(true);
    },
  );
});

describe('isSiteKey', () => {
  test('Turnstile keys, real-shaped and test ones, pass', () => {
    expect(isSiteKey('0x4AAAAAAABkMYinukE8nzYS')).toBe(true);
    expect(isSiteKey('3x00000000000000000000FF')).toBe(true);
  });

  test('anything that could break out of a query value fails', () => {
    expect(isSiteKey('1x0000&theme=dark')).toBe(false);
    expect(isSiteKey('1x00000000"><script>')).toBe(false);
    expect(isSiteKey(null)).toBe(false);
  });
});
