-- public.app_config and min_app_version(): one row holding the oldest app version still supported,
-- seeded with 1.0.0 so no installed build is blocked; anyone, signed in or not, can read it through
-- the RPC, and no client can read or change the table.
begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

select has_table('public', 'app_config', 'public.app_config exists');
select is(
  (select relrowsecurity from pg_class where oid = 'public.app_config'::regclass),
  true,
  'RLS is on'
);
select is((select count(*)::int from public.app_config), 1, 'app_config has one row');
select is((select min_app_version from public.app_config), '1.0.0', 'seeded with 1.0.0, so no installed build is blocked');

select throws_ok(
  $$ insert into public.app_config (min_app_version) values ('2.0.0') $$,
  '23505',
  null,
  'a second row is refused'
);
select throws_ok(
  $$ update public.app_config set min_app_version = '1.2' $$,
  '23514',
  null,
  'a version that is not X.Y.Z is refused'
);

select ok(
  not has_table_privilege('anon', 'public.app_config', 'SELECT')
    and not has_table_privilege('anon', 'public.app_config', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.app_config', 'SELECT')
    and not has_table_privilege('authenticated', 'public.app_config', 'INSERT')
    and not has_table_privilege('authenticated', 'public.app_config', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.app_config', 'DELETE'),
  'clients have no table privilege on app_config'
);
select ok(
  has_function_privilege('anon', 'public.min_app_version()', 'execute')
    and has_function_privilege('authenticated', 'public.min_app_version()', 'execute'),
  'anon and authenticated can read the minimum version'
);
select is(
  (select p.prosecdef and p.proconfig = array['search_path=""'] and p.prorettype = 'text'::regtype and p.provolatile = 's'
   from pg_proc p where p.oid = 'public.min_app_version()'::regprocedure),
  true,
  'min_app_version is a stable security definer function with an empty search_path, returning text'
);

set local role anon;
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
select is(public.min_app_version(), '1.0.0', 'anon reads the minimum version');
select throws_ok($$ select * from public.app_config $$, '42501', null, 'anon cannot read app_config');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);
select is(public.min_app_version(), '1.0.0', 'a signed-in user reads the minimum version');
select throws_ok($$ update public.app_config set min_app_version = '0.0.1' $$, '42501', null, 'a signed-in user cannot lower it');

reset role;

-- The owner raises it from the SQL editor.
update public.app_config set min_app_version = '1.2.0';
select is(public.min_app_version(), '1.2.0', 'the owner''s update is what the RPC answers');

select * from finish();

rollback;
