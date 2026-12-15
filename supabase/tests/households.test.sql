-- Household mode: the tables and their grants, the household RPCs (create, invite, join with its hourly limit,
-- leave, remove, release), garments shared with the household and their photos, borrowing and returning, the
-- hardened outfit RPCs, the ownership hand-off and the deletion paths. docs/database.md#household-mode.
begin;

create extension if not exists pgtap with schema extensions;

select plan(122);

-- A owns the household, B joins it, C stays outside, E tries codes; D and F come in for the deletion paths.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select u::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-' || left(u, 1) || '@example.com', '', '{}', '{}'
from unnest(array[
  '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333333',
  '44444444-4444-4444-4444-444444444444', '55555555-5555-5555-5555-555555555555', '66666666-6666-6666-6666-666666666666']) u;

-- A1 shared, A2 private, A3 shared; B1 shared; C1 shared (C has no household).
insert into public.garments (id, user_id, category) values
  ('a1a1a1a1-0000-4000-8000-000000000001', '11111111-1111-1111-1111-111111111111', 't_shirt'),
  ('a2a2a2a2-0000-4000-8000-000000000002', '11111111-1111-1111-1111-111111111111', 'jeans'),
  ('a3a3a3a3-0000-4000-8000-000000000003', '11111111-1111-1111-1111-111111111111', 'sneakers'),
  ('b1b1b1b1-0000-4000-8000-000000000001', '22222222-2222-2222-2222-222222222222', 'dress'),
  ('b2b2b2b2-0000-4000-8000-000000000002', '22222222-2222-2222-2222-222222222222', 'heels'),
  ('c1c1c1c1-0000-4000-8000-000000000001', '33333333-3333-3333-3333-333333333333', 'coat');

-- Codes and answers the impersonated roles read back.
create temp table answers (key text primary key, value text);
grant select, insert, update on answers to authenticated;

-- Shape -------------------------------------------------------------------------------------------

select throws_ok(
  $$ insert into public.households (name) values (E'Home\uFEFF') $$,
  '23514', null, 'the table refuses a name with a format character too, whatever wrote it'
);

select has_table('public', 'households', 'public.households exists');
select has_table('public', 'household_members', 'public.household_members exists');
select has_table('public', 'household_invites', 'public.household_invites exists');
select has_table('public', 'household_join_attempts', 'public.household_join_attempts exists');
select ok(
  (select bool_and(c.relrowsecurity) from pg_class c where c.oid in (
    'public.households'::regclass, 'public.household_members'::regclass,
    'public.household_invites'::regclass, 'public.household_join_attempts'::regclass)),
  'RLS is on for the four household tables'
);
select ok(
  not exists (
    select 1
    from unnest(array['public.households', 'public.household_members', 'public.household_invites', 'public.household_join_attempts']) t,
         unnest(array['anon', 'authenticated']) r,
         unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
    where has_table_privilege(r, t, p) or (p in ('SELECT', 'INSERT', 'UPDATE') and has_any_column_privilege(r, t, p))),
  'no client reads or writes a household table: everything goes through the RPCs'
);
select enum_has_labels('public', 'garment_visibility', array['private', 'household'], 'garment_visibility is private or household');
select ok(
  has_column_privilege('authenticated', 'public.garments', 'visibility', 'UPDATE')
    and not has_column_privilege('authenticated', 'public.garments', 'visibility', 'INSERT')
    and not has_column_privilege('authenticated', 'public.garments', 'lent_to', 'UPDATE')
    and not has_column_privilege('authenticated', 'public.garments', 'lent_to', 'INSERT'),
  'the owner may change a garment''s visibility; lent_to is server-only'
);
select is(
  (select visibility::text from public.garments where id = 'a2a2a2a2-0000-4000-8000-000000000002'),
  'private',
  'a garment starts private'
);
select is(public.public_app_config() -> 'household', 'true'::jsonb, 'the household flag starts on');
select has_index('public', 'household_members', 'household_members_household_id_joined_at_idx', 'members are listed by household, oldest first');
select has_index('public', 'household_members', 'household_members_one_owner_key', 'one owner per household');

