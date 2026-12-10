/** @jest-environment node */
// supabase/functions/_shared/__tests__/productPage.test.ts
import { readFileSync } from 'node:fs';

import { decodePage, NAME_MAX, parseAmount, parseProductPage } from '../productPage.ts';

const PAGE = new URL('https://shop.example/p/brisa');

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/pages/${name}.html`, import.meta.url), 'utf8');
}

const head = (inner: string): string => `<!doctype html><html><head>${inner}</head><body></body></html>`;
const ld = (value: unknown): string => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;

describe('parseProductPage: the fixtures', () => {
  test('a shop with JSON-LD: every field from the Product, over Open Graph and the title', () => {
    expect(parseProductPage(fixture('json-ld-shop'), PAGE)).toEqual({
      from: 'json_ld',
      data: {
        name: 'Camisa de lino "Brisa"',
        imageUrl: 'https://cdn.shop.example/files/brisa-1.jpg',
        price: 129900,
        currency: 'COP',
        brand: 'Acme',
        color: 'Navy',
      },
    });
  });

  test('Open Graph only: the title, the secure image, the price and the brand', () => {
    expect(parseProductPage(fixture('og-only'), new URL('https://basics.example/tee'))).toEqual({
      from: 'meta',
      data: {
        name: 'Everyday Crew Tee',
        imageUrl: 'https://images.basics.example/tee-front.webp?w=1200',
        price: 49.99,
        currency: 'USD',
        brand: 'Basics Co',
      },
    });
  });

  test('a page with no data (and its title inside a comment) gives nothing', () => {
    expect(parseProductPage(fixture('no-data'), PAGE)).toEqual({ from: 'none', data: {} });
  });

  test('malicious markup: tags, control and bidi characters stripped; junk, scripts and deep nesting dropped', () => {
    expect(parseProductPage(fixture('malicious'), PAGE)).toEqual({ from: 'json_ld', data: { name: 'Fancy coat with spaces' } });
  });
});

describe('parseProductPage: the rules', () => {
  test('only the <title> gives the name, trimmed and decoded', () => {
    expect(parseProductPage(head('<title>  Tienda &amp; Co | Inicio\n</title>'), PAGE)).toEqual({ from: 'title', data: { name: 'Tienda & Co | Inicio' } });
  });

  test('markup and bidi overrides in a title are stripped', () => {
    expect(parseProductPage(head('<title><b>Bold</b> &#x202E;shirt</title>'), PAGE).data.name).toBe('Bold shirt');
  });

  test('a name over the cap is cut, never split inside an emoji', () => {
    const name = `${'a'.repeat(NAME_MAX - 1)}👕 tail`;
    expect(parseProductPage(head(ld({ '@type': 'Product', name })), PAGE).data.name).toBe(`${'a'.repeat(NAME_MAX - 1)}👕`);
  });

  test.each([
    ['a path', '/img/x.jpg', 'https://shop.example/img/x.jpg'],
    ['a protocol-relative URL', '//cdn.shop.example/x.jpg', 'https://cdn.shop.example/x.jpg'],
    ['a relative path', 'x.jpg', 'https://shop.example/p/x.jpg'],
  ])('an image given as %s resolves against the page', (_label, content, href) => {
    expect(parseProductPage(head(`<meta property="og:image" content="${content}">`), PAGE).data.imageUrl).toBe(href);
  });

  test.each(['http://cdn.example/x.jpg', 'javascript:alert(1)', 'data:image/png;base64,AAAA', 'https://'])('an image at %s is dropped', (content) => {
    expect(parseProductPage(head(`<meta property="og:image" content="${content}">`), PAGE).data.imageUrl).toBeUndefined();
  });

  test('a ProductGroup takes its price from its first variant', () => {
    const group = {
      '@type': 'ProductGroup',
      name: 'Jeans',
      image: { '@type': 'ImageObject', contentUrl: 'https://cdn.example/jeans.jpg' },
      hasVariant: [{ '@type': 'Product', offers: { '@type': 'Offer', price: 59, priceCurrency: 'MXN' } }],
    };
    expect(parseProductPage(head(ld(group)), PAGE).data).toEqual({ name: 'Jeans', imageUrl: 'https://cdn.example/jeans.jpg', price: 59, currency: 'MXN' });
  });

  test('an AggregateOffer gives its low price; a priceSpecification gives its own', () => {
    const aggregate = { '@type': 'Product', name: 'A', offers: { '@type': 'AggregateOffer', lowPrice: '19.90', priceCurrency: 'PEN' } };
    const spec = { '@type': 'Product', name: 'B', offers: { priceSpecification: { price: '25000', priceCurrency: 'CLP' } } };
    expect(parseProductPage(head(ld(aggregate)), PAGE).data).toMatchObject({ price: 19.9, currency: 'PEN' });
    expect(parseProductPage(head(ld(spec)), PAGE).data).toMatchObject({ price: 25000, currency: 'CLP' });
  });

  test('a price without a valid currency is dropped with it, and Open Graph fills both', () => {
    const page = head(
      ld({ '@type': 'Product', name: 'Coat', offers: { price: '80', priceCurrency: 'dollars' } }) +
        '<meta property="product:price:amount" content="79.00"><meta property="product:price:currency" content="EUR">',
    );
    expect(parseProductPage(page, PAGE).data).toEqual({ name: 'Coat', price: 79, currency: 'EUR' });
  });

  test('a schema.org type written as a URL or a prefixed name still counts', () => {
    expect(parseProductPage(head(ld({ '@type': 'http://schema.org/Product', name: 'Hat' })), PAGE).data.name).toBe('Hat');
    expect(parseProductPage(head(ld({ '@type': 'schema:Product', name: 'Cap' })), PAGE).data.name).toBe('Cap');
  });

  test('a brand over 60 characters or a color over 40 is dropped, not cut', () => {
    const product = { '@type': 'Product', name: 'Scarf', brand: { name: 'B'.repeat(61) }, color: 'C'.repeat(41) };
    expect(parseProductPage(head(ld(product)), PAGE).data).toEqual({ name: 'Scarf' });
  });

  test('a page of 200,000 unterminated <meta tags parses in under a second', () => {
    const started = performance.now();
    expect(parseProductPage(`<title>Ok</title>${'<meta '.repeat(200_000)}`, PAGE)).toEqual({ from: 'title', data: { name: 'Ok' } });
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  test('a title or meta value of a million unclosed < parses in under a second', () => {
    const flood = '<'.repeat(1_000_000);
    const started = performance.now();
    parseProductPage(`<meta property="og:title" content="${flood}"><title>${flood}</title>`, PAGE);
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  test("a bare value with an apostrophe (content=Women's) doesn't swallow the tags after it", () => {
    const page = head(`<meta name=x content=Women's><meta property="og:title" content="Linen shirt"><meta property="og:image" content="https://cdn.example/s.jpg">`);
    expect(parseProductPage(page, PAGE)).toEqual({ from: 'meta', data: { name: 'Linen shirt', imageUrl: 'https://cdn.example/s.jpg' } });
  });

  test('a lone < in a name is kept as text; only whole tags are stripped', () => {
    expect(parseProductPage(head('<title>Socks < 3 pairs <b>pack</b></title>'), PAGE).data.name).toBe('Socks < 3 pairs pack');
  });

  test('characters whose lowercase is longer (İ) before a script never shift where it ends', () => {
    const page = head(`<title>${'İ'.repeat(40)} Gömlek</title>${ld({ '@type': 'Product', name: 'Gömlek', offers: { price: '499.90', priceCurrency: 'TRY' } })}`);
    expect(parseProductPage(page, PAGE)).toEqual({ from: 'json_ld', data: { name: 'Gömlek', price: 499.9, currency: 'TRY' } });
  });

  test('a page of 50,000 unterminated JSON-LD scripts parses in under a second', () => {
    const started = performance.now();
    parseProductPage(`<title>Ok</title>${'<script type="application/ld+json">{'.repeat(50_000)}`, PAGE);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});

