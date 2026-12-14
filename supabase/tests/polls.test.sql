-- Polls by link: the tables and their grants, own rows only between two users, the close guard, the service-role
-- RPCs (create, view, vote with every cap), the daily salt, the cleanup job and the account deletion cascade.
begin;

create extension if not exists pgtap with schema extensions;

select plan(71);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-a@example.com', crypt('password', gen_salt('bf')), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-b@example.com', crypt('password', gen_salt('bf')), '{}', '{}');

-- Shape ------------------------------------------------------------------------------------------

select has_table('public', 'polls', 'public.polls exists');
select has_table('public', 'poll_options', 'public.poll_options exists');
select has_table('public', 'poll_votes', 'public.poll_votes exists');
select has_table('public', 'poll_salts', 'public.poll_salts exists');
select enum_has_labels(
  'public',
  'poll_question',
  array['which_one', 'today', 'tonight', 'work', 'event'],
  'poll_question has the five fixed questions, in order'
);
select has_index('public', 'polls', 'polls_user_id_created_at_idx', 'polls has the newest-first index per user');
select has_index('public', 'polls', 'polls_expires_at_idx', 'polls has the expiry index the sweep reads');
select has_index('public', 'poll_votes', 'poll_votes_ip_hash_created_at_idx', 'poll_votes has the hourly-limit index');
select has_index('public', 'poll_votes', 'poll_votes_poll_id_net_hash_idx', 'poll_votes has the per-poll network index');
select ok(
  (select bool_and(c.relrowsecurity) from pg_class c
   where c.oid in ('public.polls'::regclass, 'public.poll_options'::regclass, 'public.poll_votes'::regclass, 'public.poll_salts'::regclass)),
  'RLS is on for all four tables'
);
select is((select daily_limit from public.quota_limits where kind = 'poll'), 5, 'five polls a day');
select is(public.public_app_config() -> 'polls', 'false'::jsonb, 'the polls flag starts off');

-- Privileges -------------------------------------------------------------------------------------

