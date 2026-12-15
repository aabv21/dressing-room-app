-- Every table in public and its exact policy set and bodies, the garments bucket's, and every security-definer
-- function a signed-in user may call. A table, a policy change or a definer RPC added later fails here until it's
-- reviewed and listed, so nothing skips the review household mode made (docs/database.md#the-policy-inventory).
-- Only garments and their photos are readable by anyone but the owner: a household member's shared ones.
begin;

create extension if not exists pgtap with schema extensions;

select plan(39);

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

-- Each policy's body, not only its name: a widened `using` or `with check` changes its hash. The hash comes first,
-- so a secret scanner doesn't read `push_tokens…:<hash>` as a token's value.
select is(
  array(
    select md5(concat_ws('|', permissive, array_to_string(roles, ','), cmd, coalesce(qual, ''), coalesce(with_check, '')))
      || ' ' || schemaname || '.' || tablename || '.' || policyname
    from pg_policies
    where schemaname = 'public' or (schemaname = 'storage' and tablename = 'objects' and policyname like 'garments%')
    order by schemaname, tablename, policyname
  ),
  array[
    '0dbbdd26ddb3d909624e1e5c0915069c public.challenges.challenges_insert_own',
    'b4f3e2a72d2d2e250b7e34e3347b5727 public.challenges.challenges_select_own',
    '2626af48c417303d50c0e7c0b2f4b295 public.challenges.challenges_update_own',
    '2d6a31db5e957700f1c3e978536a997d public.dismissed_outfits.dismissed_outfits_delete_own',
    '0dbbdd26ddb3d909624e1e5c0915069c public.dismissed_outfits.dismissed_outfits_insert_own',
    'b4f3e2a72d2d2e250b7e34e3347b5727 public.dismissed_outfits.dismissed_outfits_select_own',
    '2d6a31db5e957700f1c3e978536a997d public.garments.garments_delete_own',
    '0dbbdd26ddb3d909624e1e5c0915069c public.garments.garments_insert_own',
    '800469c1a528af721adc7d37f796dfa8 public.garments.garments_select_own_or_household',
    '2626af48c417303d50c0e7c0b2f4b295 public.garments.garments_update_own',
    '0212f150aa1d3b7d20cf24feaef2d868 public.outfit_items.outfit_items_insert_own',
    '48807c47650c7b42b25be104449bc215 public.outfit_items.outfit_items_select_own',
    '710cd19029b5d8b8ab14bf9a7202b6ec public.outfits.outfits_delete_saved_own',
    '0dbbdd26ddb3d909624e1e5c0915069c public.outfits.outfits_insert_own',
    'b4f3e2a72d2d2e250b7e34e3347b5727 public.outfits.outfits_select_own',
    '78a51213914fea033fb30c7fbb2a16dd public.outfits.outfits_update_saved_own',
    '2d6a31db5e957700f1c3e978536a997d public.planned_outfits.planned_outfits_delete_own',
    'd70688b37f2bd73ff86be5d86db04548 public.planned_outfits.planned_outfits_insert_own',
    'b4f3e2a72d2d2e250b7e34e3347b5727 public.planned_outfits.planned_outfits_select_own',
    'c58c67bd71b82f027b9e18314e2e53bc public.planned_outfits.planned_outfits_update_own',
    '710044463f6ada78ed2e2db4e46045f9 public.poll_options.poll_options_select_own',
    '2d6a31db5e957700f1c3e978536a997d public.polls.polls_delete_own',
    'b4f3e2a72d2d2e250b7e34e3347b5727 public.polls.polls_select_own',
    '2626af48c417303d50c0e7c0b2f4b295 public.polls.polls_update_own',
    'b4f3e2a72d2d2e250b7e34e3347b5727 public.profiles.profiles_select_own',
    '2626af48c417303d50c0e7c0b2f4b295 public.profiles.profiles_update_own',
    '2d6a31db5e957700f1c3e978536a997d public.push_tokens.push_tokens_delete_own',
    'b4f3e2a72d2d2e250b7e34e3347b5727 public.push_tokens.push_tokens_select_own',
    '2d6a31db5e957700f1c3e978536a997d public.saved_trips.saved_trips_delete_own',
    '0dbbdd26ddb3d909624e1e5c0915069c public.saved_trips.saved_trips_insert_own',
    'b4f3e2a72d2d2e250b7e34e3347b5727 public.saved_trips.saved_trips_select_own',
    '2d6a31db5e957700f1c3e978536a997d public.wears.wears_delete_own',
    'e65beafec620585a7f517efc533c5b7b public.wears.wears_insert_own',
    'b4f3e2a72d2d2e250b7e34e3347b5727 public.wears.wears_select_own',
    '2626af48c417303d50c0e7c0b2f4b295 public.wears.wears_update_own',
    '2d6a31db5e957700f1c3e978536a997d public.wishlist_items.wishlist_items_delete_own',
    '0dbbdd26ddb3d909624e1e5c0915069c public.wishlist_items.wishlist_items_insert_own',
    'b4f3e2a72d2d2e250b7e34e3347b5727 public.wishlist_items.wishlist_items_select_own',
    '2626af48c417303d50c0e7c0b2f4b295 public.wishlist_items.wishlist_items_update_own',
    '9e2f7ebc4fcec22a9e414dfe2a66e8c0 storage.objects.garments_delete_own',
    'f3b8725bd98e3642f3f241a849976b54 storage.objects.garments_insert_own',
    '4c4c5eeb55f74f12c0234b07491556e0 storage.objects.garments_select_readable',
    '2bf6eb08e65fc8a158d840357562b14b storage.objects.garments_update_own'
  ]::text[],
  'every policy''s body is the one reviewed'
);

-- A security-definer function runs past RLS, so each one a signed-in user can call is listed by name.
select is(
  array(
    select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')
    order by p.proname, pg_get_function_identity_arguments(p.oid)
  ),
  array[
    'public.can_read_photo(p_name text)',
    'public.create_household(p_name text, p_display_name text)',
    'public.create_household_invite()',
    'public.email_change_enabled()',
    'public.household_overview()',
    'public.household_peer(p_owner uuid)',
    'public.household_peer_ids()',
    'public.join_household(p_code text, p_display_name text)',
    'public.leave_household()',
    'public.lend_garment(p_garment_id uuid)',
    'public.min_app_version()',
    'public.public_app_config()',
    'public.quota_status(p_local_day date)',
    'public.register_push_token(p_token text, p_platform text, p_review_ready boolean, p_weekly boolean, p_device_secret text)',
    'public.remove_member(p_user_id uuid)',
    'public.report_client_error(p_message text, p_stack text, p_route text, p_app_version text, p_update_id text, p_platform text)',
    'public.return_garment(p_garment_id uuid)'
  ]::text[],
  'exactly these security-definer functions are callable by a signed-in user'
);

select * from finish();

rollback;
