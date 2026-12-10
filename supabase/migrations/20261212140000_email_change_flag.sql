-- Whether the app offers "Change email": off until the owner has checked that the hosted Auth refuses a
-- change confirmed by the new address's code alone (docs/owner-runbook.md#2-hosted-project).

alter table public.app_config
  add column email_change_enabled boolean not null default false;

comment on column public.app_config.email_change_enabled is
  'True once the hosted Auth needs a code from the current address too ("Confirm email" and "Secure '
  'email change" on, checked); until then the app shows no "Change email". The owner sets it.';

-- Read like min_app_version(): app_config has no client grants, so a definer function answers the flag.
create function public.email_change_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce((select email_change_enabled from public.app_config), false) $$;

alter function public.email_change_enabled() owner to postgres;

comment on function public.email_change_enabled() is
  'app_config.email_change_enabled (false without a row); anon and authenticated may call it.';

revoke execute on function public.email_change_enabled() from public;
grant execute on function public.email_change_enabled() to anon, authenticated;
