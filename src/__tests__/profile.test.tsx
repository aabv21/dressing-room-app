// The Profile tab through the REAL route tree (expo-router's testing library), with the repository,
// the auth service and `useAuth()` mocked at their seams. Lives outside src/app/ because every file
// there becomes a route.
// The closet providers wrap the signed-in navigator; this suite doesn't test the closet.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../auth/accountSecurity', () => require('../test/accountSecurityMock'));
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
// The signed-in layout mounts it; it would load the Supabase client through logWear.
jest.mock('../outfits/WearQueueFlusher', () => ({ WearQueueFlusher: () => null }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../closet/UploadQueueProvider', () => require('../test/closetProvidersMock'));

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../auth/AuthProvider', () => require('../test/authMock'));

jest.mock('../profile/profileRepository', () => ({
  getProfile: jest.fn(),
  saveProfile: jest.fn(),
  completeOnboarding: jest.fn(),
}));

// The Privacy section's client calls the functions through the real Supabase client.
jest.mock('../account/accountClient', () => ({
  deleteAccount: jest.fn(),
  exportData: jest.fn(),
  exportFileName: jest.fn(),
}));

jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));

jest.mock('../outfits/suggestionFeedback', () => ({ countDismissed: jest.fn(), restoreDismissed: jest.fn() }));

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
}));

