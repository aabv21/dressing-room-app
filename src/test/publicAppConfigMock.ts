// A stand-in for `src/lib/publicAppConfig.ts` in suites that render the auth screens or the Closet tab, so they never
// load the Supabase client: everything off and no captcha site key (the server's default), unless a test sets
// `jest.mocked(fetchPublicAppConfig)`. Use with:
//
//   jest.mock('../lib/publicAppConfig', () =>
//     jest.requireActual<typeof import('../test/publicAppConfigMock')>('../test/publicAppConfigMock'));
import type { PublicAppConfig } from '../lib/publicAppConfig';

export const fetchPublicAppConfig = jest.fn(
  (): Promise<PublicAppConfig> =>
    Promise.resolve({
      captchaSiteKey: null,
      appleWebSignIn: false,
      studioPhoto: false,
      tryOn: false,
      connector: false,
      household: false,
      polls: false,
    }),
);