-- The RPCs' security: definer, an empty search path, and only the grants they need.
select is(
  (select array_agg(p.proname::text order by p.proname)
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('household_peer', 'household_peer_ids', 'can_read_photo', 'household_overview', 'create_household', 'create_household_invite',
                       'join_household', 'leave_household', 'remove_member', 'lend_garment', 'return_garment',
                       'release_household', 'household_depart', 'household_after_leave')
     and not (p.prosecdef and p.proconfig = array['search_path=""'])),
  null,
  'every household function is security definer with an empty search path'
);
select ok(
  (select bool_and(
     has_function_privilege('authenticated', f, 'EXECUTE')
     and not has_function_privilege('anon', f, 'EXECUTE')
     and not has_function_privilege('public', f, 'EXECUTE'))
   from unnest(array[
     'public.household_peer(uuid)'::regprocedure, 'public.household_peer_ids()'::regprocedure, 'public.can_read_photo(text)'::regprocedure,
     'public.household_overview()'::regprocedure, 'public.create_household(text, text)'::regprocedure,
     'public.create_household_invite()'::regprocedure, 'public.join_household(text, text)'::regprocedure,
     'public.leave_household()'::regprocedure, 'public.remove_member(uuid)'::regprocedure,
     'public.lend_garment(uuid)'::regprocedure, 'public.return_garment(uuid)'::regprocedure]) f),
  'the member RPCs are for signed-in users only'
);
select ok(
  has_function_privilege('service_role', 'public.release_household(uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.release_household(uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.release_household(uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.household_depart(uuid)', 'EXECUTE')
    and not has_function_privilege('service_role', 'public.household_depart(uuid)', 'EXECUTE'),
  'release is for the service role only, and the internal departure for nobody'
);

-- Create ------------------------------------------------------------------------------------------

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

select is(public.create_household('   ', 'Ana'), 'invalid_name', 'a blank household name is refused');
select is(public.create_household(repeat('x', 41), 'Ana'), 'invalid_name', 'a 41-character household name is refused');
select is(public.create_household('Home', ' '), 'invalid_name', 'a blank member name is refused');
select is(public.create_household('Home', E'Ana\u202Eolle'), 'invalid_name', 'a member name with a bidi override is refused, so nobody can pose as another member');
select is(public.create_household(E'Ho\u200Bme', 'Ana'), 'invalid_name', 'a household name with a zero-width character is refused');
select is(public.create_household(' Home ', 'Ana'), 'created', 'A creates a household (the name is trimmed)');
select is(public.create_household('Other', 'Ana'), 'already_member', 'one household per person');
select is(
  public.household_overview() - 'id' - 'members',
  '{"name": "Home", "role": "owner"}'::jsonb,
  'A''s overview: the name and the owner role'
);
select is(
  (select jsonb_agg(m - 'user_id' - 'joined_at') from jsonb_array_elements(public.household_overview() -> 'members') m),
  '[{"display_name": "Ana", "role": "owner"}]'::jsonb,
  'A is its only member'
);

-- Invite ------------------------------------------------------------------------------------------

insert into answers select 'code1', (public.create_household_invite() ->> 'code');
select matches((select value from answers where key = 'code1'), '^[A-HJKMNP-Z2-9]{8}$', 'an invite code is 8 characters from the unambiguous alphabet');

reset role;
select ok(
  (select bool_and(i.expires_at = now() + interval '48 hours') from public.household_invites i),
  'an invite lasts 48 hours'
);
select is(
  (select i.code_hash from public.household_invites i),
  extensions.digest((select value from answers where key = 'code1'), 'sha256'),
  'only the code''s sha256 is stored'
);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select is(public.create_household_invite() ->> 'outcome', 'not_member', 'outside a household there is no one to invite to');
select is(public.household_overview(), null, 'outside a household the overview is null');