jest.mock('expo-apple-authentication', () => ({
  AppleAuthenticationButton: () => null,
  AppleAuthenticationButtonType: { CONTINUE: 1 },
  AppleAuthenticationButtonStyle: { BLACK: 2 },
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../quota/quotaClient', () => require('../test/quotaClientMock'));

jest.mock('expo-location', () => ({
  Accuracy: { Low: 2 },
  PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' },
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  reverseGeocodeAsync: jest.fn(),
}));

import { HOUSEHOLD_OFF, mockHousehold } from '../test/householdProviderMock';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, Alert, type AlertButton } from 'react-native';
import { renderRouter } from 'expo-router/testing-library';

import { signOut } from '../auth/authService';
import { translate } from '../i18n';
import { kvGet, kvRemove, kvSet } from '../lib/kv';
import { SAVED_NOTE_MS } from '../app/(tabs)/profile';
import { saveProfile } from '../profile/profileRepository';
import { countDismissed, restoreDismissed } from '../outfits/suggestionFeedback';
import { addDismissed, readDismissed } from '../outfits/storedDismissed';
import type { Profile } from '../profile/profileRepository';
import { currentAuth, resetAuth, setAuth } from '../test/authMock';
import { LAUNDRY_DEFAULTS } from '../test/profileFixture';
import { fetchQuotaStatus } from '../quota/quotaClient';
import { forgetQuota } from '../quota/quotaStore';
import { quotaStatus } from '../test/quotaFixture';
import { fetchEmailChangeEnabled } from '../auth/accountSecurity';

const mockedSaveProfile = jest.mocked(saveProfile);

const USER_ID = 'user-1';
const LOCALE_PREFERENCE_KEY = 'locale-preference';
const LANGUAGE_PENDING_KEY = 'language-save-pending';

function profileRow(overrides: Partial<Profile> = {}): Profile {
  return {
    user_id: USER_ID,
    clothing_type: 'feminine',
    body_type: 'hourglass',
    height_cm: 168,
    chest_cm: null,
    waist_cm: 70,
    hips_cm: null,
    top_size: 'M',
    bottom_size: null,
    shoe_size: null,
    age_group: '25_34',
    styles: ['casual'],
    occasions: ['office'],
    city_name: 'Bogotá',
    city_lat: 4.711,
    city_lon: -74.0721,
    language: null,
    color_season: null,
    onboarding_completed_at: '2026-11-01T00:00:00Z',
    ...LAUNDRY_DEFAULTS,
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-01T00:00:00Z',
    ...overrides,
  };
}

async function openProfile(profile: Profile | null = profileRow()) {
  setAuth({ profile: profile ?? {} });
  const router = await renderRouter({ appDir: 'src/app', overrides: {} }, { initialUrl: '/profile' });
  await screen.findByTestId('profile-form');
  return router;
}

const SAVE_NAME = /^(Save changes|Saved|Guardar cambios|Guardado)$/;

function saveButton() {
  return screen.getByRole('button', { name: SAVE_NAME });
}

beforeEach(() => {
  jest.clearAllMocks();
  forgetQuota();
  jest.mocked(fetchQuotaStatus).mockReturnValue(new Promise(() => undefined));
  jest.mocked(countDismissed).mockResolvedValue(0);
  kvRemove(LOCALE_PREFERENCE_KEY);
  kvRemove(LANGUAGE_PENDING_KEY);
  resetAuth({ userId: USER_ID, email: 'ana@example.com' });
  mockedSaveProfile.mockResolvedValue({ ok: true });
});

test('shows every section prefilled and the account email, with no Save until something changes', async () => {
  await openProfile();

  for (const heading of ['Your clothes', 'Your body', 'Your style', 'Language', 'Appearance', 'Account']) {
    expect(screen.getByRole('header', { name: heading })).toBeTruthy();
    expect(screen.getByText(heading.toUpperCase())).toBeTruthy();
  }
  expect(screen.getByRole('header', { name: 'Profile' })).toBeTruthy();
  expect(screen.getByRole('radio', { name: /^Feminine/ })).toBeSelected();
  expect(screen.getByRole('radio', { name: 'Hourglass' })).toBeSelected();
  expect(screen.getByTestId('body-height-value')).toHaveTextContent('1.68 m');
  expect(screen.getByTestId('body-waist').props.value).toBe('70');
  expect(screen.getByRole('checkbox', { name: 'Casual' })).toBeChecked();
  expect(screen.getByLabelText('Your city, for the weather').props.value).toBe('Bogotá');
  expect(screen.getByText('ana@example.com')).toBeTruthy();
  expect(screen.queryByRole('button', { name: SAVE_NAME })).toBeNull();
});

test('the Laundry section saves the automatic move outside the Save button', async () => {
  await openProfile();

  expect(screen.getByRole('header', { name: 'Laundry' })).toBeTruthy();
  await fireEvent(screen.getByRole('switch', { name: 'Move worn clothes to the laundry automatically' }), 'valueChange', false);

  await waitFor(() => {
    expect(mockedSaveProfile).toHaveBeenCalledWith(USER_ID, { laundry_auto: false });
  });
  expect(screen.queryByRole('button', { name: SAVE_NAME })).toBeNull();
});

test('edits enable Save, and Save sends only the changed fields', async () => {
  await openProfile();

  await fireEvent(screen.getByTestId('body-height-slider'), 'valueChange', 180);
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Urban' }));
  await fireEvent.changeText(screen.getByTestId('body-top-size'), ' L ');
  expect(saveButton()).toBeEnabled();

  await fireEvent.press(saveButton());

  await waitFor(() => {
    expect(mockedSaveProfile).toHaveBeenCalledTimes(1);
  });
  expect(mockedSaveProfile).toHaveBeenCalledWith(USER_ID, { height_cm: 180, top_size: 'L', styles: ['casual', 'urban'] });
  expect(await screen.findByRole('button', { name: 'Saved' })).toBeDisabled();
  // The saved values become the new baseline: the trimmed size shows, and nothing is dirty.
  expect(screen.getByTestId('body-top-size').props.value).toBe('L');
});

test('a saved edit reaches the shared profile, so other screens show it without another read', async () => {
  await openProfile();

  await fireEvent.press(screen.getByRole('checkbox', { name: 'Urban' }));
  await fireEvent.press(saveButton());

  expect(await screen.findByRole('button', { name: 'Saved' })).toBeDisabled();
  expect(jest.mocked(currentAuth().replaceProfileLocal)).toHaveBeenCalledWith({ styles: ['casual', 'urban'] });
});

test('a height never saved shows as not set (not the slider default) until the slider moves', async () => {
  // e.g. the user skipped the Body step during onboarding.
  await openProfile(profileRow({ height_cm: null }));

  expect(screen.getByTestId('body-height-value')).toHaveTextContent('Not set');
  expect(screen.getByText('Move the slider to set your height.')).toBeTruthy();
  expect(screen.getByTestId('body-height-slider').props.accessibilityValue).toMatchObject({ text: 'Not set' });
  expect(screen.queryByRole('button', { name: SAVE_NAME })).toBeNull();

  await fireEvent(screen.getByTestId('body-height-slider'), 'valueChange', 172);

  expect(screen.getByTestId('body-height-value')).toHaveTextContent('1.72 m');
  expect(screen.queryByText('Move the slider to set your height.')).toBeNull();
  await fireEvent.press(saveButton());
  await waitFor(() => {
    expect(mockedSaveProfile).toHaveBeenCalledWith(USER_ID, { height_cm: 172 });
  });
});

test('undoing an edit makes the form clean again', async () => {
  await openProfile();

  await fireEvent.press(screen.getByRole('checkbox', { name: 'Urban' }));
  expect(saveButton()).toBeEnabled();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Urban' }));

  expect(screen.queryByRole('button', { name: SAVE_NAME })).toBeNull();
});

test('switching to a clothing type without the saved silhouette clears it on Save', async () => {
  await openProfile();

  await fireEvent.press(screen.getByRole('radio', { name: /^Masculine/ }));
  expect(screen.getByRole('radio', { name: 'Trapezoid' })).toBeTruthy();
  await fireEvent.press(saveButton());

  await waitFor(() => {
    expect(mockedSaveProfile).toHaveBeenCalledWith(USER_ID, { clothing_type: 'masculine', body_type: null });
  });
});

test('invalid measurements block Save with inline errors, shown on the save attempt and announced', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  await openProfile();

  await fireEvent.changeText(screen.getByTestId('body-waist'), 'abc');
  await fireEvent.changeText(screen.getByTestId('body-shoe-size'), 'ABCDEFGHIJK');
  // Not while typing: a half-typed value isn't an error yet.
  expect(screen.queryByText('Enter a whole number from 40 to 200.')).toBeNull();
  // Save stays tappable so it can explain what's wrong.
  expect(saveButton()).toBeEnabled();

  await fireEvent.press(saveButton());

  expect(screen.getByText('Enter a whole number from 40 to 200.')).toBeTruthy();
  expect(screen.getByText('Use 1 to 10 characters.')).toBeTruthy();
  expect(announce).toHaveBeenCalledWith('Enter a whole number from 40 to 200.');
  expect(mockedSaveProfile).not.toHaveBeenCalled();
  announce.mockRestore();
});

test("a field's error shows once the user leaves it, and clears as soon as it is fixed", async () => {
  await openProfile();

  await fireEvent.changeText(screen.getByTestId('body-waist'), '7');
  expect(screen.queryByText('Enter a whole number from 40 to 200.')).toBeNull();
  await fireEvent(screen.getByTestId('body-waist'), 'blur');
  expect(screen.getByText('Enter a whole number from 40 to 200.')).toBeTruthy();

  await fireEvent.changeText(screen.getByTestId('body-waist'), '72');
  expect(screen.queryByText('Enter a whole number from 40 to 200.')).toBeNull();
  await fireEvent.press(saveButton());
  await waitFor(() => {
    expect(mockedSaveProfile).toHaveBeenCalledWith(USER_ID, { waist_cm: 72 });
  });
});

test('a failed save shows the error by the button, as an alert, and keeps every edit', async () => {
  mockedSaveProfile.mockResolvedValueOnce({ ok: false, error: 'profile.error.network' });
  await openProfile();

  await fireEvent.press(screen.getByRole('checkbox', { name: 'Urban' }));
  await fireEvent.press(saveButton());

  expect(await screen.findByRole('alert')).toHaveTextContent(translate('en', 'profile.error.network'));
  expect(screen.getByRole('checkbox', { name: 'Urban' })).toBeChecked();
  expect(saveButton()).toBeEnabled();
});

test('switching the language to English relabels the screen and the tabs, and saves language "en"', async () => {
  kvSet(LOCALE_PREFERENCE_KEY, 'es');
  await openProfile();
  expect(screen.getByRole('header', { name: 'Perfil' })).toBeTruthy();
  expect(screen.getByRole('header', { name: 'Tu ropa' })).toBeTruthy();
  expect(within(screen.getByTestId('tab-list')).getByText('Perfil')).toBeTruthy();

  await fireEvent.press(screen.getByRole('tab', { name: 'English' }));

  expect(screen.getByRole('header', { name: 'Profile' })).toBeTruthy();
  expect(screen.getByRole('header', { name: 'Your clothes' })).toBeTruthy();
  expect(within(screen.getByTestId('tab-list')).getByText('Profile')).toBeTruthy();
  expect(screen.queryByRole('header', { name: 'Perfil' })).toBeNull();
  await waitFor(() => {
    expect(mockedSaveProfile).toHaveBeenCalledWith(USER_ID, { language: 'en' });
  });
  expect(kvGet(LOCALE_PREFERENCE_KEY)).toBe('en');
  expect(screen.getByRole('checkbox', { name: 'Use device language' })).not.toBeChecked();
  // The language is saved on its own; it never makes the form dirty.
  expect(screen.queryByRole('button', { name: SAVE_NAME })).toBeNull();
});

test('"Use device language" saves null and makes the preference "system"', async () => {
  kvSet(LOCALE_PREFERENCE_KEY, 'es');
  await openProfile(profileRow({ language: 'es' }));
  expect(screen.getByRole('checkbox', { name: 'Usar el idioma del teléfono' })).not.toBeChecked();

  await fireEvent.press(screen.getByRole('checkbox', { name: 'Usar el idioma del teléfono' }));

  await waitFor(() => {
    expect(mockedSaveProfile).toHaveBeenCalledWith(USER_ID, { language: null });
  });
  expect(kvGet(LOCALE_PREFERENCE_KEY)).toBe('system');
  // The mocked device language is English.
  expect(screen.getByRole('header', { name: 'Profile' })).toBeTruthy();
  expect(screen.getByRole('checkbox', { name: 'Use device language' })).toBeChecked();
});

test('a language that fails to save still applies, and says it was not saved', async () => {
  mockedSaveProfile.mockResolvedValueOnce({ ok: false, error: 'profile.error.network' });
  await openProfile();

  await fireEvent.press(screen.getByRole('tab', { name: 'Español' }));

  expect(screen.getByRole('header', { name: 'Perfil' })).toBeTruthy();
  expect(await screen.findByText(translate('es', 'profile.error.network'))).toBeTruthy();
  // Remembered, so the next launch retries it instead of reverting to the server's value.
  expect(kvGet(LANGUAGE_PENDING_KEY)).toBe(USER_ID);
});

test('a language save that goes through clears an earlier pending one', async () => {
  kvSet(LANGUAGE_PENDING_KEY, USER_ID);
  await openProfile();

  await fireEvent.press(screen.getByRole('tab', { name: 'Español' }));

  await waitFor(() => {
    expect(kvGet(LANGUAGE_PENDING_KEY)).toBeNull();
  });
});

test('language saves run in order, and a superseded failure is not shown', async () => {
  let failFirst: (value: { ok: false; error: 'profile.error.network' }) => void = () => undefined;
  mockedSaveProfile.mockReturnValueOnce(
    new Promise((resolve) => {
      failFirst = resolve;
    }),
  );
  await openProfile();

  await fireEvent.press(screen.getByRole('tab', { name: 'Español' }));
  await fireEvent.press(screen.getByRole('tab', { name: 'English' }));
  // The second save waits for the first, so the server ends with the last choice.
  expect(mockedSaveProfile).toHaveBeenCalledTimes(1);
  expect(mockedSaveProfile).toHaveBeenLastCalledWith(USER_ID, { language: 'es' });

  await act(async () => {
    failFirst({ ok: false, error: 'profile.error.network' });
    await Promise.resolve();
  });

  await waitFor(() => {
    expect(mockedSaveProfile).toHaveBeenCalledTimes(2);
  });
  expect(mockedSaveProfile).toHaveBeenLastCalledWith(USER_ID, { language: 'en' });
  expect(screen.queryByText(translate('en', 'profile.error.network'))).toBeNull();
  expect(screen.getByRole('header', { name: 'Profile' })).toBeTruthy();
});

test('another account signing in reloads the form instead of showing the previous one', async () => {
  await openProfile(profileRow({ height_cm: 168 }));
  expect(screen.getByTestId('body-height-value')).toHaveTextContent('1.68 m');

  await act(async () => {
    setAuth({ userId: 'user-2', email: 'ben@example.com', profile: profileRow({ user_id: 'user-2', height_cm: 190 }) });
    await Promise.resolve();
  });
  await fireEvent.press(screen.getByRole('tab', { name: 'Español' }));

  await waitFor(() => {
    expect(screen.getByTestId('body-height-value')).toHaveTextContent('1,90 m');
  });
  expect(screen.getByText('ben@example.com')).toBeTruthy();
});

test('Sign out calls signOut', async () => {
  await openProfile();

  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));

  expect(signOut).toHaveBeenCalledTimes(1);
});

