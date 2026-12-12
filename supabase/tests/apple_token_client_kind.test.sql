-- apple_tokens.client_kind: which Apple client id issued a stored token, so deletion revokes it with the
-- same one. One row per user and kind, native by default, and still out of every client's reach.
begin;

create extension if not exists pgtap with schema extensions;

select plan(10);

select col_type_is('public', 'apple_tokens', 'client_kind', 'text', 'client_kind is text');
select col_not_null('public', 'apple_tokens', 'client_kind', 'client_kind is never null');
select col_is_pk(
  'public', 'apple_tokens', array['user_id', 'client_kind'],
  'the key is the user and the kind, so an iPhone and an Android sign-in each keep their token'
);

insert into auth.users (id, email)
values ('33333333-3333-3333-3333-333333333333', 'client-kind@example.com');

insert into public.apple_tokens (user_id, refresh_token)
values ('33333333-3333-3333-3333-333333333333', 'native-token');
select is(
  (select client_kind from public.apple_tokens where user_id = '33333333-3333-3333-3333-333333333333'),
  'native',
  'a row written without a kind is native, as every row before Android''s web sign-in'
);

select lives_ok(
  $$ insert into public.apple_tokens (user_id, refresh_token, client_kind)
     values ('33333333-3333-3333-3333-333333333333', 'web-token', 'web') $$,
  'the same user keeps a web token beside the native one'
);
select throws_ok(
  $$ insert into public.apple_tokens (user_id, refresh_token, client_kind)
     values ('33333333-3333-3333-3333-333333333333', 'second-web-token', 'web') $$,
  '23505',
  null,
  'but only one per kind: a new sign-in on the same platform replaces it (the functions upsert)'
);
select throws_ok(
  $$ insert into public.apple_tokens (user_id, refresh_token, client_kind)
     values ('33333333-3333-3333-3333-333333333333', 'android-token', 'android') $$,
  '23514',
  null,
  'any other kind is refused, so deletion never meets one it has no client id for'
);

select ok(
  not has_column_privilege('anon', 'public.apple_tokens', 'client_kind', 'SELECT')
    and not has_column_privilege('authenticated', 'public.apple_tokens', 'client_kind', 'SELECT'),
  'the new column has no client grant either'
);

delete from auth.users where id = '33333333-3333-3333-3333-333333333333';
select is(
  (select count(*)::int from public.apple_tokens where user_id = '33333333-3333-3333-3333-333333333333'),
  0,
  'deleting the user removes both rows'
);

-- A hosted table from before this migration: one native row per user under the old `user_id` key.
select is(
  (select count(*)::int from public.apple_tokens a
   join public.apple_tokens b on a.user_id = b.user_id and a.client_kind = b.client_kind and a.ctid <> b.ctid),
  0,
  'no user and kind appears twice'
);

select * from finish();
rollback;
