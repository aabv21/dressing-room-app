// The household RPCs and the members' shared garments (docs/api.md#rpcs, docs/app.md#household-srchousehold). Each
// RPC answers one word; anything else reads as `unknown`, no answer as `network`.
import type { SupabaseClient } from '@supabase/supabase-js';

import { isRecord } from '../../supabase/functions/_shared/guards.ts';
import type { Garment } from '../closet/garmentRepository';
import type { Database } from '../lib/database.types';
import { supabase } from '../lib/supabase';
import { extractCode, normalizeCode, parseOverview, type Household } from './householdModel';

type Client = SupabaseClient<Database>;
type Failure = 'network' | 'unknown';
type Answer = { data: unknown; error: unknown; status: number };

export type CreateOutcome = 'created' | 'already_member' | 'invalid_name' | 'disabled' | Failure;
export type JoinOutcome = 'joined' | 'invalid_code' | 'rate_limited' | 'already_member' | 'full' | 'invalid_name' | 'disabled' | Failure;
export type LeaveOutcome = 'left' | 'not_member' | Failure;
export type RemoveOutcome = 'removed' | 'not_owner' | 'not_found' | 'self' | Failure;
export type LendOutcome = 'lent' | 'own' | 'unavailable' | 'not_found' | Failure;
export type ReturnOutcome = 'returned' | 'not_lent' | 'not_borrower' | 'not_found' | Failure;
export type InviteOutcome = { outcome: 'created'; code: string; expiresAt: string } | { outcome: 'not_owner' | 'not_member' | 'disabled' | Failure };

/** What the Family view shows of a member's shared piece: never its price or notes. */
export const FAMILY_COLUMNS = 'id, user_id, category, colors, pattern, material, seasons, status, lent_to, photo_version, brand, size, created_at';
export type FamilyGarment = Pick<
  Garment,
  'id' | 'user_id' | 'category' | 'colors' | 'pattern' | 'material' | 'seasons' | 'status' | 'lent_to' | 'photo_version' | 'brand' | 'size' | 'created_at'
>;

async function answer(call: () => PromiseLike<Answer>): Promise<{ data: unknown } | Failure> {
  try {
    const { data, error, status } = await call();
    if (error !== null) return status === 0 ? 'network' : 'unknown';
    return { data };
  } catch (error) {
    return error instanceof TypeError ? 'network' : 'unknown';
  }
}

async function word<T extends string>(call: () => PromiseLike<Answer>, words: readonly T[]): Promise<T | Failure> {
  const result = await answer(call);
  if (typeof result === 'string') return result;
  return words.find((candidate) => candidate === result.data) ?? 'unknown';
}

/** The user's household, or null; throws when it can't be read. */
export async function fetchHousehold(client: Client = supabase): Promise<Household | null> {
  const { data, error } = await client.rpc('household_overview');
  if (error !== null) throw error;
  return parseOverview(data);
}

export function createHousehold(name: string, displayName: string, client: Client = supabase): Promise<CreateOutcome> {
  return word(() => client.rpc('create_household', { p_name: name.trim(), p_display_name: displayName.trim() }), [
    'created',
    'already_member',
    'invalid_name',
    'disabled',
  ]);
}

export async function createInvite(client: Client = supabase): Promise<InviteOutcome> {
  const result = await answer(() => client.rpc('create_household_invite'));
  if (typeof result === 'string') return { outcome: result };
  const { data } = result;
  if (!isRecord(data)) return { outcome: 'unknown' };
  if (data.outcome === 'created') {
    return typeof data.code === 'string' && typeof data.expires_at === 'string'
      ? { outcome: 'created', code: data.code, expiresAt: data.expires_at }
      : { outcome: 'unknown' };
  }
  const refusal = (['not_owner', 'not_member', 'disabled'] as const).find((candidate) => candidate === data.outcome);
  return { outcome: refusal ?? 'unknown' };
}

export function joinHousehold(code: string, displayName: string, client: Client = supabase): Promise<JoinOutcome> {
  return word(() => client.rpc('join_household', { p_code: extractCode(code) ?? normalizeCode(code), p_display_name: displayName.trim() }), [
    'joined',
    'invalid_code',
    'rate_limited',
    'already_member',
    'full',
    'invalid_name',
    'disabled',
  ]);
}

export function leaveHousehold(client: Client = supabase): Promise<LeaveOutcome> {
  return word(() => client.rpc('leave_household'), ['left', 'not_member']);
}

export function removeMember(userId: string, client: Client = supabase): Promise<RemoveOutcome> {
  return word(() => client.rpc('remove_member', { p_user_id: userId }), ['removed', 'not_owner', 'not_found', 'self']);
}

export function borrowGarment(garmentId: string, client: Client = supabase): Promise<LendOutcome> {
  return word(() => client.rpc('lend_garment', { p_garment_id: garmentId }), ['lent', 'own', 'unavailable', 'not_found']);
}

export function returnGarment(garmentId: string, client: Client = supabase): Promise<ReturnOutcome> {
  return word(() => client.rpc('return_garment', { p_garment_id: garmentId }), ['returned', 'not_lent', 'not_borrower', 'not_found']);
}

/** The members' shared pieces, newest first; RLS also checks each is shared with the caller. Throws on failure. */
export async function listFamilyGarments(memberIds: readonly string[], client: Client = supabase): Promise<FamilyGarment[]> {
  if (memberIds.length === 0) return [];
  const { data, error } = await client
    .from('garments')
    .select(FAMILY_COLUMNS)
    .in('user_id', [...memberIds])
    .eq('visibility', 'household')
    .neq('status', 'donated')
    .order('created_at', { ascending: false });
  if (error !== null) throw error;
  return data;
}
