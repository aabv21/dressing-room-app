// integration/appConfig.int.test.ts
//
// `min_app_version` through the API: anyone, signed in or not, reads the seeded 1.0.0, and no client
// can read or change `app_config` itself.

import { signInWithEmail } from '../src/auth/emailAuth';
import { anonClient, createUser, deleteUser, loadIntegrationEnv, uniqueEmail } from './helpers';

loadIntegrationEnv();

const PASSWORD = 'Password123!';
let userId: string;
const signedIn = anonClient();

beforeAll(async () => {
  const email = uniqueEmail('app-config');
  userId = await createUser(email, PASSWORD);
  expect(await signInWithEmail(email, PASSWORD, signedIn)).toEqual({ ok: true });
});

afterAll(async () => {
  await deleteUser(userId);
});

test('anyone reads the minimum version, signed in or not', async () => {
  for (const client of [anonClient(), signedIn]) {
    const { data, error } = await client.rpc('min_app_version');
    expect(error).toBeNull();
    expect(data).toBe('1.0.0');
  }
});

test('anyone reads public_app_config, every flag off but household and no captcha site key, signed in or not', async () => {
  for (const client of [anonClient(), signedIn]) {
    const { data, error } = await client.rpc('public_app_config');
    expect(error).toBeNull();
    expect(data).toEqual({
      captcha_site_key: null,
      apple_web_sign_in: false,
      studio_photo: false,
      try_on: false,
      connector: false,
      household: true,
      polls: false,
    });
  }
});

test('no client can read or change app_config', async () => {
  const read = await signedIn.from('app_config').select('*');
  expect(read.error?.code).toBe('42501');

  const update = await signedIn.from('app_config').update({ min_app_version: '0.0.1' }).eq('id', true);
  expect(update.error?.code).toBe('42501');

  expect((await anonClient().rpc('min_app_version')).data).toBe('1.0.0');
});
