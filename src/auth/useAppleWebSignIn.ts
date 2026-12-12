// Whether Welcome offers Sign in with Apple on Android: only while the owner's `apple_web_sign_in` flag is on
// (docs/app.md#sign-in-with-apple-on-android).
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { fetchPublicAppConfig, type PublicAppConfig } from '../lib/publicAppConfig';

/** One read per mount on Android; false until it answers, and when it fails. Never true off Android. */
export function useAppleWebSignIn(read: () => Promise<PublicAppConfig> = fetchPublicAppConfig): boolean {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    let active = true;
    read().then(
      (config) => {
        if (active) setEnabled(config.appleWebSignIn);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [read]);

  return enabled;
}
