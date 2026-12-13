-- Finding the pieces in one photo: the `detection` quota, 10 a day, spent by `detect-garments` and shown
-- by quota_status on the caller's local day.
begin;

create extension if not exists pgtap with schema extensions;

select plan(4);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-a@example.com', crypt('password', gen_salt('bf')), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-b@example.com', crypt('password', gen_salt('bf')), '{}', '{}');

select is(
  (select daily_limit from public.quota_limits where kind = 'detection'),
  10,
  'detection is limited to 10 a day'
);

set local role service_role;

select is(
  (
    select array_agg(public.consume_quota('11111111-1111-1111-1111-111111111111', 'detection', (now() at time zone 'utc')::date) order by n)
    from generate_series(1, 11) as n
  ),
  array_fill(true, array[10]) || false,
  'ten scans pass and the eleventh is refused'
);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);

select is(
  (select row(used, daily_limit, resets_at)::text from public.quota_status((now() at time zone 'utc')::date) where kind = 'detection'),
  row(0, 10, null::timestamptz)::text,
  'quota_status lists detection, counted on the caller''s own local day'
);

select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

select is(
  (select used from public.quota_status((now() at time zone 'utc')::date) where kind = 'detection'),
  10,
  'the caller sees the scans they spent'
);

select * from finish();
rollback;
