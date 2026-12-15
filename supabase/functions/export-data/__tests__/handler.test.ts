/** @jest-environment node */
// supabase/functions/export-data/__tests__/handler.test.ts
import type { SupabaseEnv } from '../../_shared/env.ts';
import { handleExportData, SIGNED_URL_TTL_S } from '../handler.ts';

const { jest } = import.meta;

const USER_ID = '8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const OTHER_ID = '9b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e';
const NOW = Date.parse('2026-11-09T12:00:00Z');

const ENV: SupabaseEnv = {
  supabaseUrl: 'http://supabase.test',
  anonKey: 'anon-key-test',
  serviceRoleKey: 'service-role-test',
};

const base64url = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');
const token = (claims: unknown): string =>
  `${base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${base64url(JSON.stringify(claims))}.signature`;
const AUTH = `Bearer ${token({ sub: USER_ID, role: 'authenticated' })}`;

type Row = Record<string, unknown>;

const idOf = (n: number): string => `10000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

const PROFILE: Row = { user_id: USER_ID, clothing_type: 'feminine', body_type: 'pear', height_cm: 164, waist_cm: 71, language: 'es' };
const GARMENTS: Row[] = [
  { id: idOf(1), user_id: USER_ID, category: 't_shirt', colors: ['white'], status: 'available' },
  { id: idOf(2), user_id: USER_ID, category: 'jeans', colors: ['navy'], status: 'donated' },
  { id: idOf(3), user_id: USER_ID, category: null, colors: [], status: 'available' },
];
const OUTFITS: Row[] = [
  {
    id: idOf(101),
    user_id: USER_ID,
    saved_at: null,
    created_at: '2026-11-01T08:00:00Z',
    items: [{ garment_id: idOf(1) }, { garment_id: idOf(2) }],
  },
];
const DISMISSED: Row[] = [{ user_id: USER_ID, outfit_key: `${idOf(1)},${idOf(2)}`, created_at: '2026-11-02T09:00:00Z' }];
const PLANNED: Row[] = [
  { id: idOf(301), user_id: USER_ID, planned_on: '2026-11-12', garment_ids: [idOf(1), idOf(2)], occasion: null, created_at: '2026-11-09T08:00:00Z' },
];
const TRIPS: Row[] = [
  { id: idOf(401), user_id: USER_ID, city: 'Lisbon', start_on: '2026-12-01', end_on: '2026-12-03', occasion: null, result: { kind: 'ok' }, created_at: '2026-11-09T08:30:00Z' },
];
// The stored row holds the token; the export must never carry it.
const PUSH: Row[] = [
  { user_id: USER_ID, token: 'ExponentPushToken[secret]', platform: 'android', review_ready: true, weekly: false, last_review_push_at: null, updated_at: '2026-11-09T09:00:00Z' },
];
const PUSH_PREFERENCES: Row[] = [
  { user_id: USER_ID, platform: 'android', review_ready: true, weekly: false, last_review_push_at: null, updated_at: '2026-11-09T09:00:00Z' },
];
const WISHLIST: Row[] = [
  { id: idOf(501), user_id: USER_ID, category: 'jeans', note: 'Wait for the sale', verdict: 'think', new_outfits: 4 },
];
const CHALLENGES: Row[] = [
  { id: idOf(601), user_id: USER_ID, kind: 'log_days', target: 5, starts_on: '2026-11-09', ends_on: '2026-11-15', paused_at: null, completed_at: null, ended_at: null, created_at: '2026-11-09T10:00:00Z' },
];
const POLLS: Row[] = [
  {
    id: idOf(701),
    user_id: USER_ID,
    question: 'which_one',
    option_count: 2,
    expires_at: '2026-11-10T10:00:00Z',
    closed_at: null,
    created_at: '2026-11-09T10:00:00Z',
    options: [{ position: 1, votes: 3 }, { position: 2, votes: 5 }],
  },
];
const WEARS: Row[] = [
  { id: idOf(201), user_id: USER_ID, outfit_id: idOf(101), worn_on: '2026-11-01', occasion: 'office', score: 82, photo_updated_at: null },
  { id: idOf(202), user_id: USER_ID, outfit_id: idOf(101), worn_on: '2026-11-02', occasion: null, score: null, photo_updated_at: '2026-11-02T20:00:00Z' },
];

const FOREIGN = {
  profile: { user_id: OTHER_ID, clothing_type: 'masculine' },
  garment: { id: idOf(9), user_id: OTHER_ID, category: 'shirt', colors: ['blue'], status: 'available' },
  outfit: { id: idOf(109), user_id: OTHER_ID, saved_at: null, created_at: '2026-11-01T08:00:00Z', items: [{ garment_id: idOf(9) }] },
  wear: { id: idOf(209), user_id: OTHER_ID, outfit_id: idOf(109), worn_on: '2026-11-01', occasion: null, score: null, photo_updated_at: '2026-11-01T20:00:00Z' },
  planned: { id: idOf(309), user_id: OTHER_ID, planned_on: '2026-11-12', garment_ids: [idOf(9), idOf(10)], occasion: null },
  trip: { id: idOf(409), user_id: OTHER_ID, city: 'Porto', start_on: '2026-12-01', end_on: '2026-12-02', occasion: null, result: {} },
  push: { user_id: OTHER_ID, token: 'ExponentPushToken[other]', platform: 'ios', review_ready: true, weekly: true },
  wishlist: { id: idOf(509), user_id: OTHER_ID, category: 'shirt', verdict: 'buy', new_outfits: 12 },
  dismissed: { user_id: OTHER_ID, outfit_key: `${idOf(9)},${idOf(10)}`, created_at: '2026-11-02T09:00:00Z' },
  challenge: { id: idOf(609), user_id: OTHER_ID, kind: 'let_go', target: 3, starts_on: '2026-11-09', ends_on: '2026-11-30', paused_at: null, completed_at: null, ended_at: null },
  poll: { id: idOf(709), user_id: OTHER_ID, question: 'today', option_count: 3, expires_at: '2026-11-10T10:00:00Z', closed_at: null, options: [] },
};

type Tables = {
  profiles: Row[];
  garments: Row[];
  outfits: Row[];
  wears: Row[];
  dismissed_outfits: Row[];
  planned_outfits: Row[];
  saved_trips: Row[];
  push_tokens: Row[];
  wishlist_items: Row[];
  challenges: Row[];
  polls: Row[];
};

type World = {
  tables: Tables;
  objects: Set<string>;
  failTable?: keyof Tables;
  failSign?: boolean;
  /** What `household_overview()` answers: the caller's household, or null. */
  household?: Row | null;
  failHousehold?: boolean;
  /** A server `max_rows` below the function's page size. */
  maxRows?: number;
};

type Call = { url: URL; method: string; headers: Headers; body: string };

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function world(overrides: Partial<Omit<World, 'tables'>> & { tables?: Partial<Tables> } = {}): World {
  const { tables, ...rest } = overrides;
  return {
    tables: { profiles: [PROFILE], garments: GARMENTS, outfits: OUTFITS, wears: WEARS, dismissed_outfits: DISMISSED,
      planned_outfits: PLANNED,
      saved_trips: TRIPS,
      push_tokens: PUSH,
      wishlist_items: WISHLIST,
      challenges: CHALLENGES,
      polls: POLLS,
      ...tables,
    },
    // Garment 3 has no photo yet; garment 2 has only its full-size one.
    objects: new Set([
      `${USER_ID}/${idOf(1)}/full.webp`,
      `${USER_ID}/${idOf(1)}/thumb.webp`,
      `${USER_ID}/${idOf(2)}/full.webp`,
      `${USER_ID}/wears/${idOf(202)}/full.webp`,
      `${USER_ID}/wears/${idOf(202)}/thumb.webp`,
      `${USER_ID}/wishlist/${idOf(501)}/full.webp`,
      `${USER_ID}/wishlist/${idOf(501)}/thumb.webp`,
      `${OTHER_ID}/wishlist/${idOf(509)}/full.webp`,
      `${OTHER_ID}/${idOf(9)}/full.webp`,
      `${OTHER_ID}/wears/${idOf(209)}/full.webp`,
    ]),
    ...rest,
  };
}

const TABLES = ['profiles', 'garments', 'outfits', 'wears', 'dismissed_outfits', 'planned_outfits', 'saved_trips', 'push_tokens', 'wishlist_items', 'challenges', 'polls'] as const;

/** PostgREST's projection for a plain column list (`*` and embeds are answered whole). */
function project(rows: Row[], select: string | null): Row[] {
  if (select === null || select.includes('*') || select.includes('(')) return rows;
  const columns = select.split(',');
  return rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => columns.includes(key))));
}

const hrefOf = (input: RequestInfo | URL): string => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

function fakeFetch(state: World): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const respond = (input: RequestInfo | URL, init?: RequestInit): Response => {
    const url = new URL(hrefOf(input));
    const method = init?.method ?? 'GET';
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === 'string' ? init.body : '';
    calls.push({ url, method, headers, body });
    const table = TABLES.find((name) => url.pathname === `/rest/v1/${name}`);
    if (url.origin === ENV.supabaseUrl && table !== undefined && method === 'GET') {
      if (state.failTable === table) return json(500, { message: 'boom' });
      // eslint-disable-next-line security/detect-object-injection -- `table` is one of TABLES.
      const rows = state.tables[table];
      const limit = Math.min(Number(url.searchParams.get('limit') ?? rows.length), state.maxRows ?? Infinity);
      const offset = Number(url.searchParams.get('offset') ?? 0);
      return json(200, project(rows.slice(offset, offset + limit), url.searchParams.get('select')));
    }
    if (url.origin === ENV.supabaseUrl && url.pathname === '/rest/v1/rpc/household_overview' && method === 'POST') {
      if (state.failHousehold === true) return json(500, { message: 'boom' });
      return json(200, state.household ?? null);
    }
    if (url.origin === ENV.supabaseUrl && url.pathname === '/storage/v1/object/sign/garments' && method === 'POST') {
      if (state.failSign === true) return json(500, { error: 'boom' });
      const { paths } = JSON.parse(body) as { expiresIn: number; paths: string[] };
      return json(
        200,
        paths.map((path) =>
          state.objects.has(path)
            ? { path, signedURL: `/object/sign/garments/${path}?token=t-${String(path.length)}`, error: null }
            : { path, signedURL: null, error: 'Either the object does not exist or you do not have access to it' },
        ),
      );
    }
    throw new Error(`unexpected request ${method} ${url.href}`);
  };
  const fetchFn = ((input: RequestInfo | URL, init?: RequestInit) => Promise.resolve(respond(input, init))) as typeof fetch;
  return { fetch: fetchFn, calls };
}

function request(init: { method?: string; auth?: string | null } = {}): Request {
  const headers = new Headers();
  const header = init.auth === undefined ? AUTH : init.auth;
  if (header !== null) headers.set('authorization', header);
  return new Request('http://functions.test/export-data', { method: init.method ?? 'POST', headers });
}

let infoSpy: jest.SpiedFunction<typeof console.info>;

beforeEach(() => {
  infoSpy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
});

afterEach(() => {
  infoSpy.mockRestore();
});

const signed = (path: string): string => `${ENV.supabaseUrl}/storage/v1/object/sign/garments/${path}?token=t-${String(path.length)}`;

type Export = {
  exportedAt: string;
  profile: Row | null;
  garments: Row[];
  outfits: Row[];
  wears: Row[];
  dismissedOutfits: Row[];
  plannedOutfits: Row[];
  savedTrips: Row[];
  pushPreferences: Row[];
  photos: { garmentId: string; full: string | null; thumb: string | null }[];
  wearPhotos: { wearId: string; full: string | null; thumb: string | null }[];
  wishlistItems: Row[];
  wishlistPhotos: { itemId: string; full: string | null; thumb: string | null }[];
  challenges: Row[];
  polls: Row[];
  householdId: string | null;
};

const HOUSEHOLD_ID = '20000000-0000-4000-8000-000000000001';
// The overview names the other members; the export keeps only the household's id.
const HOUSEHOLD: Row = {
  id: HOUSEHOLD_ID,
  name: 'Home',
  role: 'member',
  members: [{ user_id: OTHER_ID, display_name: 'Ana', role: 'owner', joined_at: '2026-11-01T00:00:00Z' }],
};

describe('export-data', () => {
  test('answers every section: the profile, garments, outfits with items, wears, dismissed outfits, plans, saved trips, challenges and signed photo URLs', async () => {
    const { fetch: fetchFn } = fakeFetch(world());

    const response = await handleExportData(request(), { env: ENV, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(200);
    const body = (await response.json()) as Export;
    expect(Object.keys(body).sort()).toEqual([
      'challenges',
      'dismissedOutfits',
      'exportedAt',
      'garments',
      'householdId',
      'outfits',
      'photos',
      'plannedOutfits',
      'polls',
      'profile',
      'pushPreferences',
      'savedTrips',
      'wearPhotos',
      'wears',
      'wishlistItems',
      'wishlistPhotos',
    ]);
    expect(body.exportedAt).toBe('2026-11-09T12:00:00.000Z');
    expect(body.profile).toEqual(PROFILE);
    expect(body.garments).toEqual(GARMENTS);
    expect(body.outfits).toEqual(OUTFITS);
    expect(body.wears).toEqual(WEARS);
    expect(body.dismissedOutfits).toEqual(DISMISSED);
    expect(body.plannedOutfits).toEqual(PLANNED);
    expect(body.savedTrips).toEqual(TRIPS);
    expect(body.pushPreferences).toEqual(PUSH_PREFERENCES);
    expect(body.challenges).toEqual(CHALLENGES);
    expect(body.polls).toEqual(POLLS);
    expect(body.photos).toEqual([
      { garmentId: idOf(1), full: signed(`${USER_ID}/${idOf(1)}/full.webp`), thumb: signed(`${USER_ID}/${idOf(1)}/thumb.webp`) },
      { garmentId: idOf(2), full: signed(`${USER_ID}/${idOf(2)}/full.webp`), thumb: null },
    ]);
    expect(body.wearPhotos).toEqual([
      {
        wearId: idOf(202),
        full: signed(`${USER_ID}/wears/${idOf(202)}/full.webp`),
        thumb: signed(`${USER_ID}/wears/${idOf(202)}/thumb.webp`),
      },
    ]);
  });

  test('exports the wishlist with its signed photos, and never another user’s', async () => {
    const { fetch: fetchFn, calls } = fakeFetch(world({ tables: { wishlist_items: [...WISHLIST, FOREIGN.wishlist] } }));

    const response = await handleExportData(request(), { env: ENV, fetch: fetchFn, now: () => NOW });

    const body = (await response.json()) as Export;
    expect(body.wishlistItems).toEqual(WISHLIST);
    const path = `${USER_ID}/wishlist/${idOf(501)}`;
    expect(body.wishlistPhotos).toEqual([{ itemId: idOf(501), full: signed(`${path}/full.webp`), thumb: signed(`${path}/thumb.webp`) }]);
    expect(calls.map(({ body: sent }) => sent).join()).not.toContain(idOf(509));
  });

  test('signs an outfit photo only for a wear that has one, under wears/<wear id>/', async () => {
    const { fetch: fetchFn, calls } = fakeFetch(world());

    await handleExportData(request(), { env: ENV, fetch: fetchFn, now: () => NOW });

    const signedPaths = calls
      .filter(({ url }) => url.pathname.startsWith('/storage/'))
      .flatMap(({ body: sent }) => (JSON.parse(sent) as { paths: string[] }).paths);
    expect(signedPaths).toEqual(expect.arrayContaining([`${USER_ID}/wears/${idOf(202)}/full.webp`, `${USER_ID}/wears/${idOf(202)}/thumb.webp`]));
    expect(signedPaths.some((path) => path.includes(idOf(201)))).toBe(false);
  });

  test('exports the notification preferences without the push token', async () => {
    const { fetch: fetchFn, calls } = fakeFetch(world());

    const response = await handleExportData(request(), { env: ENV, fetch: fetchFn, now: () => NOW });

    const text = await response.text();
    expect(text).not.toContain('ExponentPushToken');
    const read = calls.find(({ url }) => url.pathname === '/rest/v1/push_tokens');
    expect(read?.url.searchParams.get('select')?.split(',')).not.toContain('token');
  });

  test('reads the rows with the caller token and signs only paths under the caller, for one hour, with the service role', async () => {
    const { fetch: fetchFn, calls } = fakeFetch(world());

    await handleExportData(request(), { env: ENV, fetch: fetchFn, now: () => NOW });

    const reads = calls.filter(({ url }) => url.pathname.startsWith('/rest/v1/') && !url.pathname.startsWith('/rest/v1/rpc/'));
    // Each table: one page of rows, then the empty page that ends the read.
    expect(reads.map(({ url }) => url.pathname).sort()).toEqual(TABLES.flatMap((name) => [`/rest/v1/${name}`, `/rest/v1/${name}`]).sort());
    for (const read of reads) {
      expect(read.headers.get('authorization')).toBe(AUTH);
      expect(read.headers.get('apikey')).toBe('anon-key-test');
      expect(read.url.searchParams.get('user_id')).toBe(`eq.${USER_ID}`);
    }
    const outfits = reads.find(({ url }) => url.pathname === '/rest/v1/outfits');
    expect(outfits?.url.searchParams.get('select')).toBe('*,items:outfit_items(garment_id)');
    // Every column the owner may read, never the link's token hash; the counts with them.
    const polls = reads.find(({ url }) => url.pathname === '/rest/v1/polls');
    expect(polls?.url.searchParams.get('select')).toBe(
      'id,user_id,question,option_count,expires_at,closed_at,created_at,options:poll_options(position,votes)',
    );

    const signs = calls.filter(({ url }) => url.pathname.startsWith('/storage/'));
    expect(signs.length).toBeGreaterThan(0);
    expect(SIGNED_URL_TTL_S).toBe(60 * 60);
    for (const sign of signs) {
      expect(sign.headers.get('authorization')).toBe('Bearer service-role-test');
      const { expiresIn, paths } = JSON.parse(sign.body) as { expiresIn: number; paths: string[] };
      expect(expiresIn).toBe(3600);
      expect(paths.length).toBeGreaterThan(0);
      for (const path of paths) expect(path.startsWith(`${USER_ID}/`)).toBe(true);
    }
  });

  test('never includes another user’s rows, even if a read returned one', async () => {
    const state = world({
      tables: {
        profiles: [FOREIGN.profile, PROFILE],
        garments: [...GARMENTS, FOREIGN.garment],
        outfits: [...OUTFITS, FOREIGN.outfit],
        wears: [FOREIGN.wear, ...WEARS],
        dismissed_outfits: [FOREIGN.dismissed, ...DISMISSED],
        planned_outfits: [FOREIGN.planned, ...PLANNED],
        saved_trips: [...TRIPS, FOREIGN.trip],
        push_tokens: [FOREIGN.push, ...PUSH],
        challenges: [FOREIGN.challenge, ...CHALLENGES],
        polls: [FOREIGN.poll, ...POLLS],
      },
    });
    const { fetch: fetchFn, calls } = fakeFetch(state);

    const response = await handleExportData(request(), { env: ENV, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain(OTHER_ID);
    expect(text).not.toContain(idOf(9));
    const body = JSON.parse(text) as Export;
    expect(body.profile).toEqual(PROFILE);
    expect(body.garments).toEqual(GARMENTS);
    expect(body.dismissedOutfits).toEqual(DISMISSED);
    expect(body.plannedOutfits).toEqual(PLANNED);
    expect(body.savedTrips).toEqual(TRIPS);
    expect(body.pushPreferences).toEqual(PUSH_PREFERENCES);
    expect(body.challenges).toEqual(CHALLENGES);
    expect(body.polls).toEqual(POLLS);
    const signedPaths = calls
      .filter(({ url }) => url.pathname.startsWith('/storage/'))
      .flatMap(({ body: sent }) => (JSON.parse(sent) as { paths: string[] }).paths);
    expect(signedPaths.some((path) => path.includes(idOf(9)))).toBe(false);
    expect(signedPaths.some((path) => path.includes(idOf(209)))).toBe(false);
  });

  test('pages through more than 1000 rows', async () => {
    const wears = Array.from({ length: 1001 }, (_, n) => ({ ...WEARS[0], id: idOf(1000 + n) }));
    const { fetch: fetchFn, calls } = fakeFetch(world({ tables: { profiles: [PROFILE], garments: GARMENTS, outfits: OUTFITS, wears } }));

    const response = await handleExportData(request(), { env: ENV, fetch: fetchFn, now: () => NOW });

    const body = (await response.json()) as Export;
    expect(body.wears).toHaveLength(1001);
    const pages = calls.filter(({ url }) => url.pathname === '/rest/v1/wears').map(({ url }) => url.searchParams.get('offset'));
    // Reads until a page comes back empty, so a short page never ends the export early.
    expect(pages).toEqual(['0', '1000', '1001']);
  });

  test('reads every row when the server caps a page below 1000 rows', async () => {
    const wears = Array.from({ length: 1001 }, (_, n) => ({ ...WEARS[0], id: idOf(1000 + n) }));
    const { fetch: fetchFn, calls } = fakeFetch(
      world({ tables: { profiles: [PROFILE], garments: GARMENTS, outfits: OUTFITS, wears }, maxRows: 400 }),
    );

    const response = await handleExportData(request(), { env: ENV, fetch: fetchFn, now: () => NOW });

    const body = (await response.json()) as Export;
    expect(body.wears.map((wear) => wear.id)).toEqual(wears.map((wear) => wear.id));
    const pages = calls.filter(({ url }) => url.pathname === '/rest/v1/wears').map(({ url }) => url.searchParams.get('offset'));
    expect(pages).toEqual(['0', '400', '800', '1001']);
  });

  test('answers a null profile and empty sections for a brand-new account, signing nothing', async () => {
    const { fetch: fetchFn, calls } = fakeFetch(
      world({
        tables: { profiles: [], garments: [], outfits: [], wears: [], dismissed_outfits: [], planned_outfits: [], saved_trips: [], push_tokens: [], wishlist_items: [], challenges: [], polls: [] },
      }),
    );

    const response = await handleExportData(request(), { env: ENV, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      exportedAt: '2026-11-09T12:00:00.000Z',
      profile: null,
      garments: [],
      outfits: [],
      wears: [],
      dismissedOutfits: [],
      plannedOutfits: [],
      savedTrips: [],
      pushPreferences: [],
      photos: [],
      wearPhotos: [],
      wishlistItems: [],
      wishlistPhotos: [],
      challenges: [],
      polls: [],
      householdId: null,
    });
    expect(calls.some(({ url }) => url.pathname.startsWith('/storage/'))).toBe(false);
  });

  test('carries the household’s id alone, read with the caller token, never the members', async () => {
    const { fetch: fetchFn, calls } = fakeFetch(world({ household: HOUSEHOLD }));

    const body = (await (await handleExportData(request(), { env: ENV, fetch: fetchFn, now: () => NOW })).json()) as Export;

    expect(body.householdId).toBe(HOUSEHOLD_ID);
    expect(JSON.stringify(body)).not.toContain('Ana');
    expect(JSON.stringify(body)).not.toContain('"Home"');
    const overview = calls.find(({ url }) => url.pathname === '/rest/v1/rpc/household_overview');
    expect(overview?.headers.get('authorization')).toBe(AUTH);
    expect(overview?.headers.get('apikey')).toBe('anon-key-test');
  });

  test('a household member’s shared garment that RLS returned stays out of the file', async () => {
    const shared = { ...FOREIGN.garment, visibility: 'household' };
    const { fetch: fetchFn } = fakeFetch(world({ household: HOUSEHOLD, tables: { garments: [...GARMENTS, shared] } }));

    const body = (await (await handleExportData(request(), { env: ENV, fetch: fetchFn, now: () => NOW })).json()) as Export;

    expect(body.garments).toEqual(GARMENTS);
    expect(body.photos.map((photo) => photo.garmentId)).not.toContain(FOREIGN.garment.id);
  });

  test('a garment lent to a household member leaves out who has it: their account id is theirs', async () => {
    const lent = { ...GARMENTS[0], status: 'lent', visibility: 'household', lent_to: OTHER_ID };
    const { fetch: fetchFn } = fakeFetch(world({ household: HOUSEHOLD, tables: { garments: [lent, ...GARMENTS.slice(1)] } }));

    const body = (await (await handleExportData(request(), { env: ENV, fetch: fetchFn, now: () => NOW })).json()) as Export;

    expect(body.garments[0]).toEqual({ ...GARMENTS[0], status: 'lent', visibility: 'household' });
    expect(JSON.stringify(body)).not.toContain(OTHER_ID);
  });

  test('answers 500 when the household read fails', async () => {
    const { fetch: fetchFn } = fakeFetch(world({ failHousehold: true }));

    expect((await handleExportData(request(), { env: ENV, fetch: fetchFn, now: () => NOW })).status).toBe(500);
  });

  test.each([['garments'], ['wears'], ['dismissed_outfits'], ['planned_outfits'], ['saved_trips'], ['push_tokens'], ['wishlist_items'], ['challenges'], ['polls']] as const)('answers 500 when the %s read fails', async (table) => {
    const { fetch: fetchFn } = fakeFetch(world({ failTable: table }));

    const response = await handleExportData(request(), { env: ENV, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'internal' });
  });

  test('answers 500 when the photos cannot be signed, rather than an export without them', async () => {
    const { fetch: fetchFn } = fakeFetch(world({ failSign: true }));

    const response = await handleExportData(request(), { env: ENV, fetch: fetchFn, now: () => NOW });

    expect(response.status).toBe(500);
  });

  test('answers 401 without a user token and 405 for another method', async () => {
    const { fetch: fetchFn, calls } = fakeFetch(world());

    const anon = await handleExportData(request({ auth: `Bearer ${token({ role: 'anon' })}` }), { env: ENV, fetch: fetchFn });
    expect(anon.status).toBe(401);
    const get = await handleExportData(request({ method: 'GET' }), { env: ENV, fetch: fetchFn });
    expect(get.status).toBe(405);
    expect(calls).toHaveLength(0);
  });

  test('logs only an outcome word', async () => {
    const { fetch: fetchFn } = fakeFetch(world());

    await handleExportData(request(), { env: ENV, fetch: fetchFn, now: () => NOW });

    const logged = infoSpy.mock.calls.map((args) => args.map(String).join(' ')).join('\n');
    expect(logged).toContain('exported');
    expect(logged).not.toContain(USER_ID);
    expect(logged).not.toContain('pear');
  });
});
