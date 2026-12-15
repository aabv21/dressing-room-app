jest.mock('../../lib/supabase', () => ({
  supabase: { auth: {} },
}));

jest.mock('expo-file-system', () => ({
  File: jest.fn(function File(this: { uri: string; bytes: () => Promise<Uint8Array> }, uri: string) {
    this.uri = uri;
    this.bytes = () => Promise.resolve(new Uint8Array([1, 2, 3]));
  }),
}));

import { File } from 'expo-file-system';

import { PermanentUploadError } from '../upload/permanentUploadError';
import {
  BULK_CHUNK,
  bumpPhotoVersion,
  confirmReview,
  deleteGarment,
  deleteGarments,
  FAMILY_PHOTO_EXPIRY_S,
  garmentPhotoPath,
  insertGarment,
  listGarments,
  signedPhotoUrls,
  updateGarment,
  updateGarments,
  uploadGarmentPhoto,
} from '../garmentRepository';

type Client = NonNullable<Parameters<typeof listGarments>[1]>;

/** Records every call in order, so tests can assert what ran before what. */
const calls: string[] = [];

function fakeClient(
  options: {
    upload?: { data: unknown; error: unknown };
    remove?: { data: unknown; error: unknown };
    signed?: { data: unknown; error: unknown };
    rows?: { data: unknown; error: unknown; status?: number };
  } = {},
) {
  const upload = jest.fn(() => {
    calls.push('storage.upload');
    return Promise.resolve(options.upload ?? { data: { path: 'p' }, error: null });
  });
  const remove = jest.fn(() => {
    calls.push('storage.remove');
    return Promise.resolve(options.remove ?? { data: [], error: null });
  });
  const createSignedUrls = jest.fn(() => Promise.resolve(options.signed ?? { data: [], error: null }));
  const storageFrom = jest.fn(() => ({ upload, remove, createSignedUrls }));

  const rows = options.rows ?? { data: [{ id: 'g-1' }], error: null, status: 200 };
  const settled = () => Promise.resolve({ status: 200, ...rows });
  // A chainable PostgREST-ish builder: every filter returns itself, and awaiting it settles `rows`.
  const builder: Record<string, jest.Mock> = Object.assign(
    {
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => settled().then(resolve, reject),
    },
    Object.fromEntries(
      ['select', 'eq', 'order', 'update', 'upsert', 'delete'].map((method) => [
        method,
        jest.fn(() => {
          calls.push(`db.${method}`);
          return builder;
        }),
      ]),
    ),
  );
  const from = jest.fn(() => builder);

  return {
    client: { from, storage: { from: storageFrom } } as unknown as Client,
    from,
    builder,
    storageFrom,
    upload,
    remove,
    createSignedUrls,
  };
}

beforeEach(() => {
  calls.length = 0;
});

test('garmentPhotoPath puts each variant under the user and garment', () => {
  expect(garmentPhotoPath('user-1', 'g-1', 'full')).toBe('user-1/g-1/full.webp');
  expect(garmentPhotoPath('user-1', 'g-1', 'thumb')).toBe('user-1/g-1/thumb.webp');
});

test('listGarments reads the user’s own garments newest first and throws on error', async () => {
  const { client, from, builder } = fakeClient({ rows: { data: [{ id: 'g-2' }, { id: 'g-1' }], error: null } });

  expect(await listGarments('user-1', client)).toEqual([{ id: 'g-2' }, { id: 'g-1' }]);
  expect(from).toHaveBeenCalledWith('garments');
  // RLS also shows a household member's shared garments; the closet holds only the user's own.
  expect(builder['eq']).toHaveBeenCalledWith('user_id', 'user-1');
  expect(builder['order']).toHaveBeenCalledWith('created_at', { ascending: false });

  const failing = fakeClient({ rows: { data: null, error: new Error('boom') } });
  await expect(listGarments('user-1', failing.client)).rejects.toThrow('boom');
});

