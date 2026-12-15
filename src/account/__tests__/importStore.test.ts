import type { SupabaseClient } from '@supabase/supabase-js';

jest.mock('../../lib/supabase', () => ({ supabase: {} }));

import type { Database } from '../../lib/database.types';
import { supabaseImportStore } from '../importStore';

/** A PostgREST-ish builder that records each filter and settles with no rows. */
function fakeClient() {
  const calls: [string, ...unknown[]][] = [];
  const record =
    (method: string) =>
    (...args: unknown[]): unknown => {
      calls.push([method, ...args]);
      return builder;
    };
  const builder = {
    then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null, status: 200 }).then(resolve),
    select: record('select'),
    or: record('or'),
    eq: record('eq'),
    in: record('in'),
  };
  const client = { from: (table: string) => (calls.push(['from', table]), builder) } as unknown as SupabaseClient<Database>;
  return { client, calls };
}

const ID = '10000000-0000-4000-8000-000000000001';

test.each(['findGarments', 'findOutfits'] as const)('%s looks only among the account’s own rows', async (find) => {
  const { client, calls } = fakeClient();

  const store = supabaseImportStore(client, 'user-1');
  await (find === 'findGarments' ? store.findGarments([ID]) : store.findOutfits([ID]));

  // A household member's shared garment may carry a file's id; it's never "already there".
  expect(calls).toContainEqual(['eq', 'user_id', 'user-1']);
});
