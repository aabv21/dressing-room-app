-- apple_tokens.client_kind: which Apple client id issued a stored token, so deletion revokes it with the
-- same one. Native by default, only 'native' or 'web', and still out of every client's reach.
begin;

create extension if not exists pgtap with schema extensions;

select plan(6);

select col_type_is('public', 'apple_tokens', 'client_kind', 'text', 'client_kind is text');
select col_not_null('public', 'apple_tokens', 'client_kind', 'client_kind is never null');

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
  $$ update public.apple_tokens set client_kind = 'web' where user_id = '33333333-3333-3333-3333-333333333333' $$,
  'web is accepted'
);
select throws_ok(
  $$ update public.apple_tokens set client_kind = 'android' where user_id = '33333333-3333-3333-3333-333333333333' $$,
  '23514',
  null,
  'any other kind is refused, so deletion never meets one it has no client id for'
);

select ok(
  not has_column_privilege('anon', 'public.apple_tokens', 'client_kind', 'SELECT')
    and not has_column_privilege('authenticated', 'public.apple_tokens', 'client_kind', 'SELECT'),
  'the new column has no client grant either'
);

select * from finish();
rollback;
