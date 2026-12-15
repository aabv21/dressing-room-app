import { Stack, ThemeProvider, usePathname } from 'expo-router';
import type { ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AuthProvider, useAuth } from '../auth/AuthProvider';
import { ClosetProvider } from '../closet/ClosetProvider';
import { HouseholdProvider } from '../household/HouseholdProvider';
import { UploadQueueProvider } from '../closet/UploadQueueProvider';
import { WearQueueFlusher } from '../outfits/WearQueueFlusher';
import { I18nProvider } from '../i18n/I18nProvider';
import { quietDevToastsForE2e } from '../lib/e2eLaunch';
import { useUpdateReady } from '../lib/appUpdates';
import { flushErrorReports, installGlobalErrorHandler, reportError, setReportRoute } from '../lib/errorReport';
import { useMinVersionGate } from '../lib/minVersion';
import { presentRemindersInForeground } from '../reminder/dailyReminder';
import { PushClaimSync } from '../push/PushClaimSync';
import { PushTapSync } from '../push/PushTapSync';
import { DailyReminderSync } from '../reminder/DailyReminderSync';
import { ShareIntentSync } from '../share/ShareIntentSync';
import { ErrorScreen } from '../ui/ErrorScreen';
import { UpdateBanner } from '../ui/UpdateBanner';
import { UpdateRequired } from '../ui/UpdateRequired';
import { AppearanceProvider, applyAppearancePreference, readAppearancePreference } from '../ui/appearance';
import { navigationTheme } from '../ui/navigationTheme';
import { OnboardingArrivalContext } from '../ui/onboardingArrival';
import { useScheme, useTheme } from '../ui/useTheme';

// The splash stays up until `AuthProvider` first settles (auth event, then the profile when signed
// in), so no intermediate route flashes before the guards know which group to show.
void SplashScreen.preventAutoHideAsync();
// For native dialogs and the keyboard, before the first render; `AppearanceProvider` pins the screens.
applyAppearancePreference(readAppearancePreference());
quietDevToastsForE2e();
presentRemindersInForeground();
installGlobalErrorHandler();

/**
 * Any screen that throws while rendering lands here (expo-router wraps this layout in it), so the
 * providers above are gone: it brings its own `AppearanceProvider` and `I18nProvider` for the chosen
 * appearance and language, and offers "Restart to update" once a fix is downloaded.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps): React.JSX.Element {
  // The update banner unmounted with the layout, and a caught render error never triggers native error
  // recovery, so this screen looks for the fix itself.
  const update = useUpdateReady({ checkOnMount: true });
  useEffect(() => {
    void reportError(error);
  }, [error]);
  return (
    <AppearanceProvider>
      <I18nProvider>
        <ErrorScreen
          onRetry={() => {
            void retry();
          }}
          {...(update.ready ? { onRestart: update.restart } : {})}
        />
      </I18nProvider>
    </AppearanceProvider>
  );
}

/** Keeps the crash reports' route in step with the router. */
function ReportRouteSync(): null {
  const pathname = usePathname();
  useEffect(() => {
    setReportRoute(pathname);
  }, [pathname]);
  return null;
}

type Settled = { status: 'signedOut' | 'signedIn'; onboardingComplete: boolean; userId: string | null };

