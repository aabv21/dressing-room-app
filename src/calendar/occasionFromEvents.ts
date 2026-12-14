// Today's events turned into one occasion on the phone, by whole-word keywords in both languages
// (docs/app.md#the-calendar-srccalendar). Only the occasion comes out.
import type { Occasion } from '../closet/catalog';
import { localDate } from '../lib/localDate';
import { hasPhrase, normalizeWords } from '../lib/wordMatch';

/** One calendar event as the phone reports it, already read into dates. */
export type DayEvent = { title: string; start: Date; end: Date; allDay: boolean };

type Rules = readonly (readonly [Occasion, readonly string[]])[];

// Both languages for every title: a calendar's titles don't follow the app's language. Checked in this
// order, so within a title the more specific word wins ("salir a correr" is sport, "cena formal" an event,
// "fiesta en casa" going out, "work from home" the office, as dictation reads them). No bare "event" or
// "cita": an "event planning meeting" is work, and a "cita" is any appointment in Latin America.
const TITLE_RULES: Rules = [
  [
    'sport',
    ['gym', 'gimnasio', 'workout', 'work out', 'running', 'jog', 'jogging', 'run club', '5k', '10k', 'marathon', 'maraton',
      'yoga', 'pilates', 'crossfit', 'spinning', 'cycling', 'ciclismo', 'bike ride', 'swim', 'swimming', 'natacion', 'nadar',
      'soccer', 'football', 'futbol', 'futsal', 'tennis', 'tenis', 'padel', 'basketball', 'baloncesto', 'volleyball',
      'voleibol', 'hike', 'hiking', 'caminata', 'senderismo', 'climbing', 'escalada', 'boxing', 'boxeo', 'entrenamiento',
      'entrenar', 'correr', 'trotar'],
  ],
  [
    'event',
    ['wedding', 'boda', 'matrimonio', 'gala', 'ceremony', 'ceremonia', 'graduation', 'graduacion', 'grado', 'christening',
      'baptism', 'bautizo', 'primera comunion', 'funeral', 'velorio', 'quinceanera', 'quince anos', 'prom', 'black tie',
      'cocktail', 'coctel', 'reception', 'recepcion', 'formal'],
  ],
  [
    'office',
    ['work', 'trabajo', 'office', 'oficina', 'home office', 'wfh', 'teletrabajo', 'meeting', 'reunion', 'junta', 'comite',
      'standup', 'stand up', 'sync', 'one on one', 'interview', 'entrevista', 'client', 'clients', 'cliente', 'clientes',
      'kickoff', 'kick off', 'all hands', 'town hall', 'workshop', 'presentation', 'presentacion', 'review', 'retro',
      'retrospective', 'sprint', 'planning', 'planeacion', 'onboarding', 'conference', 'conferencia', 'congreso',
      'webinar', 'capacitacion', 'negocios', 'business'],
  ],
  [
    'university',
    ['university', 'universidad', 'college', 'la u', 'facultad', 'class', 'classes', 'clase', 'clases', 'lecture', 'catedra',
      'seminar', 'seminario', 'campus', 'exam', 'examen', 'midterm', 'parcial', 'parciales', 'finals', 'study group',
      'grupo de estudio', 'thesis', 'tesis', 'tutoring', 'tutoria', 'monitoria'],
  ],
  [
    'going_out',
    ['party', 'fiesta', 'rumba', 'dinner', 'cena', 'drinks', 'tragos', 'brunch', 'lunch', 'almuerzo', 'date night',
      'first date', 'cita romantica', 'night out', 'salida', 'bar', 'club', 'discoteca', 'concert', 'concierto', 'movie',
      'movies', 'cinema', 'cine', 'theater', 'theatre', 'teatro', 'happy hour', 'barbecue', 'bbq', 'asado', 'picnic',
      'festival'],
  ],
  ['home', ['home', 'casa', 'en casa', 'stay home', 'stay in', 'rest day', 'descanso', 'descansar', 'relax', 'quedarme en casa']],
];

// Checked before the rules above: a work party is going out, though "office" comes first there.
const PHRASE_RULES: Rules = [
  ['going_out', ['office party', 'work party', 'fiesta de la oficina', 'fiesta de oficina', 'fiesta de la empresa', 'fiesta de trabajo']],
];

// What to dress for when the day's events name several occasions: the most demanding first, and home last.
const DAY_ORDER: readonly Occasion[] = ['event', 'office', 'university', 'going_out', 'sport', 'home'];

// Taken out of the title before the rules ("holiday party" is a party, "out of office" no office). A title
// with nothing else marks the day off when it covers the day, which turns the work-hours guess off.
const DAY_OFF = ['out of office', 'fuera de la oficina', 'vacations', 'vacation', 'vacaciones', 'holidays', 'holiday',
  'festivo', 'feriado', 'day off', 'dia libre', 'pto', 'ooo'];

