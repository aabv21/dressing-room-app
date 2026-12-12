-- Which Apple client id a stored token belongs to: Apple revokes only with the id that issued it, the bundle
-- id (iOS) or the Services ID (Android's web sign-in) (docs/database.md#publicapple_tokens-plan-5).

alter table public.apple_tokens
  add column client_kind text not null default 'native',
  add constraint apple_tokens_client_kind_check check (client_kind in ('native', 'web'));

comment on column public.apple_tokens.client_kind is
  '''native'': issued to the bundle id (iOS). ''web'': issued to the Services ID (Android''s browser sign-in). '
  'delete-account revokes with the matching client id.';
