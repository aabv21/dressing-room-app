-- Importing a closet: garments and outfits remember the row they were imported from (`source_id`,
-- unique per user), an imported garment never asks for an AI reading, and the import's extra insert
-- columns on garments stay inside RLS.
begin;

create extension if not exists pgtap with schema extensions;

select plan(25);

select has_column('public', 'garments', 'source_id', 'garments has source_id');
select col_type_is('public', 'garments', 'source_id', 'uuid', 'garments.source_id is a uuid');
select col_is_null('public', 'garments', 'source_id', 'garments.source_id is nullable');
select has_column('public', 'outfits', 'source_id', 'outfits has source_id');
select col_type_is('public', 'outfits', 'source_id', 'uuid', 'outfits.source_id is a uuid');
select has_index('public', 'garments', 'garments_user_id_source_id_key', array['user_id', 'source_id'], 'garments has a per-user source_id index');
select has_index('public', 'outfits', 'outfits_user_id_source_id_key', array['user_id', 'source_id'], 'outfits has a per-user source_id index');

select ok(
  (
    select bool_and(has_column_privilege('authenticated', 'public.garments', col, 'insert'))
    from unnest(array['source_id', 'size', 'status', 'sold', 'suggest', 'reviewed_at', 'created_at']) as col
  ),
  'authenticated may insert the imported columns on garments'
);

select ok(
  not (
    select bool_or(has_column_privilege('authenticated', 'public.garments', col, 'insert'))
    from unnest(array['extraction_status', 'uncertain_fields', 'wear_count', 'last_worn_at', 'wears_since_wash', 'updated_at']) as col
  ),
  'the server-only garment columns stay outside the insert grant'
);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-a@example.com', crypt('password', gen_salt('bf')), '{}', '{}'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'user-b@example.com', crypt('password', gen_salt('bf')), '{}', '{}');

-- With both Vault secrets present, a pending garment would queue a request.
delete from vault.secrets where name in ('extract_attributes_url', 'extract_webhook_secret');
select vault.create_secret('http://example.test/functions/v1/extract-attributes', 'extract_attributes_url');
select vault.create_secret('test-secret', 'extract_webhook_secret');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

select lives_ok(
  $$ insert into public.garments (id, user_id, source_id, category, colors, status, sold, suggest, size, reviewed_at, created_at)
     values ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'eeeeeeee-0000-0000-0000-000000000001',
             'jeans', '{navy}', 'donated', true, false, 'M', '2026-01-02T03:04:05Z', '2026-01-01T00:00:00Z') $$,
  'the owner inserts an imported garment with its status, flags, size and dates'
);

select lives_ok(
  $$ insert into public.garments (id, user_id, source_id)
     values ('aaaaaaaa-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'eeeeeeee-0000-0000-0000-000000000002') $$,
  'the owner inserts an imported garment the original never had read'
);

select lives_ok(
  $$ insert into public.garments (id) values ('aaaaaaaa-0000-0000-0000-000000000003') $$,
  'a garment from a photo still inserts with its id alone'
);

reset role;

select is(
  (select row(extraction_status, status, sold, suggest, size, reviewed_at, created_at)::text from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  row('done'::public.extraction_status, 'donated'::public.garment_status, true, false, 'M', '2026-01-02T03:04:05Z'::timestamptz, '2026-01-01T00:00:00Z'::timestamptz)::text,
  'an imported garment with a category is stored as read, with what it carried'
);

select is(
  (select extraction_status from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000002'),
  'failed'::public.extraction_status,
  'an imported garment without a category goes to review instead of waiting for a reading'
);

select is(
  (select count(*)::int from net.http_request_queue where convert_from(body, 'utf8') like any (array['%aaaaaaaa-0000-0000-0000-000000000001%', '%aaaaaaaa-0000-0000-0000-000000000002%'])),
  0,
  'an imported garment queues no extraction request'
);

select is(
  (select row(extraction_status, (select count(*)::int from net.http_request_queue where convert_from(body, 'utf8') like '%aaaaaaaa-0000-0000-0000-000000000003%'))::text
   from public.garments where id = 'aaaaaaaa-0000-0000-0000-000000000003'),
  row('pending'::public.extraction_status, 1)::text,
  'a garment from a photo still waits for its reading and queues one request'
);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text, true);

select throws_ok(
  $$ insert into public.garments (id, user_id, source_id)
     values ('aaaaaaaa-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'eeeeeeee-0000-0000-0000-000000000001') $$,
  '23505',
  null,
  'one account imports a source garment once'
);

select throws_ok(
  $$ insert into public.garments (id, user_id, source_id)
     values ('aaaaaaaa-0000-0000-0000-000000000005', '22222222-2222-2222-2222-222222222222', 'eeeeeeee-0000-0000-0000-000000000009') $$,
  '42501',
  null,
  'an import can''t file a garment under another account'
);

select throws_ok(
  $$ insert into public.garments (id, extraction_status) values ('aaaaaaaa-0000-0000-0000-000000000006', 'done') $$,
  '42501',
  null,
  'the extraction state stays outside the insert grant'
);

select lives_ok(
  $$ insert into public.outfits (id, user_id, source_id, saved_at, name)
     values ('bbbbbbbb-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'ffffffff-0000-0000-0000-000000000001', now(), 'Fridays') $$,
  'the owner inserts an imported outfit with its source id'
);

select throws_ok(
  $$ insert into public.outfits (id, user_id, source_id)
     values ('bbbbbbbb-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'ffffffff-0000-0000-0000-000000000001') $$,
  '23505',
  null,
  'one account imports a source outfit once'
);

select set_config('request.jwt.claims', json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'role', 'authenticated')::text, true);

select lives_ok(
  $$ insert into public.garments (id, user_id, source_id, category)
     values ('aaaaaaaa-0000-0000-0000-000000000007', '22222222-2222-2222-2222-222222222222', 'eeeeeeee-0000-0000-0000-000000000001', 'shirt') $$,
  'another account imports the same source garment'
);

select lives_ok(
  $$ insert into public.outfits (id, user_id, source_id)
     values ('bbbbbbbb-0000-0000-0000-000000000003', '22222222-2222-2222-2222-222222222222', 'ffffffff-0000-0000-0000-000000000001') $$,
  'another account imports the same source outfit'
);

select is(
  (select count(*)::int from public.garments where source_id = 'eeeeeeee-0000-0000-0000-000000000001'),
  1,
  'an account sees only its own imported garments'
);

reset role;

select ok(
  not has_function_privilege('authenticated', 'public.garments_imported_extraction()', 'execute'),
  'authenticated cannot execute the import trigger function'
);

select * from finish();
rollback;
