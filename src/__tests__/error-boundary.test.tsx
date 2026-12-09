// The root `ErrorBoundary` that `src/app/_layout.tsx` exports: a calm screen with Try again, in the
// app's language, reporting each error once.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../closet/ClosetProvider', () => require('../test/closetProvidersMock'));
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

import { fireEvent, render, screen } from '@testing-library/react-native';

import { ErrorBoundary } from '../app/_layout';
import { reportError } from '../lib/errorReport';
import { kvRemove, kvSet } from '../lib/kv';

const LOCALE_PREFERENCE_KEY = 'locale-preference';

beforeEach(() => {
  jest.clearAllMocks();
  kvRemove(LOCALE_PREFERENCE_KEY);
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
