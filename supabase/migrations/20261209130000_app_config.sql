-- The oldest app version the server still supports: one row the owner raises from the SQL editor, and
-- `min_app_version()`, which the app reads at launch to ask an older build to update.

-- public.app_config --------------------------------------------------------------------------------

-- `id` is always true, so the primary key allows exactly one row.
create table public.app_config (
  id boolean primary key default true,
  min_app_version text not null,
  constraint app_config_one_row check (id),
  constraint app_config_min_app_version_check check (min_app_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$')
);

comment on table public.app_config is
  'One row of app-wide settings: min_app_version, the oldest app version still supported (plain X.Y.Z). '
  'Read through min_app_version(); no client grants. The owner changes it in the SQL editor.';

-- 1.0.0 is the version every build so far reports, so no installed app is blocked until the owner
-- raises it (docs/owner-runbook.md).
insert into public.app_config (min_app_version) values ('1.0.0');

alter table public.app_config enable row level security;

revoke all on public.app_config from anon, authenticated;

-- public.min_app_version() --------------------------------------------------------------------------

-- Signed-out screens check it too, so anon may call it; it answers one public version string.
create function public.min_app_version()
returns text
language sql
stable
security definer
set search_path = ''
as $$ select min_app_version from public.app_config $$;

alter function public.min_app_version() owner to postgres;

comment on function public.min_app_version() is
  'The oldest app version still supported (app_config.min_app_version); anon and authenticated may call it.';

revoke execute on function public.min_app_version() from public;
grant execute on function public.min_app_version() to anon, authenticated;
