// The closet import's id map between runs, in kv under the user's id, so account deletion clears it
// (AGENTS.md's `<name>.<id>` rule) and a re-run of the same file picks up where the last one stopped.

import { isRecord } from '../../supabase/functions/_shared/guards.ts';
import { kvGetJson, kvRemove, kvSet } from '../lib/kv';
import type { ImportState } from './closetImport';

export const importStateKey = (userId: string): string => `closetImport.${userId}`;

const isStrings = (value: unknown): boolean => Array.isArray(value) && value.every((item) => typeof item === 'string');
const isPairs = (value: unknown): boolean =>
  Array.isArray(value) && value.every((pair) => Array.isArray(pair) && pair.length === 2 && isStrings(pair));
const isIdSets = (value: unknown): boolean => isRecord(value) && isStrings(value.garments) && isStrings(value.outfits);

function isImportState(value: unknown): value is ImportState {
  if (!isRecord(value) || value.version !== 1 || typeof value.file !== 'string' || !isRecord(value.ids)) return false;
  const { ids } = value;
  return (
    [ids.garments, ids.outfits, ids.wears, ids.plans, ids.trips, ids.wishlist].every(isPairs) &&
    isIdSets(value.existing) &&
    isIdSets(value.dropped) &&
    isStrings(value.queued) &&
    Array.isArray(value.done) &&
    value.done.every((entry: unknown) => Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string' && isRecord(entry[1]))
  );
}

/** The saved state for this file; null for another file's, or a value this version can't read. */
export function loadImportState(userId: string, file: string): ImportState | null {
  const state = kvGetJson(importStateKey(userId), isImportState);
  return state?.file === file ? state : null;
}

export function saveImportState(userId: string, state: ImportState): void {
  kvSet(importStateKey(userId), JSON.stringify(state));
}

export function clearImportState(userId: string): void {
  kvRemove(importStateKey(userId));
}
