/** @jest-environment node */
// supabase/functions/poll-sweep/__tests__/handler.test.ts
import type { PollSweepEnv, ServiceEnv } from '../../_shared/env.ts';
import { handlePollSweep, SWEEP_BATCH, SWEEP_BATCHES } from '../handler.ts';

const { jest } = import.meta;

const ENV: ServiceEnv & PollSweepEnv = { supabaseUrl: 'http://supabase.test', serviceRoleKey: 'service-role-test', pollSweepSecret: 'sweep-secret' };

const OWNER = '8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const poll = (n: number, optionCount = 2) => ({ id: `50000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`, user_id: OWNER, option_count: optionCount });

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

type Route = 'due' | 'list' | 'remove' | 'delete' | 'other';
type Call = { route: Route; url: URL; body: string; method: string };

function routeOf(url: URL, method: string): Route {
  if (url.pathname === '/rest/v1/rpc/polls_to_sweep') return 'due';
  if (url.pathname === '/storage/v1/object/list/garments') return 'list';
  if (url.pathname === '/storage/v1/object/garments' && method === 'DELETE') return 'remove';
  if (url.pathname === '/rest/v1/polls' && method === 'DELETE') return 'delete';
  return 'other';
}

/** Answers `batches` in turn to the due-polls RPC, then an empty list; a folder lists `files` (by prefix), else nothing. */
function world(batches: unknown[][], answers: { remove?: () => Response; delete?: () => Response; files?: Record<string, string[]> } = {}) {
  const calls: Call[] = [];
  let next = 0;
  const fakeFetch: typeof fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const method = init?.method ?? 'GET';
    const route = routeOf(url, method);
    calls.push({ route, url, method, body: typeof init?.body === 'string' ? init.body : '' });
    if (route === 'due') return Promise.resolve(json(200, batches[next++] ?? []));
    if (route === 'list') {
      const { prefix, offset } = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { prefix: string; offset: number };
      const names = offset > 0 ? [] : (new Map(Object.entries(answers.files ?? {})).get(prefix) ?? []);
      return Promise.resolve(json(200, names.map((name) => ({ name, id: `obj-${name}`, metadata: { size: 1 } }))));
    }
    if (route === 'remove') return Promise.resolve(answers.remove?.() ?? json(200, []));
    if (route === 'delete') return Promise.resolve(answers.delete?.() ?? new Response(null, { status: 204 }));
    return Promise.reject(new Error(`unexpected ${url.href}`));
  };
  return { calls, fetch: fakeFetch };
}

const post = (secret: string | null = 'sweep-secret', method = 'POST'): Request =>
  new Request('http://functions.test/poll-sweep', {
    method,
    headers: { 'content-type': 'application/json', ...(secret === null ? {} : { 'x-webhook-secret': secret }) },
    ...(method === 'POST' ? { body: '{}' } : {}),
  });

let info: jest.SpiedFunction<typeof console.info>;
beforeEach(() => {
  info = jest.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  info.mockRestore();
});

describe('poll-sweep', () => {
  test('401 without the cron job’s secret, and 405 for anything but POST', async () => {
    const { calls, fetch } = world([[poll(1)]]);
    expect((await handlePollSweep(post(null), { env: ENV, fetch })).status).toBe(401);
    expect((await handlePollSweep(post('wrong'), { env: ENV, fetch })).status).toBe(401);
    expect((await handlePollSweep(post('sweep-secret', 'GET'), { env: ENV, fetch })).status).toBe(405);
    expect(calls).toHaveLength(0);
  });

  test("removes each due poll's images through Storage, then its row, and says how many", async () => {
    const { calls, fetch } = world([[poll(1, 2), poll(2, 4)]]);
    const response = await handlePollSweep(post(), { env: ENV, fetch });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ swept: 2 });
    const steps = calls.filter(({ route }) => route !== 'list');
    expect(steps.map(({ route }) => route)).toEqual(['due', 'remove', 'delete', 'due']);
    expect(JSON.parse(steps[0]?.body ?? '')).toEqual({ p_limit: SWEEP_BATCH });
    expect(JSON.parse(steps[1]?.body ?? '')).toEqual({
      prefixes: [
        `${OWNER}/polls/${poll(1).id}/1.webp`,
        `${OWNER}/polls/${poll(1).id}/2.webp`,
        ...[1, 2, 3, 4].map((n) => `${OWNER}/polls/${poll(2).id}/${String(n)}.webp`),
      ],
    });
    expect(steps[2]?.url.searchParams.get('id')).toBe(`in.(${poll(1).id},${poll(2).id})`);
    expect(info).toHaveBeenCalledWith(JSON.stringify({ outcome: 'swept', swept: '2' }));
  });

  test("also removes any other file in a due poll's folder, so nothing outlives its row", async () => {
    const folder = `${OWNER}/polls/${poll(1).id}/`;
    const { calls, fetch } = world([[poll(1, 2)]], { files: { [folder]: ['1.webp', '2.webp', 'stray.webp'] } });
    expect((await handlePollSweep(post(), { env: ENV, fetch })).status).toBe(200);
    const removed = calls.find(({ route }) => route === 'remove');
    expect((JSON.parse(removed?.body ?? '{}') as { prefixes: string[] }).prefixes.sort()).toEqual(
      [`${folder}1.webp`, `${folder}2.webp`, `${folder}stray.webp`].sort(),
    );
  });

  test('nothing due: nothing removed', async () => {
    const { calls, fetch } = world([]);
    const response = await handlePollSweep(post(), { env: ENV, fetch });
    expect(await response.json()).toEqual({ swept: 0 });
    expect(calls.map(({ route }) => route)).toEqual(['due']);
  });

  test(`stops after ${String(SWEEP_BATCHES)} batches; tomorrow's run takes the rest`, async () => {
    const batches = Array.from({ length: SWEEP_BATCHES + 2 }, (_, n) => [poll(n + 1)]);
    const { calls, fetch } = world(batches);
    expect(await (await handlePollSweep(post(), { env: ENV, fetch })).json()).toEqual({ swept: SWEEP_BATCHES });
    expect(calls.filter(({ route }) => route === 'due')).toHaveLength(SWEEP_BATCHES);
  });

  test("a Storage failure keeps the rows, so the images aren't orphaned", async () => {
    const { calls, fetch } = world([[poll(1)]], { remove: () => json(500, {}) });
    const response = await handlePollSweep(post(), { env: ENV, fetch });
    expect(response.status).toBe(500);
    expect(calls.filter(({ route }) => route !== 'list').map(({ route }) => route)).toEqual(['due', 'remove']);
  });

  test('500 on a due row of another shape', async () => {
    const { fetch } = world([[{ id: '../x', user_id: OWNER, option_count: 2 }]]);
    expect((await handlePollSweep(post(), { env: ENV, fetch })).status).toBe(500);
  });
});
