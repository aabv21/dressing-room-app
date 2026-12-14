// Today's "Say the occasion": the dictated words mapped to an occasion by whole-word keywords, in
// the app language (docs/app.md#voice-srcvoice).
import type { Occasion } from '../closet/catalog';
import type { Locale } from '../i18n';
import { hasPhrase, normalizeWords } from '../lib/wordMatch';

// Checked in this order, so a more specific word wins: "salir a correr" is sport, "cena formal"
// an event, "fiesta en casa" going out, and "home office" (in either language) or "oficina en
// casa" the office.
const KEYWORDS: Record<Locale, readonly (readonly [Occasion, readonly string[]])[]> = {
  es: [
    ['sport', ['gimnasio', 'gym', 'deporte', 'deportes', 'entrenar', 'entrenamiento', 'correr', 'trotar', 'ejercicio', 'yoga', 'futbol']],
    ['event', ['boda', 'matrimonio', 'evento', 'formal', 'gala', 'ceremonia', 'graduacion', 'grado', 'bautizo', 'quinceanera']],
    ['office', ['trabajo', 'trabajar', 'oficina', 'oficina en casa', 'office', 'home office', 'reunion', 'entrevista', 'negocios']],
    ['university', ['universidad', 'la u', 'facultad', 'clase', 'clases', 'escuela', 'colegio', 'estudiar']],
    ['going_out', ['fiesta', 'salir', 'salida', 'rumba', 'cita', 'cena', 'amigos', 'bar', 'discoteca']],
    ['home', ['casa', 'hogar', 'quedarme', 'descansar']],
  ],
  en: [
    ['sport', ['gym', 'sport', 'sports', 'workout', 'work out', 'run', 'running', 'jog', 'exercise', 'training', 'yoga', 'soccer']],
    ['event', ['wedding', 'event', 'formal', 'gala', 'ceremony', 'graduation', 'christening', 'baptism']],
    ['office', ['work', 'office', 'meeting', 'interview', 'job', 'business']],
    ['university', ['university', 'college', 'class', 'classes', 'campus', 'school', 'study']],
    ['going_out', ['party', 'going out', 'go out', 'night out', 'date', 'drinks', 'dinner', 'bar', 'club', 'friends']],
    ['home', ['home', 'house', 'stay in', 'staying in', 'relax', 'couch']],
  ],
};

// Phrases removed before matching, so their words don't count: a medical appointment is no date.
const IGNORED: Record<Locale, readonly string[]> = {
  es: ['cita medica', 'cita con el medico', 'cita con el doctor'],
  en: ['doctor appointment', 'doctors appointment', 'medical appointment'],
};

/** The occasion the words name, or null when none of the language's keywords is there. */
export function occasionFromSpeech(text: string, language: Locale): Occasion | null {
  let words = normalizeWords(text);
  for (const phrase of language === 'es' ? IGNORED.es : IGNORED.en) words = words.replaceAll(` ${phrase} `, ' ');
  if (words.trim() === '') return null;
  const rules = language === 'es' ? KEYWORDS.es : KEYWORDS.en;
  for (const [occasion, keywords] of rules) {
    if (keywords.some((keyword) => hasPhrase(words, keyword))) return occasion;
  }
  return null;
}
