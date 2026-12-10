// What a product page says about itself, in order of trust: JSON-LD, then Open Graph and `product:`
// meta, then `<title>`; no AI, no DOM library (docs/api.md#import-link).

import { isRecord } from './guards.ts';

export type ProductData = { name?: string; imageUrl?: string; price?: number; currency?: string; brand?: string; color?: string };

export type ProductSource = 'json_ld' | 'meta' | 'title' | 'none';

export const NAME_MAX = 120;
/** `garments.brand`'s check. */
export const BRAND_MAX = 60;
export const COLOR_MAX = 40;
const IMAGE_URL_MAX = 2048;
/** `garments.price`'s `numeric(10,2)` ceiling. */
const PRICE_MAX = 99_999_999.99;

const MAX_LD_BLOCKS = 20;
const MAX_LD_BYTES = 256 * 1024;
const MAX_LD_DEPTH = 8;
const MAX_LD_NODES = 2_000;
const PRODUCT_TYPES = new Set(['Product', 'ProductGroup', 'IndividualProduct', 'ProductModel']);
const CURRENCY = /^[A-Z]{3}$/;

// --- Bytes to text -------------------------------------------------------------------------------

/** Where a page may declare its charset when the header doesn't: HTML's own limit for the prescan. */
const SNIFF_BYTES = 1024;
const META_CHARSET = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i;

/** The page in the header's charset, else its `<meta>` one in the first 1 KB, else UTF-8 (also for a label TextDecoder doesn't know). */
export function decodePage(body: Uint8Array, charset: string | null): string {
  const declared = charset ?? META_CHARSET.exec(new TextDecoder('latin1').decode(body.subarray(0, SNIFF_BYTES)))?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(declared).decode(body);
  } catch {
    return new TextDecoder().decode(body);
  }
}

// --- Text -----------------------------------------------------------------------------------------

const NAMED_ENTITIES = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
]);

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (entity, body: string) => {
    if (!body.startsWith('#')) return NAMED_ENTITIES.get(body.toLowerCase()) ?? entity;
    const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    // NUL, surrogates and anything past Unicode would be invalid text: dropped.
    return code === 0 || (code >= 0xd800 && code <= 0xdfff) || code > 0x10ffff ? '' : String.fromCodePoint(code);
  });
}

/** Control characters and bidi overrides, which could reorder or hide what the app shows. */
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

const TAG_START = /[A-Za-z/!]/;

/**
 * Whole tags (`<` then a letter, `/` or `!`, up to `>`) replaced by a space; any other `<` is text.
 * One pass: a regex would backtrack on a flood of `<`.
 */
function stripTags(text: string): string {
  let kept = '';
  let from = 0;
  let at = 0;
  for (;;) {
    const open = text.indexOf('<', at);
    if (open < 0) return kept + text.slice(from);
    if (!TAG_START.test(text.charAt(open + 1))) {
      at = open + 1;
      continue;
    }
    const close = text.indexOf('>', open + 1);
    if (close < 0) return kept + text.slice(from);
    kept += `${text.slice(from, open)} `;
    from = close + 1;
    at = from;
  }
}

/** Plain text: entities decoded, tags and invisible characters removed, whitespace collapsed. */
function cleanText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = stripTags(decodeEntities(raw)).replace(INVISIBLE, ' ').replace(/\s+/g, ' ').trim();
  return text === '' ? null : text;
}

/** Cut to `max` characters (whole code points, so an emoji is never split). */
function capped(text: string | null, max: number): string | null {
  if (text === null) return null;
  const chars = Array.from(text);
  return chars.length <= max ? text : chars.slice(0, max).join('').trimEnd();
}

/** A field that is junk when too long (a brand, a color) is dropped rather than cut. */
function within(text: string | null, max: number): string | null {
  return text !== null && Array.from(text).length <= max ? text : null;
}

function imageUrl(raw: unknown, page: URL): string | null {
  const text = cleanText(raw);
  if (text === null) return null;
  try {
    const url = new URL(text, page);
    return url.protocol === 'https:' && url.hostname !== '' && url.href.length <= IMAGE_URL_MAX ? url.href : null;
  } catch {
    return null;
  }
}

function currencyCode(raw: unknown): string | null {
  const code = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  return CURRENCY.test(code) ? code : null;
}

// --- Prices ---------------------------------------------------------------------------------------

const DIGITS = /^\d+$/;

