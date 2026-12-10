// A stand-in for `src/quota/quotaClient.ts` in suites that render a quota reader, so they never load
// the Supabase client. Use with:
//
//   jest.mock('../quota/quotaClient', () => require('../test/quotaClientMock'));
//
// The read never settles unless a test sets `jest.mocked(fetchQuotaStatus)`; call `forgetQuota()`
// from `src/quota/quotaStore.ts` in `beforeEach` when a test reads the counts.
export const fetchQuotaStatus = jest.fn(() => new Promise(() => undefined));
