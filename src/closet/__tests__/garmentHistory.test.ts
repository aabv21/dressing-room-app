jest.mock('../../lib/supabase', () => ({
  supabase: { auth: {} },
}));

import { garmentWearSummary, HISTORY_DAYS } from '../garmentHistory';

type Client = NonNullable<Parameters<typeof garmentWearSummary>[2]>;

type Answer = { data: unknown; error: unknown; count?: number | null; status?: number };

/** Two reads in parallel: the first `from('wears')` is the history, the second the month's count. */
function fakeClient(history: Answer, month: Answer) {
  const answers = [history, month];
  const builders: Record<string, jest.Mock>[] = [];
  const from = jest.fn(() => {
    const answer = answers.at(builders.length) ?? { data: null, error: new Error('unexpected read') };
    const chain = (): jest.Mock => jest.fn(() => builder);
    const builder: Record<string, jest.Mock> = { select: chain(), eq: chain(), gte: chain(), order: chain(), limit: chain() };
    Object.assign(builder, {
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
        Promise.resolve({ status: 200, count: null, ...answer }).then(resolve, reject),
    });
    builders.push(builder);
    return builder;
  });
  return { client: { from } as unknown as Client, from, builders };
}

const row = (id: string, wornOn: string) => ({ id, worn_on: wornOn, outfits: { outfit_items: [{ garment_id: 'g-1' }] } });

test('reads the wears holding the garment, newest first, through an inner join on its outfit items', async () => {
  const { client, from, builders } = fakeClient({ data: [row('w-2', '2026-12-08'), row('w-1', '2026-12-01')], error: null }, { data: null, error: null, count: 2 });

  await garmentWearSummary('g-1', '2026-12-01', client);

  expect(from).toHaveBeenCalledWith('wears');
  const [history, month] = builders;
  expect(history?.['select']).toHaveBeenCalledWith('id, worn_on, outfits!inner(outfit_items!inner(garment_id))');
  expect(history?.['eq']).toHaveBeenCalledWith('outfits.outfit_items.garment_id', 'g-1');
  expect(history?.['order']).toHaveBeenNthCalledWith(1, 'worn_on', { ascending: false });
  expect(history?.['order']).toHaveBeenNthCalledWith(2, 'created_at', { ascending: false });
  // Twice the days: a day with two outfits holding the piece still leaves ten distinct days.
  expect(history?.['limit']).toHaveBeenCalledWith(HISTORY_DAYS * 2);
  expect(month?.['select']).toHaveBeenCalledWith('id, outfits!inner(outfit_items!inner(garment_id))', { count: 'exact', head: true });
  expect(month?.['eq']).toHaveBeenCalledWith('outfits.outfit_items.garment_id', 'g-1');
  expect(month?.['gte']).toHaveBeenCalledWith('worn_on', '2026-12-01');
});

test('answers the distinct days, at most ten, and the month count the server counted', async () => {
  const days = ['2026-12-09', '2026-12-09', '2026-12-08', '2026-12-07', '2026-12-06', '2026-12-05', '2026-12-04', '2026-12-03', '2026-12-02', '2026-12-01', '2026-11-30', '2026-11-29'];
  const { client } = fakeClient({ data: days.map((day, index) => row(`w-${String(index)}`, day)), error: null }, { data: null, error: null, count: 14 });

  const summary = await garmentWearSummary('g-1', '2026-12-01', client);

  expect(summary).toEqual({
    days: ['2026-12-09', '2026-12-08', '2026-12-07', '2026-12-06', '2026-12-05', '2026-12-04', '2026-12-03', '2026-12-02', '2026-12-01', '2026-11-30'],
    thisMonth: 14,
  });
});

test('a never-worn garment has no days and nothing this month', async () => {
  const { client } = fakeClient({ data: [], error: null }, { data: null, error: null, count: 0 });

  expect(await garmentWearSummary('g-1', '2026-12-01', client)).toEqual({ days: [], thisMonth: 0 });
});

test.each([
  ['the history', { data: null, error: new Error('offline') }, { data: null, error: null, count: 0 }],
  ['the count', { data: [], error: null }, { data: null, error: new Error('offline') }],
])('throws when %s fails', async (_, history, month) => {
  const { client } = fakeClient(history, month);

  await expect(garmentWearSummary('g-1', '2026-12-01', client)).rejects.toThrow('offline');
});
