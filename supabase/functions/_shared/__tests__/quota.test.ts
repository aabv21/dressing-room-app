/** @jest-environment node */
// supabase/functions/_shared/__tests__/quota.test.ts
import { consumeQuota } from '../quota.ts';
import { ENV, fakeFetch, json, USER_ID } from './fakeRest.ts';

describe('consumeQuota', () => {
  test('consumeQuota calls the rpc with the service role', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, false));
    expect(await consumeQuota(ENV, fetch, USER_ID, 'rating', '2026-11-08')).toBe(false);
    const [call] = calls;
    expect(call?.url.pathname).toBe('/rest/v1/rpc/consume_quota');
    expect(call?.method).toBe('POST');
    expect(JSON.parse(call?.body ?? '')).toEqual({ p_user_id: USER_ID, p_kind: 'rating', p_day: '2026-11-08' });
    expect(call?.headers.get('authorization')).toBe(`Bearer ${ENV.serviceRoleKey}`);
  });

  test.each([['the string "true"', 'true'], ['1', 1], ['null', null], ['[true]', [true]], ['{}', {}]])(
    'consumeQuota refuses a 200 whose body is %s, not exactly true',
    async (_label, body) => {
      const { fetch } = fakeFetch(() => json(200, body));
      expect(await consumeQuota(ENV, fetch, USER_ID, 'rating', '2026-11-08')).toBe(false);
    },
  );

  test('consumeQuota throws when the rpc fails', async () => {
    const { fetch } = fakeFetch(() => json(500, { message: 'boom' }));
    await expect(consumeQuota(ENV, fetch, USER_ID, 'lucky', '2026-11-08')).rejects.toThrow();
  });

  test('consumeQuota passes the for_you kind through', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, true));
    expect(await consumeQuota(ENV, fetch, USER_ID, 'for_you', '2026-11-08')).toBe(true);
    expect(JSON.parse(calls[0]?.body ?? '')).toEqual({ p_user_id: USER_ID, p_kind: 'for_you', p_day: '2026-11-08' });
  });

});
