-- Every table in public and its exact policy set, and the garments bucket's. A table added later fails
-- tables_are() until it's listed here with its policies, so no table skips the review household mode made
-- (docs/database.md#the-policy-inventory). Only garments and their photos are readable by anyone but the
-- owner: a household member's shared ones.
begin;

create extension if not exists pgtap with schema extensions;

select plan(37);

select tables_are(
  'public',
  array['app_config', 'apple_tokens', 'challenges', 'client_error_drops', 'client_errors', 'dismissed_outfits', 'for_you_cache', 'garments', 'household_invites', 'household_join_attempts', 'household_members', 'households', 'lucky_cache', 'outfit_items', 'outfits', 'planned_outfits', 'poll_options', 'poll_salts', 'poll_votes', 'polls', 'profiles', 'push_claim_starts', 'push_claims', 'push_tokens', 'quota_limits', 'rating_cache', 'saved_trips', 'trip_cache', 'usage_counters', 'wears', 'weather_cache', 'wishlist_items']::name[],
  'public holds exactly these tables'
);

select is(
  array(select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity order by 1),
  array[]::text[],
  'RLS is on for every table in public'
);
select is(
  array(select tablename || '.' || policyname from pg_policies where schemaname = 'public' and roles <> array['authenticated']::name[] order by 1),
  array[]::text[],
  'every policy in public is for signed-in users only'
);
select is(
  array(select tablename || '.' || policyname from pg_policies
        where schemaname = 'public' and coalesce(qual, '') || coalesce(with_check, '') not like '%auth.uid()%' order by 1),
  array[]::text[],
  'every policy in public is scoped to the caller'
);

select policies_are('public', 'app_config', array[]::name[], 'app_config: no policies (RPCs or the service role only)');
select policies_are('public', 'apple_tokens', array[]::name[], 'apple_tokens: no policies (RPCs or the service role only)');
select policies_are('public', 'challenges', array['challenges_insert_own', 'challenges_select_own', 'challenges_update_own']::name[], 'challenges: its own rows');
select policies_are('public', 'client_error_drops', array[]::name[], 'client_error_drops: no policies (RPCs or the service role only)');
select policies_are('public', 'client_errors', array[]::name[], 'client_errors: no policies (RPCs or the service role only)');
select policies_are('public', 'dismissed_outfits', array['dismissed_outfits_delete_own', 'dismissed_outfits_insert_own', 'dismissed_outfits_select_own']::name[], 'dismissed_outfits: its own rows');
select policies_are('public', 'for_you_cache', array[]::name[], 'for_you_cache: no policies (RPCs or the service role only)');
select policies_are('public', 'garments', array['garments_delete_own', 'garments_insert_own', 'garments_select_own_or_household', 'garments_update_own']::name[], 'garments: own rows, plus a household member''s shared ones to read');
select policies_are('public', 'household_invites', array[]::name[], 'household_invites: no policies (RPCs or the service role only)');
select policies_are('public', 'household_join_attempts', array[]::name[], 'household_join_attempts: no policies (RPCs or the service role only)');
select policies_are('public', 'household_members', array[]::name[], 'household_members: no policies (RPCs or the service role only)');
select policies_are('public', 'households', array[]::name[], 'households: no policies (RPCs or the service role only)');
select policies_are('public', 'lucky_cache', array[]::name[], 'lucky_cache: no policies (RPCs or the service role only)');
select policies_are('public', 'outfit_items', array['outfit_items_insert_own', 'outfit_items_select_own']::name[], 'outfit_items: its own rows');
select policies_are('public', 'outfits', array['outfits_delete_saved_own', 'outfits_insert_own', 'outfits_select_own', 'outfits_update_saved_own']::name[], 'outfits: its own rows');
select policies_are('public', 'planned_outfits', array['planned_outfits_delete_own', 'planned_outfits_insert_own', 'planned_outfits_select_own', 'planned_outfits_update_own']::name[], 'planned_outfits: its own rows');
select policies_are('public', 'poll_options', array['poll_options_select_own']::name[], 'poll_options: its own rows');
select policies_are('public', 'poll_salts', array[]::name[], 'poll_salts: no policies (RPCs or the service role only)');
select policies_are('public', 'poll_votes', array[]::name[], 'poll_votes: no policies (RPCs or the service role only)');
select policies_are('public', 'polls', array['polls_delete_own', 'polls_select_own', 'polls_update_own']::name[], 'polls: its own rows');
select policies_are('public', 'profiles', array['profiles_select_own', 'profiles_update_own']::name[], 'profiles: its own rows');
select policies_are('public', 'push_claim_starts', array[]::name[], 'push_claim_starts: no policies (RPCs or the service role only)');
select policies_are('public', 'push_claims', array[]::name[], 'push_claims: no policies (RPCs or the service role only)');
select policies_are('public', 'push_tokens', array['push_tokens_delete_own', 'push_tokens_select_own']::name[], 'push_tokens: its own rows');
select policies_are('public', 'quota_limits', array[]::name[], 'quota_limits: no policies (RPCs or the service role only)');
select policies_are('public', 'rating_cache', array[]::name[], 'rating_cache: no policies (RPCs or the service role only)');
select policies_are('public', 'saved_trips', array['saved_trips_delete_own', 'saved_trips_insert_own', 'saved_trips_select_own']::name[], 'saved_trips: its own rows');
select policies_are('public', 'trip_cache', array[]::name[], 'trip_cache: no policies (RPCs or the service role only)');
select policies_are('public', 'usage_counters', array[]::name[], 'usage_counters: no policies (RPCs or the service role only)');
select policies_are('public', 'wears', array['wears_delete_own', 'wears_insert_own', 'wears_select_own', 'wears_update_own']::name[], 'wears: its own rows');
select policies_are('public', 'weather_cache', array[]::name[], 'weather_cache: no policies (RPCs or the service role only)');
select policies_are('public', 'wishlist_items', array['wishlist_items_delete_own', 'wishlist_items_insert_own', 'wishlist_items_select_own', 'wishlist_items_update_own']::name[], 'wishlist_items: its own rows');

select policies_are(
  'storage',
  'objects',
  array['garments_delete_own', 'garments_insert_own', 'garments_select_readable', 'garments_update_own']::name[],
  'the garments bucket: the owner writes, and reads go through can_read_photo()'
);

select * from finish();

rollback;