test('signedPhotoUrls signs for an hour and skips entries with an error or no path', async () => {
  const { client, storageFrom, createSignedUrls } = fakeClient({
    signed: {
      data: [
        { path: 'u/a/thumb.webp', signedUrl: 'http://x/a', error: null },
        { path: 'u/b/thumb.webp', signedUrl: '', error: 'Either the object does not exist or you do not have access to it' },
        { path: null, signedUrl: 'http://x/c', error: null },
      ],
      error: null,
    },
  });

  const urls = await signedPhotoUrls(['u/a/thumb.webp', 'u/b/thumb.webp'], client);

  expect(storageFrom).toHaveBeenCalledWith('garments');
  expect(createSignedUrls).toHaveBeenCalledWith(['u/a/thumb.webp', 'u/b/thumb.webp'], 3600);
  expect(urls).toEqual(new Map([['u/a/thumb.webp', 'http://x/a']]));
});

test('signedPhotoUrls signs for as long as asked, e.g. a household member’s 10 minutes', async () => {
  const { client, createSignedUrls } = fakeClient({ signed: { data: [], error: null } });
  await signedPhotoUrls(['bea/a/thumb.webp'], client, FAMILY_PHOTO_EXPIRY_S);
  expect(FAMILY_PHOTO_EXPIRY_S).toBe(600);
  expect(createSignedUrls).toHaveBeenCalledWith(['bea/a/thumb.webp'], 600);
});

test('signedPhotoUrls makes no request for no paths', async () => {
  const { client, createSignedUrls } = fakeClient();

  expect(await signedPhotoUrls([], client)).toEqual(new Map());
  expect(createSignedUrls).not.toHaveBeenCalled();
});

describe('uploadGarmentPhoto', () => {
  test("reads the file's bytes and upserts them as WebP at the variant's path", async () => {
    const { client, upload } = fakeClient();

    await uploadGarmentPhoto('user-1', 'g-1', 'thumb', 'file:///document/uploads/t.webp', client);

    expect(File).toHaveBeenCalledWith('file:///document/uploads/t.webp');
    expect(upload).toHaveBeenCalledWith('user-1/g-1/thumb.webp', expect.any(ArrayBuffer), {
      contentType: 'image/webp',
      upsert: true,
    });
    const body = (upload.mock.calls[0] as unknown[] | undefined)?.[1] as ArrayBuffer;
    expect(Array.from(new Uint8Array(body))).toEqual([1, 2, 3]);
  });

  test('a 413 is permanent', async () => {
    const { client } = fakeClient({
      upload: { data: null, error: Object.assign(new Error('Payload too large'), { status: 413, statusCode: '413' }) },
    });

    await expect(uploadGarmentPhoto('user-1', 'g-1', 'full', 'file:///f.webp', client)).rejects.toBeInstanceOf(
      PermanentUploadError,
    );
  });

  test.each([408, 429, 500, 503])('a %i is retried, not permanent', async (status) => {
    const error = Object.assign(new Error('nope'), { status, statusCode: String(status) });
    const { client } = fakeClient({ upload: { data: null, error } });

    const outcome = uploadGarmentPhoto('user-1', 'g-1', 'full', 'file:///f.webp', client);

    await expect(outcome).rejects.toBe(error);
  });

  test("storage's HTTP 400 carrying a 413 in the body is permanent", async () => {
    const error = Object.assign(new Error('The object exceeded the maximum allowed size'), {
      status: 400,
      statusCode: '413',
    });
    const { client } = fakeClient({ upload: { data: null, error } });

    await expect(uploadGarmentPhoto('user-1', 'g-1', 'full', 'file:///f.webp', client)).rejects.toBeInstanceOf(
      PermanentUploadError,
    );
  });

  test("storage's HTTP 400 carrying a 429 in the body is retried", async () => {
    const error = Object.assign(new Error('Too many requests'), { status: 400, statusCode: '429' });
    const { client } = fakeClient({ upload: { data: null, error } });

    await expect(uploadGarmentPhoto('user-1', 'g-1', 'full', 'file:///f.webp', client)).rejects.toBe(error);
  });

  test('a body statusCode is trusted only when HTTP is 400: an HTTP 500 with a body of 404 is retried', async () => {
    const error = Object.assign(new Error('Internal error'), { status: 500, statusCode: '404' });
    const { client } = fakeClient({ upload: { data: null, error } });

    await expect(uploadGarmentPhoto('user-1', 'g-1', 'full', 'file:///f.webp', client)).rejects.toBe(error);
  });

  test.each([401, 403])('a %i (an expired or swapped session) is retried, not permanent', async (status) => {
    const error = Object.assign(new Error('Unauthorized'), { status, statusCode: String(status) });
    const { client } = fakeClient({ upload: { data: null, error } });

    await expect(uploadGarmentPhoto('user-1', 'g-1', 'full', 'file:///f.webp', client)).rejects.toBe(error);
  });

  test("storage's HTTP 400 carrying a 403 in the body (RLS) is retried", async () => {
    const error = Object.assign(new Error('new row violates row-level security policy'), { status: 400, statusCode: '403' });
    const { client } = fakeClient({ upload: { data: null, error } });

    await expect(uploadGarmentPhoto('user-1', 'g-1', 'full', 'file:///f.webp', client)).rejects.toBe(error);
  });

  test('a network failure (no status) is retried, not permanent', async () => {
    const error = Object.assign(new Error('Network request failed'), { status: undefined, statusCode: undefined });
    const { client } = fakeClient({ upload: { data: null, error } });

    await expect(uploadGarmentPhoto('user-1', 'g-1', 'full', 'file:///f.webp', client)).rejects.toBe(error);
  });
});

