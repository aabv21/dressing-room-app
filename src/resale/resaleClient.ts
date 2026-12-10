// `resale-draft`'s call (docs/api.md#resale-draft): only the garment's id is sent, and the answer is checked.
import type { SupabaseClient } from '@supabase/supabase-js';

import { isRecord } from '../../supabase/functions/_shared/guards.ts';
import { DRAFT_LINES, TITLE_MAX } from '../../supabase/functions/_shared/resale.ts';
import type { ResaleDraftResponse } from '../../supabase/functions/resale-draft/handler.ts';
import type { Locale } from '../i18n';
import type { Database } from '../lib/database.types';
import { supabase } from '../lib/supabase';
import { type AiOutcome, invoke } from '../outfits/aiClient';

/** A draft this app version can show. */
export function isResaleDraftResponse(value: unknown): value is ResaleDraftResponse {
  return (
    isRecord(value) &&
    value.kind === 'ok' &&
    typeof value.title === 'string' &&
    value.title !== '' &&
    Array.from(value.title).length <= TITLE_MAX &&
    Array.isArray(value.lines) &&
    value.lines.length === DRAFT_LINES &&
    value.lines.every((line: unknown) => typeof line === 'string')
  );
}

/** `date` is the local day the quota counts on. */
export function draftListing(
  input: { garmentId: string; date: string; language: Locale },
  client: SupabaseClient<Database> = supabase,
): Promise<AiOutcome<ResaleDraftResponse>> {
  return invoke('resale-draft', { garmentId: input.garmentId, date: input.date, language: input.language }, isResaleDraftResponse, client);
}
