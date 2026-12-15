jest.mock('../../lib/supabase', () => ({ supabase: {} }));

import {
  borrowGarment,
  createHousehold,
  createInvite,
  fetchHousehold,
  FAMILY_COLUMNS,
  joinHousehold,
  leaveHousehold,
  listFamilyGarments,
  removeMember,
  returnGarment,
} from '../householdRepository';

type Client = NonNullable<Parameters<typeof fetchHousehold>[0]>;
type Answer = { data: unknown; error: { code?: string; message?: string } | null; status?: number };

/** `rpc()` and `from()` both settle with `answer`; every call is recorded. */
function fakeClient(answer: Answer | Error) {
  const calls: [string, ...unknown[]][] = [];
  const settle = () => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve({ status: 200, ...answer }));
  const builder: Record<string, unknown> = {
    then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => settle().then(resolve, reject),
  };
  for (const method of ['select', 'in', 'eq', 'neq', 'order']) {
    Object.assign(builder, {
      [method]: (...args: unknown[]) => {
        calls.push([method, ...args]);
        return builder;
      },
    });
  }
  const client = {
    rpc: (name: string, args?: unknown) => {
      calls.push(['rpc', name, args]);
      return builder;
    },
    from: (table: string) => {
      calls.push(['from', table]);
      return builder;
    },
  } as unknown as Client;
  return { client, calls };
}

const ID = '11111111-1111-4111-8111-111111111111';

test('fetchHousehold reads household_overview and maps it; null outside one; throws on failure', async () => {
  const inside = fakeClient({ data: { id: ID, name: 'Home', role: 'member', members: [] }, error: null });
  expect(await fetchHousehold(inside.client)).toEqual({ id: ID, name: 'Home', role: 'member', members: [] });
  expect(inside.calls).toContainEqual(['rpc', 'household_overview', undefined]);

  expect(await fetchHousehold(fakeClient({ data: null, error: null }).client)).toBeNull();
  await expect(fetchHousehold(fakeClient({ data: null, error: { message: 'boom' }, status: 500 }).client)).rejects.toBeDefined();
});

test('createHousehold sends the trimmed names and answers the server’s word', async () => {
  const { client, calls } = fakeClient({ data: 'created', error: null });
  expect(await createHousehold(' Home ', ' Ana ', client)).toBe('created');
  expect(calls).toContainEqual(['rpc', 'create_household', { p_name: 'Home', p_display_name: 'Ana' }]);
  expect(await createHousehold('Home', 'Ana', fakeClient({ data: 'already_member', error: null }).client)).toBe('already_member');
});

test('joinHousehold sends the code as typed, normalized, and maps every word', async () => {
  const { client, calls } = fakeClient({ data: 'joined', error: null });
  expect(await joinHousehold('abcd-2345', 'Bea', client)).toBe('joined');
  expect(calls).toContainEqual(['rpc', 'join_household', { p_code: 'ABCD2345', p_display_name: 'Bea' }]);
  const pasted = fakeClient({ data: 'joined', error: null });
  await joinHousehold('Join the household "Strength" on Dressing Room: … enter PJ56-XYX7. The code works once, for 48 hours.', 'Bea', pasted.client);
  expect(pasted.calls).toContainEqual(['rpc', 'join_household', { p_code: 'PJ56XYX7', p_display_name: 'Bea' }]);
  for (const word of ['invalid_code', 'rate_limited', 'already_member', 'full', 'invalid_name', 'disabled'] as const) {
    expect(await joinHousehold('ABCD2345', 'Bea', fakeClient({ data: word, error: null }).client)).toBe(word);
  }
});

test('an unknown word is unknown; no answer is network', async () => {
  expect(await joinHousehold('ABCD2345', 'Bea', fakeClient({ data: 'surprise', error: null }).client)).toBe('unknown');
  expect(await leaveHousehold(fakeClient({ data: null, error: { message: 'offline' }, status: 0 }).client)).toBe('network');
  expect(await leaveHousehold(fakeClient(new TypeError('Network request failed')).client)).toBe('network');
  expect(await leaveHousehold(fakeClient({ data: null, error: { message: 'boom' }, status: 500 }).client)).toBe('unknown');
});

test('createInvite answers the code and its expiry, or the refusal', async () => {
  const created = fakeClient({ data: { outcome: 'created', code: 'ABCD2345', expires_at: '2026-12-16T10:00:00+00:00' }, error: null });
  expect(await createInvite(created.client)).toEqual({ outcome: 'created', code: 'ABCD2345', expiresAt: '2026-12-16T10:00:00+00:00' });
  expect(await createInvite(fakeClient({ data: { outcome: 'not_owner' }, error: null }).client)).toEqual({ outcome: 'not_owner' });
  expect(await createInvite(fakeClient({ data: { outcome: 'created', code: 7 }, error: null }).client)).toEqual({ outcome: 'unknown' });
});

test('leave, remove, borrow and give back each call their RPC with the ids', async () => {
  const leave = fakeClient({ data: 'left', error: null });
  expect(await leaveHousehold(leave.client)).toBe('left');
  expect(leave.calls).toContainEqual(['rpc', 'leave_household', undefined]);

  const remove = fakeClient({ data: 'removed', error: null });
  expect(await removeMember(ID, remove.client)).toBe('removed');
  expect(remove.calls).toContainEqual(['rpc', 'remove_member', { p_user_id: ID }]);

  const borrow = fakeClient({ data: 'lent', error: null });
  expect(await borrowGarment(ID, borrow.client)).toBe('lent');
  expect(borrow.calls).toContainEqual(['rpc', 'lend_garment', { p_garment_id: ID }]);

  const giveBack = fakeClient({ data: 'not_borrower', error: null });
  expect(await returnGarment(ID, giveBack.client)).toBe('not_borrower');
  expect(giveBack.calls).toContainEqual(['rpc', 'return_garment', { p_garment_id: ID }]);
});

test('listFamilyGarments reads the members’ shared pieces only, never donated ones, newest first', async () => {
  const { client, calls } = fakeClient({ data: [{ id: 'g-1' }], error: null });
  expect(await listFamilyGarments([ID], client)).toEqual([{ id: 'g-1' }]);
  expect(calls).toEqual([
    ['from', 'garments'],
    ['select', FAMILY_COLUMNS],
    ['in', 'user_id', [ID]],
    ['eq', 'visibility', 'household'],
    ['neq', 'status', 'donated'],
    ['order', 'created_at', { ascending: false }],
  ]);
  // The app shows a shared piece's photo, kind, colors, brand, size and status; never its price or notes.
  expect(FAMILY_COLUMNS.split(',').map((column) => column.trim())).not.toEqual(expect.arrayContaining(['price']));
  expect(FAMILY_COLUMNS).not.toContain('notes');
});

test('listFamilyGarments with no one to read from asks nothing', async () => {
  const { client, calls } = fakeClient({ data: [], error: null });
  expect(await listFamilyGarments([], client)).toEqual([]);
  expect(calls).toEqual([]);
});