-- Join --------------------------------------------------------------------------------------------

select is(public.join_household('ABCD2345', ' '), 'invalid_name', 'a blank member name is refused before any try counts');
select is(public.join_household('ABCD2345', E'Be\u2066a'), 'invalid_name', 'so is a member name with an isolate control');
select is(
  public.join_household(lower(left((select value from answers where key = 'code1'), 4) || '-' || right((select value from answers where key = 'code1'), 4)), 'Bea'),
  'joined',
  'B joins with the code typed in lower case with a dash'
);
select is(public.household_overview() ->> 'role', 'member', 'B is a member');
select is(
  (select jsonb_agg(m ->> 'display_name') from jsonb_array_elements(public.household_overview() -> 'members') m),
  '["Ana", "Bea"]'::jsonb,
  'B sees both names, oldest first'
);
select is(public.create_household_invite() ->> 'outcome', 'not_owner', 'only the owner invites');

select set_config('request.jwt.claims', json_build_object('sub', '55555555-5555-5555-5555-555555555555', 'role', 'authenticated')::text, true);
select is(public.join_household((select value from answers where key = 'code1'), 'Eva'), 'invalid_code', 'a used code doesn''t work twice');

select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);
insert into answers select 'code2', (public.create_household_invite() ->> 'code');
insert into answers select 'code3', (public.create_household_invite() ->> 'code');
reset role;
update public.household_invites set expires_at = now() - interval '1 second'
where code_hash = extensions.digest((select value from answers where key = 'code2'), 'sha256');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '55555555-5555-5555-5555-555555555555', 'role', 'authenticated')::text, true);
select is(public.join_household((select value from answers where key = 'code2'), 'Eva'), 'invalid_code', 'an expired code doesn''t work');
select is(public.join_household('not a code!', 'Eva'), 'invalid_code', 'a malformed code is refused');

-- E has tried 3 times; 7 more now and 3 two hours ago: the hour holds 10, so the 11th is refused, right code or not.
reset role;
insert into public.household_join_attempts (user_id, attempted_at)
select '55555555-5555-5555-5555-555555555555', now() from generate_series(1, 7);
insert into public.household_join_attempts (user_id, attempted_at)
select '55555555-5555-5555-5555-555555555555', now() - interval '2 hours' from generate_series(1, 3);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '55555555-5555-5555-5555-555555555555', 'role', 'authenticated')::text, true);
select is(public.join_household((select value from answers where key = 'code3'), 'Eva'), 'rate_limited', 'the 11th try in an hour is refused');

reset role;
select is(
  (select count(*)::int from public.household_join_attempts where user_id = '55555555-5555-5555-5555-555555555555'),
  10,
  'tries over an hour old are pruned, and a refused try isn''t counted'
);
select is(
  (select used_at from public.household_invites where code_hash = extensions.digest((select value from answers where key = 'code3'), 'sha256')),
  null,
  'a refused try leaves the code unused'
);

-- The household is full at 10: eight fillers join A and B.
delete from public.household_join_attempts where user_id = '55555555-5555-5555-5555-555555555555';
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('f0f0f0f0-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'filler-' || n || '@example.com', '', '{}', '{}'
from generate_series(1, 8) n;
insert into public.household_members (household_id, user_id, role, display_name)
select (select household_id from public.household_members where user_id = '11111111-1111-1111-1111-111111111111'),
       ('f0f0f0f0-0000-4000-8000-00000000000' || n)::uuid, 'member', 'Filler ' || n
from generate_series(1, 8) n;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '55555555-5555-5555-5555-555555555555', 'role', 'authenticated')::text, true);
select is(public.join_household((select value from answers where key = 'code3'), 'Eva'), 'full', 'no eleventh member');