describe('decodePage: the page as text in its own charset', () => {
  // "<title>Café crème</title>" in windows-1252: é is 0xE9, è is 0xE8 (invalid as UTF-8).
  const latin = (before = ''): Uint8Array =>
    Uint8Array.from([...Buffer.from(`${before}<title>Caf`, 'latin1'), 0xe9, ...Buffer.from(' cr', 'latin1'), 0xe8, ...Buffer.from('me</title>', 'latin1')]);

  test('the header charset decides', () => {
    expect(decodePage(latin(), 'windows-1252')).toContain('Café crème');
  });

  test('without one, a <meta charset> in the first 1 KB does', () => {
    expect(decodePage(latin('<meta charset="windows-1252">'), null)).toContain('Café crème');
    expect(decodePage(latin('<meta http-equiv="Content-Type" content="text/html; charset=ISO-8859-1">'), null)).toContain('Café crème');
  });

  test('a meta charset after the first 1 KB is ignored, and UTF-8 is the default', () => {
    expect(decodePage(latin(`${' '.repeat(1100)}<meta charset="windows-1252">`), null)).not.toContain('Café');
    expect(decodePage(new TextEncoder().encode('<title>Café</title>'), null)).toContain('Café');
  });

  test('a label TextDecoder does not know falls back to UTF-8', () => {
    expect(decodePage(new TextEncoder().encode('<title>Café</title>'), 'x-made-up')).toContain('Café');
  });
});

