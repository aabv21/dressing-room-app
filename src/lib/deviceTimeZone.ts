import { getCalendars } from 'expo-localization';

/** The phone's IANA time zone ("Europe/Madrid"); null when it names none. */
export function deviceTimeZone(): string | null {
  const { timeZone } = getCalendars()[0];
  return timeZone === null || timeZone === '' ? null : timeZone;
}