reset role;
delete from auth.users where email like 'filler-%';
update public.app_config set household = false;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '55555555-5555-5555-5555-555555555555', 'role', 'authenticated')::text, true);
select is(public.join_household((select value from answers where key = 'code3'), 'Eva'), 'disabled', 'with the flag off nobody joins');
select is(public.create_household('Eva''s', 'Eva'), 'disabled', 'or creates a household');

select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select is(public.join_household((select value from answers where key = 'code3'), 'Bea'), 'disabled', 'the flag is checked first');
reset role;
update public.app_config set household = true;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select is(public.join_household((select value from answers where key = 'code3'), 'Bea'), 'already_member', 'a member can''t join twice');

-- Six live invites keep five: the oldest goes.
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);
select public.create_household_invite() from generate_series(1, 6);
reset role;
select is(
  (select count(*)::int from public.household_invites where used_at is null and expires_at > now()),
  5,
  'at most five live invites per household'
);
select ok(
  not exists (select 1 from public.household_invites where expires_at <= now() or used_at is not null),
  'a new invite prunes the expired and used ones'
);

-- Sharing -----------------------------------------------------------------------------------------

update public.garments set visibility = 'household'
where id in ('a1a1a1a1-0000-4000-8000-000000000001', 'a3a3a3a3-0000-4000-8000-000000000003', 'b1b1b1b1-0000-4000-8000-000000000001', 'c1c1c1c1-0000-4000-8000-000000000001');
insert into storage.objects (bucket_id, name, owner) values
  ('garments', '11111111-1111-1111-1111-111111111111/a1a1a1a1-0000-4000-8000-000000000001/thumb.webp', '11111111-1111-1111-1111-111111111111'),
  ('garments', '11111111-1111-1111-1111-111111111111/a2a2a2a2-0000-4000-8000-000000000002/thumb.webp', '11111111-1111-1111-1111-111111111111');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select is(
  array(select id::text from public.garments where user_id = '11111111-1111-1111-1111-111111111111' order by id),
  array['a1a1a1a1-0000-4000-8000-000000000001', 'a3a3a3a3-0000-4000-8000-000000000003'],
  'B reads A''s shared garments, not the private one'
);
select is(
  (select count(*)::int from public.garments where user_id = '33333333-3333-3333-3333-333333333333'),
  0,
  'B reads nothing of C''s: C isn''t in the household'
);
update public.garments set status = 'laundry', visibility = 'private' where id = 'a1a1a1a1-0000-4000-8000-000000000001';
delete from public.garments where id = 'a3a3a3a3-0000-4000-8000-000000000003';
reset role;
select is(
  (select status::text || '/' || visibility::text from public.garments where id = 'a1a1a1a1-0000-4000-8000-000000000001'),
  'available/household',
  'B can''t update A''s shared garment'
);
select is((select count(*)::int from public.garments where id = 'a3a3a3a3-0000-4000-8000-000000000003'), 1, 'or delete it');
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select ok(public.can_read_photo('11111111-1111-1111-1111-111111111111/a1a1a1a1-0000-4000-8000-000000000001/thumb.webp'), 'B may read a shared garment''s photo');
select ok(public.can_read_photo('22222222-2222-2222-2222-222222222222/wears/aaaaaaaa-0000-4000-8000-000000000001/full.webp'), 'and anything in B''s own folder');
select ok(not public.can_read_photo('11111111-1111-1111-1111-111111111111/a2a2a2a2-0000-4000-8000-000000000002/full.webp'), 'not a private garment''s photo');
select ok(not public.can_read_photo('11111111-1111-1111-1111-111111111111/wears/aaaaaaaa-0000-4000-8000-000000000001/full.webp'), 'not A''s outfit photos');
select ok(not public.can_read_photo('11111111-1111-1111-1111-111111111111/a1a1a1a1-0000-4000-8000-000000000001/other.webp'), 'not another file in a shared garment''s folder');
select ok(not public.can_read_photo('33333333-3333-3333-3333-333333333333/a1a1a1a1-0000-4000-8000-000000000001/thumb.webp'), 'not a shared garment''s id under another owner''s folder');
select is(
  array(select name from storage.objects where bucket_id = 'garments' and name like '11111111-1111-1111-1111-111111111111/%' order by name),
  array['11111111-1111-1111-1111-111111111111/a1a1a1a1-0000-4000-8000-000000000001/thumb.webp'],
  'Storage''s select policy lists only the shared photo to B'
);

