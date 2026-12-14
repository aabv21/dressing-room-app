-- public.garments.left_at (when a piece left the closet): stamped by the server when the status moves to
-- donated, kept by a sale and by a wear-count update, cleared when the piece comes back, never client-written.
begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-a@example.com', crypt('password', gen_salt('bf')), '{}', '{}');

insert into public.garments (id, user_id, category, status)
values
  ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 't_shirt', 'available'),
  ('aaaaaaaa-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'jeans', 'available');

select col_type_is('public', 'garments', 'left_at', 'timestamp with time zone', 'left_at is a timestamptz');
select col_is_null('public', 'garments', 'left_at', 'left_at is nullable');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

select is((select left_at from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'), null, 'an available piece has not left');

-- A wear while the t-shirt is still in the closet; it's donated afterwards.
select public.log_wear(
  'dddddddd-0000-0000-0000-000000000001'::uuid,
  array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002']::uuid[],
  '2026-09-01'::date
);

update public.garments set status = 'donated' where id = 'aaaaaaaa-0000-0000-0000-000000000001';

select is((select left_at from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'), now(), 'donating stamps left_at with the server''s time');

-- Move the stamp into the past, as a donation made in September would read.
reset role;
update public.garments set left_at = '2026-09-15T12:00:00Z' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

update public.garments set sold = true where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select left_at from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '2026-09-15T12:00:00Z'::timestamptz, 'marking a donated piece sold keeps its leaving time');

update public.garments set notes = 'Went to a friend' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select left_at from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '2026-09-15T12:00:00Z'::timestamptz, 'editing a donated piece keeps its leaving time');

-- Deleting the old wear lowers the counts on every piece of its outfit, the donated one included.
delete from public.wears where id = 'dddddddd-0000-0000-0000-000000000001';
select is(
  (select wear_count from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  0,
  'the wear''s deletion did update the donated piece'
);
select is((select left_at from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'), '2026-09-15T12:00:00Z'::timestamptz, 'a wear-count update doesn''t touch left_at');

select throws_ok(
  $$ update public.garments set left_at = now() where id = 'aaaaaaaa-0000-0000-0000-000000000002' $$,
  '42501',
  null,
  'a client never writes left_at'
);

update public.garments set status = 'available' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select left_at from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'), null, 'a restored piece has not left');

-- An imported piece that arrives donated has left when it arrives.
insert into public.garments (id, category, status, source_id)
values ('aaaaaaaa-0000-0000-0000-000000000003', 'coat', 'donated', 'bbbbbbbb-0000-0000-0000-000000000003');
select is((select left_at from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000003'), now(), 'a garment inserted donated is stamped on insert');

reset role;

select ok(
  not has_function_privilege('authenticated', 'public.garments_track_left_at()', 'execute'),
  'clients can''t call the trigger function'
);

select * from finish();
rollback;