test('insertGarment sends the id and the owner, and ignores a duplicate', async () => {
  const { client, builder } = fakeClient();

  await insertGarment('g-1', 'user-1', null, client);

  expect(builder['upsert']).toHaveBeenCalledWith(
    { id: 'g-1', user_id: 'user-1' },
    { onConflict: 'id', ignoreDuplicates: true },
  );
});

test('insertGarment sends the prefilled columns that hold a value with the same insert', async () => {
  const { client, builder } = fakeClient();

  await insertGarment('g-1', 'user-1', { price: 129900, currency: 'COP', brand: null, notes: 'Linen shirt', attributes: null }, client);

  expect(builder['upsert']).toHaveBeenCalledWith(
    { id: 'g-1', user_id: 'user-1', price: 129900, currency: 'COP', notes: 'Linen shirt' },
    { onConflict: 'id', ignoreDuplicates: true },
  );
});

test('insertGarment throws on error', async () => {
  const { client } = fakeClient({ rows: { data: null, error: new Error('denied') } });

  await expect(insertGarment('g-1', 'user-1', null, client)).rejects.toThrow('denied');
});

test("an RLS rejection (another account's session) is retryable, never permanent", async () => {
  const rlsError = { code: '42501', message: 'new row violates row-level security policy for table "garments"' };
  const { client } = fakeClient({ rows: { data: null, error: rlsError, status: 403 } });

  const outcome = await insertGarment('g-1', 'user-1', null, client).then(
    () => null,
    (error: unknown) => error,
  );

  expect(outcome).toBe(rlsError);
  expect(outcome).not.toBeInstanceOf(PermanentUploadError);
});

test('bumpPhotoVersion writes the next version for that garment', async () => {
  const { client, builder } = fakeClient();

  await bumpPhotoVersion({ id: 'g-1', photo_version: 3 }, client);

  expect(builder['update']).toHaveBeenCalledWith({ photo_version: 4 });
  expect(builder['eq']).toHaveBeenCalledWith('id', 'g-1');
});