select set_config('request.jwt.claims', json_build_object('sub', '33333333-3333-3333-3333-333333333333', 'role', 'authenticated')::text, true);
select is((select count(*)::int from public.garments where user_id = '11111111-1111-1111-1111-111111111111'), 0, 'C reads none of A''s garments');
select ok(not public.can_read_photo('11111111-1111-1111-1111-111111111111/a1a1a1a1-0000-4000-8000-000000000001/thumb.webp'), 'nor their photos');

reset role;
update public.app_config set household = false;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select is((select count(*)::int from public.garments where user_id = '11111111-1111-1111-1111-111111111111'), 0, 'with the flag off nothing is shared');
select ok(not public.can_read_photo('11111111-1111-1111-1111-111111111111/a1a1a1a1-0000-4000-8000-000000000001/thumb.webp'), 'not even a photo');
select is(public.lend_garment('a1a1a1a1-0000-4000-8000-000000000001'), 'not_found', 'and nothing can be borrowed');
reset role;
update public.app_config set household = true;

-- The outfit RPCs still count only the caller's own garments.
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select throws_ok(
  $$ select public.log_wear(gen_random_uuid(), array['b1b1b1b1-0000-4000-8000-000000000001', 'a1a1a1a1-0000-4000-8000-000000000001']::uuid[], current_date) $$,
  '42501', null, 'B can''t log a wear with A''s shared garment'
);
select throws_ok(
  $$ select public.save_outfit(array['b1b1b1b1-0000-4000-8000-000000000001', 'a1a1a1a1-0000-4000-8000-000000000001']::uuid[]) $$,
  '42501', null, 'or save an outfit with it'
);
select throws_ok(
  $$ select public.plan_outfit((now() at time zone 'utc')::date, array['b1b1b1b1-0000-4000-8000-000000000001', 'a1a1a1a1-0000-4000-8000-000000000001']::uuid[]) $$,
  '42501', null, 'or plan one'
);
select throws_ok(
  $$ select public.update_saved_outfit(gen_random_uuid(), array['b1b1b1b1-0000-4000-8000-000000000001', 'a1a1a1a1-0000-4000-8000-000000000001']::uuid[]) $$,
  '42501', null, 'or edit a saved one to hold it'
);

-- Borrowing ---------------------------------------------------------------------------------------

select is(public.lend_garment('a2a2a2a2-0000-4000-8000-000000000002'), 'not_found', 'B can''t borrow A''s private garment');
select is(public.lend_garment('a1a1a1a1-0000-4000-8000-000000000001'), 'lent', 'B borrows A''s shared garment');
select is(
  (select row(status::text, lent_to)::text from public.garments where id = 'a1a1a1a1-0000-4000-8000-000000000001'),
  row('lent', '22222222-2222-2222-2222-222222222222'::uuid)::text,
  'it''s lent to B'
);
select is(public.lend_garment('a1a1a1a1-0000-4000-8000-000000000001'), 'unavailable', 'a lent garment can''t be borrowed again');
select is(public.lend_garment('b1b1b1b1-0000-4000-8000-000000000001'), 'own', 'nobody borrows their own garment');

select set_config('request.jwt.claims', json_build_object('sub', '33333333-3333-3333-3333-333333333333', 'role', 'authenticated')::text, true);
select is(public.lend_garment('a3a3a3a3-0000-4000-8000-000000000003'), 'not_found', 'C can''t borrow from a household they''re not in');
select is(public.return_garment('a1a1a1a1-0000-4000-8000-000000000001'), 'not_found', 'nor return what B has');

