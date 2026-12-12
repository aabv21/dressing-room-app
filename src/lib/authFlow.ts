// The app's Auth flow type, kept free of React Native so the integration suites run on the same one
// (docs/app.md#supabase-client-and-storage-srclib).

/** PKCE: Apple's web sign-in on Android comes back as a one-time code; the 6-digit email codes work either way. */
export const AUTH_FLOW_TYPE = 'pkce';
