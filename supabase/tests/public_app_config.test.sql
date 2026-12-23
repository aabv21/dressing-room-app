-- public_app_config(): the captcha site key and the third-pass flags in one public read. Everything starts
-- off but household mode, only the owner changes it, anyone may read it, and the older one-flag functions
-- still answer.
begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

select col_type_is('public', 'app_config', 'captcha_site_key', 'text', 'captcha_site_key is text');
select ok(
  (select captcha_site_key is null from public.app_config),
  'no captcha site key to start with, so the app sends no token'
);
select is(
  (select array_agg(c.column_name::text order by c.column_name)
   from information_schema.columns c
   where c.table_schema = 'public' and c.table_name = 'app_config'
     and c.column_name in ('apple_web_sign_in', 'studio_photo', 'try_on', 'connector', 'household')
     and c.data_type = 'boolean' and c.is_nullable = 'NO'
     and c.column_default = case c.column_name when 'household' then 'true' else 'false' end),
  array['apple_web_sign_in', 'connector', 'household', 'studio_photo', 'try_on'],
  'the five flags are booleans, never null, false by default but household (20261222120000_households.sql)'
);
select throws_ok(
  $$ update public.app_config set captcha_site_key = '' $$,
  '23514',
  null,
  'an empty site key is refused, so a blank paste never turns the check on'
);
select throws_ok(
  $$ update public.app_config set captcha_site_key = 'not a key!' $$,
  '23514',
  null,
  'a site key with spaces or punctuation is refused'
);

select is(
  (select p.prosecdef and p.proconfig = array['search_path=""'] and p.prorettype = 'jsonb'::regtype and p.provolatile = 's'
   from pg_proc p where p.oid = 'public.public_app_config()'::regprocedure),
  true,
  'public_app_config is a stable security definer function with an empty search_path, returning jsonb'
);
select ok(
  not has_function_privilege('public', 'public.public_app_config()', 'EXECUTE'),
  'public has no execute grant'
);
select ok(
  has_function_privilege('anon', 'public.public_app_config()', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.public_app_config()', 'EXECUTE'),
  'anon and authenticated may call it'
);

set local role anon;
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
select is(
  public.public_app_config(),
  '{"captcha_site_key": null, "apple_web_sign_in": false, "studio_photo": false, "try_on": false, "connector": false, "household": true, "polls": false}'::jsonb,
  'anon reads every flag off but household, and no site key'
);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);
select throws_ok(
  $$ update public.app_config set captcha_site_key = '1x00000000000000000000AA' $$,
  '42501',
  null,
  'a signed-in user cannot set the site key'
);
select throws_ok(
  $$ select * from public.app_config $$,
  '42501',
  null,
  'a signed-in user cannot read the row directly'
);

reset role;
update public.app_config set captcha_site_key = '1x00000000000000000000AA', try_on = true;

set local role authenticated;
select is(
  public.public_app_config() ->> 'captcha_site_key',
  '1x00000000000000000000AA',
  'once the owner sets it, the app reads the site key'
);
select is(public.public_app_config() -> 'try_on', 'true'::jsonb, 'and each flag the owner turns on');
select is(public.public_app_config() -> 'polls', 'false'::jsonb, 'while the others stay as they were');

reset role;
select is(public.min_app_version(), '1.0.0', 'min_app_version() still answers for older builds');
select is(public.email_change_enabled(), false, 'email_change_enabled() still answers for older builds');

delete from public.app_config;
select is(
  public.public_app_config(),
  '{"captcha_site_key": null, "apple_web_sign_in": false, "studio_photo": false, "try_on": false, "connector": false, "household": false, "polls": false}'::jsonb,
  'without the row, everything reads off'
);

select * from finish();
rollback;
