-- The color palette's season (docs/database.md#publicprofiles): one of 12, set by the app's quiz. Nothing
-- else about it is stored: no answers, no selfie samples. The profile's own RLS and grants cover the column.
create type public.color_season as enum (
  'light_spring',
  'warm_spring',
  'bright_spring',
  'light_summer',
  'cool_summer',
  'soft_summer',
  'soft_autumn',
  'warm_autumn',
  'deep_autumn',
  'deep_winter',
  'cool_winter',
  'bright_winter'
);

alter table public.profiles add column color_season public.color_season;