describe('updateGarment and confirmReview', () => {
  test('updateGarment writes the patch to that garment', async () => {
    const { client, builder } = fakeClient();

    expect(await updateGarment('g-1', { status: 'laundry' }, client)).toEqual({ ok: true });
    expect(builder['update']).toHaveBeenCalledWith({ status: 'laundry' });
    expect(builder['eq']).toHaveBeenCalledWith('id', 'g-1');
  });

  test('an update that reaches no row is an error', async () => {
    const { client } = fakeClient({ rows: { data: [], error: null } });

    expect(await updateGarment('g-1', { status: 'laundry' }, client)).toEqual({ ok: false, error: 'unknown' });
  });

  test('a rejected value maps to invalid, a fetch failure to network', async () => {
    const invalid = fakeClient({ rows: { data: null, error: { code: '23514', message: 'check' }, status: 400 } });
    expect(await updateGarment('g-1', { formality: 9 }, invalid.client)).toEqual({ ok: false, error: 'invalid' });

    const offline = fakeClient({ rows: { data: null, error: { code: '', message: 'TypeError' }, status: 0 } });
    expect(await updateGarment('g-1', { formality: 2 }, offline.client)).toEqual({ ok: false, error: 'network' });
  });

  test("confirmReview stamps reviewed_at with the server's clock", async () => {
    const { client, builder } = fakeClient();

    expect(await confirmReview('g-1', { category: 't_shirt', seasons: ['summer'] }, client)).toEqual({ ok: true });
    expect(builder['update']).toHaveBeenCalledWith({ category: 't_shirt', seasons: ['summer'], reviewed_at: 'now' });
  });
});

describe('deleteGarment', () => {
  test('removes both photos before the row', async () => {
    const { client, remove, builder } = fakeClient();

    expect(await deleteGarment('user-1', 'g-1', client)).toEqual({ ok: true });

    expect(remove).toHaveBeenCalledWith(['user-1/g-1/full.webp', 'user-1/g-1/thumb.webp']);
    expect(builder['eq']).toHaveBeenCalledWith('id', 'g-1');
    expect(calls).toEqual(['storage.remove', 'db.delete', 'db.eq']);
  });

  test('a network failure removing the photos keeps the row and reports network', async () => {
    const { client, builder } = fakeClient({
      remove: { data: null, error: Object.assign(new Error('Network request failed'), { status: undefined, statusCode: undefined }) },
    });

    expect(await deleteGarment('user-1', 'g-1', client)).toEqual({ ok: false, error: 'network' });
    expect(builder['delete']).not.toHaveBeenCalled();
  });

  test('a thrown network error removing the photos keeps the row too', async () => {
    const { client, builder, remove } = fakeClient();
    remove.mockImplementation(() => {
      throw new TypeError('Network request failed');
    });

    expect(await deleteGarment('user-1', 'g-1', client)).toEqual({ ok: false, error: 'network' });
    expect(builder['delete']).not.toHaveBeenCalled();
  });

  test('a row delete that fails offline reports network', async () => {
    const { client } = fakeClient({ rows: { data: null, error: { code: '', message: 'offline' }, status: 0 } });

    expect(await deleteGarment('user-1', 'g-1', client)).toEqual({ ok: false, error: 'network' });
  });
});

/** A client whose `update().in('id', ids)` answers with the ids `reach` keeps, or fails as `answer` says. */
function bulkClient(options: {
  reach?: (ids: readonly string[]) => readonly string[];
  answer?: (call: number) => { error: unknown; status: number } | null;
}) {
  const chunks: string[][] = [];
  const patches: unknown[] = [];
  const from = jest.fn(() => ({
    update: (patch: unknown) => {
      patches.push(patch);
      return {
        in: (_column: string, ids: string[]) => {
          chunks.push(ids);
          return {
            select: () => {
              const failure = options.answer?.(chunks.length);
              if (failure !== null && failure !== undefined) return Promise.resolve({ data: null, ...failure });
              const reached = (options.reach ?? ((all) => all))(ids);
              return Promise.resolve({ data: reached.map((id) => ({ id })), error: null, status: 200 });
            },
          };
        },
      };
    },
  }));
  return { client: { from } as unknown as Client, chunks, patches };
}