/** "1.200.000" or "1,200": a first group of 1–3 digits not starting with 0, then groups of exactly 3. */
function isGrouped(groups: readonly string[]): boolean {
  const [first, ...rest] = groups;
  return (
    first !== undefined &&
    DIGITS.test(first) &&
    first.length <= 3 &&
    !first.startsWith('0') &&
    rest.length > 0 &&
    rest.every((group) => DIGITS.test(group) && group.length === 3)
  );
}

function amountOf(value: number): number | null {
  return Number.isFinite(value) && value > 0 && value <= PRICE_MAX ? Math.round(value * 100) / 100 : null;
}

export type AmountContext = { source: 'json_ld' | 'text'; currency: string | null };

/** ISO 4217's three-decimal currencies: an ambiguous "12.345" in their text is 12.345 (stored to cents). */
const THREE_DECIMAL = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);
/** Currencies priced in whole units in practice: an ambiguous "129.900" in their text is 129900. */
const WHOLE_UNITS = new Set(['BIF', 'CLP', 'COP', 'DJF', 'GNF', 'IDR', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);

/** How one separator before exactly three digits reads ("1.299"); null when nothing says. */
function ambiguousReading(separator: string, { source, currency }: AmountContext): 'decimal' | 'grouping' | null {
  // schema.org: a JSON-LD price uses a dot for the decimal point, never to group thousands.
  if (source === 'json_ld') return separator === '.' ? 'decimal' : 'grouping';
  if (currency !== null && THREE_DECIMAL.has(currency)) return 'decimal';
  if (currency !== null && WHOLE_UNITS.has(currency)) return 'grouping';
  return null;
}

/** Whole and fraction digits rounded half up to cents in integers, so "12.345" is 12.35, not 12.34. */
function amountFromDigits(whole: string, fraction: string): number | null {
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2)) + (Number(fraction.charAt(2) || '0') >= 5 ? 1 : 0);
  return amountOf(cents / 100);
}

/**
 * A page's price in either decimal style. Unambiguous forms read alone ("1.299,00", "49.99",
 * "1.200.000"); one separator before exactly three digits reads by `context` (`ambiguousReading`).
 * A symbol or code around it is ignored; a leading separator, zero, negatives and anything else are
 * null rather than a wrong price.
 */
export function parseAmount(value: unknown, context: AmountContext): number | null {
  if (typeof value === 'number') return amountOf(value);
  if (typeof value !== 'string') return null;
  const compact = value.replace(/\s/g, '').replace(/^[^\d.,-]+/, '').replace(/[^\d]+$/, '');
  if (!/^\d[\d.,]*$/.test(compact)) return null;
  const lastDot = compact.lastIndexOf('.');
  const lastComma = compact.lastIndexOf(',');
  let whole = compact;
  let fraction = '';
  if (lastDot >= 0 && lastComma >= 0) {
    const decimalAt = Math.max(lastDot, lastComma);
    const grouping = lastDot > lastComma ? ',' : '.';
    const groups = compact.slice(0, decimalAt).split(grouping);
    if (!isGrouped(groups)) return null;
    whole = groups.join('');
    fraction = compact.slice(decimalAt + 1);
  } else if (lastDot >= 0 || lastComma >= 0) {
    const separator = lastDot >= 0 ? '.' : ',';
    const parts = compact.split(separator);
    const [first = '', second] = parts;
    const reading = parts.length === 2 && second?.length === 3 ? ambiguousReading(separator, context) : null;
    if (parts.length === 2 && second !== undefined && second !== '' && (second.length !== 3 || reading === 'decimal')) {
      whole = first;
      fraction = second;
    } else if (isGrouped(parts) && (parts.length > 2 || reading === 'grouping')) {
      whole = parts.join('');
    } else {
      return null;
    }
  }
  if (!DIGITS.test(whole) || (fraction !== '' && !DIGITS.test(fraction))) return null;
  return amountFromDigits(whole, fraction);
}

// --- The tags -------------------------------------------------------------------------------------

type Tag = { name: string; attrs: Map<string, string>; end: number };

