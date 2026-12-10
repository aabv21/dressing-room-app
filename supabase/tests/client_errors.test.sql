-- public.client_errors and report_client_error(): reports written only through the RPC (anon and
-- authenticated), never readable by a client; inputs truncated; two separate pools, signed-out
-- callers (30 an hour together) and signed-in ones (20 an hour each, 2,000 an hour together), so
-- neither can use up the other's; each dropped report counted by hour and reason in
-- client_error_drops, which no client can read or write; void either way; the cascade on user delete.
begin;

create extension if not exists pgtap with schema extensions;

select plan(46);

-- Reports and drops left by a manual check or an integration run would count toward the limits;
-- the rollback below restores them.
delete from public.client_errors;
delete from public.client_error_drops;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-a@example.com', crypt('password', gen_salt('bf')), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-b@example.com', crypt('password', gen_salt('bf')), '{}', '{}'),
  ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-c@example.com', crypt('password', gen_salt('bf')), '{}', '{}'),
  ('44444444-4444-4444-4444-444444444444', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-d@example.com', crypt('password', gen_salt('bf')), '{}', '{}'),
  ('55555555-5555-5555-5555-555555555555', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-e@example.com', crypt('password', gen_salt('bf')), '{}', '{}');

-- Structure and privileges.
select has_table('public', 'client_errors', 'public.client_errors exists');
select has_index('public', 'client_errors', 'client_errors_user_id_created_at_idx', 'client_errors has a (user_id, created_at) index for the per-user and anon limits');
select has_index('public', 'client_errors', 'client_errors_created_at_idx', 'client_errors has a created_at index for the signed-in ceiling and the cleanup');
select has_table('public', 'client_error_drops', 'public.client_error_drops exists');
select col_is_pk('public', 'client_error_drops', array['hour', 'reason'], 'drops are keyed by hour and reason');
select is(
  (select array_agg(relrowsecurity order by relname) from pg_class
   where oid in ('public.client_errors'::regclass, 'public.client_error_drops'::regclass)),
  array[true, true],
  'RLS is on for both tables'
);
select ok(
  not has_table_privilege('anon', 'public.client_errors', 'SELECT')
    and not has_table_privilege('anon', 'public.client_errors', 'INSERT')
    and not has_table_privilege('authenticated', 'public.client_errors', 'SELECT')
    and not has_table_privilege('authenticated', 'public.client_errors', 'INSERT')
    and not has_table_privilege('authenticated', 'public.client_errors', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.client_errors', 'DELETE'),
  'clients have no table privilege on client_errors'
);
select ok(
  not has_table_privilege('anon', 'public.client_error_drops', 'SELECT')
    and not has_table_privilege('anon', 'public.client_error_drops', 'INSERT')
    and not has_table_privilege('anon', 'public.client_error_drops', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.client_error_drops', 'SELECT')
    and not has_table_privilege('authenticated', 'public.client_error_drops', 'INSERT')
    and not has_table_privilege('authenticated', 'public.client_error_drops', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.client_error_drops', 'DELETE'),
  'clients have no table privilege on client_error_drops'
);
select ok(
  has_function_privilege('anon', 'public.report_client_error(text, text, text, text, text, text)', 'execute')
    and has_function_privilege('authenticated', 'public.report_client_error(text, text, text, text, text, text)', 'execute'),
  'anon and authenticated can report'
);
select ok(
  not exists (
    select 1 from pg_proc p, aclexplode(p.proacl) a
    where p.oid = 'public.report_client_error(text, text, text, text, text, text)'::regprocedure
      and a.grantee = 0 and a.privilege_type = 'EXECUTE'
  ),
  'public has no execute grant on report_client_error'
);
select is(
  (select p.prosecdef and pg_get_userbyid(p.proowner) = 'postgres' and p.proconfig = array['search_path=""']
   and p.prorettype = 'void'::regtype
   from pg_proc p where p.oid = 'public.report_client_error(text, text, text, text, text, text)'::regprocedure),
  true,
  'report_client_error is security definer, owned by postgres, with an empty search_path, returning void'
);
-- Concurrency can't be driven from one pgTAP session; the source must lock each pool before counting it.
select ok(
  (select prosrc ~ 'pg_advisory_xact_lock\(hashtextextended\(''client_errors:anon'''
      and prosrc ~ 'pg_advisory_xact_lock\(hashtextextended\(''client_errors:user:'''
      and prosrc ~ 'pg_advisory_xact_lock\(hashtextextended\(''client_errors:signed_in'''
   from pg_proc where oid = 'public.report_client_error(text, text, text, text, text, text)'::regprocedure),
  'report_client_error takes a transaction advisory lock for the anon pool, each user and the signed-in pool'
);

-- A signed-in report: the caller's id, inputs truncated.
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

select lives_ok(
  $$ select public.report_client_error(repeat('m', 600), repeat('s', 5000), repeat('r', 300), repeat('v', 50), repeat('u', 80), repeat('p', 50)) $$,
  'A reports an error with oversized fields'
);
select throws_ok($$ select count(*) from public.client_errors $$, '42501', null, 'A cannot read client_errors');
select throws_ok($$ select count(*) from public.client_error_drops $$, '42501', null, 'A cannot read client_error_drops');
select throws_ok(
  $$ insert into public.client_error_drops (hour, reason, count) values (date_trunc('hour', now(), 'UTC'), 'user_cap', 1000) $$,
  '42501',
  null,
  'A cannot write client_error_drops'
);

reset role;

select results_eq(
  $$ select user_id, char_length(message), char_length(stack), char_length(route), char_length(app_version), char_length(update_id), char_length(platform)
     from public.client_errors $$,
  $$ values ('11111111-1111-1111-1111-111111111111'::uuid, 500, 4000, 200, 40, 64, 40) $$,
  'the row is A''s, with the message cut to 500, the stack to 4000 and the rest to their limits'
);

-- A blank message stores nothing; the optional fields may be null.
set local role authenticated;
select lives_ok($$ select public.report_client_error('   ') $$, 'a blank message is accepted');
select lives_ok($$ select public.report_client_error(null) $$, 'a null message is accepted');
select lives_ok($$ select public.report_client_error('only a message') $$, 'a message alone is accepted');
reset role;

select is(
  (select array_agg(coalesce(stack, '<null>') order by stack nulls last) from public.client_errors
   where user_id = '11111111-1111-1111-1111-111111111111'),
  array[repeat('s', 4000), '<null>'],
  'a blank or null message stores nothing, and a message alone stores a row with null fields'
);

-- An anon report stores a null user id; anon can read and write neither table.
set local role anon;
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);

select lives_ok($$ select public.report_client_error('signed-out crash', 'at Welcome') $$, 'anon reports an error');
select throws_ok($$ select count(*) from public.client_errors $$, '42501', null, 'anon cannot read client_errors');
select throws_ok($$ select count(*) from public.client_error_drops $$, '42501', null, 'anon cannot read client_error_drops');

reset role;

select is(
  (select count(*)::int from public.client_errors where user_id is null and message = 'signed-out crash'),
  1,
  'the anon report is stored without a user'
);

-- A token for an account that no longer exists (it stays valid until it expires): void, no row.
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '99999999-9999-9999-9999-999999999999', 'role', 'authenticated')::text, true);
select lives_ok($$ select public.report_client_error('from a deleted account') $$, 'a deleted account''s report answers void');
reset role;

select is(
  (select count(*)::int from public.client_errors where message = 'from a deleted account'),
  0,
  'a deleted account''s report stores nothing'
);
select is((select count(*)::int from public.client_error_drops), 0, 'nothing has been dropped for a limit yet');

-- 20 an hour per signed-in user: A has 2, so 18 more fill the hour.
insert into public.client_errors (user_id, message, created_at)
select '11111111-1111-1111-1111-111111111111', 'earlier', now() - interval '30 minutes'
from generate_series(1, 18);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);
select lives_ok($$ select public.report_client_error('the 21st this hour') $$, 'a report past the limit still answers void');
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select lives_ok($$ select public.report_client_error('B''s first') $$, 'B reports while A is at the limit');
reset role;

select is(
  (select count(*)::int from public.client_errors where user_id = '11111111-1111-1111-1111-111111111111'),
  20,
  'A''s 21st report this hour is dropped'
);
select is(
  (select count(*)::int from public.client_errors where user_id = '22222222-2222-2222-2222-222222222222'),
  1,
  'one user at the limit doesn''t block another'
);

-- Reports older than an hour don't count.
insert into public.client_errors (user_id, message, created_at)
select '33333333-3333-3333-3333-333333333333', 'two hours ago', now() - interval '2 hours'
from generate_series(1, 25);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '33333333-3333-3333-3333-333333333333', 'role', 'authenticated')::text, true);
select lives_ok($$ select public.report_client_error('C, this hour') $$, 'C reports after an hour-old burst');
reset role;