test('a failed sign-out is shown', async () => {
  jest.mocked(signOut).mockResolvedValueOnce({ ok: false, error: 'auth.error.unknown' });
  await openProfile();

  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));

  expect(await screen.findByText(translate('en', 'auth.error.unknown'))).toBeTruthy();
});

test('a failed profile read shows a retry (and sign-out) instead of an empty form', async () => {
  const refreshProfile = jest.fn(() => {
    setAuth({ profile: profileRow({ height_cm: 190 }), profileStatus: 'ready' });
    return Promise.resolve(true);
  });
  setAuth({ profile: null, profileStatus: 'error', refreshProfile });
  await renderRouter({ appDir: 'src/app', overrides: {} }, { initialUrl: '/profile' });

  expect(await screen.findByText(translate('en', 'onboarding.loadError'))).toBeTruthy();
  expect(screen.queryByTestId('profile-form')).toBeNull();
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByTestId('profile-form')).toBeTruthy();
  expect(screen.getByTestId('body-height-value')).toHaveTextContent('1.90 m');
});

test('the color palette sits right after Your style and opens its screen', async () => {
  const router = await openProfile(profileRow({ color_season: 'soft_summer' }));

  const headers = screen.getAllByRole('header').map((header) => header.props.accessibilityLabel as string | undefined);
  expect(headers.indexOf('Color palette')).toBe(headers.indexOf('Your style') + 1);
  await fireEvent.press(screen.getByRole('button', { name: 'Color palette, Soft summer' }));
  expect(router).toHavePathname('/palette');
});

