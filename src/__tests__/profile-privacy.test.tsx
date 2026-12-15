// The Profile tab's Privacy section through the REAL route tree: data export (the function, the
// file in the cache directory, the share sheet) and account deletion (the two confirms, the upload
// queue, the function, the device cleanup and the local sign-out), with every seam mocked.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../auth/accountSecurity', () => require('../test/accountSecurityMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../quota/quotaClient', () => require('../test/quotaClientMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`), not a module-scoped import
jest.mock('../closet/ClosetProvider', () => require('../test/closetProvidersMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../household/HouseholdProvider', () => require('../test/householdProviderMock'));
// Profile's notices and sign-out would load the Supabase client.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../push/pushRegistration', () => require('../test/pushClientsMock'));
// The root layout reports crashes through the Supabase client.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../lib/errorReport', () => require('../test/errorReportMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../lib/minVersion', () => require('../test/minVersionMock'));

const mockQueue = {
  pause: jest.fn(() => Promise.resolve()),
  clear: jest.fn(),
  resume: jest.fn(),
};
// The signed-in layout mounts it; it would load the Supabase client through logWear.
jest.mock('../outfits/WearQueueFlusher', () => ({ WearQueueFlusher: () => null }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/outfitClientsMock.ts
jest.mock('../outfits/suggestionFeedback', () => require('../test/outfitClientsMock'));
jest.mock('../closet/UploadQueueProvider', () => ({
  UploadQueueProvider: ({ children }: { children?: React.ReactNode }) => children,
  useUploadQueue: () => ({
    pending: 0,
    failed: 0,
    enqueue: jest.fn(),
    enqueueReplacement: jest.fn(),
    retryFailed: jest.fn(),
    discardFailed: jest.fn(),
    pause: mockQueue.pause,
    clear: mockQueue.clear,
    resume: mockQueue.resume,
  }),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../auth/AuthProvider', () => require('../test/authMock'));

jest.mock('../profile/profileRepository', () => ({
  getProfile: jest.fn(),
  saveProfile: jest.fn(),
  completeOnboarding: jest.fn(),
}));

jest.mock('../account/accountClient', () => ({
  deleteAccount: jest.fn(),
  exportData: jest.fn(),
  exportFileName: jest.fn(() => 'dressing-room-export-2026-11-09.json'),
}));

// The import screen's own flow is covered by its suites; here it only has to open.
jest.mock('../account/useClosetImport', () => ({ useClosetImport: () => ({ phase: { kind: 'idle' }, choose: jest.fn(), start: jest.fn(), reset: jest.fn() }) }));

// The ZIP and its photo downloads; the JSON fallback below still goes through the expo-file-system mock.
jest.mock('../account/archiveFiles', () => ({ writeExportFile: jest.fn() }));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(() => Promise.resolve(true)),
  shareAsync: jest.fn(() => Promise.resolve()),
}));

const mockWrite = jest.fn<Promise<void>, [string]>(() => Promise.resolve());
const mockDeleted: string[] = [];
/** The names in the fake cache directory, listed as files. */
const mockCacheNames: string[] = [];
jest.mock('expo-file-system', () => {
  class MockFile {
    uri: string;
    name: string;
    constructor(...parts: ({ uri: string } | string)[]) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');
      this.name = this.uri.slice(this.uri.lastIndexOf('/') + 1);
    }
    write(content: string): Promise<void> {
      return mockWrite(content);
    }
    delete(): void {
      mockDeleted.push(this.name);
    }
  }
  return {
    File: MockFile,
    Directory: jest.fn(),
    Paths: {
      cache: { uri: 'file:///cache', list: () => mockCacheNames.map((name) => new MockFile(`file:///cache/${name}`)) },
      document: { uri: 'file:///document' },
    },
  };
});

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(() => Promise.resolve()),
  hideAsync: jest.fn(() => Promise.resolve()),
}));

jest.mock('../auth/authService', () => ({
  signUpWithEmail: jest.fn(),
  signInWithEmail: jest.fn(),
  requestPasswordReset: jest.fn(),
  confirmPasswordReset: jest.fn(),
  signInWithApple: jest.fn(),
  signInWithGoogle: jest.fn(),
  signOut: jest.fn(() => Promise.resolve({ ok: true })),
  signOutLocally: jest.fn(() => Promise.resolve()),
  storedSessionUserId: jest.fn(() => null),
}));