// `status` goes back to `'loading'` on every user change (e.g. right after sign-in, before the profile
// loads); unmounting the navigator then would blank the screen mid-request, so only the first load
// renders `null` (behind the splash) and later ones keep the last settled guards under a busy overlay.
// Finishing onboarding lands on the Closet (first goal: favorites); every other way in opens on Today.
// `lastSettled` is state set during render, not a ref: it's read during render (react-hooks/refs).
function Guards() {
  const c = useTheme();
  const { status, userId, onboardingComplete } = useAuth();
  const [lastSettled, setLastSettled] = useState<Settled | null>(null);
  const [arrivalPending, setArrivalPending] = useState(false);
  const settleArrival = useCallback(() => {
    setArrivalPending(false);
  }, []);
  const arrival = useMemo(() => ({ pending: arrivalPending, settle: settleArrival }), [arrivalPending, settleArrival]);
  const versionGate = useMinVersionGate();

  if (
    status !== 'loading' &&
    (lastSettled === null ||
      lastSettled.status !== status ||
      lastSettled.onboardingComplete !== onboardingComplete ||
      lastSettled.userId !== userId)
  ) {
    const finishedOnboarding =
      lastSettled !== null &&
      lastSettled.status === 'signedIn' &&
      !lastSettled.onboardingComplete &&
      lastSettled.userId === userId &&
      status === 'signedIn' &&
      onboardingComplete;
    setArrivalPending(finishedOnboarding);
    setLastSettled({ status, onboardingComplete, userId });
  }

  useEffect(() => {
    if (status !== 'loading' || versionGate === 'blocked') {
      void SplashScreen.hideAsync();
    }
  }, [status, versionGate]);

  // Nothing else is reachable from a build the server no longer supports.
  if (versionGate === 'blocked') {
    return <UpdateRequired />;
  }

  let active: Settled;
  if (status === 'signedOut' || status === 'signedIn') {
    active = { status, onboardingComplete, userId };
  } else if (lastSettled !== null) {
    active = lastSettled;
  } else {
    // First-ever load: no guards have settled yet, so the splash stays up.
    return null;
  }

  const stack = (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={active.status === 'signedOut'}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      <Stack.Protected guard={active.status === 'signedIn' && !active.onboardingComplete}>
        <Stack.Screen name="(onboarding)" />
      </Stack.Protected>
      <Stack.Protected guard={active.status === 'signedIn' && active.onboardingComplete}>
        <Stack.Screen name="(tabs)" />
        {/* Closet screens without the tab bar. The camera, the photo editor and "Several from one photo" are full-screen
            modals; review and the garment detail are plain pushes, so the back gesture returns to the closet. */}
        <Stack.Screen name="camera" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="photo-edit" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="find-garments" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="selfie" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="review" />
        <Stack.Screen name="garment/[id]" />
        <Stack.Screen name="sell/[id]" />
        {/* "Add from a store link", pushed from the closet's "Add from…" and by the share sheet, which
            also pushes a shared photo's preview. */}
        <Stack.Screen name="add-link" />
        <Stack.Screen name="add-shared" />
        {/* Laundry day, pushed from the closet and from Today's empty list. */}
        <Stack.Screen name="laundry" />
        {/* The monthly and yearly recap, pushed from Stats and Today's card. */}
        <Stack.Screen name="recap" />
        {/* The challenge, pushed from Stats' challenge tile. */}
        <Stack.Screen name="challenge" />
        {/* Polls by link, pushed from the Closet tab's Saved segment: the list, a new poll, one poll. */}
        <Stack.Screen name="polls" />
        <Stack.Screen name="new-poll" />
        <Stack.Screen name="poll/[id]" />
        {/* The rating, pushed from Today and Build with the outfit's garment ids. */}
        <Stack.Screen name="rate" />
        {/* The planner and trip packing, pushed from Today. */}
        <Stack.Screen name="plan" />
        <Stack.Screen name="trip" />
        {/* "Should I buy it?" and "Ask your stylist", pushed from For you. */}
        <Stack.Screen name="buy-check" />
        <Stack.Screen name="wishlist" />
        <Stack.Screen name="stylist" />
        {/* The household, pushed from Profile; a member's shared piece, pushed from the Closet tab's Family segment. */}
        <Stack.Screen name="household" />
        <Stack.Screen name="family/[id]" />
        {/* "Import a closet", pushed from Profile's Privacy section. */}
        <Stack.Screen name="import" />
        <Stack.Screen name="change-password" />
        <Stack.Screen name="change-email" />
        {/* The color palette, pushed from Profile. */}
        <Stack.Screen name="palette" />
        {/* Today's city: a sheet over the tabs, so closing it lands back on Today. */}
        <Stack.Screen name="city" options={{ presentation: 'modal' }} />
      </Stack.Protected>
    </Stack>
  );

  return (
    <OnboardingArrivalContext.Provider value={arrival}>
      <View style={styles.fill}>
        {active.status === 'signedIn' && active.userId !== null ? (
          // Keyed by user: another account never sees the previous one's closet or upload queue.
          <ClosetProvider key={active.userId}>
            <HouseholdProvider>
              <UploadQueueProvider>
                {stack}
                {active.onboardingComplete ? <ShareIntentSync /> : null}
              </UploadQueueProvider>
            </HouseholdProvider>
            <WearQueueFlusher />
            {active.onboardingComplete ? <DailyReminderSync /> : null}
            {active.onboardingComplete ? <PushTapSync /> : null}
            {active.onboardingComplete ? <PushClaimSync userId={active.userId} /> : null}
          </ClosetProvider>
        ) : (
          stack
        )}
        {status === 'loading' ? (
          <View style={styles.busyOverlay} pointerEvents="none" testID="auth-busy-overlay">
            <ActivityIndicator color={c.accent} />
          </View>
        ) : null}
        <UpdateBanner />
      </View>
    </OnboardingArrivalContext.Provider>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  busyOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingTop: 12,
  },
});

/**
 * What lives outside the screens' own views follows the scheme: the status bar's icons, the root view a keyboard or
 * a transition uncovers (the splash's color, so nothing flashes white), and React Navigation's theme.
 */
function SchemeChrome({ children }: { children: React.ReactNode }): React.JSX.Element {
  const c = useTheme();
  const scheme = useScheme();
  const theme = useMemo(() => navigationTheme(c, scheme), [c, scheme]);
  useEffect(() => {
    // A failure leaves the root view its native color, which only shows during a transition.
    SystemUI.setBackgroundColorAsync(c.gradients.background[0]).catch(() => undefined);
  }, [c]);
  return (
    <ThemeProvider value={theme}>
      {/* `auto`, from the app's own scheme: expo-status-bar's `auto` misses Profile's choice on Android. The camera
          and the photo tools set their own light icons over their dark screens. */}
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      {children}
    </ThemeProvider>
  );
}

export default function RootLayout() {
  // Reports a crash left queued: by a fatal error last time, or while offline.
  useEffect(() => {
    void flushErrorReports();
  }, []);
  return (
    <AppearanceProvider>
      <I18nProvider>
        <AuthProvider>
          <SchemeChrome>
            <ReportRouteSync />
            <Guards />
          </SchemeChrome>
        </AuthProvider>
      </I18nProvider>
    </AppearanceProvider>
  );
}
