// Uses expo-router's own testing library against the REAL route tree and navigator (not a
// Stack/Stack.Protected test double), confirmed to work with this repo's installed expo-router
// 58.0.29: `renderRouter({ appDir: 'src/app', overrides: {} }, options)` resolves against the real
// filesystem tree under `src/app` (see node_modules/expo-router/build/testing-library/
// context-stubs.js's `requireContextWithOverrides`, which requires a real `overrides` object —
// `{}` here, since this suite overrides no individual route). Because this file renders through
// the real navigator, `expo-router` itself must NOT be mocked here (unlike auth-screens.test.tsx,
// which renders screens in isolation and mocks `router`); AuthProvider stays mocked at the
// `useAuth()` seam so each case can drive an exact status/onboardingComplete combination.
// The closet providers wrap the signed-in navigator; this suite doesn't test the closet.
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
// The signed-in layout mounts it; it would load the Supabase client through logWear.
jest.mock('../outfits/WearQueueFlusher', () => ({ WearQueueFlusher: () => null }));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/garmentRepositoryMock.ts
jest.mock('../closet/garmentRepository', () => require('../test/garmentRepositoryMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../closet/UploadQueueProvider', () => require('../test/closetProvidersMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../outfits/aiClient', () => require('../test/outfitClientsMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../outfits/outfitRepository', () => require('../test/outfitClientsMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../outfits/suggestionFeedback', () => require('../test/outfitClientsMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../planner/plannedOutfits', () => require('../test/plannerClientsMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../stats/wearsRepository', () => require('../test/statsClientsMock'));

jest.mock('../auth/AuthProvider', () => ({
  AuthProvider: ({ children }: { children?: React.ReactNode }) => children,
  useAuth: jest.fn(() => ({
    status: 'signedOut',
    userId: null,
    onboardingComplete: false,
    email: null,
    refreshProfile: jest.fn(() => Promise.resolve(true)),
  })),
}));

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(() => Promise.resolve()),
  hideAsync: jest.fn(() => Promise.resolve()),
}));

// The auth screens read `public_app_config()` for the sign-in check: no site key here.
jest.mock('../lib/publicAppConfig', () => jest.requireActual<typeof import('../test/publicAppConfigMock')>('../test/publicAppConfigMock'));
jest.mock('react-native-reanimated', () => jest.requireActual<typeof import('../test/reanimatedMock')>('../test/reanimatedMock'));
jest.mock('../auth/authService', () => ({
  signUpWithEmail: jest.fn(),
  signInWithEmail: jest.fn(),
  requestPasswordReset: jest.fn(),
  confirmPasswordReset: jest.fn(),
  newSignUpVerifier: jest.fn(),
  verifySignUpCode: jest.fn(),
  claimSignUpPassword: jest.fn(),
  startSession: jest.fn(),
  resendSignUpCode: jest.fn(),
  signInWithApple: jest.fn(),
  signInWithAppleWeb: jest.fn(),
  appleWebSignInInFlight: jest.fn(() => false),
  resumeAppleWebSignIn: jest.fn(() => Promise.resolve({ ok: true })),
  signInWithGoogle: jest.fn(),
  signOut: jest.fn(),
}));

// The (onboarding) layout reads the profile on mount; this suite only checks which group the guard
// picks, so the read never settles here.
jest.mock('../profile/profileRepository', () => ({
  getProfile: jest.fn(() => new Promise(() => undefined)),
  saveProfile: jest.fn(),
  completeOnboarding: jest.fn(),
}));

jest.mock('expo-apple-authentication', () => ({
  AppleAuthenticationButton: () => null,
  AppleAuthenticationButtonType: { CONTINUE: 1 },
  AppleAuthenticationButtonStyle: { BLACK: 2 },
}));

import * as SplashScreen from 'expo-splash-screen';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { appleWebSignInInFlight, resumeAppleWebSignIn } from '../auth/authService';
import { clearCodeScreenHandoff, handOffToCodeScreen } from '../auth/signUpHandoff';

const mockedUseAuth = jest.mocked(useAuth);
const mockedInFlight = jest.mocked(appleWebSignInInFlight);
const mockedResume = jest.mocked(resumeAppleWebSignIn);
const APPLE_INCOMPLETE = "Apple didn't finish signing you in. Try again, or use another way to sign in.";

type AuthState = ReturnType<typeof useAuth>;

function authState(overrides: Partial<AuthState>): AuthState {
  return {
    status: 'signedOut',
    userId: null,
    email: null,
    onboardingComplete: false,
    profile: null,
    profileStatus: 'loading',
    refreshProfile: jest.fn(),
    replaceProfileLocal: jest.fn(),
    ...overrides,
  };
}

function renderAt(initialUrl: string) {
  return renderRouter({ appDir: 'src/app', overrides: {} }, { initialUrl });
}

beforeEach(() => {
  jest.clearAllMocks();
});

test('loading (first settle) renders no route and keeps the splash screen up', async () => {
  mockedUseAuth.mockReturnValue(authState({ status: 'loading' }));
  await renderAt('/');

  expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
});

test('signedOut resolves to /welcome and hides the splash screen once settled', async () => {
  mockedUseAuth.mockReturnValue(authState({ status: 'signedOut' }));
  const result = await renderAt('/');

  expect(result.getPathname()).toBe('/welcome');
  await waitFor(() => {
    expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
  });
});

test('a deep link to /closet while signed out lands on /welcome instead', async () => {
  mockedUseAuth.mockReturnValue(authState({ status: 'signedOut' }));
  const result = await renderAt('/closet');

  expect(result.getPathname()).toBe('/welcome');
});

test('signed out, after a sign-up on this phone the code screen is part of the (auth) group', async () => {
  mockedUseAuth.mockReturnValue(authState({ status: 'signedOut' }));
  handOffToCodeScreen({ email: 'new@example.com', from: 'signup', password: 'Password123!' });
  const result = await renderAt('/verify-email');

  expect(result.getPathname()).toBe('/verify-email');
  expect(result.getSegments()).toContain('(auth)');
  expect(await result.findByText('If new@example.com is new here, a 6-digit code is on its way. Enter it to finish creating your account.')).toBeTruthy();
});

// A link can name any address; only a sign-up or sign-in on this phone opens the code screen.
test('a link to the code screen with nothing handed over lands on Welcome', async () => {
  mockedUseAuth.mockReturnValue(authState({ status: 'signedOut' }));
  clearCodeScreenHandoff();
  const result = await renderAt('/verify-email?email=attacker%40example.com&from=signup');

  await waitFor(() => {
    expect(result.getPathname()).toBe('/welcome');
  });
  expect(result.queryByText(/attacker@example\.com/)).toBeNull();
});

test('signedIn with incomplete onboarding resolves into the (onboarding) group', async () => {
  mockedUseAuth.mockReturnValue(
    authState({ status: 'signedIn', userId: 'user-1', onboardingComplete: false }),
  );
  const result = await renderAt('/');

  expect(result.getSegments()).toContain('(onboarding)');
});

test('signedIn with complete onboarding resolves into the (tabs) group at /', async () => {
  mockedUseAuth.mockReturnValue(
    authState({ status: 'signedIn', userId: 'user-1', onboardingComplete: true }),
  );
  const result = await renderAt('/');

  expect(result.getSegments()).toContain('(tabs)');
  expect(result.getPathname()).toBe('/');
});

// "/" names every group's index, so these lean on the router opening the one the session allows; expo-router 58.1
// drops the navigation instead (docs/owner-runbook.md#4-eas-project-and-builds).
describe('signed in, a navigation to "/" from outside the tabs lands on Today', () => {
  beforeEach(() => {
    mockedUseAuth.mockReturnValue(authState({ status: 'signedIn', userId: 'user-1', onboardingComplete: true }));
  });

  test.each([
    [
      "Review's Today button (dismissTo)",
      () => {
        router.dismissTo('/');
      },
    ],
    [
      "the reminder's tap (navigate)",
      () => {
        router.navigate('/');
      },
    ],
  ])('%s over a pushed screen', async (_name, goToToday) => {
    const result = await renderAt('/closet');
    await act(() => {
      router.push('/laundry');
    });
    expect(result.getPathname()).toBe('/laundry');

    await act(goToToday);

    expect(result.getPathname()).toBe('/');
    expect(result.getSegments()).toContain('(tabs)');
  });

  test("the city sheet's close (replace) when a link opened it with nothing underneath", async () => {
    const result = await renderAt('/city');
    expect(result.getPathname()).toBe('/city');

    await act(() => {
      router.replace('/');
    });

    expect(result.getPathname()).toBe('/');
    expect(result.getSegments()).toContain('(tabs)');
  });
});

// The session changes under a mounted navigator, as in the app; every other case here starts with it settled.
describe('a session change while the app runs', () => {
  let current: AuthState;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const useStoredAuth = (): AuthState => useSyncExternalStore(subscribe, () => current);

  async function setAuth(next: AuthState): Promise<void> {
    current = next;
    await act(() => {
      listeners.forEach((listener) => {
        listener();
      });
    });
  }

  beforeEach(() => {
    listeners.clear();
    mockedUseAuth.mockImplementation(useStoredAuth);
  });

  test('signing out on Today lands on Welcome, through the (auth) group\'s index', async () => {
    current = authState({ status: 'signedIn', userId: 'user-1', onboardingComplete: true });
    const result = await renderAt('/');
    expect(result.getSegments()).toContain('(tabs)');

    await setAuth(authState({ status: 'signedOut' }));

    await waitFor(() => {
      expect(result.getPathname()).toBe('/welcome');
    });
  });

  test('signing in on Welcome lands on Today', async () => {
    current = authState({ status: 'signedOut' });
    const result = await renderAt('/');
    expect(result.getPathname()).toBe('/welcome');

    await setAuth(authState({ status: 'signedIn', userId: 'user-1', onboardingComplete: true }));

    await waitFor(() => {
      expect(result.getSegments()).toContain('(tabs)');
    });
    expect(result.getPathname()).toBe('/');
  });
});

// Android hands Auth's redirect (`dressingroom://auth/apple?code=…`) to the router as well as to the tab's promise.
describe('the Apple sign-in redirect (/auth/apple)', () => {
  const ORIGINAL_OS = Platform.OS;

  beforeEach(() => {
    Platform.OS = 'android';
    mockedInFlight.mockReturnValue(false);
    mockedResume.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    Platform.OS = ORIGINAL_OS;
  });

  test('signed out on Android with no sign-in in flight (Android restarted the app), finishes it with the code', async () => {
    mockedUseAuth.mockReturnValue(authState({ status: 'signedOut' }));
    const result = await renderAt('/auth/apple?code=the-code');

    await waitFor(() => {
      expect(result.getPathname()).toBe('/welcome');
    });
    expect(mockedResume).toHaveBeenCalledWith('the-code');
    expect(result.queryByText(APPLE_INCOMPLETE)).toBeNull();
  });

  test('a code it finishes that Auth refuses (a crafted link, a stale verifier) is said on Welcome, not dropped', async () => {
    mockedUseAuth.mockReturnValue(authState({ status: 'signedOut' }));
    mockedResume.mockResolvedValue({ ok: false, error: 'auth.error.appleIncomplete' });
    const result = await renderAt('/auth/apple?code=crafted');

    await waitFor(() => {
      expect(result.getPathname()).toBe('/welcome');
    });
    expect(await result.findByText(APPLE_INCOMPLETE)).toBeTruthy();
  });

  test('leaves the code to the Welcome sign-in still in flight, and goes back to that same screen', async () => {
    mockedUseAuth.mockReturnValue(authState({ status: 'signedOut' }));
    const result = await renderAt('/welcome');
    await fireEvent.changeText(result.getByLabelText('Email'), 'kept@example.com');
    mockedInFlight.mockReturnValue(true);

    await act(() => {
      router.push('/auth/apple?code=the-code');
    });

    await waitFor(() => {
      expect(result.getPathname()).toBe('/welcome');
    });
    expect(mockedResume).not.toHaveBeenCalled();
    // The same Welcome, not a new one: what it holds (and the tab's outcome it will show) survives.
    expect(result.getByLabelText('Email').props.value).toBe('kept@example.com');
  });

  test('a redirect with no code (Apple or Auth refused) finishes nothing', async () => {
    mockedUseAuth.mockReturnValue(authState({ status: 'signedOut' }));
    const result = await renderAt('/auth/apple?error=access_denied');

    await waitFor(() => {
      expect(result.getPathname()).toBe('/welcome');
    });
    expect(mockedResume).not.toHaveBeenCalled();
  });

  test('signed in, a link never reaches Auth or the stored verifier, and lands on Today', async () => {
    mockedUseAuth.mockReturnValue(authState({ status: 'signedIn', userId: 'user-1', onboardingComplete: true }));
    const result = await renderAt('/auth/apple?code=old-code');

    await waitFor(() => {
      expect(result.getSegments()).toContain('(tabs)');
    });
    expect(result.getPathname()).toBe('/');
    expect(mockedResume).not.toHaveBeenCalled();
  });

  test('signed in with onboarding unfinished, a link lands in the (onboarding) group', async () => {
    mockedUseAuth.mockReturnValue(authState({ status: 'signedIn', userId: 'user-1', onboardingComplete: false }));
    const result = await renderAt('/auth/apple?code=old-code');

    await waitFor(() => {
      expect(result.getSegments()).toContain('(onboarding)');
    });
    expect(mockedResume).not.toHaveBeenCalled();
  });

  test('on iOS, which never starts a web sign-in, a link finishes nothing', async () => {
    Platform.OS = 'ios';
    mockedUseAuth.mockReturnValue(authState({ status: 'signedOut' }));
    const result = await renderAt('/auth/apple?code=the-code');

    await waitFor(() => {
      expect(result.getPathname()).toBe('/welcome');
    });
    expect(mockedResume).not.toHaveBeenCalled();
  });
});