const mockImageCache = { clearMemoryCache: jest.fn(() => Promise.resolve(true)), clearDiskCache: jest.fn(() => Promise.resolve(true)) };
jest.mock('expo-image', () => {
  const actual = jest.requireActual<typeof import('expo-image')>('expo-image');
  class MockImage extends actual.Image {
    static override clearMemoryCache(): Promise<boolean> {
      return mockImageCache.clearMemoryCache();
    }
    static override clearDiskCache(): Promise<boolean> {
      return mockImageCache.clearDiskCache();
    }
  }
  return { ...actual, Image: MockImage };
});

jest.mock('expo-apple-authentication', () => ({
  AppleAuthenticationButton: () => null,
  AppleAuthenticationButtonType: { CONTINUE: 1 },
  AppleAuthenticationButtonStyle: { BLACK: 2 },
}));

jest.mock('expo-location', () => ({
  Accuracy: { Low: 2 },
  PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' },
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  reverseGeocodeAsync: jest.fn(),
}));

import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { File } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Alert, Platform } from 'react-native';
import type { AlertButton } from 'react-native';
import { renderRouter } from 'expo-router/testing-library';

import { deleteAccount, exportData } from '../account/accountClient';
import { writeExportFile } from '../account/archiveFiles';
import type { DataExport } from '../account/accountClient';
import { deletionState } from '../account/deletionMarker';
import { signOut, signOutLocally, storedSessionUserId } from '../auth/authService';
import { allowUserKeys, kvGet, kvKeys, kvRemove, kvSet } from '../lib/kv';
import type { Profile } from '../profile/profileRepository';
import { resetAuth, setAuth } from '../test/authMock';
import { LAUNDRY_DEFAULTS } from '../test/profileFixture';

const mockedDeleteAccount = jest.mocked(deleteAccount);
const mockedExportData = jest.mocked(exportData);
const mockedShare = jest.mocked(Sharing.shareAsync);
const mockedWriteExportFile = jest.mocked(writeExportFile);
const ZIP = new File('file:///cache/dressing-room-export-2026-11-09.zip');
const mockedSignOutLocally = jest.mocked(signOutLocally);
const mockedSessionUser = jest.mocked(storedSessionUserId);

const USER_ID = '0b7f6d7e-1111-4c4c-9a9a-000000000001';
const USER_KEYS = [
  `closet.v1.${USER_ID}`,
  `outfit.worn.${USER_ID}`,
  `today.lucky.${USER_ID}`,
  `forYou.ideas.${USER_ID}`,
  `today.occasion.${USER_ID}.2026-11-09`,
];

const EXPORT: DataExport = {
  exportedAt: '2026-11-09T12:00:00.000Z',
  profile: { user_id: USER_ID },
  garments: [],
  outfits: [],
  wears: [],
  dismissedOutfits: [],
  plannedOutfits: [],
  savedTrips: [],
  pushPreferences: [],
  photos: [],
  wearPhotos: [],
  wishlistItems: [],
  wishlistPhotos: [],
  challenges: [],
  polls: [],
  householdId: null,
};

function profileRow(): Profile {
  return {
    user_id: USER_ID,
    clothing_type: 'feminine',
    body_type: 'hourglass',
    height_cm: 168,
    chest_cm: null,
    waist_cm: null,
    hips_cm: null,
    top_size: null,
    bottom_size: null,
    shoe_size: null,
    age_group: null,
    styles: [],
    occasions: [],
    city_name: null,
    city_lat: null,
    city_lon: null,
    language: null,
    color_season: null,
    onboarding_completed_at: '2026-11-01T00:00:00Z',
    ...LAUNDRY_DEFAULTS,
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-01T00:00:00Z',
  };
}

async function openProfile() {
  setAuth({ profile: profileRow() });
  await renderRouter({ appDir: 'src/app', overrides: {} }, { initialUrl: '/profile' });
  await screen.findByTestId('profile-form');
}

let alertSpy: jest.SpyInstance<void, Parameters<typeof Alert.alert>>;

/** The buttons of the `index`-th Alert shown so far. */
function alertButtons(index: number): AlertButton[] {
  const call = alertSpy.mock.calls.at(index);
  if (call === undefined) throw new Error(`no alert #${String(index)}`);
  return call[2] ?? [];
}

