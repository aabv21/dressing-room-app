jest.mock('../../lib/supabase', () => ({
  supabase: { auth: {} },
}));

import {
  completeChallenge,
  endChallenge,
  fetchLatestChallenge,
  pauseChallenge,
  resumeChallenge,
  startChallenge,
  type NewChallenge,
} from '../challengeRepository';

type Client = NonNullable<Parameters<typeof fetchLatestChallenge>[0]>;
type Answer = { data: unknown; error: { code?: string; message?: string } | null; status?: number };
type Chain = { table: string; calls: [string, unknown[]][] };

/** Each `from()` chain settles with the next scripted answer, and records every call made on it. */
function scriptedClient(answers: Answer[]) {
  const chains: Chain[] = [];
  const from = jest.fn((table: string) => {
    const chain: Chain = { table, calls: [] };
    chains.push(chain);
    const answer = answers.shift() ?? { data: null, error: { message: 'no answer scripted' }, status: 500 };
    const settled = () => Promise.resolve({ status: 200, ...answer });
    const builder: Record<string, unknown> = Object.assign(
      { then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => settled().then(resolve, reject) },
      Object.fromEntries(
        ['select', 'insert', 'update', 'eq', 'is', 'not', 'gte', 'order', 'limit', 'single'].map((method) => [
          method,
          (...args: unknown[]) => {
            chain.calls.push([method, args]);
            return builder;
          },
        ]),
      ),
    );
    return builder;
  });
  return { client: { from } as unknown as Client, chains };
}

const ROW = {
  id: 'c-1',
  kind: 'log_days',
  target: 4,
  starts_on: '2026-12-14',
  ends_on: '2026-12-20',
  paused_at: null,
  completed_at: null,
  ended_at: null,
};
const CHALLENGE = { id: 'c-1', kind: 'log_days', target: 4, startsOn: '2026-12-14', endsOn: '2026-12-20', pausedAt: null, completedAt: null, endedAt: null };
const NEW: NewChallenge = { id: 'c-1', kind: 'log_days', target: 4, startsOn: '2026-12-14', endsOn: '2026-12-20' };

const callsOf = (chain: Chain | undefined, method: string): unknown[][] => (chain?.calls ?? []).filter(([name]) => name === method).map(([, args]) => args);

describe('fetchLatestChallenge', () => {
  test('reads the newest challenge, mapped to the app’s names', async () => {
    const { client, chains } = scriptedClient([{ data: [ROW], error: null }]);

    expect(await fetchLatestChallenge(client)).toEqual(CHALLENGE);
    expect(chains[0]?.table).toBe('challenges');
    expect(callsOf(chains[0], 'order')).toEqual([['created_at', { ascending: false }]]);
    expect(callsOf(chains[0], 'limit')).toEqual([[1]]);
  });

  test('none yet is null; a kind this version doesn’t know is null; a failure throws', async () => {
    expect(await fetchLatestChallenge(scriptedClient([{ data: [], error: null }]).client)).toBeNull();
    expect(await fetchLatestChallenge(scriptedClient([{ data: [{ ...ROW, kind: 'surprise' }], error: null }]).client)).toBeNull();
    await expect(fetchLatestChallenge(scriptedClient([{ data: null, error: { message: 'boom' }, status: 500 }]).client)).rejects.toBeDefined();
  });
});

describe('startChallenge', () => {
  test('inserts the choice with its own id and answers the stored row', async () => {
    const { client, chains } = scriptedClient([{ data: ROW, error: null }]);

    expect(await startChallenge(NEW, null, client)).toEqual({ ok: true, challenge: CHALLENGE });
    expect(chains).toHaveLength(1);
    expect(callsOf(chains[0], 'insert')).toEqual([[{ id: 'c-1', kind: 'log_days', target: 4, starts_on: '2026-12-14', ends_on: '2026-12-20' }]]);
  });

  test('closes the lapsed challenge first, only while it is still open', async () => {
    const { client, chains } = scriptedClient([{ data: null, error: null }, { data: ROW, error: null }]);

    expect(await startChallenge(NEW, 'c-old', client)).toEqual({ ok: true, challenge: CHALLENGE });
    expect(callsOf(chains[0], 'update')).toEqual([[{ ended_at: 'now', paused_at: null }]]);
    expect(callsOf(chains[0], 'eq')).toEqual([['id', 'c-old']]);
    expect(callsOf(chains[0], 'is')).toEqual([
      ['completed_at', null],
      ['ended_at', null],
    ]);
    expect(callsOf(chains[1], 'insert')).toHaveLength(1);
  });

  test('a 23505 reloads and returns the open challenge when it is this one (a retried start)', async () => {
    const { client } = scriptedClient([{ data: null, error: { code: '23505' }, status: 409 }, { data: [ROW], error: null }]);

    expect(await startChallenge(NEW, null, client)).toEqual({ ok: true, challenge: CHALLENGE });
  });

  test('a 23505 for another open challenge (another phone) says it is taken', async () => {
    const { client } = scriptedClient([{ data: null, error: { code: '23505' }, status: 409 }, { data: [{ ...ROW, id: 'c-other' }], error: null }]);

    expect(await startChallenge(NEW, null, client)).toEqual({ ok: false, error: 'taken' });
  });

  test('offline is a network failure, and a failed close stops before the insert', async () => {
    expect(await startChallenge(NEW, null, scriptedClient([{ data: null, error: { code: '' }, status: 0 }]).client)).toEqual({ ok: false, error: 'network' });

    const { client, chains } = scriptedClient([{ data: null, error: { code: '' }, status: 0 }]);
    expect(await startChallenge(NEW, 'c-old', client)).toEqual({ ok: false, error: 'network' });
    expect(chains).toHaveLength(1);
  });
});

