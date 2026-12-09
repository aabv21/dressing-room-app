// A module mock for `../lib/minVersion`, for suites that render the root layout without the Supabase
// client (the check never blocks):
//   jest.mock('../lib/minVersion', () => require('../test/minVersionMock'));
export const useMinVersionGate = jest.fn(() => 'ok');
export const fetchMinAppVersion = jest.fn(() => Promise.resolve(null));
