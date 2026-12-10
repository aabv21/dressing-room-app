jest.mock('../../lib/supabase', () => ({
  supabase: { functions: { invoke: jest.fn() } },
}));

import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';

import { importLink, isImportLinkResponse, type ImportLinkResponse, type LinkProduct } from '../linkImportClient';
import { detailsFromProduct } from '../productDetails';

type InvokeResult = { data: unknown; error: unknown };

function fakeClient(invoke: (name: string, options: unknown) => Promise<InvokeResult>) {
  return { functions: { invoke: jest.fn(invoke) } } as unknown as Parameters<typeof importLink>[1];
}

const PRODUCT: LinkProduct = {
  sourceUrl: 'https://shop.example/p/brisa',
  name: 'Camisa Brisa',
  imageUrl: 'https://cdn.shop.example/brisa.webp',
  price: 129900,
  currency: 'COP',
  brand: 'Acme',
  color: 'Navy',
};

const OK: ImportLinkResponse = { kind: 'ok', product: PRODUCT, image: { data: 'UklGRg==', mediaType: 'image/webp' } };

test('sends the link with the local day and answers the product and its photo', async () => {
  const invoke = jest.fn(() => Promise.resolve({ data: OK, error: null }));

  expect(await importLink({ url: 'https://shop.example/p/brisa', date: '2026-12-12' }, fakeClient(invoke))).toEqual({ ok: true, result: OK });
  expect(invoke).toHaveBeenCalledWith('import-link', { body: { url: 'https://shop.example/p/brisa', date: '2026-12-12' } });
});

test.each([
  [new FunctionsHttpError(new Response(null, { status: 429 })), 'over_quota'],
  [new FunctionsHttpError(new Response(null, { status: 500 })), 'unknown'],
  [new FunctionsFetchError(new Error('offline')), 'network'],
] as const)('a call that fails with %p is %s', async (error, expected) => {
  const client = fakeClient(() => Promise.resolve({ data: null, error }));
  expect(await importLink({ url: 'https://shop.example/p', date: '2026-12-12' }, client)).toEqual({ ok: false, error: expected });
});

describe('isImportLinkResponse: only an answer this version can show', () => {
  test.each([
    ['the product and its photo', OK],
    ['a failure with the product', { kind: 'failed', reason: 'no_image', product: { sourceUrl: PRODUCT.sourceUrl, name: 'Gorra' } }],
    ['a failure without one', { kind: 'failed', reason: 'blocked', product: null }],
    ['a product with only its URL', { kind: 'failed', reason: 'no_product', product: { sourceUrl: PRODUCT.sourceUrl } }],
  ])('accepts %s', (_label, value) => {
    expect(isImportLinkResponse(value)).toBe(true);
  });

  test.each([
    ['a 121-character name', { ...OK, product: { ...PRODUCT, name: 'n'.repeat(121) } }],
    ['a price without its currency', { ...OK, product: { ...PRODUCT, currency: undefined } }],
    ['a currency that is not a code', { ...OK, product: { ...PRODUCT, currency: 'pesos' } }],
    ['a negative price', { ...OK, product: { ...PRODUCT, price: -1 } }],
    ['a 61-character brand', { ...OK, product: { ...PRODUCT, brand: 'b'.repeat(61) } }],
    ['an http source', { ...OK, product: { ...PRODUCT, sourceUrl: 'http://shop.example/p' } }],
    ['no source', { ...OK, product: { name: 'Camisa' } }],
    ['an unknown reason', { kind: 'failed', reason: 'teapot', product: null }],
    ['an image of an unknown type', { ...OK, image: { data: 'R0lGOD==', mediaType: 'image/gif' } }],
    ['an image that is not base64', { ...OK, image: { data: 'not base64!', mediaType: 'image/webp' } }],
    ['an ok without an image', { kind: 'ok', product: PRODUCT }],
    ['an unknown kind', { kind: 'maybe' }],
    ['nothing', null],
  ])('refuses %s', (_label, value) => {
    expect(isImportLinkResponse(value)).toBe(false);
  });
});

describe('detailsFromProduct: what the new garment is prefilled with', () => {
  test('the price with its currency, the brand, and the name (with the color) as its note', () => {
    expect(detailsFromProduct(PRODUCT)).toEqual({ price: 129900, currency: 'COP', brand: 'Acme', notes: 'Camisa Brisa · Navy', attributes: null });
  });

  test('a name alone is the note; nothing found is no details', () => {
    expect(detailsFromProduct({ sourceUrl: PRODUCT.sourceUrl, name: 'Gorra' })).toEqual({ price: null, currency: null, brand: null, notes: 'Gorra', attributes: null });
    expect(detailsFromProduct({ sourceUrl: PRODUCT.sourceUrl, color: 'Navy' })).toBeNull();
    expect(detailsFromProduct({ sourceUrl: PRODUCT.sourceUrl })).toBeNull();
  });

  test('the link itself is never kept', () => {
    expect(JSON.stringify(detailsFromProduct(PRODUCT))).not.toContain('shop.example');
  });
});
