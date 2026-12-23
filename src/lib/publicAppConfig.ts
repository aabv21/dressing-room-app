// `public_app_config()`: the captcha site key and the feature flags, read like `min_app_version()`; a read
// that fails or can't be parsed turns everything off (docs/app.md#supabase-client-and-storage-srclib).
import type { SupabaseClient } from '@supabase/supabase-js';

import { isRecord } from '../../supabase/functions/_shared/guards.ts';
import type { Database } from './database.types';
import { supabase } from './supabase';

export type PublicAppConfigClient = SupabaseClient<Database>;

export type PublicAppConfig = {
  /** Turnstile's public site key; null means no covered Auth call carries a captcha token. */
  captchaSiteKey: string | null;
  appleWebSignIn: boolean;
  studioPhoto: boolean;
  tryOn: boolean;
  connector: boolean;
  household: boolean;
  /** Polls by link: on once GitHub Pages serves the poll page. */
  polls: boolean;
};

export const PUBLIC_APP_CONFIG_OFF: PublicAppConfig = {
  captchaSiteKey: null,
  appleWebSignIn: false,
  studioPhoto: false,
  tryOn: false,
  connector: false,
  household: false,
  polls: false,
};

/** The same shape `app_config_captcha_site_key_check` enforces, so the key is safe in a query string. */
export function isSiteKey(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9A-Za-z_-]{10,100}$/.test(value);
}

/** One read per call; callers hold the answer for as long as they need it. */
export async function fetchPublicAppConfig(client: PublicAppConfigClient = supabase): Promise<PublicAppConfig> {
  try {
    const { data, error } = await client.rpc('public_app_config');
    if (error !== null || !isRecord(data)) return PUBLIC_APP_CONFIG_OFF;
    return {
      captchaSiteKey: isSiteKey(data.captcha_site_key) ? data.captcha_site_key : null,
      appleWebSignIn: data.apple_web_sign_in === true,
      studioPhoto: data.studio_photo === true,
      tryOn: data.try_on === true,
      connector: data.connector === true,
      household: data.household === true,
      polls: data.polls === true,
    };
  } catch {
    return PUBLIC_APP_CONFIG_OFF;
  }
}