async function pressAlertButton(index: number, text: string): Promise<void> {
  const button = alertButtons(index).find((candidate) => candidate.text === text);
  if (button === undefined) throw new Error(`no "${text}" in alert #${String(index)}`);
  await act(async () => {
    button.onPress?.();
    await Promise.resolve();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockDeleted.length = 0;
  mockCacheNames.length = 0;
  for (const key of kvKeys()) kvRemove(key);
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  resetAuth({ userId: USER_ID, email: 'ana@example.com' });
  mockedSessionUser.mockReturnValue(null);
  // A deletion refuses the user's later writes for the process; each test starts from a live account.
  allowUserKeys(USER_ID);
  for (const key of USER_KEYS) kvSet(key, 'x');
  mockedWriteExportFile.mockResolvedValue(ZIP);
});

afterEach(() => {
  alertSpy.mockRestore();
});

test('shows the privacy note, Export my data and a destructive Delete account', async () => {
  await openProfile();

  expect(screen.getByRole('header', { name: 'Privacy' })).toBeTruthy();
  expect(screen.getByText(/visible only to you/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Export my data' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Delete account' })).toBeTruthy();
});

test('Import a closet opens its screen', async () => {
  await openProfile();

  await fireEvent.press(screen.getByRole('button', { name: 'Import a closet' }));

  expect(await screen.findByRole('header', { name: 'Import a closet' })).toBeTruthy();
});

test('says what the export file holds, body measurements included', async () => {
  await openProfile();

  expect(screen.getByText(/ZIP with your closet, outfits, diary, plans, trips and wishlist, their photos, and your profile, body measurements included/)).toBeTruthy();
});

test('on Android, says the home-screen widget shows outfit photos there, and that signing out clears it', async () => {
  const os = Platform.OS;
  Platform.OS = 'android';
  try {
    await openProfile();

    expect(screen.getByText(/widget shows your outfit photos on your home screen.*Signing out clears it/)).toBeTruthy();
  } finally {
    Platform.OS = os;
  }
});

test("on iPhone, which has no widget, the note isn't there", async () => {
  await openProfile();

  expect(screen.queryByText(/widget/)).toBeNull();
});

