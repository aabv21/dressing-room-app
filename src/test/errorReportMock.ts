// A module mock for `../lib/errorReport`, for suites that render the root layout without the Supabase
// client:
//   jest.mock('../lib/errorReport', () => require('../test/errorReportMock'));
export const reportError = jest.fn(() => Promise.resolve());
export const flushErrorReports = jest.fn(() => Promise.resolve());
export const installGlobalErrorHandler = jest.fn();
export const setReportRoute = jest.fn();