select ok(not has_column_privilege('authenticated', 'public.polls', 'token_hash', 'SELECT'), 'no client reads a token hash');
select ok(not has_column_privilege('authenticated', 'public.polls', 'vote_salt', 'SELECT'), 'no client reads a poll''s vote salt');
select ok(
  has_column_privilege('authenticated', 'public.polls', 'closed_at', 'UPDATE')
    and not has_column_privilege('authenticated', 'public.polls', 'expires_at', 'UPDATE')
    and not has_column_privilege('authenticated', 'public.polls', 'user_id', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.polls', 'INSERT'),
  'a client may close a poll, nothing else, and never create one'
);
select ok(
  has_table_privilege('authenticated', 'public.poll_options', 'SELECT')
    and not has_table_privilege('authenticated', 'public.poll_options', 'INSERT')
    and not has_table_privilege('authenticated', 'public.poll_options', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.poll_options', 'DELETE'),
  'options and their counts are read-only to clients'
);
select ok(
  not (has_table_privilege('authenticated', 'public.poll_votes', 'SELECT')
    or has_table_privilege('authenticated', 'public.poll_votes', 'INSERT')
    or has_table_privilege('authenticated', 'public.poll_salts', 'SELECT')
    or has_table_privilege('anon', 'public.poll_votes', 'SELECT')
    or has_table_privilege('anon', 'public.poll_salts', 'SELECT')),
  'votes and salts are server-only'
);
select ok(
  not (has_any_column_privilege('anon', 'public.polls', 'SELECT') or has_table_privilege('anon', 'public.poll_options', 'SELECT')),
  'anon reads no poll and no count'
);
select ok(
  (select bool_and(
     has_function_privilege('service_role', f, 'EXECUTE')
     and not has_function_privilege('anon', f, 'EXECUTE')
     and not has_function_privilege('authenticated', f, 'EXECUTE')
     and not has_function_privilege('public', f, 'EXECUTE'))
   from unnest(array[
     'public.create_poll(uuid, uuid, text, public.poll_question, smallint, integer)'::regprocedure,
     'public.poll_vote_salts(text)'::regprocedure,
     'public.poll_view(text, uuid)'::regprocedure,
     'public.cast_poll_vote(text, uuid, text, text, smallint)'::regprocedure,
     'public.polls_to_sweep(integer)'::regprocedure]) f),
  'the poll RPCs are for the service role only'
);
select ok(
  not (has_function_privilege('anon', 'public.poll_cleanup()', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.poll_cleanup()', 'EXECUTE')
    or has_function_privilege('public', 'public.poll_cleanup()', 'EXECUTE')),
  'no client runs the cleanup job'
);
select is(
  (select p.prosecdef and p.proconfig = array['search_path=""'] from pg_proc p where p.oid = 'public.cast_poll_vote(text, uuid, text, text, smallint)'::regprocedure),
  true,
  'cast_poll_vote is security definer with an empty search_path'
);

-- Creating ---------------------------------------------------------------------------------------

select lives_ok(
  $$ select public.create_poll('aaaaaaaa-0000-4000-8000-000000000001', '11111111-1111-1111-1111-111111111111', repeat('a1', 32), 'which_one', 2::smallint, 24) $$,
  'the service role creates A''s poll'
);
select is(
  (select count(*)::int from public.poll_options where poll_id = 'aaaaaaaa-0000-4000-8000-000000000001'),
  2,
  'with one option row per option, each at 0 votes'
);
select ok(
  (select expires_at = created_at + interval '24 hours' from public.polls where id = 'aaaaaaaa-0000-4000-8000-000000000001'),
  'expiring the hours asked after its creation'
);
select is(
  public.create_poll('bbbbbbbb-0000-4000-8000-000000000002', '22222222-2222-2222-2222-222222222222', repeat('b2', 32), 'tonight', 3::smallint, 72) ->> 'id',
  'bbbbbbbb-0000-4000-8000-000000000002',
  'and B''s, answering its id'
);
select throws_ok(
  $$ select public.create_poll(gen_random_uuid(), '11111111-1111-1111-1111-111111111111', repeat('a2', 32), 'today', 2::smallint, 73) $$,
  '22023',
  null,
  'over 72 hours is refused'
);
select throws_ok(
  $$ select public.create_poll(gen_random_uuid(), '11111111-1111-1111-1111-111111111111', repeat('a2', 32), 'today', 2::smallint, 0) $$,
  '22023',
  null,
  'zero hours is refused'
);
select throws_ok(
  $$ select public.create_poll(gen_random_uuid(), '11111111-1111-1111-1111-111111111111', repeat('a2', 32), 'today', 1::smallint, 24) $$,
  '23514',
  null,
  'a one-option poll is refused'
);
select throws_ok(
  $$ select public.create_poll(gen_random_uuid(), '11111111-1111-1111-1111-111111111111', repeat('a2', 32), 'today', 5::smallint, 24) $$,
  '23514',
  null,
  'a five-option poll is refused'
);
select throws_ok(
  $$ select public.create_poll(gen_random_uuid(), '11111111-1111-1111-1111-111111111111', repeat('a1', 32), 'today', 2::smallint, 24) $$,
  '23505',
  null,
  'a token hash is never reused'
);
select throws_ok(
  $$ select public.create_poll(gen_random_uuid(), '11111111-1111-1111-1111-111111111111', repeat('a2', 16), 'today', 2::smallint, 24) $$,
  '23514',
  null,
  'a hash that isn''t 32 bytes is refused'
);
select throws_ok(
  $$ insert into public.polls (id, user_id, token_hash, question, option_count, expires_at)
     values (gen_random_uuid(), '11111111-1111-1111-1111-111111111111', decode(repeat('a3', 32), 'hex'), 'today', 2, now() + interval '73 hours') $$,
  '23514',
  null,
  'no row expires over 72 hours after it was made'
);

-- Own rows only ----------------------------------------------------------------------------------

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

select is(
  (select array_agg(id) from public.polls),
  array['aaaaaaaa-0000-4000-8000-000000000001'::uuid],
  'A sees only her own poll'
);
select is((select count(*)::int from public.poll_options), 2, 'and only its options');
select throws_ok($$ select token_hash from public.polls $$, '42501', null, 'the token hash is never readable, even her own');
select throws_ok(
  $$ insert into public.polls (id, user_id, token_hash, question, option_count, expires_at)
     values (gen_random_uuid(), '11111111-1111-1111-1111-111111111111', decode(repeat('a4', 32), 'hex'), 'today', 2, now() + interval '1 hour') $$,
  '42501',
  null,
  'a client never creates a poll directly (only poll-create, which spends the quota)'
);
with closed as (
  update public.polls set closed_at = now() where id = 'bbbbbbbb-0000-4000-8000-000000000002' returning 1
)
select is((select count(*)::int from closed), 0, 'A''s close reaches none of B''s polls');
with deleted as (
  delete from public.polls where id = 'bbbbbbbb-0000-4000-8000-000000000002' returning 1
)
select is((select count(*)::int from deleted), 0, 'A''s delete reaches none of B''s polls');
select throws_ok($$ update public.polls set expires_at = now() + interval '1 hour' $$, '42501', null, 'an expiry never moves');
select throws_ok($$ update public.poll_options set votes = 100 $$, '42501', null, 'a count is never written by a client');
select throws_ok($$ select * from public.poll_votes $$, '42501', null, 'votes are never readable');

reset role;

-- Voting -----------------------------------------------------------------------------------------

select is(
  public.poll_view(repeat('a1', 32), 'cccccccc-0000-4000-8000-000000000001') - 'expires_at',
  jsonb_build_object(
    'id', 'aaaaaaaa-0000-4000-8000-000000000001', 'user_id', '11111111-1111-1111-1111-111111111111',
    'question', 'which_one', 'option_count', 2, 'closed_at', null, 'open', true, 'my_vote', null, 'counts', null),
  'before voting the view has no counts'
);
select is(public.poll_view(repeat('ff', 32), 'cccccccc-0000-4000-8000-000000000001'), null, 'an unknown hash views nothing');
select is(
  public.cast_poll_vote(repeat('a1', 32), 'cccccccc-0000-4000-8000-000000000001', repeat('01', 32), repeat('01', 32), 2::smallint),
  'voted',
  'a first vote counts'
);
select is(
  public.poll_view(repeat('a1', 32), 'cccccccc-0000-4000-8000-000000000001') -> 'counts',
  '[0, 1]'::jsonb,
  'after voting the voter sees the counts'
);
select is(
  public.cast_poll_vote(repeat('a1', 32), 'cccccccc-0000-4000-8000-000000000001', repeat('02', 32), repeat('02', 32), 1::smallint),
  'already_voted',
  'the same voter id votes once, from any network'
);
select is(
  public.cast_poll_vote(repeat('a1', 32), 'cccccccc-0000-4000-8000-000000000002', repeat('01', 32), repeat('01', 32), 3::smallint),
  'invalid',
  'an option past the poll''s last is refused'
);
select is(
  public.cast_poll_vote(repeat('ff', 32), 'cccccccc-0000-4000-8000-000000000002', repeat('01', 32), repeat('01', 32), 1::smallint),
  'not_found',
  'an unknown hash is not found'
);
select is(
  (select array[public.cast_poll_vote(repeat('a1', 32), 'cccccccc-0000-4000-8000-000000000002', repeat('01', 32), repeat('01', 32), 1::smallint),
                public.cast_poll_vote(repeat('a1', 32), 'cccccccc-0000-4000-8000-000000000003', repeat('01', 32), repeat('01', 32), 1::smallint),
                public.cast_poll_vote(repeat('a1', 32), 'cccccccc-0000-4000-8000-000000000004', repeat('01', 32), repeat('01', 32), 1::smallint)]),
  array['voted', 'voted', 'network_limit'],
  'three votes per poll from one network, then no more'
);
select is(
  (select array_agg(votes order by position) from public.poll_options where poll_id = 'aaaaaaaa-0000-4000-8000-000000000001'),
  array[2, 1],
  'each counted vote adds one to its option'
);

-- The per-poll cap counts the poll's own network hash, so it holds across days, when the hourly hash changes.
select is(
  (select array[public.cast_poll_vote(repeat('b2', 32), 'cccccccc-0000-4000-8000-00000000000a', repeat('21', 32), repeat('e1', 32), 1::smallint),
                public.cast_poll_vote(repeat('b2', 32), 'cccccccc-0000-4000-8000-00000000000b', repeat('22', 32), repeat('e1', 32), 1::smallint),
                public.cast_poll_vote(repeat('b2', 32), 'cccccccc-0000-4000-8000-00000000000c', repeat('23', 32), repeat('e1', 32), 1::smallint),
                public.cast_poll_vote(repeat('b2', 32), 'cccccccc-0000-4000-8000-00000000000d', repeat('24', 32), repeat('e1', 32), 1::smallint)]),
  array['voted', 'voted', 'voted', 'network_limit'],
  'three votes per poll from one network, even under four different days'' hashes'
);

-- Thirty from one network in an hour, across polls, then no more.
insert into public.poll_votes (poll_id, voter_id, position, ip_hash, net_hash)
select 'bbbbbbbb-0000-4000-8000-000000000002', gen_random_uuid(), 1, decode(repeat('09', 32), 'hex'), decode(repeat('09', 32), 'hex')
from generate_series(1, 30);
select is(
  public.cast_poll_vote(repeat('a1', 32), 'cccccccc-0000-4000-8000-000000000005', repeat('09', 32), repeat('09', 32), 1::smallint),
  'rate_limited',
  'the 31st vote in an hour from one network is refused'
);
update public.poll_votes set created_at = now() - interval '61 minutes' where ip_hash = decode(repeat('09', 32), 'hex');
select is(
  public.cast_poll_vote(repeat('a1', 32), 'cccccccc-0000-4000-8000-000000000005', repeat('09', 32), repeat('09', 32), 1::smallint),
  'voted',
  'and allowed again once those are over an hour old'
);

update public.poll_options set votes = 100 where poll_id = 'aaaaaaaa-0000-4000-8000-000000000001';
select is(
  public.cast_poll_vote(repeat('a1', 32), 'cccccccc-0000-4000-8000-000000000006', repeat('0a', 32), repeat('0a', 32), 1::smallint),
  'full',
  'a poll takes 200 votes at most'
);

update public.polls set expires_at = now() - interval '1 second', created_at = now() - interval '1 hour'
where id = 'aaaaaaaa-0000-4000-8000-000000000001';
select is(
  public.cast_poll_vote(repeat('a1', 32), 'cccccccc-0000-4000-8000-000000000007', repeat('0b', 32), repeat('0b', 32), 1::smallint),
  'closed',
  'an expired poll takes no vote'
);
select is(
  (public.poll_view(repeat('a1', 32), 'cccccccc-0000-4000-8000-000000000001') ->> 'open')::boolean,
  false,
  'and views as no longer open, the voter still seeing the counts'
);

-- Closing ----------------------------------------------------------------------------------------

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
update public.polls set closed_at = '2000-01-01' where id = 'bbbbbbbb-0000-4000-8000-000000000002';
select ok(
  (select closed_at = now() from public.polls where id = 'bbbbbbbb-0000-4000-8000-000000000002'),
  'B closes her poll, stamped with the server''s clock'
);
select throws_ok(
  $$ update public.polls set closed_at = null $$,
  '23514',
  null,
  'a closed poll stays closed'
);
reset role;
select is(
  public.cast_poll_vote(repeat('b2', 32), 'cccccccc-0000-4000-8000-000000000008', repeat('0c', 32), repeat('0c', 32), 1::smallint),
  'closed',
  'a closed poll takes no vote'
);

-- The daily salt ---------------------------------------------------------------------------------

select ok(
  (select (s ->> 'day_salt') ~ '^[0-9a-f]{64}$' and (s ->> 'poll_salt') ~ '^[0-9a-f]{64}$' from public.poll_vote_salts(repeat('b2', 32)) s),
  'the day''s salt and the poll''s are 32 random bytes each, as hex'
);
select is(
  public.poll_vote_salts(repeat('b2', 32)) ->> 'day_salt',
  public.poll_vote_salts(repeat('ff', 32)) ->> 'day_salt',
  'one day salt per UTC day, whatever the poll'
);
select is(public.poll_vote_salts(repeat('ff', 32)) -> 'poll_salt', 'null'::jsonb, 'no poll salt for a token no poll has');

-- Cleanup ----------------------------------------------------------------------------------------

insert into public.poll_salts (day) values ((now() at time zone 'utc')::date - 1);
select lives_ok(
  $$ select public.create_poll('dddddddd-0000-4000-8000-000000000003', '11111111-1111-1111-1111-111111111111', repeat('d3', 32), 'work', 2::smallint, 24) $$,
  'a third poll for the cleanup'
);
select public.cast_poll_vote(repeat('d3', 32), 'cccccccc-0000-4000-8000-000000000009', repeat('0d', 32), repeat('0d', 32), 1::smallint);
-- The first poll ended six days ago, the third eight.
update public.polls set created_at = now() - interval '7 days', expires_at = now() - interval '6 days'
where id = 'aaaaaaaa-0000-4000-8000-000000000001';
update public.polls set created_at = now() - interval '9 days', expires_at = now() - interval '8 days'
where id = 'dddddddd-0000-4000-8000-000000000003';
select is(
  (select array_agg(id) from public.polls_to_sweep(100)),
  array['dddddddd-0000-4000-8000-000000000003'::uuid],
  'only a poll over 7 days past its expiry is due for the sweep'
);
-- An open poll keeps its vote salt through the cleanup.
select public.create_poll('eeeeeeee-0000-4000-8000-000000000004', '22222222-2222-2222-2222-222222222222', repeat('e4', 32), 'today', 2::smallint, 24);
select public.poll_cleanup();
select is(
  (select count(*)::int from public.poll_votes where poll_id = 'dddddddd-0000-4000-8000-000000000003'),
  0,
  'the cleanup deletes the votes of a poll over 7 days past its expiry'
);
select ok(
  (select count(*) > 0 from public.poll_votes where poll_id = 'aaaaaaaa-0000-4000-8000-000000000001'),
  'and keeps a poll''s votes within those 7 days'
);
select is(
  (select array_agg(day) from public.poll_salts),
  array[(now() at time zone 'utc')::date],
  'and deletes every salt but today''s'
);
select is(
  (select array_agg(id order by id) from public.polls where vote_salt is null),
  array['aaaaaaaa-0000-4000-8000-000000000001'::uuid, 'bbbbbbbb-0000-4000-8000-000000000002'::uuid, 'dddddddd-0000-4000-8000-000000000003'::uuid],
  'and drops the vote salt of every poll that ended or was closed, so its votes'' network hashes can''t be tied back'
);
select is(
  (select schedule from cron.job where jobname = 'poll-cleanup'),
  '10 4 * * *',
  'the cleanup runs daily at 04:10 UTC'
);

-- Deletion ---------------------------------------------------------------------------------------

delete from auth.users where id = '11111111-1111-1111-1111-111111111111';
select is(
  (select count(*)::int from public.polls where user_id = '11111111-1111-1111-1111-111111111111'),
  0,
  'deleting the account deletes its polls'
);
select is(
  (select count(*)::int from public.poll_votes where poll_id = 'aaaaaaaa-0000-4000-8000-000000000001')
    + (select count(*)::int from public.poll_options where poll_id = 'aaaaaaaa-0000-4000-8000-000000000001'),
  0,
  'and with them their options and votes'
);

select * from finish();
rollback;
