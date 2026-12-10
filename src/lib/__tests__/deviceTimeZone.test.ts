import { getCalendars } from 'expo-localization';

import { deviceTimeZone } from '../deviceTimeZone';

jest.mock('expo-localization', () => ({ getCalendars: jest.fn() }));

const calendars = jest.mocked(getCalendars);

test("is the phone's IANA time zone", () => {
  calendars.mockReturnValue([{ timeZone: 'America/Bogota' }] as unknown as ReturnType<typeof getCalendars>);
  expect(deviceTimeZone()).toBe('America/Bogota');
});

test.each([
  ['the phone names none', [{ timeZone: null }]],
  ['it is empty', [{ timeZone: '' }]],
])('is null when %s', (_, answer) => {
  calendars.mockReturnValue(answer as unknown as ReturnType<typeof getCalendars>);
  expect(deviceTimeZone()).toBeNull();
});
