jest.mock('../../../lib/supabase', () => ({
  supabase: { functions: { invoke: jest.fn() } },
}));
jest.mock('../../../quota/quotaStore', () => ({ noteQuotaUse: jest.fn() }));

import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';

import { noteQuotaUse } from '../../../quota/quotaStore';
import { detectGarments, type DetectGarmentsResponse, isDetectGarmentsResponse } from '../findGarmentsClient';

type InvokeResult = { data: unknown; error: unknown };

function fakeClient(invoke: (name: string, options: unknown) => Promise<InvokeResult>) {
  return { functions: { invoke: jest.fn(invoke) } } as unknown as Parameters<typeof detectGarments>[1];
}

const OK: DetectGarmentsResponse = {
  garments: [
    { category: 'shirt', box: [262, 168, 708, 498], confidence: 'high' },
    { category: 'jeans', box: [318, 452, 652, 905], confidence: 'medium' },
  ],
};

const INPUT = { image: 'UklGRg==', date: '2026-12-12' };

beforeEach(() => {
  jest.clearAllMocks();
});

test('sends the photo as a WebP with the local day, and answers the boxes', async () => {
  const invoke = jest.fn(() => Promise.resolve({ data: OK, error: null }));

  expect(await detectGarments(INPUT, fakeClient(invoke))).toEqual({ ok: true, result: OK });
  expect(invoke).toHaveBeenCalledWith('detect-garments', { body: { image: 'UklGRg==', mediaType: 'image/webp', date: '2026-12-12' } });
  expect(noteQuotaUse).toHaveBeenCalledWith('detection', false);
});

test.each([
  [429, 'over_quota'],
  [503, 'unavailable'],
  [413, 'unknown'],
  [500, 'unknown'],
] as const)('a %i is %s', async (status, error) => {
  const client = fakeClient(() => Promise.resolve({ data: null, error: new FunctionsHttpError(new Response(null, { status })) }));
  expect(await detectGarments(INPUT, client)).toEqual({ ok: false, error });
});

test('a 429 marks the day’s scans spent at once', async () => {
  const client = fakeClient(() => Promise.resolve({ data: null, error: new FunctionsHttpError(new Response(null, { status: 429 })) }));

  expect(await detectGarments(INPUT, client)).toEqual({ ok: false, error: 'over_quota' });
  expect(noteQuotaUse).toHaveBeenCalledWith('detection', true);
});

test('no answer is network, and spends no detection use', async () => {
  const client = fakeClient(() => Promise.resolve({ data: null, error: new FunctionsFetchError(new TypeError('offline')) }));
  expect(await detectGarments(INPUT, client)).toEqual({ ok: false, error: 'network' });
  expect(noteQuotaUse).not.toHaveBeenCalled();
});

const garment = (overrides: Record<string, unknown>): unknown => ({ garments: [{ ...OK.garments[0], ...overrides }] });

test('isDetectGarmentsResponse accepts the function’s answer, an empty one included', () => {
  expect(isDetectGarmentsResponse(OK)).toBe(true);
  expect(isDetectGarmentsResponse({ garments: [] })).toBe(true);
});

test.each([
  ['nine boxes', { garments: Array.from({ length: 9 }, () => OK.garments[0]) }],
  ['an unknown category', garment({ category: 'cape' })],
  ['a box over 1000', garment({ box: [0, 0, 1001, 500] })],
  ['a negative box value', garment({ box: [-1, 0, 500, 500] })],
  ['corners in reverse', garment({ box: [500, 0, 100, 500] })],
  ['a box that isn’t 4 integers', garment({ box: [0, 0, 500.5, 500] })],
  ['three values', garment({ box: [0, 0, 500] })],
  ['an unknown confidence', garment({ confidence: 'sure' })],
  ['no garments list', {}],
])('isDetectGarmentsResponse refuses %s', (_name, value) => {
  expect(isDetectGarmentsResponse(value)).toBe(false);
});