test('the daily reminder section sits in Profile, off until turned on', async () => {
  await openProfile();

  expect(screen.getByRole('header', { name: 'Daily reminder' })).toBeTruthy();
  expect(screen.getByRole('switch', { name: 'Daily notification' })).not.toBeChecked();
});

test('"Use my calendar" sits under Calendar, right after the daily reminder, off until turned on', async () => {
  await openProfile();

  const headers = screen.getAllByRole('header').map((header) => header.props.accessibilityLabel as string | undefined);
  expect(headers.indexOf('Calendar')).toBe(headers.indexOf('Daily reminder') + 1);
  expect(screen.getByRole('switch', { name: 'Use my calendar' })).not.toBeChecked();
});

test('with the household flag off, household mode is listed as coming soon, with what it will do, and is not a control', async () => {
  await openProfile();

  expect(screen.getByText('Household mode')).toBeTruthy();
  expect(screen.getByText('Coming soon')).toBeTruthy();
  expect(screen.getByText('Share pieces with your family and borrow theirs.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Household/ })).toBeNull();
  expect(screen.getByLabelText('Household mode, coming soon. Share pieces with your family and borrow theirs.')).toBeTruthy();
});

test('with the household flag on, Profile opens the Household screen', async () => {
  mockHousehold.current = { ...HOUSEHOLD_OFF, enabled: true };
  try {
    await openProfile();
    expect(screen.getByRole('button', { name: 'Household, Share pieces with your family' })).toBeTruthy();
  } finally {
    mockHousehold.current = HOUSEHOLD_OFF;
  }
});

test('"Saved" goes away after a moment, leaving no button for an unchanged form', async () => {
  await openProfile();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Urban' }));
  jest.useFakeTimers();
  try {
    await fireEvent.press(saveButton());
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled();

    await act(async () => {
      jest.advanceTimersByTime(SAVED_NOTE_MS);
      await Promise.resolve();
    });
    expect(screen.queryByRole('button', { name: SAVE_NAME })).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

test('editing after a failed save clears its error', async () => {
  mockedSaveProfile.mockResolvedValueOnce({ ok: false, error: 'profile.error.network' });
  await openProfile();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Urban' }));
  await fireEvent.press(saveButton());
  await screen.findByRole('alert');

  await fireEvent.press(screen.getByRole('checkbox', { name: 'Elegant' }));

  expect(screen.queryByRole('alert')).toBeNull();
});

describe('Restore hidden suggestions', () => {
  test('shows how many combinations are hidden, asks first, then restores them all', async () => {
    jest.mocked(countDismissed).mockResolvedValue(3);
    jest.mocked(restoreDismissed).mockResolvedValue({ ok: true });
    addDismissed(USER_ID, 'a,b');
    const alert = jest.spyOn(Alert, 'alert');
    await openProfile();

    expect(await screen.findByText('3 hidden combinations')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Restore hidden suggestions' }));
    expect(alert).toHaveBeenCalledWith('Restore 3 hidden combinations?', expect.any(String), expect.any(Array));
    expect(restoreDismissed).not.toHaveBeenCalled();

    const buttons = (alert.mock.calls.at(-1) as [string, string, AlertButton[]])[2];
    await act(async () => {
      buttons.find((button) => button.text === 'Restore')?.onPress?.();
      await Promise.resolve();
    });

    expect(restoreDismissed).toHaveBeenCalledWith(USER_ID);
    expect(await screen.findByText('No hidden combinations')).toBeOnTheScreen();
    expect(readDismissed(USER_ID)).toEqual([]);
    expect(screen.getByRole('button', { name: 'Restore hidden suggestions' })).toBeDisabled();
    alert.mockRestore();
  });

  test('a failed restore keeps the count and says why', async () => {
    jest.mocked(countDismissed).mockResolvedValue(2);
    jest.mocked(restoreDismissed).mockResolvedValue({ ok: false, error: 'network' });
    const alert = jest.spyOn(Alert, 'alert');
    await openProfile();

    await fireEvent.press(await screen.findByRole('button', { name: 'Restore hidden suggestions' }));
    const buttons = (alert.mock.calls.at(-1) as [string, string, AlertButton[]])[2];
    await act(async () => {
      buttons.find((button) => button.text === 'Restore')?.onPress?.();
      await Promise.resolve();
    });

    expect(await screen.findByText("Couldn't restore them. Check your internet and try again.")).toBeOnTheScreen();
    expect(screen.getByText('2 hidden combinations')).toBeOnTheScreen();
    alert.mockRestore();
  });
});

test('lists the daily uses under About', async () => {
  jest.mocked(fetchQuotaStatus).mockResolvedValue(quotaStatus({ lucky: { used: 3, limit: 10, resetsAt: null } }));
  await openProfile();

  expect(await screen.findByLabelText('Outfit suggestions, 7 of 10 left')).toBeOnTheScreen();
  const headers = screen.getAllByRole('header').map((header) => header.props.accessibilityLabel as string);
  expect(headers.indexOf('Daily uses')).toBeGreaterThan(headers.indexOf('About'));
});

test('"Sign-in and security" follows the account, with the changes for an email account', async () => {
  jest.mocked(fetchEmailChangeEnabled).mockResolvedValueOnce(true);
  await openProfile();

  expect(await screen.findByRole('button', { name: 'Change password' })).toBeOnTheScreen();
  expect(await screen.findByRole('button', { name: 'Change email' })).toBeOnTheScreen();
  const headers = screen.getAllByRole('header').map((header) => header.props.accessibilityLabel as string);
  expect(headers.indexOf('Sign-in and security')).toBe(headers.indexOf('Account') + 1);
});
