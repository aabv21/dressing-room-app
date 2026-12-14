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

comment on type public.color_season is
  'A seasonal color palette, from light spring to bright winter; the app''s quiz picks one (a style convention, not a measurement).';

comment on column public.profiles.color_season is
  'The color palette''s season; null until the quiz. Neither the answers nor the selfie''s samples are stored.';
