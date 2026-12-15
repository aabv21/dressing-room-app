// A household as the app holds it, its invite codes and its names (docs/app.md#household-srchousehold). The
// limits match the database's checks (docs/database.md#household-mode).
import { isRecord } from '../../supabase/functions/_shared/guards.ts';

export type HouseholdRole = 'owner' | 'member';
export type HouseholdMember = { userId: string; displayName: string; role: HouseholdRole; joinedAt: string };
export type Household = { id: string; name: string; role: HouseholdRole; members: HouseholdMember[] };

export const HOUSEHOLD_NAME_MAX = 40;
export const DISPLAY_NAME_MAX = 30;
/** How long an invite code works, as `create_household_invite()` sets it. */
export const INVITE_HOURS = 48;

const ROLES: readonly HouseholdRole[] = ['owner', 'member'];
const roleOf = (value: unknown): HouseholdRole | undefined => ROLES.find((role) => role === value);

function memberOf(value: unknown): HouseholdMember {
  const role = isRecord(value) ? roleOf(value.role) : undefined;
  if (!isRecord(value) || typeof value.user_id !== 'string' || typeof value.display_name !== 'string' || typeof value.joined_at !== 'string' || role === undefined) {
    throw new TypeError('household: unexpected member');
  }
  return { userId: value.user_id, displayName: value.display_name, role, joinedAt: value.joined_at };
}

/** `household_overview()`'s answer: null outside a household; throws on any other shape. */
export function parseOverview(data: unknown): Household | null {
  if (data === null) return null;
  const role = isRecord(data) ? roleOf(data.role) : undefined;
  if (!isRecord(data) || typeof data.id !== 'string' || typeof data.name !== 'string' || role === undefined || !Array.isArray(data.members)) {
    throw new TypeError('household: unexpected overview');
  }
  return { id: data.id, name: data.name, role, members: (data.members as unknown[]).map(memberOf) };
}

/** A code as typed (lower case, spaces, a dash), as the server reads it. */
export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** 8 characters from the alphabet without 0, O, 1, I and L. */
export function isCodeShape(code: string): boolean {
  return /^[A-HJKMNP-Z2-9]{8}$/.test(code);
}

const CODE_IN_TEXT = /(?<![A-Z0-9])[A-HJKMNP-Z2-9]{4}-?[A-HJKMNP-Z2-9]{4}(?![A-Z0-9])/g;

/**
 * The code in what was typed or pasted: a code typed loosely, or the whole invite message pasted from a chat.
 * The message names the household before the code, so the last match wins over a name like "Strength".
 */
export function extractCode(input: string): string | null {
  const typed = normalizeCode(input);
  if (isCodeShape(typed)) return typed;
  const last = input.toUpperCase().match(CODE_IN_TEXT)?.at(-1);
  return last === undefined ? null : normalizeCode(last);
}

/** `ABCD-2345`: two halves, easier to read out or copy by hand. */
export function formatCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/**
 * Trimmed, 1 to `max` characters, no control characters, line or paragraph separators, or invisible format
 * characters (bidi overrides, zero-width marks), so one member can't display as another. The database checks the same.
 */
export function isValidName(input: string, max: number): boolean {
  const name = input.trim();
  return name.length >= 1 && name.length <= max && !/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(name);
}

/** Everyone in the household but `me`. */
export function peersOf(household: Household | null, me: string | null): HouseholdMember[] {
  return household === null ? [] : household.members.filter((member) => member.userId !== me);
}

export function nameOf(household: Household | null, userId: string | null): string | null {
  if (household === null || userId === null) return null;
  return household.members.find((member) => member.userId === userId)?.displayName ?? null;
}
