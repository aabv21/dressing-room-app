-- public.profiles.color_season: the color palette's season, a nullable enum of 12 values and nothing else.
-- The owner sets and clears it, another user can't touch it, and a value outside the enum is refused.
begin;

create extension if not exists pgtap with schema extensions;

select plan(10);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-a@example.com', crypt('password', gen_salt('bf')), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-b@example.com', crypt('password', gen_salt('bf')), '{}', '{}');

select has_type('public', 'color_season', 'the color_season enum exists');

select enum_has_labels(
  'public',
  'color_season',
  array[
    'light_spring', 'warm_spring', 'bright_spring',
    'light_summer', 'cool_summer', 'soft_summer',
    'soft_autumn', 'warm_autumn', 'deep_autumn',
    'deep_winter', 'cool_winter', 'bright_winter'
  ],
  'color_season holds the 12 seasons, spring to winter'
);

select col_type_is('public', 'profiles', 'color_season', 'color_season', 'profiles.color_season is a color_season');

select col_is_null('public', 'profiles', 'color_season', 'profiles.color_season is nullable: no palette until the quiz');

select isnt(
  obj_description('public.color_season'::regtype, 'pg_type'),
  null,
  'the color_season type says what it is'
);

select isnt(
  col_description('public.profiles'::regclass, (select attnum from pg_attribute where attrelid = 'public.profiles'::regclass and attname = 'color_season')),
  null,
  'profiles.color_season says what it is and what is never stored'
);

-- User A.
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

update public.profiles set color_season = 'warm_autumn' where user_id = '11111111-1111-1111-1111-111111111111';

select is(
  (select color_season::text from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'),
  'warm_autumn',
  'the owner sets their season'
);

select throws_ok(
  $$ update public.profiles set color_season = 'autumn' where user_id = '11111111-1111-1111-1111-111111111111' $$,
  '22P02',
  null,
  'a value outside the enum is refused'
);

-- User B can't change A's season: RLS filters A's row out, so the update touches nothing.
select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);
update public.profiles set color_season = 'cool_winter' where user_id = '11111111-1111-1111-1111-111111111111';

select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

select is(
  (select color_season::text from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'),
  'warm_autumn',
  'another user cannot change it'
);

update public.profiles set color_season = null where user_id = '11111111-1111-1111-1111-111111111111';

select is(
  (select color_season from public.profiles where user_id = '11111111-1111-1111-1111-111111111111'),
  null,
  'the owner clears it'
);

select * from finish();
rollback;
