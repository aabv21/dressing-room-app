-- The app's public switches in one read: the captcha site key and five feature flags, all off until the
-- owner sets them (docs/database.md#publicapp_config). Older builds keep their one-flag functions.

alter table public.app_config
  add column captcha_site_key text,
  add column apple_web_sign_in boolean not null default false,
  add column studio_photo boolean not null default false,
  add column try_on boolean not null default false,
  add column connector boolean not null default false,
  add column household boolean not null default false,
  -- A blank or pasted-with-spaces key would show a check that can never pass.
  add constraint app_config_captcha_site_key_check check (captcha_site_key ~ '^[0-9A-Za-z_-]{10,100}$');

comment on column public.app_config.captcha_site_key is
  'The Cloudflare Turnstile site key (public, never the secret). Null: the app sends no captcha token, so '
  'Auth''s CAPTCHA must stay off (docs/owner-runbook.md#2-hosted-project). The owner sets it.';
comment on column public.app_config.apple_web_sign_in is 'Sign in with Apple on Android. The owner sets it.';
comment on column public.app_config.studio_photo is 'The "studio photo" of a garment. The owner sets it.';
comment on column public.app_config.try_on is 'Virtual try-on. The owner sets it.';
comment on column public.app_config.connector is 'The closet connector for Claude and ChatGPT. The owner sets it.';
comment on column public.app_config.household is 'Household mode. The owner sets it.';

-- app_config has no client grants, so a definer function answers the public part, like min_app_version().
create function public.public_app_config()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select jsonb_build_object(
       'captcha_site_key', c.captcha_site_key,
       'apple_web_sign_in', c.apple_web_sign_in,
       'studio_photo', c.studio_photo,
       'try_on', c.try_on,
       'connector', c.connector,
       'household', c.household)
     from public.app_config c),
    jsonb_build_object(
      'captcha_site_key', null,
      'apple_web_sign_in', false,
      'studio_photo', false,
      'try_on', false,
      'connector', false,
      'household', false)
  )
$$;

alter function public.public_app_config() owner to postgres;

comment on function public.public_app_config() is
  'The captcha site key and the feature flags as one JSON object (all off, key null, without a row); '
  'anon and authenticated may call it.';

revoke execute on function public.public_app_config() from public;
grant execute on function public.public_app_config() to anon, authenticated;