const idsOf = (count: number): string[] => Array.from({ length: count }, (_, index) => `g-${String(index)}`);

describe('updateGarments', () => {
  test('sends the ids in chunks of 100, one update each', async () => {
    const { client, chunks, patches } = bulkClient({});
    const ids = idsOf(250);

    const result = await updateGarments(ids, { status: 'laundry' }, client);

    expect(BULK_CHUNK).toBe(100);
    expect(chunks.map((chunk) => chunk.length)).toEqual([100, 100, 50]);
    expect(patches).toEqual([{ status: 'laundry' }, { status: 'laundry' }, { status: 'laundry' }]);
    expect(result).toEqual({ done: ids, failed: [], error: null });
  });

  test('an id the update never reached (deleted, or not the caller’s) is failed', async () => {
    const { client } = bulkClient({ reach: (ids) => ids.filter((id) => id !== 'g-1') });

    expect(await updateGarments(['g-0', 'g-1', 'g-2'], { suggest: false }, client)).toEqual({
      done: ['g-0', 'g-2'],
      failed: ['g-1'],
      error: 'unknown',
    });
  });

  test('offline, nothing after the failed chunk is sent and every remaining id is failed', async () => {
    const { client, chunks } = bulkClient({
      answer: (call) => (call === 2 ? { error: { code: '', message: 'TypeError' }, status: 0 } : null),
    });
    const ids = idsOf(250);

    const result = await updateGarments(ids, { status: 'available' }, client);

    expect(chunks).toHaveLength(2);
    expect(result.done).toEqual(ids.slice(0, 100));
    expect(result.failed).toEqual(ids.slice(100));
    expect(result.error).toBe('network');
  });

  test('a rejected chunk fails its ids and the next chunk still goes', async () => {
    const { client, chunks } = bulkClient({
      answer: (call) => (call === 1 ? { error: { code: '23514', message: 'check' }, status: 400 } : null),
    });
    const ids = idsOf(150);

    const result = await updateGarments(ids, { status: 'lent' }, client);

    expect(chunks).toHaveLength(2);
    expect(result).toEqual({ done: ids.slice(100), failed: ids.slice(0, 100), error: 'invalid' });
  });

  test('no ids sends nothing', async () => {
    const { client, chunks } = bulkClient({});

    expect(await updateGarments([], { status: 'lent' }, client)).toEqual({ done: [], failed: [], error: null });
    expect(chunks).toHaveLength(0);
  });
});

describe('deleteGarments', () => {
  test('deletes each garment through the shared path, photos first', async () => {
    const { client, remove } = fakeClient();

    expect(await deleteGarments('user-1', ['g-1', 'g-2'], client)).toEqual({ done: ['g-1', 'g-2'], failed: [], error: null });
    expect(remove).toHaveBeenCalledWith(['user-1/g-1/full.webp', 'user-1/g-1/thumb.webp']);
    expect(remove).toHaveBeenCalledWith(['user-1/g-2/full.webp', 'user-1/g-2/thumb.webp']);
  });

  test('reports the garments that failed, in order', async () => {
    const { client, remove } = fakeClient();
    remove.mockImplementation((...args: unknown[]) =>
      Promise.resolve(
        JSON.stringify(args).includes('/g-2/')
          ? { data: null, error: Object.assign(new Error('offline'), { status: undefined }) }
          : { data: [], error: null },
      ),
    );

    expect(await deleteGarments('user-1', ['g-1', 'g-2', 'g-3'], client)).toEqual({
      done: ['g-1', 'g-3'],
      failed: ['g-2'],
      error: 'network',
    });
  });

  test('runs at most three deletes at once', async () => {
    const { client, remove } = fakeClient();
    let running = 0;
    let peak = 0;
    remove.mockImplementation(async () => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running -= 1;
      return { data: [], error: null };
    });

    const result = await deleteGarments('user-1', idsOf(7), client);

    expect(result.done).toHaveLength(7);
    expect(peak).toBe(3);
  });
});
