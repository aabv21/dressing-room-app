// The Items search: every word of the query must be in one of the labels the closet shows for the
// garment, in the app's language, or in its brand or notes, ignoring case and accents.
import type { MessageKey } from '../i18n';
import { GARMENT_FIELDS, slotOf } from './catalog';
import { displayValue, fieldValuesOf } from './GarmentFields';
import type { Garment } from './garmentRepository';

type Translate = (key: MessageKey, params?: Readonly<Record<string, string | number>>) => string;

/** Lower case without accents, so "Algodón" and "algodon" compare equal. */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
}

/** The garment's shown name, slot, attributes, status, brand and notes, folded into one string. */
function searchText(g: Garment, t: Translate): string {
  const values = fieldValuesOf(g);
  const labels = [
    g.category === null ? t('garment.unnamed') : t(`garment.slot.${slotOf(g.category)}`),
    t(`garment.status.${g.status}`),
    ...GARMENT_FIELDS.map((field) => displayValue(field, values, t) ?? ''),
    // Not the size: "M" or "38" would match half the closet. A row cached by an older build has neither.
    g.brand ?? '',
    g.notes ?? '',
  ];
  return foldText(labels.join(' '));
}

export function matchesSearch(g: Garment, query: string, t: Translate): boolean {
  const words = foldText(query).split(/\s+/).filter((word) => word !== '');
  if (words.length === 0) return true;
  const text = searchText(g, t);
  return words.every((word) => text.includes(word));
}