select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select is(public.return_garment('a1a1a1a1-0000-4000-8000-000000000001'), 'returned', 'B gives it back');
select is(
  (select row(status::text, lent_to)::text from public.garments where id = 'a1a1a1a1-0000-4000-8000-000000000001'),
  row('available', null::uuid)::text,
  'back to available, with no borrower'
);
select is(public.return_garment('a1a1a1a1-0000-4000-8000-000000000001'), 'not_lent', 'an available garment isn''t returned');

-- The owner marks it returned through the status, or makes it private while it's out.
select public.lend_garment('a1a1a1a1-0000-4000-8000-000000000001');
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);
update public.garments set status = 'available' where id = 'a1a1a1a1-0000-4000-8000-000000000001';
select is(
  (select lent_to from public.garments where id = 'a1a1a1a1-0000-4000-8000-000000000001'),
  null,
  'the owner''s Available clears the borrower'
);
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select public.lend_garment('a1a1a1a1-0000-4000-8000-000000000001');
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);
update public.garments set visibility = 'private' where id = 'a1a1a1a1-0000-4000-8000-000000000001';
select is(
  (select row(status::text, lent_to)::text from public.garments where id = 'a1a1a1a1-0000-4000-8000-000000000001'),
  row('lent', '22222222-2222-2222-2222-222222222222'::uuid)::text,
  'making a lent garment private keeps it lent'
);
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select is((select count(*)::int from public.garments where id = 'a1a1a1a1-0000-4000-8000-000000000001'), 0, 'and the borrower stops seeing it');
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);
select is(public.return_garment('a1a1a1a1-0000-4000-8000-000000000001'), 'returned', 'the owner can always mark it returned');
update public.garments set visibility = 'household' where id = 'a1a1a1a1-0000-4000-8000-000000000001';

-- Leaving and removal -----------------------------------------------------------------------------

select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select public.lend_garment('a1a1a1a1-0000-4000-8000-000000000001');
select is(public.leave_household(), 'left', 'B leaves');
select is((select status::text from public.garments where id = 'a1a1a1a1-0000-4000-8000-000000000001'), null, 'B no longer sees A''s garments');
select is(public.leave_household(), 'not_member', 'leaving twice is a no-op');
reset role;
select is(
  (select row(status::text, lent_to)::text from public.garments where id = 'a1a1a1a1-0000-4000-8000-000000000001'),
  row('available', null::uuid)::text,
  'what B had borrowed is available again'
);
select is(
  (select visibility::text from public.garments where id = 'b1b1b1b1-0000-4000-8000-000000000001'),
  'private',
  'B''s shared piece goes back to private when B leaves'
);
insert into storage.objects (bucket_id, name, owner) values
  ('garments', '22222222-2222-2222-2222-222222222222/b1b1b1b1-0000-4000-8000-000000000001/thumb.webp', '22222222-2222-2222-2222-222222222222');
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);
select ok(not public.can_read_photo('22222222-2222-2222-2222-222222222222/b1b1b1b1-0000-4000-8000-000000000001/thumb.webp'), 'A can''t read B''s photo once B left');