/** `name=value` pairs, scanned by hand (no backtracking): a value is double-quoted, single-quoted or bare. */
function readAttributes(source: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const isSpace = (char: string): boolean => char === ' ' || char === '\n' || char === '\t' || char === '\r' || char === '\f';
  let at = 0;
  while (at < source.length) {
    while (at < source.length && (isSpace(source.charAt(at)) || source.charAt(at) === '/')) at += 1;
    const nameStart = at;
    while (at < source.length && !isSpace(source.charAt(at)) && source.charAt(at) !== '=' && source.charAt(at) !== '/') at += 1;
    const name = source.slice(nameStart, at).toLowerCase();
    while (at < source.length && isSpace(source.charAt(at))) at += 1;
    let value = '';
    if (source.charAt(at) === '=') {
      at += 1;
      while (at < source.length && isSpace(source.charAt(at))) at += 1;
      const quote = source.charAt(at);
      if (quote === '"' || quote === "'") {
        const close = source.indexOf(quote, at + 1);
        const stop = close < 0 ? source.length : close;
        value = source.slice(at + 1, stop);
        at = stop + 1;
      } else {
        const valueStart = at;
        while (at < source.length && !isSpace(source.charAt(at))) at += 1;
        value = source.slice(valueStart, at);
      }
    }
    if (name !== '' && !attrs.has(name)) attrs.set(name, value);
    if (at === nameStart) at += 1;
  }
  return attrs;
}

/**
 * The tag opening at `start` (just past its `<`), its `>` found outside quotes; null when the page
 * ends first. Each scan stops at its own `>`, so the whole page is read about once.
 */
function readTag(html: string, start: number): Tag | 'end' | null {
  const nameMatch = /^[a-zA-Z][a-zA-Z0-9:-]*/.exec(html.slice(start, start + 32));
  if (nameMatch === null) return null;
  let quote: string | null = null;
  // A quote opens a value only right after `=` (spaces allowed), as `readAttributes` reads it: a bare
  // `content=Women's` holds an apostrophe, not the start of a value that would swallow the page.
  let afterEquals = false;
  let at = start + nameMatch[0].length;
  for (; at < html.length; at += 1) {
    const char = html.charAt(at);
    if (quote !== null) {
      if (char === quote) quote = null;
    } else if (afterEquals && (char === '"' || char === "'")) {
      quote = char;
      afterEquals = false;
    } else if (char === '>') {
      break;
    } else if (char === '=') {
      afterEquals = true;
    } else if (char !== ' ' && char !== '\n' && char !== '\t' && char !== '\r' && char !== '\f') {
      afterEquals = false;
    }
  }
  if (at >= html.length) return 'end';
  return { name: nameMatch[0].toLowerCase(), attrs: readAttributes(html.slice(start + nameMatch[0].length, at)), end: at + 1 };
}

type Scanned = { ldBlocks: string[]; meta: Map<string, string>; title: string | null };

/** One pass over the page: JSON-LD bodies, meta tags and the first title; script, style and comment bodies skipped. */
function scan(html: string): Scanned {
  // ASCII only, so every index into `lower` is the same index into `html` (`İ` lowercases to two units).
  const lower = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  const scanned: Scanned = { ldBlocks: [], meta: new Map(), title: null };
  let at = 0;
  for (;;) {
    const open = html.indexOf('<', at);
    if (open < 0) break;
    if (html.startsWith('<!--', open)) {
      const close = html.indexOf('-->', open + 4);
      if (close < 0) break;
      at = close + 3;
      continue;
    }
    const tag = readTag(html, open + 1);
    if (tag === 'end') break;
    if (tag === null) {
      at = open + 1;
      continue;
    }
    at = tag.end;
    if (tag.name === 'meta') {
      const key = (tag.attrs.get('property') ?? tag.attrs.get('name') ?? '').toLowerCase();
      const content = tag.attrs.get('content');
      if (key !== '' && content !== undefined && !scanned.meta.has(key)) scanned.meta.set(key, content);
    } else if (tag.name === 'title' || tag.name === 'script' || tag.name === 'style') {
      // Raw text up to the closing tag: a `<meta` inside a script is never read as one.
      const close = lower.indexOf(`</${tag.name}`, at);
      if (close < 0) break;
      const body = html.slice(at, close);
      if (tag.name === 'title') scanned.title ??= body;
      const type = tag.attrs.get('type')?.trim().toLowerCase();
      if (tag.name === 'script' && type === 'application/ld+json' && scanned.ldBlocks.length < MAX_LD_BLOCKS && body.length <= MAX_LD_BYTES) {
        scanned.ldBlocks.push(body);
      }
      at = close;
    }
  }
  return scanned;
}

// --- JSON-LD --------------------------------------------------------------------------------------