describe('Export my data', () => {
  test('Sign out waits while an export runs', async () => {
    let finish: (value: { ok: true; result: DataExport }) => void = () => undefined;
    mockedExportData.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await openProfile();

    await fireEvent.press(screen.getByRole('button', { name: 'Export my data' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Sign out' })).toBeDisabled();
    });

    await act(async () => {
      finish({ ok: true, result: EXPORT });
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();
    });
  });

  test('replaces earlier exports in the cache directory, writes the ZIP with the photos and shares it', async () => {
    mockedExportData.mockResolvedValue({ ok: true, result: EXPORT });
    mockCacheNames.push('dressing-room-export-2026-11-01.json', 'dressing-room-export-2026-11-02.zip', 'other.json');
    await openProfile();

    await fireEvent.press(screen.getByRole('button', { name: 'Export my data' }));

    await waitFor(() => {
      expect(mockedShare).toHaveBeenCalledTimes(1);
    });
    expect(mockedWriteExportFile).toHaveBeenCalledWith(EXPORT, expect.any(Function));
    expect(mockWrite).not.toHaveBeenCalled();
    expect(mockedShare).toHaveBeenCalledWith(ZIP.uri, { mimeType: 'application/zip', UTI: 'public.zip-archive' });
    expect(mockDeleted).toEqual(['dressing-room-export-2026-11-01.json', 'dressing-room-export-2026-11-02.zip']);
    expect(screen.queryByText(/photos couldn't be saved/)).toBeNull();
  });

  test("when the photos can't be saved, shares the JSON without them and says so", async () => {
    mockedExportData.mockResolvedValue({ ok: true, result: EXPORT });
    mockedWriteExportFile.mockRejectedValueOnce(new Error('UnableToDownload 400'));
    await openProfile();

    await fireEvent.press(screen.getByRole('button', { name: 'Export my data' }));

    expect(await screen.findByText("Your photos couldn't be saved, so this file has your data with photo links that work for one hour.")).toBeTruthy();
    expect(mockWrite).toHaveBeenCalledWith(JSON.stringify(EXPORT, null, 2));
    expect(mockedShare).toHaveBeenCalledWith('file:///cache/dressing-room-export-2026-11-09.json', { mimeType: 'application/json', UTI: 'public.json' });
    expect(screen.queryByText(/Couldn't export your data/)).toBeNull();
  });

  test('shows how far the photos have got while they download', async () => {
    mockedExportData.mockResolvedValue({ ok: true, result: EXPORT });
    mockedWriteExportFile.mockImplementationOnce((_data, onProgress) => {
      onProgress(2, 7);
      return new Promise(() => undefined);
    });
    await openProfile();

    await fireEvent.press(screen.getByRole('button', { name: 'Export my data' }));

    expect(await screen.findByText('Saving photos (2 of 7)…')).toBeTruthy();
  });

  test('without a share sheet on the device, says so and exports nothing', async () => {
    jest.mocked(Sharing.isAvailableAsync).mockResolvedValueOnce(false);
    await openProfile();

    await fireEvent.press(screen.getByRole('button', { name: 'Export my data' }));

    expect(await screen.findByText("Sharing isn't available on this device, so the export can't be saved.")).toBeTruthy();
    expect(mockedExportData).not.toHaveBeenCalled();
    expect(mockedShare).not.toHaveBeenCalled();
  });

  test('a file that cannot be written shows the export message and opens no share sheet', async () => {
    mockedExportData.mockResolvedValue({ ok: true, result: EXPORT });
    mockedWriteExportFile.mockRejectedValueOnce(new Error('disk full'));
    mockWrite.mockRejectedValueOnce(new Error('disk full'));
    await openProfile();

    await fireEvent.press(screen.getByRole('button', { name: 'Export my data' }));

    expect(await screen.findByText("Couldn't export your data. Check your internet and try again.")).toBeTruthy();
    expect(mockedShare).not.toHaveBeenCalled();
  });

  test('a failed export shows a message and opens no share sheet', async () => {
    mockedExportData.mockResolvedValue({ ok: false, error: 'network' });
    await openProfile();

    await fireEvent.press(screen.getByRole('button', { name: 'Export my data' }));

    expect(await screen.findByText("Couldn't export your data. Check your internet and try again.")).toBeTruthy();
    expect(mockWrite).not.toHaveBeenCalled();
    expect(mockedShare).not.toHaveBeenCalled();
  });

  test('a share-sheet error shows the same message', async () => {
    mockedExportData.mockResolvedValue({ ok: true, result: EXPORT });
    mockedShare.mockRejectedValueOnce(new Error('share failed'));
    await openProfile();

    await fireEvent.press(screen.getByRole('button', { name: 'Export my data' }));

    expect(await screen.findByText("Couldn't export your data. Check your internet and try again.")).toBeTruthy();
  });
});

describe('Delete account', () => {
  async function confirmBoth(): Promise<void> {
    await fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0]?.[0]).toBe('Delete your account?');
    await pressAlertButton(0, 'Continue');
    expect(alertSpy).toHaveBeenCalledTimes(2);
    expect(alertButtons(1).find((button) => button.text === 'Delete forever')?.style).toBe('destructive');
    await pressAlertButton(1, 'Delete forever');
  }

  test('cancelling the first confirm does nothing', async () => {
    await openProfile();

    await fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));
    await pressAlertButton(0, 'Cancel');

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(mockQueue.pause).not.toHaveBeenCalled();
    expect(mockedDeleteAccount).not.toHaveBeenCalled();
  });

  test('cancelling the second confirm does nothing', async () => {
    await openProfile();

    await fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));
    await pressAlertButton(0, 'Continue');
    await pressAlertButton(1, 'Cancel');

    expect(mockQueue.pause).not.toHaveBeenCalled();
    expect(mockedDeleteAccount).not.toHaveBeenCalled();
    expect(mockedSignOutLocally).not.toHaveBeenCalled();
  });

  test('a deletion pauses the upload queue first, then clears it and the device and signs out locally', async () => {
    mockedDeleteAccount.mockResolvedValue({ ok: true });
    mockCacheNames.push('dressing-room-export-2026-11-01.json', 'photo.webp');
    await openProfile();

    await confirmBoth();

    await waitFor(() => {
      expect(mockedSignOutLocally).toHaveBeenCalledTimes(1);
    });
    const paused = mockQueue.pause.mock.invocationCallOrder[0] ?? Infinity;
    const deleted = mockedDeleteAccount.mock.invocationCallOrder[0] ?? -Infinity;
    expect(paused).toBeLessThan(deleted);
    // The queued photos are dropped only once the account is gone.
    expect(mockQueue.clear.mock.invocationCallOrder[0]).toBeGreaterThan(deleted);
    for (const key of USER_KEYS) {
      expect(kvGet(key)).toBeNull();
    }
    expect(kvGet(`account.deleting.${USER_ID}`)).toBeNull();
    // The export (body measurements included) and the cached photos go too.
    expect(mockDeleted).toEqual(['dressing-room-export-2026-11-01.json']);
    expect(mockImageCache.clearMemoryCache).toHaveBeenCalledTimes(1);
    expect(mockImageCache.clearDiskCache).toHaveBeenCalledTimes(1);
    expect(jest.mocked(signOut)).not.toHaveBeenCalled();
    // Unpaused (without a run) only once the account is gone, so a later sign-in isn't paused.
    const signedOut = mockedSignOutLocally.mock.invocationCallOrder[0] ?? Infinity;
    expect(mockQueue.resume.mock.invocationCallOrder[0]).toBeGreaterThan(signedOut);
    expect(mockQueue.resume).toHaveBeenCalledWith({ run: false });
  });

  test('an unconfirmed deletion keeps the session, the queued photos, the data and the marker, and can be retried', async () => {
    mockedDeleteAccount.mockResolvedValueOnce({ ok: false, error: 'network' });
    await openProfile();

    await confirmBoth();

    expect(
      await screen.findByText(
        "Couldn't confirm your account was deleted. Check your internet and try again. Photo uploads are paused until then.",
      ),
    ).toBeTruthy();
    expect(mockedSignOutLocally).not.toHaveBeenCalled();
    expect(mockQueue.pause).toHaveBeenCalledTimes(1);
    expect(mockQueue.clear).not.toHaveBeenCalled();
    expect(mockQueue.resume).toHaveBeenCalledTimes(1);
    expect(mockQueue.resume).toHaveBeenCalledWith({ run: false });
    for (const key of USER_KEYS) {
      expect(kvGet(key)).toBe('x');
    }
    // The server may have finished: the marker stays, so the queue stays blocked until a tap or launch check.
    expect(deletionState(USER_ID)).toBe('deleting');

    mockedDeleteAccount.mockResolvedValueOnce({ ok: true });
    await confirmBothAgain();

    await waitFor(() => {
      expect(mockedSignOutLocally).toHaveBeenCalledTimes(1);
    });
    expect(mockedDeleteAccount).toHaveBeenCalledTimes(2);
  });

  test('reauth asks to sign in again, signs out locally and keeps the queued photos and the data', async () => {
    mockedDeleteAccount.mockResolvedValue({ ok: false, error: 'reauth' });
    await openProfile();

    await confirmBoth();

    await waitFor(() => {
      expect(mockedSignOutLocally).toHaveBeenCalledTimes(1);
    });
    expect(alertSpy).toHaveBeenLastCalledWith('Sign in again, then delete your account again to finish.');
    expect(alertSpy).toHaveBeenCalledTimes(3);
    expect(screen.queryByText(/was deleted/i)).toBeNull();
    expect(mockQueue.clear).not.toHaveBeenCalled();
    expect(mockQueue.resume).toHaveBeenCalledWith({ run: false });
    expect(deletionState(USER_ID)).toBe('reauth');
    for (const key of USER_KEYS) {
      expect(kvGet(key)).toBe('x');
    }
  });

  test('pressing "Delete forever" twice deletes once', async () => {
    let finish: (value: { ok: true }) => void = () => undefined;
    mockedDeleteAccount.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await openProfile();

    await fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));
    await pressAlertButton(0, 'Continue');
    await pressAlertButton(1, 'Delete forever');
    await pressAlertButton(1, 'Delete forever');
    await act(async () => {
      finish({ ok: true });
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(mockedSignOutLocally).toHaveBeenCalledTimes(1);
    });
    expect(mockedDeleteAccount).toHaveBeenCalledTimes(1);
  });

  test('while the delete confirms are open, a second Delete or an Export does nothing until Cancel', async () => {
    mockedExportData.mockResolvedValue({ ok: true, result: EXPORT });
    await openProfile();

    await fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Export my data' }));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(mockedExportData).not.toHaveBeenCalled();

    await pressAlertButton(0, 'Cancel');
    await fireEvent.press(screen.getByRole('button', { name: 'Export my data' }));

    await waitFor(() => {
      expect(mockedShare).toHaveBeenCalledTimes(1);
    });
  });

  test('Sign out waits while a deletion runs, and a late answer never signs out or alerts the next account', async () => {
    let finish: (value: { ok: false; error: 'reauth' }) => void = () => undefined;
    mockedDeleteAccount.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await openProfile();

    await confirmBoth();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    expect(jest.mocked(signOut)).not.toHaveBeenCalled();

    // Another account signs in on this device before the answer arrives.
    mockedSessionUser.mockReturnValue('0b7f6d7e-2222-4c4c-9a9a-000000000002');
    await act(async () => {
      finish({ ok: false, error: 'reauth' });
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(mockQueue.resume).toHaveBeenCalledWith({ run: false });
    });
    expect(mockedSignOutLocally).not.toHaveBeenCalled();
    // Only the two confirms: no reauth alert for the other account.
    expect(alertSpy).toHaveBeenCalledTimes(2);
  });

  async function confirmBothAgain(): Promise<void> {
    const shown = alertSpy.mock.calls.length;
    await fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));
    await pressAlertButton(shown, 'Continue');
    await pressAlertButton(shown + 1, 'Delete forever');
  }
});