-- B joins another household (C's): nothing B shared in A's comes along.
select set_config('request.jwt.claims', json_build_object('sub', '33333333-3333-3333-3333-333333333333', 'role', 'authenticated')::text, true);
select public.create_household('Casa', 'Cata');
update answers set value = (public.create_household_invite() ->> 'code') where key = 'code1';
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select public.join_household((select value from answers where key = 'code1'), 'Bea');
select set_config('request.jwt.claims', json_build_object('sub', '33333333-3333-3333-3333-333333333333', 'role', 'authenticated')::text, true);
select is((select count(*)::int from public.garments where user_id = '22222222-2222-2222-2222-222222222222'), 0, 'joining another household shares nothing B shared before');
select ok(not public.can_read_photo('22222222-2222-2222-2222-222222222222/b1b1b1b1-0000-4000-8000-000000000001/thumb.webp'), 'nor its photo');
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select public.leave_household();
select set_config('request.jwt.claims', json_build_object('sub', '33333333-3333-3333-3333-333333333333', 'role', 'authenticated')::text, true);
select public.leave_household();

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);
update answers set value = (public.create_household_invite() ->> 'code') where key = 'code1';
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select public.join_household((select value from answers where key = 'code1'), 'Bea');
update public.garments set visibility = 'household' where id = 'b1b1b1b1-0000-4000-8000-000000000001';
select is(public.remove_member('11111111-1111-1111-1111-111111111111'), 'not_owner', 'a member can''t remove anyone');
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);
select ok(public.can_read_photo('22222222-2222-2222-2222-222222222222/b1b1b1b1-0000-4000-8000-000000000001/thumb.webp'), 'A reads B''s shared photo again');
-- A code A made and nobody used yet.
insert into answers select 'code4', (public.create_household_invite() ->> 'code');
select is(public.remove_member('11111111-1111-1111-1111-111111111111'), 'self', 'the owner leaves rather than removing themself');
select is(public.remove_member('33333333-3333-3333-3333-333333333333'), 'not_found', 'nobody outside the household is removed');
select is(public.remove_member('22222222-2222-2222-2222-222222222222'), 'removed', 'the owner removes B');
select is(jsonb_array_length(public.household_overview() -> 'members'), 1, 'and A is alone again');
select ok(not public.can_read_photo('22222222-2222-2222-2222-222222222222/b1b1b1b1-0000-4000-8000-000000000001/thumb.webp'), 'A can''t read B''s photo once B is removed');
reset role;
select is(
  (select visibility::text from public.garments where id = 'b1b1b1b1-0000-4000-8000-000000000001'),
  'private',
  'B''s shared piece goes back to private when B is removed'
);
select is(
  (select count(*)::int from public.household_invites where used_at is null),
  0,
  'removing a member deletes the household''s unused codes'
);
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select is(public.join_household((select value from answers where key = 'code4'), 'Bea'), 'invalid_code', 'so a removed member can''t come back with a code made before');
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

-- The owner leaves: the oldest remaining member takes over, and the owner's invites die.
update answers set value = (public.create_household_invite() ->> 'code') where key = 'code1';
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select public.join_household((select value from answers where key = 'code1'), 'Bea');
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);
select public.leave_household();
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select is(public.household_overview() ->> 'role', 'owner', 'B, the oldest left, owns the household');
reset role;
select is((select count(*)::int from public.household_invites), 0, 'the old owner''s invites are gone');
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select is(public.leave_household(), 'left', 'the last member leaves');
reset role;
select is((select count(*)::int from public.households), 0, 'and the household is dissolved');

-- Lock order ----------------------------------------------------------------------------------------

-- Two sessions can't run in one pgTAP file, so the order is read from the definitions: every function takes the
-- household's lock before an invite's or a garment's (no 40P01 between them), and checks membership after it.
select matches(
  pg_get_functiondef('public.join_household(text, text)'::regprocedure),
  'from public\.households where id = v_household for update.*from public\.household_invites.*for update',
  'join_household locks the household before the invite, as invite creation and departures do'
);
select matches(
  pg_get_functiondef('public.lend_garment(uuid)'::regprocedure),
  'from public\.households where id = v_household for update.*household_members.*from public\.garments.*for update.*household_peer',
  'lend_garment locks the borrower''s household, re-reads the membership, then the garment, before the peer check'
);
select matches(
  pg_get_functiondef('public.create_household_invite()'::regprocedure),
  'for update;\s+select \* into v_member from public\.household_members',
  'create_household_invite reads the membership and role again under the household lock'
);
select matches(
  pg_get_functiondef('public.remove_member(uuid)'::regprocedure),
  'for update;\s+select \* into v_me from public\.household_members',
  'remove_member reads the owner''s role again under the household lock'
);

-- Deletion ----------------------------------------------------------------------------------------

