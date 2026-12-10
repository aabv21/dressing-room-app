// "Add from a store link": the page and its product photo fetched through the SSRF guard, the page
// read without AI (docs/api.md#import-link). Nothing is stored; logs carry outcome words only.

import { toBase64 } from '../_shared/base64.ts';
import type { ServiceEnv } from '../_shared/env.ts';
import { guardedFetch, IMAGE_LIMITS, PAGE_LIMITS, type FetchFailure } from '../_shared/guardedFetch.ts';
import { isRecord } from '../_shared/guards.ts';
import { callerOf, readJson, reply } from '../_shared/http.ts';
import { checkLink, MAX_LINK_LENGTH, type ResolveDns } from '../_shared/linkGuard.ts';
import { decodePage, parseProductPage, type ProductData } from '../_shared/productPage.ts';
import { consumeQuota, isIsoDate } from '../_shared/userContext.ts';

export type ImportLinkDeps = { env: ServiceEnv; fetch: typeof fetch; resolveDns: ResolveDns };

/** What the page says, plus the URL it was read from after any redirects. */
export type LinkProduct = ProductData & { sourceUrl: string };

export type LinkImageType = 'image/jpeg' | 'image/png' | 'image/webp';
export type LinkImage = { data: string; mediaType: LinkImageType };

export type LinkFailure = 'blocked' | 'unreachable' | 'timeout' | 'not_a_page' | 'too_large' | 'no_product' | 'no_image';

export type ImportLinkResponse =
  | { kind: 'ok'; product: LinkProduct; image: LinkImage }
  | { kind: 'failed'; reason: LinkFailure; product: LinkProduct | null };

const PAGE_FAILURE: Readonly<Record<FetchFailure, LinkFailure>> = {
  blocked: 'blocked',
  unreachable: 'unreachable',
  timeout: 'timeout',
  wrong_type: 'not_a_page',
  too_large: 'too_large',
};

/** Whether the first bytes are the declared format's: JPEG's SOI, PNG's signature, or WebP's RIFF…WEBP. */
function signatureMatches(bytes: Uint8Array, type: string): type is LinkImageType {
  const text = (from: number, to: number): string => String.fromCharCode(...bytes.subarray(from, to));
  if (type === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (type === 'image/png') return text(1, 4) === 'PNG' && bytes[0] === 0x89 && bytes[4] === 0x0d && bytes[5] === 0x0a;
  return type === 'image/webp' && text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP';
}

function failed(reason: LinkFailure, product: LinkProduct | null, step: 'link' | 'page' | 'image'): Response {
  const body: ImportLinkResponse = { kind: 'failed', reason, product };
  return reply('link_failed', 200, body, { reason, step });
}

async function readInput(request: Request): Promise<{ url: string; date: string } | null> {
  const body = await readJson(request);
  if (!isRecord(body)) return null;
  const { url, date } = body;
  if (typeof url !== 'string' || url.length > MAX_LINK_LENGTH || !isIsoDate(date)) return null;
  return { url, date };
}

export async function handleImportLink(request: Request, deps: ImportLinkDeps): Promise<Response> {
  if (request.method !== 'POST') return reply('invalid', 405, { error: 'method_not_allowed' });
  const caller = callerOf(request);
  if (caller === null) return reply('invalid', 401, { error: 'unauthorized' });
  const input = await readInput(request);
  const link = input === null ? null : checkLink(input.url);
  if (input === null || link === null || (!link.ok && link.refusal === 'invalid')) {
    return reply('invalid', 400, { error: 'invalid_input' });
  }
  // Refused by its syntax alone: nothing was fetched, so no use is spent.
  if (!link.ok) return failed('blocked', null, 'link');

  try {
    if (!(await consumeQuota(deps.env, deps.fetch, caller.userId, 'link_import', input.date))) {
      return reply('over_quota', 429, { error: 'over_quota' });
    }
  } catch {
    return reply('error', 500, { error: 'internal' });
  }

  const page = await guardedFetch(link.url, PAGE_LIMITS, deps);
  if (!page.ok) return failed(PAGE_FAILURE[page.failure], null, 'page');
  const { data, from } = parseProductPage(decodePage(page.body, page.charset), page.finalUrl);
  const product: LinkProduct = { sourceUrl: page.finalUrl.href, ...data };
  if (data.name === undefined && data.imageUrl === undefined) return failed('no_product', product, 'page');
  if (data.imageUrl === undefined) return failed('no_image', product, 'page');

  const photo = await guardedFetch(new URL(data.imageUrl), IMAGE_LIMITS, deps);
  if (!photo.ok || !signatureMatches(photo.body, photo.type)) return failed('no_image', product, 'image');
  const body: ImportLinkResponse = { kind: 'ok', product, image: { data: toBase64(photo.body), mediaType: photo.type } };
  return reply('imported', 200, body, { from });
}