describe('parseAmount: a price the garment can hold, or nothing', () => {
  const text = (currency: string | null) => ({ source: 'text', currency }) as const;
  const jsonLd = (currency: string | null) => ({ source: 'json_ld', currency }) as const;

  test.each([
    ['129900', 129900],
    ['129900.00', 129900],
    ['1.299,00', 1299],
    ['1,299.00', 1299],
    ['1.200.000', 1200000],
    ['49.99', 49.99],
    ['19,90', 19.9],
    [49.99, 49.99],
    [49.999, 50],
    ['$ 49.99', 49.99],
    ['99999999.99', 99999999.99],
  ])('unambiguous %j → %d whatever the currency', (value, amount) => {
    expect(parseAmount(value, text('USD'))).toBe(amount);
    expect(parseAmount(value, jsonLd('USD'))).toBe(amount);
  });

  test.each([0, '0', -1, '-1', 'abc', '', '1e5', 1e12, '100000000', Number.NaN, Number.POSITIVE_INFINITY, '0.500', '1.2.3', null, undefined, {}, ['10']])(
    '%j → null',
    (value) => {
      expect(parseAmount(value, text('USD'))).toBeNull();
    },
  );

  test.each(['.99', ',99', '$.99', 'USD .99'])('a leading separator is no price: %j', (value) => {
    expect(parseAmount(value, text('USD'))).toBeNull();
    expect(parseAmount(value, jsonLd('USD'))).toBeNull();
  });

  test('in JSON-LD a dot is always the decimal point, as schema.org says; a comma groups', () => {
    expect(parseAmount('129.900', jsonLd('COP'))).toBe(129.9);
    expect(parseAmount('1.299', jsonLd('USD'))).toBe(1.3);
    expect(parseAmount('1,299', jsonLd('USD'))).toBe(1299);
  });

  test.each([
    ['129.900', 'COP', 129900],
    ['COP 129.900', 'COP', 129900],
    ['1.299', 'CLP', 1299],
    ['25,000', 'PYG', 25000],
    ['150.000', 'VND', 150000],
    ['12.345', 'KWD', 12.35],
    ['1,250', 'BHD', 1.25],
  ] as const)('in page text an ambiguous %j reads by its currency (%s) → %d', (value, currency, amount) => {
    expect(parseAmount(value, text(currency))).toBe(amount);
  });

  test.each([
    ['1.299', 'USD'],
    ['1,299', 'EUR'],
    ['129.900', 'MXN'],
    ['129.900', null],
  ] as const)('in page text an ambiguous %j with %s is no price', (value, currency) => {
    expect(parseAmount(value, text(currency))).toBeNull();
  });
});
