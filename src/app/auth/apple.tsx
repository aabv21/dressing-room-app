import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { appleWebSignInInFlight, resumeAppleWebSignIn } from '../../auth/authService';

// Android hands Auth's Apple redirect to the router too; outside every guard, so it resolves signed in or
// out (docs/app.md#sign-in-with-apple-on-android). PKCE makes a foreign code useless on this phone.
export default function AppleRedirectRoute(): React.JSX.Element | null {
  const { code } = useLocalSearchParams<{ code?: string }>();
  // Read once: in flight, Welcome is underneath waiting on the tab's promise, which exchanges the code
  // and shows the outcome. Otherwise Android restarted the app meanwhile and this finishes the sign-in.
  const [waiting] = useState(appleWebSignInInFlight);

  useEffect(() => {
    if (waiting) router.back();
    else if (typeof code === 'string' && code !== '') void resumeAppleWebSignIn(code);
  }, [code, waiting]);

  return waiting ? null : <Redirect href="/" />;
}