select is(
  (select count(*)::int from public.client_errors where message = 'C, this hour'),
  1,
  'reports over an hour old don''t count toward the limit'
);

-- 2,000 an hour for every signed-in user together: A 20 + B 1 + C 1 = 22, so 1,978 fill it.
insert into public.client_errors (user_id, message, created_at)
select '22222222-2222-2222-2222-222222222222', 'filler', now() - interval '5 minutes'
from generate_series(1, 1978);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '55555555-5555-5555-5555-555555555555', 'role', 'authenticated')::text, true);
select lives_ok($$ select public.report_client_error('past the signed-in ceiling') $$, 'a report past the signed-in ceiling answers void');
set local role anon;
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
select lives_ok($$ select public.report_client_error('anon while signed-in is full') $$, 'anon reports while the signed-in pool is full');
reset role;

select is(
  (select count(*)::int from public.client_errors where user_id = '55555555-5555-5555-5555-555555555555'),
  0,
  'the signed-in ceiling drops E''s report, though E is under its own 20'
);
select is(
  (select count(*)::int from public.client_errors where message = 'anon while signed-in is full'),
  1,
  'a full signed-in pool doesn''t block a signed-out report'
);

delete from public.client_errors where message = 'filler';

-- 30 an hour for every signed-out caller together: anon has 2, so 28 more fill it.
insert into public.client_errors (user_id, message, created_at)
select null, 'earlier anon', now() - interval '10 minutes'
from generate_series(1, 28);

