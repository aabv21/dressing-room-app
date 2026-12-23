// The root `ErrorBoundary` that `src/app/_layout.tsx` exports: a calm screen with Try again, in the
// app's language, reporting each error once.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../closet/ClosetProvider', () => require('../test/closetProvidersMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../household/HouseholdProvider', () => require('../test/householdProviderMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../closet/UploadQueueProvider', () => require('../test/closetProvidersMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../push/pushRegistration', () => require('../test/pushClientsMock'));
jest.mock('../outfits/WearQueueFlusher', () => ({ WearQueueFlusher: () => null }));
jest.mock('../auth/AuthProvider', () => ({
  AuthProvider: ({ children }: { children?: React.ReactNode }) => children,
  useAuth: jest.fn(),
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../lib/errorReport', () => require('../test/errorReportMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../lib/minVersion', () => require('../test/minVersionMock'));

const mockUpdates = {
  state: { isUpdatePending: false, isStartupProcedureRunning: false },
  reloadAsync: jest.fn(() => Promise.resolve()),
  checkForUpdateAsync: jest.fn(() => Promise.resolve({ isAvailable: false, isRollBackToEmbedded: false })),
};
// Updates on, as in a release build; the error screen reads the same state the banner does.
jest.mock('expo-updates', () => ({
  isEnabled: true,
  useUpdates: () => mockUpdates.state,
  checkForUpdateAsync: () => mockUpdates.checkForUpdateAsync(),
  fetchUpdateAsync: jest.fn(() => Promise.resolve({ isNew: false, isRollBackToEmbedded: false })),
  reloadAsync: () => mockUpdates.reloadAsync(),
}));

import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { ErrorBoundary } from '../app/_layout';
import { reportError } from '../lib/errorReport';
import { kvRemove, kvSet } from '../lib/kv';
import { translate } from '../i18n';
import { palettes } from '../ui/theme';

const CRASH_BODY = translate('en', 'crash.body');

const LOCALE_PREFERENCE_KEY = 'locale-preference';

const globals = globalThis as unknown as { __DEV__: boolean };
const dev = globals.__DEV__;

beforeEach(() => {
  jest.clearAllMocks();
  kvRemove(LOCALE_PREFERENCE_KEY);
  mockUpdates.state = { isUpdatePending: false, isStartupProcedureRunning: false };
  // A release build: updates are off in dev.
  globals.__DEV__ = false;
});

afterEach(() => {
  globals.__DEV__ = dev;
});

test('a calm screen with Try again, which re-renders the route', async () => {
  const retry = jest.fn(() => Promise.resolve());
  await render(<ErrorBoundary error={new Error('boom')} retry={retry} />);

  expect(screen.getByRole('header', { name: 'Something went wrong' })).toBeTruthy();
  expect(screen.getByText(/The app ran into a problem/)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledTimes(1);
});

test('reports the error once, however often the screen re-renders', async () => {
  const error = new Error('boom');
  const retry = jest.fn(() => Promise.resolve());
  const view = await render(<ErrorBoundary error={error} retry={retry} />);
  await view.rerender(<ErrorBoundary error={error} retry={retry} />);

  expect(jest.mocked(reportError)).toHaveBeenCalledTimes(1);
  expect(jest.mocked(reportError)).toHaveBeenCalledWith(error);
});

test("speaks the app's chosen language", async () => {
  kvSet(LOCALE_PREFERENCE_KEY, 'es');
  await render(<ErrorBoundary error={new Error('boom')} retry={jest.fn(() => Promise.resolve())} />);

  expect(screen.getByRole('header', { name: 'Algo salió mal' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Intentar de nuevo' })).toBeTruthy();
});

test('with no update ready it looks for a fix at once, and offers only Try again meanwhile', async () => {
  await render(<ErrorBoundary error={new Error('boom')} retry={jest.fn(() => Promise.resolve())} />);
  expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button', { name: 'Restart to update' })).toBeNull();
});

test('once a fix is downloaded it offers Restart to update beside Try again', async () => {
  mockUpdates.state = { isUpdatePending: true, isStartupProcedureRunning: false };
  await render(<ErrorBoundary error={new Error('boom')} retry={jest.fn(() => Promise.resolve())} />);

  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Restart to update' }));
  expect(mockUpdates.reloadAsync).toHaveBeenCalledTimes(1);
});

// The boundary sits outside the root layout's providers, so it brings Profile's choice itself.
test("the screen follows Profile's Appearance choice, not only the phone", async () => {
  kvSet('appearance-preference', 'dark');
  try {
    await render(<ErrorBoundary error={new Error('boom')} retry={jest.fn(() => Promise.resolve())} />);

    expect(StyleSheet.flatten(screen.getByText(CRASH_BODY).props.style)).toMatchObject({ color: palettes.dark.ink });
  } finally {
    kvRemove('appearance-preference');
  }
});