// Personal appointments, and someone else's plans (a school run, the kids' practice), say nothing about what
// to wear, not even through the work-hours guess.
const PERSONAL = ['doctor', 'dentist', 'medical', 'medico', 'medica', 'odontologo', 'odontologa', 'odontologia',
  'odontologica', 'dentista', 'dermatologo', 'dermatologa', 'dermatologia', 'eps', 'cita medica', 'therapy', 'terapia',
  'blood test', 'examen de sangre', 'laboratorio'];
const NOT_MINE = ['kids', 'kid', 'children', 'son', 'daughter', 'pickup', 'pick up', 'drop off', 'dropoff', 'ninos', 'nino',
  'ninas', 'nina', 'hijos', 'hijo', 'hijas', 'hija', 'recoger'];

// A bare appointment names no occasion and isn't work either; one with an occasion word ("cita con el
// cliente", "cita romántica") was matched before this list is read.
const APPOINTMENT = ['cita', 'appointment', 'appt'];

// A title that says the event is off ("Canceled: …"), as some calendars rename it.
const CANCELED = [' canceled ', ' cancelled ', ' cancelado ', ' cancelada '];

const WORK_START_HOUR = 8;
const WORK_END_HOUR = 18;

/** `day`'s local midnight and the next one (`YYYY-MM-DD`), so a day across a DST change keeps its length. */
export function localDayBounds(day: string): { start: Date; end: Date } {
  const [year = Number.NaN, month = Number.NaN, date = Number.NaN] = day.split('-').map(Number);
  return { start: new Date(year, month - 1, date), end: new Date(year, month - 1, date + 1) };
}

function overlaps(event: DayEvent, start: Date, end: Date): boolean {
  // A zero-length event counts at its start.
  const eventEnd = Math.max(event.end.getTime(), event.start.getTime() + 1);
  return event.start.getTime() < end.getTime() && eventEnd > start.getTime();
}

function workOverlapMs(event: DayEvent, workStart: Date, workEnd: Date): number {
  return Math.max(0, Math.min(event.end.getTime(), workEnd.getTime()) - Math.max(event.start.getTime(), workStart.getTime()));
}

function isUtcMidnight(date: Date): boolean {
  return date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0;
}

/** Android stores an all-day event at UTC midnights and iOS at local ones; each is read on its own clock. */
function allDayCovers(event: DayEvent, day: string): boolean {
  const dayOf = isUtcMidnight(event.start) ? (date: Date) => date.toISOString().slice(0, 10) : localDate;
  const first = dayOf(event.start);
  const last = dayOf(new Date(Math.max(event.end.getTime() - 1, event.start.getTime())));
  return first <= day && day <= last;
}

function titleOccasion(words: string): Occasion | null {
  for (const [occasion, keywords] of [...PHRASE_RULES, ...TITLE_RULES]) {
    if (keywords.some((keyword) => hasPhrase(words, keyword))) return occasion;
  }
  return null;
}

const hasAny = (words: string, phrases: readonly string[]): boolean => phrases.some((phrase) => hasPhrase(words, phrase));

/**
 * The occasion `day`'s events name, or null. An unmatched timed event on a weekday between 08:00 and
 * 18:00 means the office, unless a day off covers the day.
 */
export function occasionFromEvents(events: readonly DayEvent[], day: string): Occasion | null {
  const { start, end } = localDayBounds(day);
  const workStart = new Date(start.getFullYear(), start.getMonth(), start.getDate(), WORK_START_HOUR);
  const workEnd = new Date(start.getFullYear(), start.getMonth(), start.getDate(), WORK_END_HOUR);
  const weekday = start.getDay() >= 1 && start.getDay() <= 5;
  const halfWorkDay = (workEnd.getTime() - workStart.getTime()) / 2;

  const found = new Set<Occasion>();
  let dayOff = false;
  let workHours = false;
  for (const event of events) {
    if (Number.isNaN(event.start.getTime()) || Number.isNaN(event.end.getTime())) continue;
    if (!(event.allDay ? allDayCovers(event, day) : overlaps(event, start, end))) continue;
    const words = normalizeWords(event.title);
    if (CANCELED.some((prefix) => words.startsWith(prefix))) continue;
    if (hasAny(words, PERSONAL) || hasAny(words, NOT_MINE)) continue;
    let rest = words;
    for (const phrase of DAY_OFF) rest = rest.replaceAll(` ${phrase} `, ' ');
    const occasion = titleOccasion(rest);
    if (occasion !== null) {
      found.add(occasion);
    } else if (rest !== words) {
      // A short "Vacation planning" or "OOO 12:00" leaves the day a working one.
      if (event.allDay || workOverlapMs(event, workStart, workEnd) >= halfWorkDay) dayOff = true;
    } else if (!hasAny(words, APPOINTMENT) && !event.allDay && weekday && overlaps(event, workStart, workEnd)) {
      workHours = true;
    }
  }
  if (workHours && !dayOff) found.add('office');
  return DAY_ORDER.find((occasion) => found.has(occasion)) ?? null;
}
