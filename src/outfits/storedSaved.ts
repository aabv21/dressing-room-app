// The last good Saved list, so the Closet's Saved segment stays readable offline. One record per user.
import { isRecord } from '../../supabase/functions/_shared/guards.ts';
import { OCCASIONS, type Occasion } from '../closet/catalog';
import { kvGetJson, kvSet } from '../lib/kv';
import type { SavedOutfit } from './savedOutfits';

/** The record's kv key; its `<name>.<id>` shape lets the account cleanup clear it. */
export function storedSavedKey(userId: string): string {
  return `outfits.saved.v1.${userId}`;
}

/** A copy stored before names and occasions has neither; they read as null. */
type StoredOutfit = Omit<SavedOutfit, 'name' | 'occasion'> & { name?: unknown; occasion?: unknown };

function isStoredOutfit(value: unknown): value is StoredOutfit {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.savedAt === 'string' &&
    (value.score === null || typeof value.score === 'number') &&
    Array.isArray(value.garmentIds) &&
    value.garmentIds.every((id) => typeof id === 'string')
  );
}

const isStoredList = (value: unknown): value is StoredOutfit[] => Array.isArray(value) && value.every(isStoredOutfit);

const occasionOf = (value: unknown): Occasion | null => OCCASIONS.find((occasion) => occasion === value) ?? null;

export function readStoredSaved(userId: string): SavedOutfit[] | null {
  return (
    kvGetJson(storedSavedKey(userId), isStoredList)?.map((outfit) => ({
      ...outfit,
      name: typeof outfit.name === 'string' ? outfit.name : null,
      occasion: occasionOf(outfit.occasion),
    })) ?? null
  );
}

export function storeSaved(userId: string, saved: readonly SavedOutfit[]): void {
  kvSet(storedSavedKey(userId), JSON.stringify(saved));
}
