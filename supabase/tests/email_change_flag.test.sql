-- app_config.email_change_enabled and email_change_enabled(): "Change email" stays off until the owner
-- turns it on; anyone can read the flag through the function, and no client can read or change the row.
begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

select is((select email_change_enabled from public.app_config), false, 'the flag starts off');

select ok(
  not has_column_privilege('anon', 'public.app_config', 'email_change_enabled', 'SELECT')
    and not has_column_privilege('authenticated', 'public.app_config', 'email_change_enabled', 'SELECT')
    and not has_column_privilege('authenticated', 'public.app_config', 'email_change_enabled', 'UPDATE'),
  'clients can neither read nor change the flag column'
);

select is(
  (select p.prosecdef and p.proconfig = array['search_path=""'] and p.prorettype = 'boolean'::regtype and p.provolatile = 's'
   from pg_proc p where p.oid = 'public.email_change_enabled()'::regprocedure),
  true,
  'email_change_enabled is a stable security definer function with an empty search_path, returning boolean'
);

set local role anon;
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
select is(public.email_change_enabled(), false, 'anon reads it as off');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);
select is(public.email_change_enabled(), false, 'a signed-in user reads it as off');
select throws_ok(
  $$ update public.app_config set email_change_enabled = true $$,
  '42501',
  null,
  'a signed-in user cannot turn it on'
);

reset role;
update public.app_config set email_change_enabled = true;

set local role authenticated;
select is(public.email_change_enabled(), true, 'once the owner turns it on, the app reads it on');

reset role;
select throws_ok(
  $$ update public.app_config set email_change_enabled = null $$,
  '23502',
  null,
  'the flag is never null'
);

select * from finish();
rollback;
