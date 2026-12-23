import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';

import { useAuth } from '../../auth/AuthProvider';
import { handOffAppleWebError } from '../../auth/appleWebHandoff';
import { appleWebSignInInFlight, resumeAppleWebSignIn } from '../../auth/authService';
import { makeStyles } from '../../ui/useTheme';

// Android hands Auth's Apple redirect to the router too; outside every guard, so it resolves signed in or
// out (docs/app.md#sign-in-with-apple-on-android). PKCE makes a foreign code useless on this phone.
export default function AppleRedirectRoute(): React.JSX.Element | null {
  const styles = useStyles();
  const { code } = useLocalSearchParams<{ code?: string }>();
  const { status } = useAuth();
  // Read once. In flight, Welcome is underneath waiting on the tab's promise, which owns the code and shows the
  // outcome. Otherwise only a signed-out Android phone may finish one: Android restarted the app while the tab was
  // open. Anywhere else the link never reaches Auth or the stored verifier.
  const [waiting] = useState(appleWebSignInInFlight);
  const [resumable] = useState(
    () => !waiting && Platform.OS === 'android' && status === 'signedOut' && typeof code === 'string' && code !== '',
  );
  const [settled, setSettled] = useState(!resumable);

  useEffect(() => {
    if (waiting) {
      router.back();
      return undefined;
    }
    if (!resumable || typeof code !== 'string') return undefined;
    let active = true;
    void resumeAppleWebSignIn(code).then((result) => {
      // The Welcome the redirect lands on says why; a success moves the guard on instead.
      if (!result.ok && result.error !== 'auth.error.cancelled') handOffAppleWebError(result.error);
      if (active) setSettled(true);
    });
    return () => {
      active = false;
    };
  }, [code, resumable, waiting]);

  if (waiting) return null;
  if (settled) return <Redirect href="/" />;
  return (
    <View style={styles.busy}>
      <ActivityIndicator />
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    busy: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.surface,
    },
  }),
);
