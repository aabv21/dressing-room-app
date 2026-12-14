// Jest runs in America/Bogota (UTC−5, jest.config.ts); 2026-12-14 is a Monday, 2026-12-19 a Saturday.
import { occasionFromEvents, type DayEvent } from '../occasionFromEvents';

const MONDAY = '2026-12-14';
const SATURDAY = '2026-12-19';

/** A timed event from local `YYYY-MM-DDTHH:MM` times. */
function timed(title: string, start: string, end: string): DayEvent {
  return { title, start: new Date(start), end: new Date(end), allDay: false };
}

/** A timed event on `day` from local hours. */
function at(title: string, startHour: number, endHour: number, day = MONDAY): DayEvent {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return { title, start: new Date(y, m - 1, d, startHour), end: new Date(y, m - 1, d, endHour), allDay: false };
}

test('a standup in the morning is office', () => {
  expect(occasionFromEvents([timed('Team standup', '2026-12-14T09:00', '2026-12-14T09:15')], MONDAY)).toBe('office');
});

test('Spanish and English titles both match, accents and emoji ignored', () => {
  expect(occasionFromEvents([at('Reunión con el cliente 🚀', 19, 20)], MONDAY)).toBe('office');
  expect(occasionFromEvents([at('Clase de cálculo', 19, 20)], MONDAY)).toBe('university');
  expect(occasionFromEvents([at('Gym 💪', 19, 20)], MONDAY)).toBe('sport');
});

test('an unmatched weekday event in work hours is office; outside them or on a weekend it is nothing', () => {
  expect(occasionFromEvents([at('Ana', 10, 11)], MONDAY)).toBe('office');
  expect(occasionFromEvents([at('Ana', 19, 20)], MONDAY)).toBeNull();
  expect(occasionFromEvents([at('Ana', 6, 8)], MONDAY)).toBeNull();
  expect(occasionFromEvents([at('Ana', 17, 19)], MONDAY)).toBe('office');
  expect(occasionFromEvents([at('Ana', 10, 11, SATURDAY)], SATURDAY)).toBeNull();
});

test('a day off silences the work-hours guess, and "out of office" is not office', () => {
  const outOfOffice: DayEvent = { title: 'Out of office', start: new Date(2026, 11, 14), end: new Date(2026, 11, 15), allDay: true };
  expect(occasionFromEvents([outOfOffice, at('Ana', 10, 11)], MONDAY)).toBeNull();
  expect(occasionFromEvents([at('Out of office', 9, 18)], MONDAY)).toBeNull();
  expect(occasionFromEvents([at('Vacaciones', 9, 18)], MONDAY)).toBeNull();
  // A real occasion still shows on a day off.
  expect(occasionFromEvents([at('Vacation', 0, 23), at('Wedding', 18, 22)], MONDAY)).toBe('event');
});

test('a personal appointment counts for nothing', () => {
  expect(occasionFromEvents([at('Dentist', 10, 11)], MONDAY)).toBeNull();
  expect(occasionFromEvents([at('Cita médica', 10, 11)], MONDAY)).toBeNull();
  expect(occasionFromEvents([at('Doctor appointment', 10, 11), at('Standup', 9, 10)], MONDAY)).toBe('office');
});

test('within a title the more specific word wins', () => {
  expect(occasionFromEvents([at('Salir a correr', 19, 20)], MONDAY)).toBe('sport');
  expect(occasionFromEvents([at('Fiesta en casa', 19, 20)], MONDAY)).toBe('going_out');
  expect(occasionFromEvents([at('Work from home', 9, 18)], MONDAY)).toBe('office');
  expect(occasionFromEvents([at('Cena formal', 19, 22)], MONDAY)).toBe('event');
});

test('across the day the event outranks office, office outranks going out and sport', () => {
  expect(occasionFromEvents([at('Standup', 9, 10), at('Wedding', 18, 23)], MONDAY)).toBe('event');
  expect(occasionFromEvents([at('Standup', 9, 10), at('Dinner with friends', 20, 22)], MONDAY)).toBe('office');
  expect(occasionFromEvents([at('Gym', 7, 8, SATURDAY), at('Brunch', 11, 13, SATURDAY)], SATURDAY)).toBe('going_out');
  expect(occasionFromEvents([at('Ana', 10, 11), at('Yoga', 19, 20)], MONDAY)).toBe('office');
  expect(occasionFromEvents([at('Rest day', 0, 23, SATURDAY), at('Yoga', 9, 10, SATURDAY)], SATURDAY)).toBe('sport');
});

test('midnight edges: yesterday until midnight and tomorrow from midnight do not count', () => {
  expect(occasionFromEvents([timed('Wedding', '2026-12-13T22:00', '2026-12-14T00:00')], MONDAY)).toBeNull();
  expect(occasionFromEvents([timed('Wedding', '2026-12-15T00:00', '2026-12-15T01:00')], MONDAY)).toBeNull();
  expect(occasionFromEvents([timed('Wedding', '2026-12-14T23:30', '2026-12-15T01:00')], MONDAY)).toBe('event');
  expect(occasionFromEvents([timed('Wedding', '2026-12-13T22:00', '2026-12-14T00:01')], MONDAY)).toBe('event');
});

test('an Android all-day event (UTC midnights) covers its own date only', () => {
  // Tomorrow's: in Bogotá it starts at 19:00 today.
  const tomorrow: DayEvent = { title: 'Wedding', start: new Date(Date.UTC(2026, 11, 15)), end: new Date(Date.UTC(2026, 11, 16)), allDay: true };
  expect(occasionFromEvents([tomorrow], MONDAY)).toBeNull();
  expect(occasionFromEvents([tomorrow], '2026-12-15')).toBe('event');
  const twoDays: DayEvent = { title: 'Wedding', start: new Date(Date.UTC(2026, 11, 13)), end: new Date(Date.UTC(2026, 11, 15)), allDay: true };
  expect(occasionFromEvents([twoDays], MONDAY)).toBe('event');
  expect(occasionFromEvents([twoDays], '2026-12-15')).toBeNull();
});

test('an iOS all-day event (local midnights) covers its own date', () => {
  const today: DayEvent = { title: 'Boda', start: new Date(2026, 11, 14), end: new Date(2026, 11, 14, 23, 59, 59), allDay: true };
  expect(occasionFromEvents([today], MONDAY)).toBe('event');
  expect(occasionFromEvents([today], '2026-12-15')).toBeNull();
  expect(occasionFromEvents([today], '2026-12-13')).toBeNull();
});

test('all-day events never trigger the work-hours guess', () => {
  const ana: DayEvent = { title: 'Ana', start: new Date(Date.UTC(2026, 11, 14)), end: new Date(Date.UTC(2026, 11, 15)), allDay: true };
  expect(occasionFromEvents([ana], MONDAY)).toBeNull();
});

test('no events, blank titles and zero-length events', () => {
  expect(occasionFromEvents([], MONDAY)).toBeNull();
  expect(occasionFromEvents([at('', 10, 11)], MONDAY)).toBe('office');
  expect(occasionFromEvents([at('Standup', 9, 9)], MONDAY)).toBe('office');
});

test('a word inside another word is no match', () => {
  expect(occasionFromEvents([at('Officer training', 19, 20)], MONDAY)).toBeNull();
  expect(occasionFromEvents([at('Classical music', 19, 20)], MONDAY)).toBeNull();
});