/** "Product", "schema:Product" and "http://schema.org/Product" alike. */
function isProduct(type: unknown): boolean {
  const types = Array.isArray(type) ? type : [type];
  return types.some((entry) => typeof entry === 'string' && PRODUCT_TYPES.has(entry.split(/[/:#]/).pop() ?? ''));
}

function findProduct(node: unknown, depth: number, budget: { nodes: number }): Record<string, unknown> | null {
  budget.nodes -= 1;
  if (depth > MAX_LD_DEPTH || budget.nodes < 0) return null;
  const children = Array.isArray(node) ? node : isRecord(node) ? (isProduct(node['@type']) ? null : Object.values(node)) : [];
  if (children === null) return node as Record<string, unknown>;
  for (const child of children) {
    const found = findProduct(child, depth + 1, budget);
    if (found !== null) return found;
  }
  return null;
}

const asList = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [value]);
const first = (value: unknown): unknown => asList(value)[0];

function ldImage(value: unknown, page: URL): string | null {
  for (const entry of asList(value)) {
    const url = imageUrl(isRecord(entry) ? (entry.url ?? entry.contentUrl) : entry, page);
    if (url !== null) return url;
  }
  return null;
}

function ldPrice(offers: unknown): { price: number; currency: string } | null {
  for (const offer of asList(offers)) {
    if (!isRecord(offer)) continue;
    const specification = first(offer.priceSpecification);
    const spec = isRecord(specification) ? specification : {};
    const currency = currencyCode(offer.priceCurrency ?? spec.priceCurrency);
    const price = parseAmount(offer.price ?? offer.lowPrice ?? spec.price, { source: 'json_ld', currency });
    if (price !== null && currency !== null) return { price, currency };
  }
  return null;
}

function fromJsonLd(blocks: readonly string[], page: URL): ProductData {
  const budget = { nodes: MAX_LD_NODES };
  for (const block of blocks) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(block);
    } catch {
      continue;
    }
    const product = findProduct(parsed, 0, budget);
    if (product === null) continue;
    const variant = first(product.hasVariant);
    const brand = first(product.brand);
    const priced = ldPrice(product.offers) ?? (isRecord(variant) ? ldPrice(variant.offers) : null);
    return compact({
      name: capped(cleanText(product.name), NAME_MAX),
      imageUrl: ldImage(product.image, page),
      ...(priced ?? {}),
      brand: within(cleanText(isRecord(brand) ? brand.name : brand), BRAND_MAX),
      color: within(cleanText(product.color), COLOR_MAX),
    });
  }
  return {};
}

// --- Meta and title -------------------------------------------------------------------------------

function fromMeta(meta: ReadonlyMap<string, string>, page: URL): ProductData {
  const image = ['og:image:secure_url', 'og:image', 'og:image:url'].map((key) => imageUrl(meta.get(key), page)).find((url) => url !== null);
  const currency = currencyCode(meta.get('product:price:currency') ?? meta.get('og:price:currency'));
  const price = parseAmount(meta.get('product:price:amount') ?? meta.get('og:price:amount'), { source: 'text', currency });
  return compact({
    name: capped(cleanText(meta.get('og:title')), NAME_MAX),
    imageUrl: image ?? null,
    ...(price !== null && currency !== null ? { price, currency } : {}),
    brand: within(cleanText(meta.get('product:brand')), BRAND_MAX),
  });
}

type Found = { [K in keyof ProductData]?: ProductData[K] | null | undefined };

/** Only the fields that hold a value. */
function compact(fields: Found): ProductData {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null && value !== undefined));
}

/**
 * Each field comes from the most trusted source that has it; price and currency only as a pair from
 * one source. `from` is the most trusted source that gave anything.
 */
export function parseProductPage(html: string, pageUrl: URL): { data: ProductData; from: ProductSource } {
  const scanned = scan(html);
  const sources: [ProductSource, ProductData][] = [
    ['json_ld', fromJsonLd(scanned.ldBlocks, pageUrl)],
    ['meta', fromMeta(scanned.meta, pageUrl)],
    ['title', compact({ name: capped(cleanText(scanned.title), NAME_MAX) })],
  ];
  const from = sources.find(([, found]) => Object.keys(found).length > 0)?.[0] ?? 'none';
  const found = sources.map(([, data]) => data);
  const priced = found.find((data) => data.price !== undefined && data.currency !== undefined);
  return {
    data: compact({
      name: found.find((data) => data.name !== undefined)?.name,
      imageUrl: found.find((data) => data.imageUrl !== undefined)?.imageUrl,
      price: priced?.price,
      currency: priced?.currency,
      brand: found.find((data) => data.brand !== undefined)?.brand,
      color: found.find((data) => data.color !== undefined)?.color,
    }),
    from,
  };
}
