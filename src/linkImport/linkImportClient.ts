// `import-link`'s call (docs/api.md#import-link): the link and the local day, the answer checked with
// `isImportLinkResponse`, errors mapped like the outfit functions' (`AiError`).
import type { SupabaseClient } from '@supabase/supabase-js';

import { isRecord } from '../../supabase/functions/_shared/guards.ts';
import type { ImportLinkResponse, LinkFailure, LinkImageType } from '../../supabase/functions/import-link/handler.ts';
import { BRAND_MAX, MAX_PRICE } from '../closet/garmentDetails';
import type { Database } from '../lib/database.types';
import { supabase } from '../lib/supabase';
import { type AiOutcome, invoke } from '../outfits/aiClient';

export type { ImportLinkResponse, LinkFailure, LinkImage, LinkProduct } from '../../supabase/functions/import-link/handler.ts';

type Client = SupabaseClient<Database>;

const FAILURES: readonly LinkFailure[] = ['blocked', 'unreachable', 'timeout', 'not_a_page', 'too_large', 'no_product', 'no_image'];
const IMAGE_TYPES: readonly LinkImageType[] = ['image/jpeg', 'image/png', 'image/webp'];
/** The server's caps: a name of 120, a color of 40, an image of 5 MB (as base64, 4/3 of it). */
const NAME_MAX = 120;
const COLOR_MAX = 40;
const IMAGE_BASE64_MAX = Math.ceil((5 * 1024 * 1024) / 3) * 4;
const URL_MAX = 2048;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const CURRENCY = /^[A-Z]{3}$/;

const optionalText = (value: unknown, max: number): boolean =>
  value === undefined || (typeof value === 'string' && value !== '' && Array.from(value).length <= max);
const optionalHttps = (value: unknown): boolean =>
  value === undefined || (typeof value === 'string' && value.length <= URL_MAX && value.startsWith('https://'));

function isProduct(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const { price, currency } = value;
  const priced =
    (price === undefined && currency === undefined) ||
    (typeof price === 'number' && Number.isFinite(price) && price >= 0 && price <= MAX_PRICE && typeof currency === 'string' && CURRENCY.test(currency));
  return (
    typeof value.sourceUrl === 'string' &&
    value.sourceUrl.length <= URL_MAX &&
    value.sourceUrl.startsWith('https://') &&
    optionalText(value.name, NAME_MAX) &&
    optionalHttps(value.imageUrl) &&
    priced &&
    optionalText(value.brand, BRAND_MAX) &&
    optionalText(value.color, COLOR_MAX)
  );
}

function isImage(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.data === 'string' &&
    value.data.length <= IMAGE_BASE64_MAX &&
    value.data.length % 4 === 0 &&
    BASE64.test(value.data) &&
    IMAGE_TYPES.some((type) => type === value.mediaType)
  );
}

/** An answer this app version can show. */
export function isImportLinkResponse(value: unknown): value is ImportLinkResponse {
  if (!isRecord(value)) return false;
  if (value.kind === 'ok') return isProduct(value.product) && isImage(value.image);
  return (
    value.kind === 'failed' && FAILURES.some((reason) => reason === value.reason) && (value.product === null || isProduct(value.product))
  );
}

/** `date` is the local day the quota counts on. */
export function importLink(input: { url: string; date: string }, client: Client = supabase): Promise<AiOutcome<ImportLinkResponse>> {
  return invoke('import-link', { url: input.url, date: input.date }, isImportLinkResponse, client);
}
