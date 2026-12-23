-- The stored daily limits (`quota_limits`), the 3-argument `consume_quota` that reads them, and
-- `quota_status`, the caller's own uses on their local day with when each counter resets.
begin;

create extension if not exists pgtap with schema extensions;

select plan(29);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-a@example.com', crypt('password', gen_salt('bf')), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-b@example.com', crypt('password', gen_salt('bf')), '{}', '{}'),
  ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-c@example.com', crypt('password', gen_salt('bf')), '{}', '{}');

-- public.quota_limits ---------------------------------------------------------------------------

select is(
  array(select kind::text from public.quota_limits order by kind::text),
  array(select value::text from unnest(enum_range(null::public.quota_kind)) as value order by 1),
  'quota_limits has exactly one row per quota_kind value'
);

select is(
  array(select kind::text || '=' || daily_limit from public.quota_limits order by kind::text),
  array['buy_check=5', 'detection=10', 'extraction=100', 'for_you=1', 'link_import=20', 'lucky=10', 'poll=5', 'rating=50', 'resale_draft=10', 'stylist=20', 'trip=5'],
  'the seeded limits are the functions'' former constants'
);

select throws_ok(
  $$ insert into public.quota_limits (kind, daily_limit) values ('rating', 0) on conflict (kind) do update set daily_limit = 0 $$,
  '23514',
  null,
  'a limit under 1 is refused'
);

-- public.consume_quota(uuid, quota_kind, date) ----------------------------------------------------

set local role service_role;

select is(
  (
    select array_agg(public.consume_quota('33333333-3333-3333-3333-333333333333', 'buy_check', (now() at time zone 'utc')::date) order by n)
    from generate_series(1, 6) as n
  ),
  array[true, true, true, true, true, false],
  'five buy checks pass on the stored limit and the sixth is refused'
);

select is(
  public.consume_quota('33333333-3333-3333-3333-333333333333', 'extraction', null::date),
  true,
  'extraction without a day is allowed'
);

select is(
  public.consume_quota('33333333-3333-3333-3333-333333333333', 'trip', (now() at time zone 'utc')::date + 3),
  true,
  'a day three days ahead is allowed'
);

reset role;

select is(
  (select day from public.usage_counters where user_id = '33333333-3333-3333-3333-333333333333' and kind = 'extraction'),
  (now() at time zone 'utc')::date,
  'no day counts on the UTC day'
);

select is(
  (select day from public.usage_counters where user_id = '33333333-3333-3333-3333-333333333333' and kind = 'trip'),
  (now() at time zone 'utc')::date,
  'a day over one day from UTC counts on the UTC day'
);

update public.quota_limits set daily_limit = 2 where kind = 'stylist';
delete from public.quota_limits where kind = 'for_you';

set local role service_role;

select is(
  (
    select array_agg(public.consume_quota('33333333-3333-3333-3333-333333333333', 'stylist', (now() at time zone 'utc')::date) order by n)
    from generate_series(1, 3) as n
  ),
  array[true, true, false],
  'a lowered limit applies at once'
);

select is(
  public.consume_quota('33333333-3333-3333-3333-333333333333', 'for_you', (now() at time zone 'utc')::date),
  false,
  'a kind with no stored limit is refused'
);

reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '33333333-3333-3333-3333-333333333333', 'role', 'authenticated')::text, true);

select throws_ok(
  $$ select public.consume_quota('33333333-3333-3333-3333-333333333333', 'rating', current_date) $$,
  '42501',
  null,
  'authenticated cannot call the stored-limit consume_quota'
);

select throws_ok(
  $$ select public.quota_day(current_date) $$,
  '42501',
  null,
  'authenticated cannot call quota_day'
);

select throws_ok(
  $$ select count(*) from public.quota_limits $$,
  '42501',
  null,
  'authenticated cannot read quota_limits'
);

select set_config('request.jwt.claims', '', true);
set local role anon;

select throws_ok(
  $$ select count(*) from public.quota_limits $$,
  '42501',
  null,
  'anon cannot read quota_limits'
);

