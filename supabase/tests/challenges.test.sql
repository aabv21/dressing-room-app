-- public.challenges (one personal challenge at a time): the kinds, own rows only between two users, the
-- column grants (no kind, target or start change, no delete), the shape checks, at most one open
-- challenge per user, no anon access, and the cascade on user delete.
begin;

create extension if not exists pgtap with schema extensions;

select plan(27);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-a@example.com', crypt('password', gen_salt('bf')), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-b@example.com', crypt('password', gen_salt('bf')), '{}', '{}');

select has_table('public', 'challenges', 'public.challenges exists');

select has_index('public', 'challenges', 'challenges_one_open_key', 'challenges has the one-open index');

select has_index('public', 'challenges', 'challenges_user_id_created_at_idx', 'challenges has the latest-first index');

select enum_has_labels(
  'public',
  'challenge_kind',
  array['log_days', 'rewear_forgotten', 'distinct_outfits', 'every_shoe', 'top_rated_again', 'let_go', 'color_variety', 'closet_share'],
  'challenge_kind has the eight kinds, in order'
);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

select lives_ok(
  $$ insert into public.challenges (id, kind, target, starts_on, ends_on)
     values ('aaaaaaaa-0000-4000-8000-000000000001', 'log_days', 5, '2026-12-14', '2026-12-20') $$,
  'A can start a challenge'
);

select is(
  (select user_id from public.challenges),
  '11111111-1111-1111-1111-111111111111'::uuid,
  'the challenge belongs to the caller by default'
);

select throws_ok(
  $$ insert into public.challenges (kind, target, starts_on, ends_on) values ('let_go', 3, '2026-12-14', '2026-12-20') $$,
  '23505',
  null,
  'a second open challenge raises a unique_violation'
);

select throws_ok(
  $$ update public.challenges set completed_at = now(), ended_at = now() $$,
  '23514',
  null,
  'a challenge both completed and ended raises a check_violation'
);

select lives_ok(
  $$ update public.challenges set paused_at = now(), ends_on = '2026-12-22' $$,
  'A can pause a challenge and move its end'
);

select throws_ok(
  $$ update public.challenges set completed_at = now() $$,
  '23514',
  null,
  'a paused challenge can''t be closed while still paused'
);

select lives_ok(
  $$ update public.challenges set paused_at = null, completed_at = now() $$,
  'A can complete a challenge'
);

select lives_ok(
  $$ insert into public.challenges (kind, target, starts_on, ends_on) values ('closet_share', 100, '2026-12-14', '2027-06-14') $$,
  'once the first is closed, a new one can start, up to 182 days long with a target of 100'
);

select throws_ok(
  $$ update public.challenges set paused_at = now() where completed_at is not null $$,
  '23514',
  null,
  'a closed challenge can''t be paused'
);

select lives_ok(
  $$ update public.challenges set ended_at = now() where completed_at is null $$,
  'A can end a challenge'
);

select throws_ok(
  $$ insert into public.challenges (kind, target, starts_on, ends_on) values ('log_days', 0, '2026-12-14', '2026-12-20') $$,
  '23514',
  null,
  'a target of 0 raises a check_violation'
);

select throws_ok(
  $$ insert into public.challenges (kind, target, starts_on, ends_on) values ('closet_share', 101, '2026-12-14', '2026-12-20') $$,
  '23514',
  null,
  'a target over 100 raises a check_violation'
);

select throws_ok(
  $$ insert into public.challenges (kind, target, starts_on, ends_on) values ('log_days', 3, '2026-12-14', '2026-12-13') $$,
  '23514',
  null,
  'an end before the start raises a check_violation'
);

select throws_ok(
  $$ insert into public.challenges (kind, target, starts_on, ends_on) values ('log_days', 3, '2026-12-14', '2027-06-15') $$,
  '23514',
  null,
  'an end 183 days after the start raises a check_violation'
);

select throws_ok(
  $$ insert into public.challenges (user_id, kind, target, starts_on, ends_on)
     values ('22222222-2222-2222-2222-222222222222', 'log_days', 3, '2026-12-14', '2026-12-20') $$,
  '42501',
  null,
  'A cannot start a challenge for B'
);

select throws_ok(
  $$ update public.challenges set kind = 'let_go' $$,
  '42501',
  null,
  'authenticated changing a challenge''s kind raises a privilege error'
);

select throws_ok(
  $$ update public.challenges set target = 3 $$,
  '42501',
  null,
  'authenticated changing a challenge''s target raises a privilege error'
);

select throws_ok(
  $$ delete from public.challenges $$,
  '42501',
  null,
  'authenticated deleting a challenge raises a privilege error'
);

select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);

select is((select count(*)::int from public.challenges), 0, 'B sees none of A''s challenges');

with updated as (
  update public.challenges set ended_at = now() returning 1
)
select is((select count(*)::int from updated), 0, 'B''s update reaches none of A''s challenges');

select lives_ok(
  $$ insert into public.challenges (kind, target, starts_on, ends_on) values ('log_days', 4, '2026-12-14', '2026-12-20') $$,
  'B has an open challenge of her own while A''s are closed or open'
);

reset role;
set local role anon;

select throws_ok($$ select count(*) from public.challenges $$, '42501', null, 'anon cannot read challenges');

reset role;

delete from auth.users where id = '11111111-1111-1111-1111-111111111111';

select is(
  (select count(*)::int from public.challenges where user_id = '11111111-1111-1111-1111-111111111111'),
  0,
  'deleting the user deletes their challenges'
);

select * from finish();
rollback;
