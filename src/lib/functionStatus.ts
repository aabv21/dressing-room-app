// The HTTP status an Edge Function answered, off the error supabase-js hands back (docs/api.md#how-the-app-maps-errors).
import { FunctionsHttpError } from '@supabase/supabase-js';

import { isRecord } from '../../supabase/functions/_shared/guards.ts';

/** Read off the context whatever its class: on a phone the client's fetch is Expo's, whose `FetchResponse` isn't a `Response`. */
export function functionStatus(error: unknown): number | undefined {
  if (!(error instanceof FunctionsHttpError)) return undefined;
  const context: unknown = error.context;
  const status = isRecord(context) ? context.status : undefined;
  return typeof status === 'number' ? status : undefined;
}