select throws_ok(
  $$ select * from public.quota_status(current_date) $$,
  '42501',
  null,
  'anon cannot call quota_status'
);

reset role;

-- public.quota_status(date) ----------------------------------------------------------------------

insert into public.usage_counters (user_id, day, kind, count)
values
  ('11111111-1111-1111-1111-111111111111', (now() at time zone 'utc')::date, 'rating', 3),
  ('11111111-1111-1111-1111-111111111111', (now() at time zone 'utc')::date, 'extraction', 4),
  ('11111111-1111-1111-1111-111111111111', (now() at time zone 'utc')::date + 1, 'trip', 2),
  ('22222222-2222-2222-2222-222222222222', (now() at time zone 'utc')::date, 'rating', 7),
  ('22222222-2222-2222-2222-222222222222', (now() at time zone 'utc')::date, 'lucky', 9);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

select is(
  (select count(*)::integer from public.quota_status((now() at time zone 'utc')::date)),
  10,
  'one row per kind with a stored limit (for_you''s row was deleted above)'
);

select is(
  (select row(used, daily_limit, resets_at)::text from public.quota_status((now() at time zone 'utc')::date) where kind = 'rating'),
  row(3, 50, null::timestamptz)::text,
  'the caller''s rating count on their local day, resetting at their own midnight'
);

select is(
  (select used from public.quota_status((now() at time zone 'utc')::date) where kind = 'lucky'),
  0,
  'another user''s counter never shows; no counter reads as 0'
);

select is(
  (select used from public.quota_status((now() at time zone 'utc')::date + 1) where kind = 'trip'),
  2,
  'a local day ahead of UTC reads its own counter'
);

select is(
  (select resets_at from public.quota_status((now() at time zone 'utc')::date + 1) where kind = 'trip'),
  null,
  'a local-day counter resets at the caller''s midnight (no instant)'
);

select is(
  (select used from public.quota_status((now() at time zone 'utc')::date + 1) where kind = 'extraction'),
  4,
  'extraction reads the UTC day whatever the local day'
);

select is(
  (select resets_at from public.quota_status((now() at time zone 'utc')::date + 1) where kind = 'extraction'),
  ((now() at time zone 'utc')::date + 1)::timestamp at time zone 'utc',
  'extraction resets at the next UTC midnight'
);

select is(
  (select used from public.quota_status((now() at time zone 'utc')::date + 3) where kind = 'rating'),
  3,
  'a local day over one day from UTC reads the UTC-day counter, as consume_quota spends it'
);

select is(
  (select resets_at from public.quota_status((now() at time zone 'utc')::date + 3) where kind = 'rating'),
  ((now() at time zone 'utc')::date + 1)::timestamp at time zone 'utc',
  'and then resets at the next UTC midnight'
);

select is(
  (select resets_at from public.quota_status(null) where kind = 'rating'),
  ((now() at time zone 'utc')::date + 1)::timestamp at time zone 'utc',
  'no local day reads the UTC day too'
);

select throws_ok(
  $$ select count(*) from public.usage_counters $$,
  '42501',
  null,
  'usage_counters stays unreadable to the caller'
);

reset role;

update public.quota_limits set daily_limit = 2 where kind = 'rating';

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

select is(
  (select row(used, daily_limit)::text from public.quota_status((now() at time zone 'utc')::date) where kind = 'rating'),
  row(3, 2)::text,
  'a limit lowered under today''s count answers the count as it is (the app shows 0 left)'
);

reset role;

select ok(
  has_function_privilege('authenticated', 'public.quota_status(date)', 'execute'),
  'authenticated may call quota_status'
);

select ok(
  not has_function_privilege('authenticated', 'public.consume_quota(uuid, public.quota_kind, date)', 'execute')
    and has_function_privilege('service_role', 'public.consume_quota(uuid, public.quota_kind, date)', 'execute'),
  'only the service role may spend through the stored-limit consume_quota'
);

select * from finish();
rollback;
