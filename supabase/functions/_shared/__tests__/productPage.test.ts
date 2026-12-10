/** @jest-environment node */
// supabase/functions/_shared/__tests__/productPage.test.ts
import { readFileSync } from 'node:fs';

import { NAME_MAX, parseAmount, parseProductPage } from '../productPage.ts';

const PAGE = new URL('https://shop.example/p/brisa');

function fixture(name: string): string {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed fixture directory in the repo, not user input.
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

describe('parseAmount: a price the garment can hold, or nothing', () => {
  test.each([
    ['129900', 129900],
    ['129900.00', 129900],
    ['129.900', 129900],
    ['1.299,00', 1299],
    ['1,299.00', 1299],
    ['1,299', 1299],
    ['49.99', 49.99],
    ['19,90', 19.9],
    [49.99, 49.99],
    [49.999, 50],
    ['$ 49.99', 49.99],
    ['COP 129.900', 129900],
    ['99999999.99', 99999999.99],
  ])('%j → %d', (value, amount) => {
    expect(parseAmount(value)).toBe(amount);
  });

  test.each([0, '0', -1, '-1', 'abc', '', '1e5', 1e12, '100000000', Number.NaN, Number.POSITIVE_INFINITY, '0.500', '1.2.3', null, undefined, {}, ['10']])(
    '%j → null',
    (value) => {
      expect(parseAmount(value)).toBeNull();
    },
  );
});
