const mockUpdates = {
  isEnabled: true,
  checkForUpdateAsync: jest.fn(),
  fetchUpdateAsync: jest.fn(),
  reloadAsync: jest.fn(() => Promise.resolve()),
};
const mockConstants: { executionEnvironment: string } = { executionEnvironment: 'standalone' };
// Getters: the factories run before these objects are initialized.
jest.mock('expo-updates', () => ({
  get isEnabled() {
    return mockUpdates.isEnabled;
  },
  checkForUpdateAsync: () => mockUpdates.checkForUpdateAsync() as unknown,
  fetchUpdateAsync: () => mockUpdates.fetchUpdateAsync() as unknown,
  reloadAsync: () => mockUpdates.reloadAsync(),
}));
jest.mock('expo-constants', () => ({
  __esModule: true,
  ExecutionEnvironment: { Bare: 'bare', Standalone: 'standalone', StoreClient: 'storeClient' },
  default: {
    get executionEnvironment() {
      return mockConstants.executionEnvironment;
    },
  },
}));

import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import { UPDATE_CHECK_INTERVAL_MS, updatesSupported, useUpdateReady } from '../appUpdates';
import { UpdateBanner } from '../../ui/UpdateBanner';

let appStateListener: (state: AppStateStatus) => void = () => undefined;
let clock = 0;
const now = (): number => clock;

const available = { isAvailable: true, isRollBackToEmbedded: false, manifest: {} };
const none = { isAvailable: false, isRollBackToEmbedded: false, reason: 'noUpdateAvailableOnServer' };
const fetched = { isNew: true, isRollBackToEmbedded: false, manifest: {} };

beforeEach(() => {
  jest.clearAllMocks();
  clock = 1_000_000;
  mockUpdates.isEnabled = true;
  mockConstants.executionEnvironment = 'standalone';
  mockUpdates.checkForUpdateAsync.mockResolvedValue(none);
  mockUpdates.fetchUpdateAsync.mockResolvedValue(fetched);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListener = listener;
    return { remove: jest.fn() };
  });
});

async function foreground(): Promise<void> {
  await act(async () => {
    appStateListener('active');
    await Promise.resolve();
  });
}

describe('updatesSupported', () => {
  test('only a release build with updates enabled, outside Expo Go', () => {
    expect(updatesSupported(false)).toBe(true);
    expect(updatesSupported(true)).toBe(false);
    mockConstants.executionEnvironment = 'storeClient';
    expect(updatesSupported(false)).toBe(false);
    mockConstants.executionEnvironment = 'standalone';
    mockUpdates.isEnabled = false;
    expect(updatesSupported(false)).toBe(false);
  });
});

describe('useUpdateReady', () => {
  test('disabled, it never touches expo-updates', async () => {
    const { result } = await renderHook(() => useUpdateReady({ enabled: false, now }));
    await foreground();

    expect(result.current.ready).toBe(false);
    expect(mockUpdates.checkForUpdateAsync).not.toHaveBeenCalled();
  });

  test('at launch, an available update is fetched and then offered', async () => {
    mockUpdates.checkForUpdateAsync.mockResolvedValue(available);
    const { result } = await renderHook(() => useUpdateReady({ enabled: true, now }));

    expect(mockUpdates.fetchUpdateAsync).toHaveBeenCalledTimes(1);
    expect(result.current.ready).toBe(true);
  });

  test('a rollback the owner published is offered the same way', async () => {
    mockUpdates.checkForUpdateAsync.mockResolvedValue({ isAvailable: false, isRollBackToEmbedded: true });
    mockUpdates.fetchUpdateAsync.mockResolvedValue({ isNew: false, isRollBackToEmbedded: true });
    const { result } = await renderHook(() => useUpdateReady({ enabled: true, now }));

    expect(result.current.ready).toBe(true);
  });

  test('nothing new, or a fetch that brings nothing, offers nothing', async () => {
    const first = await renderHook(() => useUpdateReady({ enabled: true, now }));
    expect(first.result.current.ready).toBe(false);
    expect(mockUpdates.fetchUpdateAsync).not.toHaveBeenCalled();

    mockUpdates.checkForUpdateAsync.mockResolvedValue(available);
    mockUpdates.fetchUpdateAsync.mockResolvedValue({ isNew: false, isRollBackToEmbedded: false });
    const second = await renderHook(() => useUpdateReady({ enabled: true, now }));
    expect(second.result.current.ready).toBe(false);
  });

  test('a failed check or fetch offers nothing and throws nothing', async () => {
    mockUpdates.checkForUpdateAsync.mockRejectedValue(new Error('offline'));
    const first = await renderHook(() => useUpdateReady({ enabled: true, now }));
    expect(first.result.current.ready).toBe(false);

    mockUpdates.checkForUpdateAsync.mockResolvedValue(available);
    mockUpdates.fetchUpdateAsync.mockRejectedValue(new Error('download failed'));
    const second = await renderHook(() => useUpdateReady({ enabled: true, now }));
    expect(second.result.current.ready).toBe(false);
  });

  test('back in the foreground it checks again only after 30 minutes', async () => {
    await renderHook(() => useUpdateReady({ enabled: true, now }));
    expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(1);

    clock += UPDATE_CHECK_INTERVAL_MS - 1;
    await foreground();
    expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(1);

    clock += 1;
    await foreground();
    expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(2);
  });

  test('once an update is ready it stops checking', async () => {
    mockUpdates.checkForUpdateAsync.mockResolvedValue(available);
    await renderHook(() => useUpdateReady({ enabled: true, now }));

    clock += UPDATE_CHECK_INTERVAL_MS * 2;
    await foreground();
    expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
  });

  test('restart reloads into the downloaded update', async () => {
    mockUpdates.checkForUpdateAsync.mockResolvedValue(available);
    const { result } = await renderHook(() => useUpdateReady({ enabled: true, now }));

    result.current.restart();
    expect(mockUpdates.reloadAsync).toHaveBeenCalledTimes(1);
  });
});

describe('UpdateBanner', () => {
  test('hidden until an update is ready', async () => {
    await render(<UpdateBanner enabled />);
    expect(screen.queryByText('An update is ready.')).toBeNull();
  });

  test('offers Restart and Later; Later hides it', async () => {
    mockUpdates.checkForUpdateAsync.mockResolvedValue(available);
    await render(<UpdateBanner enabled />);

    expect(screen.getByText('An update is ready.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Restart' }));
    expect(mockUpdates.reloadAsync).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByText('An update is ready.')).toBeNull();
  });
});