describe('the open challenge’s writes', () => {
  test('pause stamps the server’s time on a running challenge', async () => {
    const { client, chains } = scriptedClient([{ data: [{ ...ROW, paused_at: '2026-12-16T12:00:00+00:00' }], error: null }]);

    expect(await pauseChallenge('c-1', '2026-12-16', client)).toEqual({ ok: true, challenge: { ...CHALLENGE, pausedAt: '2026-12-16T12:00:00+00:00' } });
    expect(callsOf(chains[0], 'update')).toEqual([[{ paused_at: 'now' }]]);
    expect(callsOf(chains[0], 'is')).toEqual([
      ['completed_at', null],
      ['ended_at', null],
      ['paused_at', null],
    ]);
    // Past its end (a phone left open over midnight), a challenge has ended: nothing to pause.
    expect(callsOf(chains[0], 'gte')).toEqual([['ends_on', '2026-12-16']]);
  });

  test('resume clears the pause and moves the end, only on a paused challenge', async () => {
    const { client, chains } = scriptedClient([{ data: [{ ...ROW, ends_on: '2026-12-23' }], error: null }]);

    expect(await resumeChallenge('c-1', '2026-12-23', '2026-12-19', client)).toEqual({ ok: true, challenge: { ...CHALLENGE, endsOn: '2026-12-23' } });
    expect(callsOf(chains[0], 'update')).toEqual([[{ paused_at: null, ends_on: '2026-12-23' }]]);
    expect(callsOf(chains[0], 'not')).toEqual([['paused_at', 'is', null]]);
    // A paused challenge may be past its old end, but not past the 182 days its resume can reach.
    expect(callsOf(chains[0], 'gte')).toEqual([['starts_on', '2026-06-20']]);
  });

  test('end and complete stamp their columns; complete only while running', async () => {
    const ended = scriptedClient([{ data: [{ ...ROW, ended_at: '2026-12-17T12:00:00+00:00' }], error: null }]);
    expect(await endChallenge('c-1', ended.client)).toEqual({ ok: true, challenge: { ...CHALLENGE, endedAt: '2026-12-17T12:00:00+00:00' } });
    expect(callsOf(ended.chains[0], 'update')).toEqual([[{ ended_at: 'now', paused_at: null }]]);

    const completed = scriptedClient([{ data: [{ ...ROW, completed_at: '2026-12-18T12:00:00+00:00' }], error: null }]);
    expect(await completeChallenge('c-1', completed.client)).toEqual({ ok: true, challenge: { ...CHALLENGE, completedAt: '2026-12-18T12:00:00+00:00' } });
    expect(callsOf(completed.chains[0], 'update')).toEqual([[{ completed_at: 'now' }]]);
    expect(callsOf(completed.chains[0], 'is')).toContainEqual(['paused_at', null]);
  });

  test('a write that reaches no row (another phone got there first) answers what is there now', async () => {
    const done = { ...ROW, completed_at: '2026-12-18T12:00:00+00:00' };
    const { client } = scriptedClient([{ data: [], error: null }, { data: [done], error: null }]);

    expect(await pauseChallenge('c-1', '2026-12-16', client)).toEqual({ ok: true, challenge: { ...CHALLENGE, completedAt: '2026-12-18T12:00:00+00:00' } });
  });

  test('offline is a network failure', async () => {
    expect(await pauseChallenge('c-1', '2026-12-16', scriptedClient([{ data: null, error: { code: '' }, status: 0 }]).client)).toEqual({ ok: false, error: 'network' });
  });
});
