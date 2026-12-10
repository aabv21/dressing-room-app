// The app's public links: where to get the latest build, the privacy policy and the contact address.
import type { Locale } from '../i18n';

/** The published policy (docs/owner-runbook.md#8-privacy-policy-and-store-forms), one page per language. */
const PRIVACY_POLICY_URLS: Readonly<Record<Locale, string>> = {
  en: 'https://aabv21.github.io/dressing-room-privacy/',
  es: 'https://aabv21.github.io/dressing-room-privacy/es',
};

/** The app's public address, the one the privacy policy names. */
export const CONTACT_EMAIL = 'hello.aabv21@gmail.com';

export function privacyPolicyUrl(locale: Locale): string {
  return locale === 'es' ? PRIVACY_POLICY_URLS.es : PRIVACY_POLICY_URLS.en;
}

/** Where "Update Dressing Room" sends an outdated build when `EXPO_PUBLIC_UPDATE_URL` isn't set. */
export const DEFAULT_UPDATE_URL = 'https://aabv21.github.io/dressing-room-privacy/';

// NOTE: the update link is the privacy site, which has no download, until a store listing exists; upgrade: set EXPO_PUBLIC_UPDATE_URL to the Play or App Store listing once the app is published.
/** `EXPO_PUBLIC_UPDATE_URL` when it's an https URL, else the default. */
export function updatePageUrl(): string {
  // Expo inlines only a literal `process.env.EXPO_PUBLIC_*` member expression.
  const url = process.env.EXPO_PUBLIC_UPDATE_URL;
  return url !== undefined && url.startsWith('https://') ? url : DEFAULT_UPDATE_URL;
}
