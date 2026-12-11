/** @jest-environment node */
// supabase/functions/_shared/__tests__/rest.test.ts
import { loadProfile } from '../closetData.ts';
import { POSTGREST_TIMEOUT_MS } from '../rest.ts';
import { AUTH, ENV, fakeFetch, hanging } from './fakeRest.ts';

const { jest } = import.meta;

describe('PostgREST calls', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  test('a PostgREST call that never answers rejects after POSTGREST_TIMEOUT_MS', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
    const { fetch } = fakeFetch(hanging);
    let settled = false;
    const pending = loadProfile(ENV, fetch, AUTH).then(
      () => 'resolved',
      () => 'rejected',
    );
    void pending.then(() => {
      settled = true;
    });
    await jest.advanceTimersByTimeAsync(POSTGREST_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(await pending).toBe('rejected');
  });

});