set local role anon;
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
select lives_ok($$ select public.report_client_error('the 31st anon this hour') $$, 'an anon report past the anon cap answers void');
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '44444444-4444-4444-4444-444444444444', 'role', 'authenticated')::text, true);
select lives_ok($$ select public.report_client_error('D while anon is full') $$, 'D reports while the anon pool is full');
reset role;

select is(
  (select count(*)::int from public.client_errors where user_id is null),
  30,
  'the anon pool holds 30 an hour'
);
select is(
  (select count(*)::int from public.client_errors where message = 'D while anon is full'),
  1,
  'anon reports filling their pool don''t block a signed-in report'
);

-- Each drop is counted under its hour and reason.
select results_eq(
  $$ select hour, reason, count from public.client_error_drops order by reason $$,
  $$ values
       (date_trunc('hour', now(), 'UTC'), 'anon_cap'::text, 1),
       (date_trunc('hour', now(), 'UTC'), 'global_cap'::text, 1),
       (date_trunc('hour', now(), 'UTC'), 'user_cap'::text, 1) $$,
  'one drop each for the anon cap, the signed-in ceiling and the per-user limit, this hour'
);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);
select lives_ok($$ select public.report_client_error('the 22nd this hour') $$, 'A reports again past the limit');
reset role;

select is(
  (select count from public.client_error_drops where reason = 'user_cap' and hour = date_trunc('hour', now(), 'UTC')),
  2,
  'a second drop for the same reason in the same hour adds to its count'
);

-- Account deletion cascades.
delete from auth.users where id = '11111111-1111-1111-1111-111111111111';

select is(
  (select count(*)::int from public.client_errors where user_id = '11111111-1111-1111-1111-111111111111'),
  0,
  'deleting the user deletes their reports'
);

select * from finish();

rollback;