-- release_household: what delete-account calls before the auth user goes.
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);
select public.create_household('Home', 'Ana');
update answers set value = (public.create_household_invite() ->> 'code') where key = 'code1';
update public.garments set visibility = 'household' where id = 'a1a1a1a1-0000-4000-8000-000000000001';
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
select public.join_household((select value from answers where key = 'code1'), 'Bea');
select is(public.lend_garment('a1a1a1a1-0000-4000-8000-000000000001'), 'lent', 'B borrows A''s piece, shared again');
select throws_ok($$ select public.release_household('11111111-1111-1111-1111-111111111111') $$, '42501', null, 'a client can''t release anyone');
reset role;
set local role service_role;
select is(public.release_household('11111111-1111-1111-1111-111111111111'), 'released', 'the service role releases the owner');
reset role;
select is(
  (select row(m.role, (select status::text from public.garments where id = 'a1a1a1a1-0000-4000-8000-000000000001'))::text
   from public.household_members m where m.user_id = '22222222-2222-2222-2222-222222222222'),
  row('owner', 'available')::text,
  'B owns the household, and A''s piece B had is back'
);
select is(
  (select visibility::text from public.garments where id = 'a1a1a1a1-0000-4000-8000-000000000001'),
  'private',
  'and the released user''s pieces are private again'
);

-- Out of band: deleting the auth user cascades the membership and still hands off or dissolves.
insert into public.garments (id, user_id, category, visibility) values
  ('d1d1d1d1-0000-4000-8000-000000000001', '44444444-4444-4444-4444-444444444444', 'blazer', 'household');
insert into public.households (id, name, created_by) values
  ('dddddddd-0000-4000-8000-000000000001', 'Casa', '44444444-4444-4444-4444-444444444444');
insert into public.household_members (household_id, user_id, role, display_name, joined_at) values
  ('dddddddd-0000-4000-8000-000000000001', '44444444-4444-4444-4444-444444444444', 'owner', 'Dani', now() - interval '3 days'),
  ('dddddddd-0000-4000-8000-000000000001', '66666666-6666-6666-6666-666666666666', 'member', 'Fer', now() - interval '2 days'),
  ('dddddddd-0000-4000-8000-000000000001', '55555555-5555-5555-5555-555555555555', 'member', 'Eva', now() - interval '1 day');
update public.garments set status = 'lent', lent_to = '55555555-5555-5555-5555-555555555555' where id = 'd1d1d1d1-0000-4000-8000-000000000001';

select lives_ok($$ delete from auth.users where id = '55555555-5555-5555-5555-555555555555' $$, 'deleting a borrower''s auth user works');
select is(
  (select row(status::text, lent_to)::text from public.garments where id = 'd1d1d1d1-0000-4000-8000-000000000001'),
  row('available', null::uuid)::text,
  'and what they borrowed is available again'
);
select lives_ok($$ delete from auth.users where id = '44444444-4444-4444-4444-444444444444' $$, 'deleting an owner''s auth user works');
select is(
  (select role from public.household_members where user_id = '66666666-6666-6666-6666-666666666666'),
  'owner',
  'the oldest remaining member takes over'
);
select lives_ok($$ delete from auth.users where id = '66666666-6666-6666-6666-666666666666' $$, 'deleting the last member works');
select is(
  (select count(*)::int from public.households where id = 'dddddddd-0000-4000-8000-000000000001'),
  0,
  'and dissolves the household'
);

-- A lone owner who also created the household: the creator column and the membership go in one cascade.
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '33333333-3333-3333-3333-333333333333', 'role', 'authenticated')::text, true);
select public.create_household('Solo', 'Cata');
reset role;
select lives_ok($$ delete from auth.users where id = '33333333-3333-3333-3333-333333333333' $$, 'deleting a lone owner who created the household works');
select is((select count(*)::int from public.households where name = 'Solo'), 0, 'and dissolves it');

select * from finish();

rollback;
