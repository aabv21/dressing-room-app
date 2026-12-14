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

describe('review: keyword misfires', () => {
  const allDayUtc = (title: string, day: number): DayEvent => ({
    title,
    start: new Date(Date.UTC(2026, 11, day)),
    end: new Date(Date.UTC(2026, 11, day + 1)),
    allDay: true,
  });

  test('a bare appointment ("cita", "appointment") is personal; a romantic date is going out', () => {
    for (const title of ['Cita odontológica', 'Cita con el dermatólogo', 'Cita EPS', 'Cita', 'Appointment', 'Dentist appointment']) {
      expect(occasionFromEvents([at(title, 10, 11)], MONDAY)).toBeNull();
    }
    for (const title of ['Cita romántica', 'Cita romantica', 'Date night', 'First date']) {
      expect(occasionFromEvents([at(title, 20, 22)], MONDAY)).toBe('going_out');
    }
    expect(occasionFromEvents([at('Cita con el cliente', 10, 11)], MONDAY)).toBe('office');
    expect(occasionFromEvents([at('Client appointment', 10, 11)], MONDAY)).toBe('office');
  });

  test('a day-off word never swallows the rest of the title', () => {
    expect(occasionFromEvents([at('Holiday party', 19, 23)], MONDAY)).toBe('going_out');
    expect(occasionFromEvents([at('Office holiday party', 19, 23)], MONDAY)).toBe('going_out');
    expect(occasionFromEvents([at('Fiesta de la oficina', 19, 23)], MONDAY)).toBe('going_out');
    expect(occasionFromEvents([at('Fiesta de fin de año', 19, 23)], MONDAY)).toBe('going_out');
  });

  test('only a day off that covers the day turns the work-hours guess off', () => {
    const planning = timed('Vacation planning', '2026-12-14T09:00', '2026-12-14T09:30');
    expect(occasionFromEvents([planning, at('Ana 1:1', 10, 11)], MONDAY)).toBe('office');
    expect(occasionFromEvents([timed('OOO', '2026-12-14T12:00', '2026-12-14T12:30'), at('Ana', 10, 11)], MONDAY)).toBe('office');
    expect(occasionFromEvents([at('OOO', 8, 18), at('Ana', 10, 11)], MONDAY)).toBeNull();
    expect(occasionFromEvents([allDayUtc('Vacaciones', 14), at('Ana', 10, 11)], MONDAY)).toBeNull();
    expect(occasionFromEvents([allDayUtc('Día libre', 14), at('Ana', 10, 11)], MONDAY)).toBeNull();
  });

  test('"Memorial Day" from a holidays calendar is no event', () => {
    expect(occasionFromEvents([allDayUtc('Memorial Day', 14)], MONDAY)).toBeNull();
  });

  test("school runs and kids' activities are someone else's: no occasion and no work-hours guess", () => {
    for (const title of [
      'School pickup',
      'Pick up kids',
      'Recoger a los niños en el colegio',
      'Kids gymnastics',
      'Kids soccer',
      'Clase de natación de los niños',
      'Fútbol de mi hijo',
    ]) {
      expect(occasionFromEvents([at(title, 15, 17)], MONDAY)).toBeNull();
    }
  });

  test('university words only, and a yoga class is sport', () => {
    expect(occasionFromEvents([at('Clase de yoga', 19, 20)], MONDAY)).toBe('sport');
    expect(occasionFromEvents([at('Yoga class', 19, 20)], MONDAY)).toBe('sport');
    expect(occasionFromEvents([at('Lecture', 19, 20)], MONDAY)).toBe('university');
    expect(occasionFromEvents([at('Examen parcial', 19, 20)], MONDAY)).toBe('university');
    expect(occasionFromEvents([at('Clase de cálculo', 19, 20)], MONDAY)).toBe('university');
    expect(occasionFromEvents([at('School play', 19, 20)], MONDAY)).toBeNull();
    expect(occasionFromEvents([at('Reunión del colegio', 19, 20)], MONDAY)).toBe('office');
    expect(occasionFromEvents([at('Examen de sangre', 7, 8)], MONDAY)).toBeNull();
    expect(occasionFromEvents([at('Blood test at the lab', 10, 11)], MONDAY)).toBeNull();
  });

  test('a bare "event" names nothing, so an event-planning meeting is the office', () => {
    expect(occasionFromEvents([at('Event planning meeting', 10, 11)], MONDAY)).toBe('office');
    expect(occasionFromEvents([at('Planeación del evento', 10, 11)], MONDAY)).toBe('office');
    expect(occasionFromEvents([at('Company event', 19, 22)], MONDAY)).toBeNull();
    expect(occasionFromEvents([at('Evento de la empresa', 19, 22)], MONDAY)).toBeNull();
  });

  test('an event its title marks canceled counts for nothing', () => {
    for (const title of ['Canceled: Team standup', 'Cancelled: Wedding', 'Cancelado: Reunión', 'Cancelada: Boda', 'CANCELED - Gym']) {
      expect(occasionFromEvents([at(title, 19, 20)], MONDAY)).toBeNull();
    }
    expect(occasionFromEvents([at('Canceled: Team standup', 10, 11)], MONDAY)).toBeNull();
  });
});
