# Owner runbook

The steps that need the owner's accounts or hardware, in order, each with its status. Everything
else in this repo runs offline ([`testing.md`](testing.md)). Statuses are as of 2026-12-09; update a
step's status and date when it changes.

**Status words:** Done, Pending (not started or not finished), Blocked (waiting on someone else).

## Decisions on record

- **The app identity is final:** display name "Dressing Room", slug `dressing-room-app`, scheme
  `dressingroom`, bundle id and Android package `com.aabv21.dressingroom`.
- **Hosted project:** Supabase project ref `lkmolwiywnnmzmsarjmb`, free plan.
- **EAS project:** `@aabv211996/dressing-room-app` (`app.json`'s `owner` and `extra.eas.projectId`).
- **Email sender:** Brevo's SMTP relay, from `hello.aabv21@gmail.com` as "Dressing Room".
- **The family installs the Android preview APK** (EAS `preview` profile), which talks to the hosted
  project without Metro. From the first build with `expo-updates` on, JavaScript-only fixes reach it
  through EAS Update's `preview` channel ([Shipping a JS-only fix](#shipping-a-js-only-fix)).
- **Hosted secrets are set from an empty directory**, never from this repo (see
  [Setting a hosted secret](#setting-a-hosted-secret)).
- **Nothing is deployed before the owner merges:** migrations, functions, builds and EAS updates go
  out only from merged code.
- **The public pages live on this repo's GitHub Pages site,** `https://aabv21.github.io/dressing-room-app/`, with no
  custom domain: the sign-in check's page and the poll page. The poll page names the hosted project's URL itself, so
  moving to another project means editing `web/poll/index.html` (its CSP and its API) too.

## Setting a hosted secret

Never run `supabase secrets set` or `unset` for the hosted project from this repo. With
`supabase/config.toml` in the working directory, CLI 2.122.1 also pushed every
`[edge_runtime.secrets]` value: the local fake keys, the made-up `APPLE_*` ids and the
`host.docker.internal` mock URLs, which would send hosted Claude, Jev, Open-Meteo and Apple calls
nowhere. The version 3 docs don't say whether that changed, so the rule stays. Run it from an empty directory with the repo's binary, reading values with `read -s` so they
stay out of the shell history:

```bash
cd "$(mktemp -d)" && ~/…/dressing-room-app/node_modules/.bin/supabase secrets set \
  NAME=value --remote=lkmolwiywnnmzmsarjmb
```

Afterwards `secrets list` must show no `*_BASE_URL` or `OPEN_METEO_*` secret, and the `APPLE_*`
ids only once they're the real ones. With the base URLs unset, the functions call the real hosts
([`api.md`](api.md#outside-providers-and-their-local-mocks)).

## Changing the hosted project

`db push` applies every pending migration and can't apply one file, so run it only from a checkout that holds
exactly what's going out: a separate worktree at the merge commit, linked once with
`pnpm exec supabase link --project-ref lkmolwiywnnmzmsarjmb`. With CLI 3:

```bash
pnpm exec supabase db push --remote --dry-run      # read the list first; it asks nothing
pnpm exec supabase db push --remote                # asks; type y (Enter alone means no)
pnpm exec supabase functions deploy NAME --remote  # asks too
```

- **`--remote` is what reaches the hosted project.** Without it, `db push`, `db query`, `migration list` and
  the other database commands act on the local stack. Sections 2 and later were written for CLI 2, where
  `db push` alone meant the linked project: add `--remote` to them.
- **A script or an agent can't answer the question,** so the command stops and changes nothing. `--yes`
  answers it; use it only once the dry run has been read.
- Reads need no answer: `migration list --remote`, and `db query --read-only "select …" --remote`.

## 1. App name and bundle id

**Status: Done.** `com.aabv21.dressingroom` is final. Changing it now would mean redoing `eas
init`, the OAuth clients and the store records.

## 2. Hosted project

**Status (2026-12-22): every wave's migrations and functions are Done through wave 15 (2026-12-15), and APK 1.4.0 is out ([section 4](#4-eas-project-and-builds)); Pending: wave 11a's steps 4 and 5 (the sign-in check), wave 11b's steps 4.3 and 4.4, and wave 13e's GitHub Pages site and flag; Blocked on Apple enrollment: wave 11c's Apple steps. The live checks in section 5 are pending.**

- **Done.** Create the project, then `pnpm exec supabase login`,
  `pnpm exec supabase link --project-ref lkmolwiywnnmzmsarjmb`, `pnpm exec supabase db push` and
  `pnpm exec supabase functions deploy` (no name deploys all eight; each keeps its `verify_jwt` from
  `config.toml`, so `extract-attributes` stays `false` and the other seven `true`).
  `supabase/seed.sql` is local only.
- **Done.** Wave 1 (#45) is deployed: its migration `20261120120000_quota_local_day.sql` and the
  functions that send the local day to `consume_quota`.
- **Done (2026-11-22).** Wave 5a-2 (saved outfits and suggestion feedback): `db push` for
  `20261121120000_suggestion_feedback.sql`, then `functions deploy lucky-list for-you rate-outfit export-data`.
- **Done (2026-11-22).** Wave 5a-3 (price and cost per wear, stores by country, sharing an outfit
  image): `db push` for `20261121130000_garment_price.sql`, then `functions deploy export-data`.
- **Done (2026-11-22).** Wave 5a-4 (the daily reminder, listen and dictate): no migration or function;
  its native modules (`expo-notifications`, `expo-speech`, `expo-speech-recognition`) are in the
  final APK below.
- **Done (2026-11-22).** Wave 5b-1 (the outfit planner and trip packing): `db push` for
  `20261122120000_planner_trips.sql`, then `functions deploy trip-plan export-data`.
- **Done (2026-11-22).** Wave 5b-2 ("Should I buy it?"): `db push` for
  `20261123120000_buy_check_quota.sql`, then `functions deploy buy-check`.
- **Done (2026-11-22).** Wave 5b-3 ("Ask your stylist"): `db push` for
  `20261124120000_stylist_quota.sql`, then `functions deploy stylist`.
- **Done (2026-11-22).** Wave 5b-4 (server push notifications): `db push` for
  `20261125120000_push_notifications.sql`; the weekly summary's Vault values and function secret
  ([section 3](#3-secrets-keys-and-spend-caps)); `functions deploy weekly-summary push-unregister
  push-claim extract-attributes export-data`; and `select public.request_weekly_summary();` in the SQL
  editor answered 200. All 13 functions are deployed. Pushes reach phones only after the
  [Firebase step](#4-eas-project-and-builds) (Android) and APNs (iOS), both still pending.
- **Done (2026-12-10).** Wave 6a (crash reports, over-the-air updates, the minimum version): APK
  `5f5e7663` (1.2.0) from `d4951d8` and the policy republished on 2026-12-09; its two migrations
  pushed with wave 7a's on 2026-12-10. Step 2 stays optional:
  1. `pnpm exec supabase db push` for `20261209120000_client_errors.sql` (`client_errors`,
     `client_error_drops`, `report_client_error()` and `prune_expired_caches()` with their 30-day
     lines) and `20261209130000_app_config.sql` (`app_config` seeded `1.0.0` and
     `min_app_version()`). No function deploy and no new secret.
  2. Optional: `EXPO_PUBLIC_UPDATE_URL` in the EAS `preview` and `production` environments (plaintext,
     like the other `EXPO_PUBLIC_*` values) once a store listing exists; unset, "Update Dressing Room"
     opens the published privacy site.
  3. The new app build from `develop` (`pnpm dlx eas-cli@27 build -p android --profile preview`): the
     first with `expo-updates` and `expo-application`, both native, so no update can reach older
     APKs. It reports version 1.2.0.
  4. Republish both privacy policies ([section 8](#8-privacy-policy-and-store-forms)).

  Incompatible combinations:
  - The new app on the old schema: crash reports wait on the phone (the 10 newest) until the
    migration lands, the minimum-version check fails and so never blocks, and everything else works.
  - An old app on the new schema works: nothing it calls changed. Old builds never report crashes or
    check the minimum version.
- **Done (2026-12-09).** Wave 6b (first use and dead ends): `lucky-list` and `trip-plan` deployed
  from `111696e`, and EAS Update `b4c4e5e1` on the `preview` channel (runtime `11180815…`, the 1.2.0
  APK's fingerprint). No migration and no new secret.
  1. `pnpm exec supabase functions deploy lucky-list trip-plan`: their shared `userContext.ts` now
     reads every page of the dismissed outfits, and `lucky-list` ranks a list it made without weather
     again once the weather is back (15 minutes or more later). Before, a geocode timeout kept that
     list for the whole day; a located city's failed forecast was already kept for the degraded hour
     only, and while the weather still fails it still is. `rate-outfit`, `stylist` and
     `for-you` bundle the same `_shared` files but nothing they use changed, so they can wait for
     their next deploy.
  2. The app side is JavaScript only: once the wave 6a APK (the first with `expo-updates`) is
     installed, ship it with an EAS Update ([Shipping a JS-only fix](#shipping-a-js-only-fix));
     before that, it rides in that APK. No privacy-policy change: nothing new leaves the phone.

  The app and the functions don't depend on each other's version: an older `lucky-list` only keeps
  a list ranked after a geocode timeout for the day, as before.
- **Order for waves 7a and 7b: one at a time, 7b merged only after 7a is fully out.** 7a needs the app
  before the database, 7b the database before the app, and **`supabase db push` can't apply a single
  file: it applies every migration in the checkout that the project lacks.** So run it only from a
  checkout that holds exactly what is meant to go out (`git worktree add <folder> <commit>`, linked to
  the project), after reading the list `pnpm exec supabase db push --dry-run` prints.
  1. Merge 7a, with 7b not merged. Publish the EAS Update from 7a's merge commit.
  2. Once every phone runs it (opened online, then restarted from the banner it shows), `db push` from a
     checkout of that same commit. The dry run must list `20261210120000_laundry.sql` alone.
  3. Merge 7b. From a checkout of its merge commit: 7b's pre-check below, `db push` (the dry run must
     list `20261211120000_diary_build_detail.sql` alone), `functions deploy export-data`, and then the
     EAS Update.
  4. Republish the privacy policies ([section 8](#8-privacy-policy-and-store-forms)).

- **Done (2026-12-10).** Wave 7a (search, sort and bulk actions in the closet; the laundry): EAS
  Update `8adbd091` from `491b416`, then `db push` from that commit once the phones had it: steps 1 and 2 above; no function deploy and no new secret. The app goes first, the
  migration second: an old app on the new schema swaps Today away after a wear and moves pieces to the
  laundry silently.
  1. Get the 7a app code onto the phones: the wave 6a APK plus an EAS Update carrying 7a
     ([Shipping a JS-only fix](#shipping-a-js-only-fix)), or any build that includes 7a. The app side
     is JavaScript only, so no new build is needed once the wave 6a APK is installed. No
     privacy-policy change: the wash count and dates are closet state derived from wears the app
     already stores, and nothing new leaves the phone.
  2. Only then, `pnpm exec supabase db push` from a checkout of 7a's merge commit, so that
     `20261210120000_laundry.sql` is the only one it applies: the profile's
     `laundry_auto` and `wash_after_<slot>` columns (existing rows get the defaults), the garments'
     `wears_since_wash`, `washed_at`, `laundry_wear_id` and `count_from` (every count starts at 0 and
     counts from the push), `garment_slot()`, `wears_before_wash()`, the new `maintain_wear_counts()`
     and the `garments_track_laundry` trigger. From then on a wear moves an available garment to the
     laundry at its threshold, for every app version.

  Incompatible combinations:
  - The new app on the old schema (between steps 1 and 2): the closet's rows have no laundry columns,
    so no note shows; Profile's Laundry shows "Never" and the switch on, and a change there fails
    with the save error. Search, sort and the bulk actions work.
  - An old app on the new schema works, but it doesn't know the move: after "I'll wear it" the worn
    outfit's pieces may go to the laundry, so Today shows the next outfit, and there is no note or
    Laundry day (the garment detail still sets a garment available, which resets its count).
- **Done (2026-12-10).** Wave 7b (a past day and an outfit photo in the Diary, "Edit in Build" with
  "Save changes", and the garment detail's history, brand, size and notes): from `54508a1`, the
  pre-check (0), `db push`, `export-data`, EAS Update `17172156`, and the policy republished. Here the server goes first: the new app reads `wears.photo_updated_at`, calls `update_saved_outfit` and
  refuses an export without `wearPhotos`.
  1. The pre-check, in the SQL editor: the migration adds a check that no wear is dated in the future,
     and fails if a stored one is. This must answer 0:

     ```sql
     select count(*) from wears where worn_on > (created_at at time zone 'utc')::date + 1;
     ```

     Then `pnpm exec supabase db push` from a checkout of 7b's merge commit, for
     `20261211120000_diary_build_detail.sql`: `profiles.timezone` and `garments.counted_since`, the wear
     trigger counting a past day toward the laundry only from the day of the last wash in the user's
     zone, no wear dated after tomorrow (UTC), `wears.photo_updated_at` with its one-column update grant
     and policy, garments' `brand`, `size` and `notes`, and `update_saved_outfit()`.
  2. `pnpm exec supabase functions deploy export-data` (the outfit photos in the export).
     `delete-account` needs no deploy: it already removes everything under the user's folder, the
     outfit photos included. No new secret, and no Storage change: the bucket's policies cover the
     photos' new folder.
  3. The app side is JavaScript only (the camera and the gallery go through expo-image-picker, already
     in the wave 6a APK): ship it with an EAS Update ([Shipping a JS-only fix](#shipping-a-js-only-fix)).
     Its iOS camera and photo texts don't name the diary yet; say so when the iOS build is made.
  4. Republish both privacy policies ([section 8](#8-privacy-policy-and-store-forms)): the time zone, outfit photos,
     brand, size and notes.

  Incompatible combinations:
  - The new app on the old schema: the Diary and Stats can't load their wears (no
    `photo_updated_at`), and "Save changes" fails. Hence the server first.
  - The new app with the old `export-data`: the export fails until step 2.
  - A wave 7a app on the new schema and function works as before. It stores no time zone, so a wash's
    day is read at UTC−12 until that phone updates ([`database.md`](database.md#laundry)).
- **Done (2026-12-10), except step 3's Auth settings (owner).** Wave 7c (how many AI uses are left,
  saved-outfit names and the occasion filter, changing the password or email in the app, "More ideas"
  and the stylist's example questions): from `4c3f781`, `db push`, the pre-flight (`true`), the seven
  functions, EAS Update `9fd0a002`, and the policy republished. The server goes first again, and the functions before the app: the new functions call
  a `consume_quota` only 7c's first migration creates, and the new app calls `quota_status`,
  `email_change_enabled` and sends `p_name`/`p_occasion` to `save_outfit`.
  1. `pnpm exec supabase db push` from a checkout of 7c's merge commit, for
     `20261212120000_quota_status.sql` (`quota_limits` seeded with today's limits, `quota_day()`, the
     stored-limit `consume_quota`, `quota_status()`; the old `consume_quota` overloads stay, so the
     deployed functions keep working), `20261212130000_saved_outfit_names.sql` (`outfits.name` and
     `occasion`, their update grant and `outfits_update_saved_own`, and the new `save_outfit` and
     `update_saved_outfit`; older apps' calls still resolve) and `20261212140000_email_change_flag.sql`
     (`app_config.email_change_enabled`, false, and `email_change_enabled()`).
  2. Pre-flight, in the SQL editor; this must answer `true` before any function deploy:

     ```sql
     select to_regprocedure('public.consume_quota(uuid, public.quota_kind, date)') is not null;
     ```

     Then `pnpm exec supabase functions deploy rate-outfit lucky-list for-you trip-plan buy-check
     stylist extract-attributes`: each now sends no limit. No new secret. Then the old overloads are
     unused; a later migration drops them.
  3. The hosted Auth settings, in the dashboard (Authentication → Sign In / Providers → Email, and
     Emails → Templates):
     - **Secure password change** on (recommended): a session over 24 hours old then gets the
       6-digit reauthentication step before a new password. A change signs the account's other
       phones out at their next refresh either way.
     - **Email OTP length** 6, the last field of the Email panel (the code screens take 6 digits; the dashboard's
       default is 8, and it was sending 8 until 2026-12-22: wave 11b's "What happened" below).
     - Templates: paste **Change Email Address** (subject `Your Dressing Room code to change your
       email`, body `supabase/templates/email_change.html`) and **Reauthentication** (subject `Your
       Dressing Room confirmation code`, body `supabase/templates/reauthentication.html`). Without
       them, the email change mail holds a link instead of a code: clicking it still confirms the
       change, and Profile shows it on the next visit, but the app's code field can't use it.
     - **Blocking gate for "Change email".** `app_config.email_change_enabled` stays `false`, and the
       app shows no "Change email" row, until all three hold:
       1. **Confirm email** is ON. The app's sign-up code (wave 11b, below) must be on every phone first,
          with APK 1.4.0; wave 11b's step 4 turns it on and then comes back here. It is on (seen 2026-12-21).
       2. **Secure email change** is ON.
       3. A test on the hosted project refuses the new address's code alone: change a test
          account's email, enter only the code sent to the new address, and see "One confirmed…"
          rather than the change finishing; then the current address's code finishes it.

       Only then, in the SQL editor:

       ```sql
       update app_config set email_change_enabled = true;
       ```

       While Auth auto-confirms, the new address's code alone finishes a change, so anyone holding
       an unlocked phone could take the account ([`red-team.md`](red-team.md#parked)).
  4. The app side is JavaScript only (no new native module or `app.json` change): ship it with an EAS
     Update ([Shipping a JS-only fix](#shipping-a-js-only-fix)) on the wave 6a APK.
  5. Republish both privacy policies ([section 8](#8-privacy-policy-and-store-forms)): a saved
     outfit's name. The quota status and the account changes store nothing new.

  Incompatible combinations:
  - The new functions on the old schema (step 2 before step 1): extraction marks every upload
    `failed`, and the other six answer 500. Hence the pre-flight check.
  - The new app on the old schema: Saved, the planner's saved picker and the garment detail's saved
    outfits fail to load (the list asks for `name` and `occasion`); Profile's "Daily AI uses" says it
    couldn't load and no entry point shows a count; Save fails. Hence the server first.
  - An older app on the new schema and functions works as before; its saved outfits have no name.
- **Done (2026-12-10).** Wave 8a (add a garment from a store link, a cropped screenshot or Android's
  share sheet): from `a2b3960`, `db push`, the pre-flight (20), `import-link`, the 1.3.0 APK (EAS build
  `c67fbe93`) and the policy republished. The database goes first, then the function, then the app; and
  this one needs **a new APK**, not an EAS Update: the share sheet's intent filters and the
  `modules/share-intent` module are native, so the fingerprint changes.
  1. `pnpm exec supabase db push` from a checkout of 8a's merge commit; the dry run must list
     `20261213120000_link_import_quota_kind.sql` (the `link_import` quota kind, alone, since a new enum
     value can't be used in its own transaction) and `20261213120100_link_import.sql` (its limit, 20 a
     day, in `quota_limits`, and `grant insert (price, currency, brand, notes)` on `garments`).
  2. Pre-flight, in the SQL editor; this must answer `20` before the deploy:

     ```sql
     select daily_limit from quota_limits where kind = 'link_import';
     ```

     Then `pnpm exec supabase functions deploy import-link` (`verify_jwt = true` from `config.toml`).
     It needs no secret: only the `SUPABASE_*` values the runtime injects. No other function changes
     behavior (`extract-attributes` only moved a helper into `_shared/base64.ts`; it can wait for its
     next deploy). Check: from the new app, "Add from…" → "A store link" with a real product page.
  3. The new APK (`pnpm dlx eas-cli@27 build -p android --profile preview`, [section 4](#4-eas-project-and-builds)),
     installed by the family over the previous one. Then sharing a link or an image from a browser,
     a store's app or the gallery to Dressing Room opens the add flow. iOS has no share extension yet.
  4. Republish both privacy policies ([section 8](#8-privacy-policy-and-store-forms)): links are
     fetched by the app's server, the page and the link aren't kept, the photo is stored like any
     garment photo, and a shared link or image is used only to add that garment.

  Incompatible combinations:
  - The function before the migrations (step 2 before step 1): every link answers 500 (the
    `link_import` kind doesn't exist yet, so the quota call errors). Hence the pre-flight check.
  - The new app on the old schema: a link import answers 500, and a garment added from a link or a
    screenshot that carries a price, brand or name fails its commit with `42501` (no insert grant on
    those columns), retries 8 times and shows as failed; "Retry" works once step 1 is done.
  - An older app on the new schema and function works as before: it never calls `import-link`, and
    without the module a share to the app isn't offered at all.
  - The 8a APK changes the native fingerprint, so once 8a merges, every later `eas update` reaches only
    phones with the 8a APK; a phone still on an older APK keeps its last update until the new APK is
    installed.
- **Done (2026-12-10).** Wave 8b (the wishlist, "Sell it" and the duplicate note in Review): `db push`, the
  pre-flight (10 and `wishlist_items`) and the three functions, with the app in wave 8c's update. The database goes first,
  then the functions, then the app. It adds no native code and doesn't touch `app.json`, so it ships as **an EAS
  Update on the 8a APK**. No native change (a native module or dependency, or a native `app.json` setting) may merge
  between the 8a APK's build and 8b's update: the fingerprint would change and the update would reach no phone.
  1. `pnpm exec supabase db push` from a checkout of 8b's merge commit; the dry run must list
     `20261214120000_resale_draft_quota_kind.sql` and `20261214120100_wishlist_resale.sql` (`wishlist_items`,
     the `resale_draft` limit, `garments.sold`, and garments inserted with their attributes).
  2. Pre-flight, in the SQL editor; this must answer `10` and `wishlist_items`:

     ```sql
     select daily_limit, to_regclass('public.wishlist_items') from quota_limits where kind = 'resale_draft';
     ```

     Then `pnpm exec supabase functions deploy buy-check resale-draft export-data`. They need no new secret.
     `stylist` only moved a helper into `_shared/plainText.ts`; it can wait for its next deploy.
  3. The EAS Update ([Shipping a JS-only fix](#shipping-a-js-only-fix)). Check on the phone: save a check, "Check
     again", "I bought it" (the garment reaches Review already filled in), then "Sell it" on a piece, with each
     resale site opening.
  4. Republish both privacy policies ([section 8](#8-privacy-policy-and-store-forms)).

  Incompatible combinations:
  - The new functions on the old schema: `export-data` answers 500 for everyone and `resale-draft` always; a
    photo check still works. Hence the pre-flight check.
  - The new app on the old schema: the wishlist doesn't load or save, and "Mark as sold" fails. On the old
    functions: "Check again" and "Write the listing" fail.
  - An older app on the new schema and functions works as before: a sold piece shows there as donated, and
    restoring it clears the flag.
- **Done (2026-12-10), except step 2.** Wave 8c (the monthly and yearly recap): EAS Update `0a1ca059` from `a5c3a4a`
  ships 8b and 8c to the 1.3.0 APK, and the policies are republished. **An EAS Update only**, after 8b's steps above. It has no
  migration, function, secret or native change.
  1. The EAS Update from 8c's merge commit ([Shipping a JS-only fix](#shipping-a-js-only-fix)), once 8b's
     database and functions are live: the same bundle carries 8b's screens. If both are merged by then, one update ships both.
  2. Check it on the phone ([section 5](#5-live-checks-on-the-phone)).
  3. Republish both privacy policies ([section 8](#8-privacy-policy-and-store-forms)); once for 8b and 8c if they ship together.
- **Done (2026-12-11).** Wave 9 (small fixes): no migration, secret or native change. The functions and the app
  don't depend on each other's version, so either may go first.
  1. `pnpm exec supabase functions deploy lucky-list rate-outfit stylist for-you --remote` from the merge commit: their
     shared `userContext.ts` now reuses a typed city's coordinates from its newest cached weather hour instead of
     geocoding it every hour (the weather) or every request (For you's season). The other functions bundle the
     file but use nothing that changed.
  2. The EAS Update to the 1.3.0 APK ([Shipping a JS-only fix](#shipping-a-js-only-fix)): the Diary keeps its
     offline year, the rating's "Missing something?" skips owned pieces, and sign-up says "Too many emails sent"
     past the hourly cap. No privacy-policy change: nothing new leaves the phone.
- **Done (2026-12-11).** Wave 10c (refactor and theme plumbing): all fifteen functions redeployed from `2aefb69` with
  `--remote`, and EAS Update android group `b04b788f` on runtime `ccf60d38`. No migration, secret or native change, and
  nothing the app or the functions do changes, so either may go first.
  1. `pnpm exec supabase functions deploy apple-token buy-check delete-account export-data extract-attributes for-you
     import-link lucky-list push-claim push-unregister rate-outfit resale-draft stylist trip-plan weekly-summary --remote`
     from the merge commit. Every function's bundle changed: `_shared/userContext.ts` was split into `rest.ts`,
     `closetData.ts`, `quota.ts`, `resultCache.ts` and `providers.ts`, and the rest of it moved into `weather.ts`,
     `rating.ts`, `guards.ts` and `http.ts`. The deployed functions behave the same either way. Deploy before the next
     wave's function changes, so that wave's deploy carries only its own change.
  2. The EAS Update to the 1.3.0 APK ([Shipping a JS-only fix](#shipping-a-js-only-fix)). The stylesheets now go through
     the theme hooks and Today's parts moved to `src/outfits/today/`, with nothing visible changed. On the phone, check
     that Today, the closet grid, the Diary calendar and a bottom sheet look as before. No privacy-policy change.
- **Nothing to deploy.** Wave 10b (the Maestro flows in CI): no migration, function, secret or native change. Its one
  app change, Android's e2e launch link in `src/lib/e2eLaunch.ts`, acts only in a dev build, so the next EAS Update
  carries it with no check of its own. The optional required-check step is in [section 9](#9-end-to-end-flows).
- **Nothing to deploy.** The brand font (Plus Jakarta Sans on titles, big numbers and the main buttons): no migration,
  function or secret. The `expo-font` plugin in `app.json` is native, so it ships with APK 1.4.0, never an EAS Update to
  1.3.0 ([`native-config.md`](native-config.md#fonts)); check it on the phone then ([section 5](#5-live-checks-on-the-phone)).
- **Done (2026-12-15); Pending: step 3's check on the phone.** Wave 10a (the export as a ZIP with its photos, and "Import a closet"): a migration,
  `export-data` and a native module. **From this merge on, no EAS Update reaches the 1.3.0 APK:** `expo-document-picker`
  changes the native fingerprint on purpose, so 10a's app side, and every JavaScript change merged after it, ships in APK
  1.4.0 at the end of the third pass. The database goes out after the merge; the function waits for the APK.
  1. After the merge, from a checkout of 10a's merge commit, `pnpm exec supabase db push --remote --dry-run`, which must list
     `20261215120000_closet_import.sql` alone, then `pnpm exec supabase db push --remote`: `source_id` on `garments`
     and `outfits` with their per-user unique indexes, the garments insert grant on `source_id`, `size`, `status`,
     `sold`, `suggest`, `reviewed_at` and `created_at`, and the `garments_imported_extraction` trigger (an imported
     garment never asks for a reading).
  2. **Not now:** `pnpm exec supabase functions deploy export-data --remote` (photo links signed for one hour instead of
     7 days) goes out the same day as the APK 1.4.0 rollout and the policy republish (step 4). Before that, the 1.3.0
     app's JSON export would get one-hour links while the published policy still says 7 days. The 1.4.0 app works with
     the old function too: it downloads the photos at once. No new secret.
     **What happened:** the function went out early, on 2026-12-14 with wave 13c's deploy, a day before the APK and
     the policy republish (2026-12-15). For that day a 1.3.0 app's JSON export got one-hour links while the published
     policy still said 7 days.
  3. No EAS Update for 10a: the ZIP export and the import arrive with APK 1.4.0 ([section 4](#4-eas-project-and-builds)).
     Check on the phone then: export a closet with photos, import it into a test account (the counts, the photos, the
     diary's wear counts, and Review only for pieces the original never had read), and import it again (nothing added).
  4. The privacy policies changed ("Your choices: export and deletion": photo files in the export, the import). Publish
     both once with the rest of the third pass ([section 8](#8-privacy-policy-and-store-forms)), not now, and deploy
     `export-data` with them.
  5. No rush: `buy-check` bundles `_shared/savedAttributes.ts`, whose text changed (the import reads a garment's
     attributes through it) with the same behavior. It goes out with the next functions deploy; no other function
     bundles that file.

  Incompatible combinations:
  - The 1.3.0 app with the new function: its JSON export works, but its photo links expire after one hour, which the
    published policy only says from the republish on. Hence the function with the APK and the policy.
  - A 1.4.0 app on the old schema: the import's first garment insert fails (no `source_id`, no grant) and the import
    says it couldn't finish; the export works. Hence the database first.
  - An older app on the new schema works as before: the new columns are null for everything it writes.
- **Done (2026-12-12): step 1; Pending: steps 4 and 5.** Wave 11a (the sign-in check: Cloudflare Turnstile before a password sign-in, a sign-up and
  each reset code, shipped off): a migration, a native module (`react-native-webview`) and a new workflow, `pages.yml`,
  which publishes `web/` to GitHub Pages. Nothing changes for anyone until step 5.5. The order matters: with Auth's
  CAPTCHA on, every password sign-in, sign-up and reset code without a token is refused, and APK 1.3.0 sends none.
  1. After the merge, from a checkout of 11a's merge commit, `pnpm exec supabase db push --remote --dry-run`, which must list
     `20261216120000_public_app_config.sql` alone (if it also lists 10a's `20261215120000_closet_import.sql`, push 10a
     first, from its own merge commit), then `pnpm exec supabase db push --remote`: six columns on `app_config`
     (`captcha_site_key`, null, and five flags, false) and `public_app_config()`. The 1.3.0 app never reads them.
  2. No function deploy: no function changed. No new secret.
  3. No EAS Update: `react-native-webview` is native, so the check reaches phones only with APK 1.4.0
     ([section 4](#4-eas-project-and-builds)) at the end of the third pass; no EAS Update reaches 1.3.0 since 10a anyway.
  4. Still to do. Release v1.4.0 (2026-12-23) carried `web/` to `main` with Pages off, so its `pages.yml` run failed
     and nothing was published; nothing else depends on it while the flags are off. From the next release on, a run
     with Pages off passes with a "Pages is off" notice and still publishes nothing. In the GitHub repository,
     Settings → Pages → Build and deployment → Source: "GitHub Actions" (once), then Actions → Pages → Run workflow on
     `main`. Then Settings → Environments → `github-pages` → Deployment branches: `main` only (the default). Never
     add a custom domain to the `aabv21.github.io` user site: it would redirect `/dressing-room-app/` (a 301) to a
     host the app's
     allowlist blocks and the Turnstile widget doesn't list; change `CAPTCHA_PAGE_URL` and `SITE`
     (`src/auth/captcha/captchaPage.ts`) and the widget's hostname first.
  5. The owner-only steps, strictly in this order, once APK 1.4.0 exists:
     1. APK 1.4.0 on every phone, the family's and yours (Profile → About shows the version).
     2. `update public.app_config set min_app_version = '1.4.0';` in the SQL editor
        ([Raising the minimum version](#raising-the-minimum-version)): a phone left on 1.3.0 then shows "Update Dressing
        Room" instead of failing to sign in later.
     3. The page live: the release from step 4 has run `pages.yml` on `main` (to republish without a change, Actions →
        Pages → Run workflow on `main`). Check in a browser that
        `https://aabv21.github.io/dressing-room-app/captcha.html?sitekey=1x00000000000000000000AA&theme=light` shows
        the widget marked "For testing only" (Cloudflare's always-pass test key works on any hostname).
     4. A free Cloudflare account, then Turnstile → Add widget: name "Dressing Room sign-in", hostname
        `aabv21.github.io` only (no `localhost`), Widget Mode "Managed", pre-clearance off. Keep the site key and the
        secret key.
     5. `update public.app_config set captcha_site_key = '<the site key>';` in the SQL editor: the **site** key, never
        the secret, since anyone can read it through `public_app_config()`. Harmless while Auth's CAPTCHA is off: the
        check shows and passes, and Auth ignores its token. On a 1.4.0 phone, sign out and sign in with your password:
        "One quick check" appears and usually passes without a tap. A key the column's check refuses (a trailing space,
        say) fails here, before anything depends on it. Once wave 13e's `poll-public` is deployed, the site key also
        shows the poll page's check, so set `TURNSTILE_SECRET_KEY` first, in the same sitting
        ([Polls by link](#polls-by-link), step 5).
     6. Supabase dashboard → Authentication → Attack Protection: CAPTCHA protection on, provider Cloudflare Turnstile,
        the **secret** key, Save. Then, on a 1.4.0 phone: sign out, sign in with your password, ask for a reset code,
        create a throwaway account and delete it. Google sign-in shows no check.

  **Warning:** the reverse order is the dangerous one. Auth's CAPTCHA on while `captcha_site_key` is still null breaks
  every password sign-in, sign-up and reset code: the app sends no token, reads the config once more, finds no key and
  says "The check didn't go through". Google, Apple and phones already signed in keep working. The way out is setting
  the key, or CAPTCHA off again.

  To turn it off (GitHub Pages or Cloudflare down for long): CAPTCHA off in Attack Protection first, then
  `update public.app_config set captcha_site_key = null;`.

  The privacy policies changed: Cloudflare (Turnstile) and GitHub (Pages) as processors while the check is on. Publish
  both with the rest of the third pass ([section 8](#8-privacy-policy-and-store-forms)), before step 5.5, when the check
  first shows.

  Owner question 6, a free Cloudflare account for Turnstile, is still open. Without one, the fallback is hCaptcha, which
  also needs a free account and changes `web/captcha.html` and the Auth setting, not the app.

  Incompatible combinations:
  - APK 1.3.0 with CAPTCHA on: no password sign-in, sign-up or reset code. Hence steps 5.1 and 5.2 first.
  - A 1.4.0 app with the key set before the page is published: the sheet says "The check didn't load" (a 404) with Try
    again. Hence step 5.3 before 5.5.
  - A 1.4.0 app on the old schema (before step 1): `public_app_config()` is missing, which reads as no key, so no check.
- **Done: steps 4.1 and 4.2 (by 2026-12-21) and step 4.3's throwaway sign-up (2026-12-22); Pending: step 4.3's password sign-in on a real phone and step 4.4.** Wave 11b (a new email account confirms its address with a 6-digit code, then "Change
  email" can open): JavaScript only, plus the local `config.toml` (confirmations on), a new email template
  (`supabase/templates/confirmation.html`) and the Maestro flows. Nothing changes for anyone until step 4.1. The order
  matters: with "Confirm email" on, sign-up answers no session, and APK 1.3.0 has no code screen.
  1. No migration, no function deploy, no new secret.
  2. No EAS Update: no EAS Update reaches 1.3.0 since 10a, so the code screen arrives with APK 1.4.0
     ([section 4](#4-eas-project-and-builds)). Check on the phone then: sign up a throwaway address, find the code
     (spam too), enter it, onboard, and delete the account.
  3. The privacy policies changed in one place: Cloudflare's row also names asking for a new sign-up code (the same
     data). Publish both with the rest of the third pass ([section 8](#8-privacy-policy-and-store-forms)); Brevo
     already sends "confirmation and password-reset codes" there.
  4. The owner-only steps, strictly in this order, once APK 1.4.0 is on every phone and `min_app_version` is `1.4.0`
     (wave 11a's steps 5.1 and 5.2 above; once covers both waves):
     1. Supabase dashboard → Authentication → Sign In / Providers → Email: **Confirm email** on. Leave "Minimum
        interval between emails" at 60 s (the app's "Send a new code" waits that long), and check that **Email OTP
        length**, the panel's last field, says 6.
     2. Right after it, Authentication → Emails → Templates → **Confirm signup**: subject `Your Dressing Room sign-up
        code`, body `supabase/templates/confirmation.html`. Between 4.1 and 4.2 a sign-up gets Supabase's default
        email, a link the app can't open: the link still confirms the address and a password sign-in then works, but
        the code screen waits for a code that never comes. Pasting the template before 4.1 is just as safe, since
        nothing sends it while the switch is off.
     3. One hosted test account made before 4.1 (your own email account will do): sign out and sign in with its
        password. It must sign in as before; existing accounts were confirmed when Auth auto-confirmed them (read in
        Auth's source, not its docs). If it answers "Confirm your email" (the code screen), turn **Confirm email**
        off again and stop: that account's `email_confirmed_at` is empty. Then, on a 1.4.0 phone, create a throwaway
        account: the code screen, the email "Your Dressing Room sign-up code" with the code, the code, onboarding;
        delete the account after. Signing up again with the test account's address shows the code screen and sends
        no email, or, if the project auto-confirms phones (Providers → Phone → Confirm phone off), "That email is
        already in use."; both are fine.
     4. The three-step gate for "Change email" (the "Blocking gate" in wave 7c's step 3 above): its first condition
        now holds; turn on **Secure email change** and run its hosted test. Only then, in the SQL editor:
        `update app_config set email_change_enabled = true;`

  **What happened (2026-12-21):** **Confirm email** was found on while the **Confirm signup** template was still
  Supabase's default link, the gap step 4.2 describes: a new sign-up waited at the code screen for a code that never
  came. The owner pasted the code template that day. Accounts made in the dashboard with "Auto Confirm User" sign in
  with their password on APK 1.4.0.

  **What happened (2026-12-22):** the personal access token can't read the Auth config (403), so the settings were
  proven by real sign-ups with a disposable inbox. The first email had the right subject and text (English and
  Spanish, no link) but an 8-digit code: **Email OTP length** wasn't 6 yet (the dashboard's default is 8), and the code
  field takes 6, so no sign-up could finish in the app. The owner set it to 6. After that the email carried 6 digits, and
  step 4.3's throwaway sign-up passed on an emulator with APK 1.4.0 against the hosted project: the code screen, a
  wrong code ("That code is wrong or expired."), the real code, onboarding, then Profile → Delete account, after
  which a password sign-in is refused and no user or profile row is left. Not checked: "Send a new code", and the Spanish screens. All
  three existing accounts have `email_confirmed_at` set, so step 4.3's stop condition holds for none; its password
  sign-in on a real phone is still the owner's.

  **Warning:** the sender is `hello.aabv21@gmail.com` through Brevo, which can't pass DMARC alignment
  ([section 3](#3-secrets-keys-and-spend-caps)), so some codes land in spam, and a sign-up code in spam blocks the
  sign-up entirely (the code screen says to check the spam folder). Owner question 5, an owned sender domain, is still
  open: decide it before the public release, ideally before step 4.1.

  To turn it off: **Confirm email** off. New sign-ups get a session at once again. An account left waiting for its code
  still answers "Confirm your email" to a password sign-in, and the 1.4.0 app's code screen sends it a new code that
  works; a second sign-up for its address signs it in.

  Incompatible combinations:
  - APK 1.3.0 with **Confirm email** on: its sign-up says "Check your email to confirm your account before signing in."
    with no way to enter the code, and a password sign-in to that account says "Something went wrong." Hence 4.1 only
    after `min_app_version` is `1.4.0`.
  - **Confirm email** on with Supabase's default template: a link, not a code (4.2's note).
  - `email_change_enabled = true` before **Confirm email** and **Secure email change** are both on: the new address's
    code alone finishes a change ([`red-team.md`](red-team.md#parked)). Hence the gate last.
- **Done (2026-12-12): steps 1 and 2; its Apple steps Blocked on Apple enrollment.** Wave 11c (Sign in with Apple on Android
  through Supabase's web flow in a browser tab, shipped off): a migration, two changed functions, a native module
  (`expo-web-browser`) and the app's Auth flow type, now PKCE. Nothing changes for anyone until the last step of
  [Sign in with Apple on Android](#sign-in-with-apple-on-android).
  1. From a checkout of 11c's merge commit, `pnpm exec supabase db push --remote --dry-run`, which must list
     `20261217120000_apple_token_client_kind.sql` alone (push earlier waves first, each from its own merge commit),
     then `pnpm exec supabase db push --remote`: `apple_tokens.client_kind`, `native` for every existing row.
  2. Then, not before, `pnpm exec supabase functions deploy apple-token delete-account --remote`. The new
     `delete-account` reads `client_kind`; on the old schema its token read fails and a deletion goes on without the
     revoke. Both answer `skipped` until the Apple secrets exist ([section 3](#3-secrets-keys-and-spend-caps)). No new
     secret now.
  3. No EAS Update: `expo-web-browser` is native, so Android's Apple button reaches phones only with APK 1.4.0
     ([section 4](#4-eas-project-and-builds)). Check on the phone then that a password sign-in, a reset code, a sign-up
     (a session at once while "Confirm email" is off) and Google sign-in still work: from 1.4.0 the app's Auth flow
     type is PKCE. `pnpm test:int` covers the codes locally, where confirmations are on; Google's ID-token sign-in
     doesn't use a flow type.
  4. The privacy policies changed in one place: on Android, Apple's page opens in a browser tab. Publish both with the
     rest of the third pass ([section 8](#8-privacy-policy-and-store-forms)), before the flag goes on.
  5. The Apple steps, once Apple enrollment works: [Sign in with Apple on Android](#sign-in-with-apple-on-android).

  Incompatible combinations:
  - `delete-account` deployed before the migration: the deletion still succeeds but revokes nothing. Hence step 1 first.
  - `apple_web_sign_in = true` before `APPLE_SERVICES_ID` is set: Android signs in, but `apple-token` answers
    `web_unconfigured` and keeps no token, so a later deletion can't revoke Apple. Hence the secret before the flag.
  - APK 1.3.0 never shows the button and never sends a web token, whatever the flag says.
- **Nothing to deploy.** Wave 12b (the photo editor: crop, and warmth, tint, exposure and auto white balance, at
  capture and from a garment's "Edit photo"): no migration, function, secret or flag. `garment-cutout`'s new `crop`
  and `adjust` are native, so the bounded crop and the color fix arrive with APK 1.4.0 ([section 4](#4-eas-project-and-builds)), and the
  rest of the editor rides the same APK, since no EAS Update reaches 1.3.0. No privacy-policy change: the photo is edited on the phone
  and only the edited one is uploaded, as before. Check it on the phone then ([section 5](#5-live-checks-on-the-phone)).
- **Done (2026-12-13).** Wave 12a ("Several from one photo": Claude finds the pieces in one mirror or outfit
  photo, the user confirms the boxes, and each crop is queued): two migrations, a new function and `buy-check` again; no new secret
  (the existing `ANTHROPIC_API_KEY` and its spend cap) and no flag.
  1. From a checkout of 12a's merge commit, `pnpm exec supabase db push --remote --dry-run`, which must list
     `20261218120000_detection_quota_kind.sql` and `20261218120100_detection_quota.sql` alone (push earlier waves
     first, each from its own merge commit), then `pnpm exec supabase db push --remote`: the `detection` quota kind
     and its limit of 10.
  2. Then, not before, `pnpm exec supabase functions deploy detect-garments buy-check --remote`. Both keep
     `verify_jwt = true` from `config.toml`; before the migration `detect-garments`' quota call fails and it answers
     500 without calling Claude. `buy-check` bundles the moved `_shared/imageInput.ts` (same checks, same answers), so
     it goes out with it.
  3. No EAS Update: every box is cut with `garment-cutout`'s native `crop`, so the screen arrives with APK 1.4.0
     ([section 4](#4-eas-project-and-builds)); a build without it doesn't offer it. Check it on the phone then
     ([section 5](#5-live-checks-on-the-phone)).
  4. The privacy policies changed in one place: a mirror photo may show the person, is sent to Anthropic to find the
     garments and isn't stored; only the crops are. Publish both with the rest of the third pass
     ([section 8](#8-privacy-policy-and-store-forms)), before APK 1.4.0 reaches the family.
  5. Calibrate the boxes on about 10 photos ([section 6](#6-calibration)).

  Incompatible combinations:
  - The function deployed before the migration: every scan answers 500 and the app lets the user draw the boxes.
    Hence step 1 first.
  - APK 1.3.0 never shows the screen, whatever is deployed.
- **Done (2026-12-14).** Wave 12c (the color palette: a five-question quiz, optionally prefilled by a selfie
  read on the phone, saved as `profiles.color_season` and sent to Claude as text): one migration and three
  functions; no new secret (the existing `ANTHROPIC_API_KEY`) and no flag.
  1. From a checkout of 12c's merge commit, `pnpm exec supabase db push --remote --dry-run`, which must list
     `20261219120000_profile_color_season.sql` alone (push earlier waves first, each from its own merge commit),
     then `pnpm exec supabase db push --remote`: the `color_season` enum and the nullable column.
  2. Then, not before, `pnpm exec supabase functions deploy rate-outfit for-you stylist --remote`. Each keeps
     `verify_jwt = true` from `config.toml`. They read `color_season` with the profile and pass it to Claude.
     `lucky-list` and `buy-check` use the same profile read (`_shared/closetData.ts`'s `PROFILE_COLUMNS`) but not
     the season: they need no deploy now, and whenever they're next deployed, it must be after this migration.
  3. No EAS Update: `averageColors` and the camera string's new clause are native, so the palette (quiz and selfie)
     arrives with APK 1.4.0 ([section 4](#4-eas-project-and-builds)). Check it on the phone then
     ([section 5](#5-live-checks-on-the-phone)).
  4. The privacy policies changed in four places: the profile's season, a new bullet (the selfie read on the phone
     and deleted; the season stored and sent to Anthropic as text), the stylist's summary, and Anthropic's row.
     Publish both with the rest of the third pass ([section 8](#8-privacy-policy-and-store-forms)), before APK 1.4.0
     reaches the family.

  Incompatible combinations:
  - A function that reads the profile deployed before the migration: PostgREST refuses the unknown
    `color_season` column, the profile read fails and that function answers 500 for everyone. Hence step 1 first.
  - APK 1.3.0 has no Profile row for the palette, whatever is deployed; the functions treat its users as having no
    season, so their requests and For you cache keys stay as they were.
- **Done (2026-12-14).** Wave 13c (personal challenges in place of Stats' streak: one at a time, a kind, a goal and
  a window, computed on the phone, stored in `public.challenges`; and `garments.left_at`, when a piece left the closet):
  two migrations and one function; no new secret and no flag.
  1. From a checkout of 13c's merge commit, `pnpm exec supabase db push --remote --dry-run`, which must list
     `20261220120000_challenges.sql` and `20261220120100_garment_left_at.sql` alone (push earlier waves first, each from
     its own merge commit), then `pnpm exec supabase db push --remote`: the `challenge_kind` enum, the table, its
     one-open index, policies, column grants and guard trigger; then `garments.left_at`, backfilled from each donated
     row's `updated_at`, and its two triggers. Afterwards, in the SQL editor, this must answer 0:

     ```sql
     select count(*) from garments where status = 'donated' and left_at is null;
     ```
  2. Then, not before, `pnpm exec supabase functions deploy export-data --remote` (it keeps `verify_jwt = true` from
     `config.toml`): the export gains `challenges`. `delete-account` needs no deploy: the cascade from `auth.users`
     removes the rows.
  3. No EAS Update: this JavaScript sits on develop after wave 13a's native `userInterfaceStyle`, so it arrives with
     APK 1.4.0 ([section 4](#4-eas-project-and-builds)). Check it on the phone then
     ([section 5](#5-live-checks-on-the-phone)).
  4. The privacy policies gained a bullet ("Your challenges"), the export's list and the phone's copy. Publish both with
     the rest of the third pass ([section 8](#8-privacy-policy-and-store-forms)).

  Incompatible combinations:
  - The new app on the old schema (APK 1.4.0 before step 1): the challenge read fails, so Stats' fourth tile offers
    "try a challenge" and the challenge screen shows its load error; the rest of Stats works.
  - The new app with the old `export-data` (between steps 1 and 2): "Export my data" fails, since the app refuses an
    export without `challenges`. Hence step 2 right after step 1, long before the APK.
  - APK 1.3.0 on the new schema and function works as before: it never reads the table, ignores the export's new
    section, and reads a donated piece's leaving day from `updated_at` as it always did.
  - `export-data` before step 1: its `select *` has no `challenges` table to read, so every export answers 500. Hence
    the order.
- **Nothing to deploy.** Wave 13d (the occasion from the phone's calendar, opt-in from Profile's "Use my
  calendar"): no migration, function, secret or flag: the app reads today's events on the phone and
  sends only the occasion, in the requests a tapped chip already sends.
  1. No EAS Update: `expo-calendar`, its plugin and the blocked `WRITE_CALENDAR` are native, so the switch arrives with
     APK 1.4.0 ([section 4](#4-eas-project-and-builds)). Check it on the phone then ([section 5](#5-live-checks-on-the-phone)).
  2. The privacy policies gained a bullet ("Your calendar, only if you turn it on") and the switch among what the phone
     keeps. Publish both with the rest of the third pass ([section 8](#8-privacy-policy-and-store-forms)), before APK
     1.4.0 reaches the family.
  3. The owner's decision on Play Console's Data safety form for the calendar, with the recommendation and its
     reason: [section 8](#8-privacy-policy-and-store-forms).

  Incompatible combinations: none. APK 1.3.0 never had the switch, and the server sees the same occasion values.
- **Done (2026-12-14): the migrations, the functions and the sweep's secrets; Pending: GitHub Pages, the flag, the live checks and the vote check's secret.** Wave 13e ("Which one do I wear?", polls by link, shipped off behind `polls`): two
  migrations, `poll-create`, `poll-public`, `poll-sweep` and `export-data`, the sweep's secrets, GitHub Pages, the
  flag, the live checks and the vote check's secret, in the order of [Polls by link](#polls-by-link) below.
- **Nothing to deploy.** Wave 13b (the Android home-screen widget with today's outfit): no
  migration, function, secret or flag: the app writes the widget on the phone from what Today already has.
  1. No EAS Update: `expo-widgets`, `@expo/ui` and the widget's plugin entry are native, so the widget arrives with
     APK 1.4.0 ([section 4](#4-eas-project-and-builds)). Check it on the phone then ([section 5](#5-live-checks-on-the-phone)).
  2. The privacy policies gained a sentence (the widget shows outfit photos on the home screen; signing out clears it).
     Publish both with the rest of the third pass ([section 8](#8-privacy-policy-and-store-forms)).

  Incompatible combinations: none. APK 1.3.0 has no widget, and the server sees nothing new.
- **Done.** Keep the free project awake: the repository variables `SUPABASE_URL` and
  `SUPABASE_ANON_KEY` (`gh variable set …`) feed the daily `.github/workflows/keepalive.yml`; a
  manual `gh workflow run keepalive.yml` answers the server time from `public.keep_alive()`. GitHub
  stops scheduled workflows after 60 days without repository activity (it emails first).
- **Done.** Mirror `config.toml`'s Auth settings in the dashboard: `minimum_password_length` 8;
  "No required characters" (the app checks only the length); email OTP length 6 (the dashboard's
  default is 8, and the code screens take exactly 6 digits; set on 2026-12-22, when a real sign-up email
  showed 8); Site URL `dressingroom://`; and
  `skip_nonce_check` on the Google provider.

### Polls by link

**Status (2026-12-22): step 1 Done (2026-12-14; `select public.poll_cleanup();` answered 200 with `{"swept":0}`); steps 2 to 5 Pending, and `polls` is still `false`.** Wave 13e ("Which one do I wear?": friends vote on 2 to 4 saved outfits
through a link, on a public page with no account; [`architecture.md`](architecture.md#how-a-poll-by-link-works)) ships
off behind `app_config.polls`, which is also its kill switch. Two migrations, three new functions and `export-data`, two
Vault secrets and one function secret, the GitHub Pages site, and the Turnstile secret for votes. Nothing changes for
anyone until step 3.

1. After the merge to `develop`, from a checkout of 13e's merge commit:
   1. `pnpm exec supabase db push --remote --dry-run`, which must list `20261221120000_poll_quota_kind.sql` and
      `20261221120100_polls.sql` alone (push earlier waves first, each from its own merge commit), then
      `pnpm exec supabase db push --remote`: the `poll` quota kind and its limit of 5, the `polls` flag (false) in
      `public_app_config()`, the four tables, their grants and guard trigger, the service role's RPCs, and the
      `poll-cleanup` pg_cron job (daily 04:10 UTC).
   2. Then, not before, `pnpm exec supabase functions deploy poll-create poll-public poll-sweep export-data --remote`
      (each keeps its `verify_jwt` from `config.toml`: `poll-create` and `export-data` `true`, `poll-public` and
      `poll-sweep` `false`). The export gains `polls`.
   3. The sweep's secret: one random value (`openssl rand -hex 32`) as the function secret `POLL_SWEEP_SECRET`,
      [from an empty directory](#setting-a-hosted-secret), and, in the SQL editor, the same value and the function's
      URL in the Vault, like the weekly summary's ([section 3](#3-secrets-keys-and-spend-caps)):

      ```sql
      select vault.create_secret('https://lkmolwiywnnmzmsarjmb.supabase.co/functions/v1/poll-sweep', 'poll_sweep_url');
      select vault.create_secret('<the same value as POLL_SWEEP_SECRET>', 'poll_sweep_secret');
      ```

      Without them the daily job still deletes old votes and salts, and polls' images and rows wait; `poll-sweep`
      doesn't boot without `POLL_SWEEP_SECRET`. To check: `select public.poll_cleanup();` in the SQL editor, then
      `poll-sweep`'s log shows `swept`.
2. GitHub Pages, once (still off: `gh api repos/aabv21/dressing-room-app/pages` answers 404): Settings → Pages → Source:
   "GitHub Actions", with the `github-pages` environment on `main` only, as in wave 11a's step 4 above. `pages.yml`
   publishes `web/` on a manual run of the Pages workflow on `main` (release v1.4.0 carried 13e there on 2026-12-23,
   with Pages off, so that run failed), or on the next push to `main` that touches `web/**`. Then check in a browser
   that `https://aabv21.github.io/dressing-room-app/poll/`
   loads ("This link doesn't work" is right: there's no token).
3. Once APK 1.4.0 is on the phones and the page loads (step 2): `update public.app_config set polls = true;` in the SQL
   editor. Polls show in the Closet tab's Saved segment; the app's 1.4.0 build is the first with them (this JavaScript
   sits on `develop` after earlier waves' native modules, so no EAS Update reaches 1.3.0 with it). `poll-create` and
   `poll-public` answer nothing useful while the flag is off, so the checks below can only run after it; send no link to
   anyone else until they pass.
4. The live checks, right after step 3:
   1. On one phone, create a poll (Saved → "Ask friends", two saved outfits, Preview, Create link) and share the link;
      on another phone, open it in the browser and vote. The vote must show the counts, and the app's poll screen must
      show it within 15 s. Then, in the dashboard, `poll-public`'s logs: the vote's line must say `ip: "cf"`. **If it
      says `ip: "none"`,** the hosted gateway doesn't pass Cloudflare's client address, so every vote shares one
      bucket: `update public.app_config set polls = false;` and keep it off
      ([`red-team.md`](red-team.md#polls-by-link)).
   2. The forged-header check, from your Mac: four votes into that poll, each with a fresh voter id (`uuidgen`) and a
      different forged `cf-connecting-ip`. The token is the part after `#` in the link the phone shared:

      ```bash
      TOKEN='<the part after # in the shared link>'
      for ip in 198.51.100.1 198.51.100.2 198.51.100.3 198.51.100.4; do
        curl -s -w ' %{http_code}\n' -X POST 'https://lkmolwiywnnmzmsarjmb.supabase.co/functions/v1/poll-public' \
          -H 'Origin: https://aabv21.github.io' -H 'content-type: application/json' \
          -H "cf-connecting-ip: $ip" \
          -d "{\"op\":\"vote\",\"token\":\"$TOKEN\",\"voterId\":\"$(uuidgen)\",\"option\":1}"
      done
      ```

      The fourth must answer 409 `{"error":"network_limit"}`: Cloudflare replaced each forged value with your Mac's
      address, so all four counted as one network. **If all four answer 200,** a client can forge the header and the
      network caps don't hold: `update public.app_config set polls = false;`, keep it off and report it. A 403
      `{"error":"forbidden"}` means the `Origin` header didn't go out. A script can't pass Turnstile, so this check
      runs before step 5's secret; if the secret is already set (votes answer 403 `{"error":"captcha"}`), unset it
      [from an empty directory](#setting-a-hosted-secret) (`secrets unset TURNSTILE_SECRET_KEY`) for the check and set
      it again right after. Delete the test poll from the app when you're done with it.
5. The vote check, one step with wave 11a's steps 5.5 and 5.6, never an optional later one: the function secret
   `TURNSTILE_SECRET_KEY`, the **secret** key of the same Turnstile widget, [from an empty
   directory](#setting-a-hosted-secret). Set it first (alone it changes nothing: a vote is checked only while
   `captcha_site_key` is set too), then 11a's 5.5 (`captcha_site_key`) and 5.6 (Auth's CAPTCHA) in the same sitting; if
   those are done already, set it right after step 4. A site key without this secret shows voters a widget that nothing
   verifies, so scripted votes meet only the network caps ([`red-team.md`](red-team.md#polls-by-link)). Then check:
   1. A vote that can't pass, from your Mac, must answer 403 `{"error":"captcha"}`:

      ```bash
      curl -s -w ' %{http_code}\n' -X POST 'https://lkmolwiywnnmzmsarjmb.supabase.co/functions/v1/poll-public' \
        -H 'Origin: https://aabv21.github.io' -H 'content-type: application/json' \
        -d "{\"op\":\"vote\",\"token\":\"$TOKEN\",\"voterId\":\"$(uuidgen)\",\"option\":1,\"captchaToken\":\"x\"}"
      ```

      (`TOKEN` as in step 4.2; the check runs before the poll is looked up, so a deleted poll's token works too.) Any
      other answer means the vote check is off: the secret or the site key is missing.
   2. A real vote from a phone's browser: the page shows the check, and the vote's log line says `captcha: "checked"`.
      `captcha: "off"` there means the secret is missing.

To turn polls off at any time: `update public.app_config set polls = false;`. The app hides its entry points, the page
reads every link as broken, and `poll-create` refuses; existing polls keep their rows until the daily cleanup.

The privacy policies changed: polls shared by link (who can see what, and that a card shows each piece's photo as
saved, which can show you), anonymous votes (a voter's IP address never stored, only codes under a daily key and a
per-poll key), Cloudflare for votes once step 5 is done, GitHub Pages for the poll page, the retention, and polls in
the export. Publish both with the rest of the third pass ([section 8](#8-privacy-policy-and-store-forms)), before
step 3.

Incompatible combinations:
- APK 1.3.0 on the new schema and functions works as before: it never reads the flag or the tables, and ignores the
  export's new section.
- The new app with the old `export-data` (between steps 1.1 and 1.2): "Export my data" fails, since the app refuses an
  export without `polls`. Hence step 1.2 right after 1.1, long before the APK.
- The new app before step 1: `public_app_config()` has no `polls`, which reads as off, so no entry point shows.
- The flag on before the page is published: a link opens a 404 page. Hence step 2 before step 3.
- A site key with no `TURNSTILE_SECRET_KEY` (wave 11a's step 5.5 without step 5 here): the page shows Turnstile's
  widget, but nothing checks it, and each vote logs `captcha: "off"`. Hence the secret in the same sitting.

### Household mode

**Status (2026-12-22): steps 1 and 2 Done (2026-12-15: the migration, the ten functions and `min_app_version` at `1.4.0`); Pending: step 3's check on two family phones. On 2026-12-22 two throwaway accounts on an emulator, against the hosted project, passed create, invite, join, share, borrow, give back and leave.** Wave 15 (family members share the pieces they choose and borrow them;
everyone keeps their own outfits, suggestions, quotas, challenges, polls and notices;
[`architecture.md`](architecture.md#how-household-sharing-works)). One migration and ten functions; no secret, no
account and no flag step: `app_config.household` is on by default and the migration sets it on, so the family uses
it with APK 1.4.0.

1. After the merge to `develop`, from a checkout of wave 15's merge commit:
   1. `pnpm exec supabase db push --remote --dry-run`, which must list `20261222120000_households.sql` alone (push
      earlier waves first, each from its own merge commit), then `pnpm exec supabase db push --remote`: the four
      household tables, `garments.visibility` (every piece private) and `lent_to`, the household RPCs, the widened
      garments and photo read policies, the re-created outfit RPCs, and the flag on.
   2. Then, right after, `pnpm exec supabase functions deploy lucky-list for-you stylist rate-outfit trip-plan buy-check resale-draft extract-attributes export-data delete-account --remote`
      (each keeps its `verify_jwt` from `config.toml`). Until they're deployed, a function still reads with the old
      query; nothing is shared yet (every piece starts private and no household exists before APK 1.4.0), so the
      gap has nothing to leak, but don't let it last.
2. No EAS Update: this JavaScript sits on `develop` after earlier waves' native modules, so it arrives with APK 1.4.0.
   Raise `min_app_version` to `1.4.0` the same day APK 1.4.0 is handed out
   ([Raising the minimum version](#raising-the-minimum-version)), and so before the family forms a household: an older
   build reads the closet without naming the user, so a member still on 1.3.0 would see the others' shared pieces
   mixed into their own closet (read-only; their edits fail).
3. The live check, on two family phones with 1.4.0: one starts a household (Profile → Household) and invites; the
   share sheet sends the code over WhatsApp; the other joins with it. The second shares a piece (its page, "Share
   with household"); the first sees it in the Closet tab's Family segment with its photo, borrows it, and the owner's
   piece then says "With …" on their phone. Then check that the borrowed piece doesn't appear in the borrower's
   Today, For you or Stats, and that leaving takes the shared pieces out of view.

To turn household mode off at any time: `update public.app_config set household = false;`. Nothing is shared from
that moment (no garment, no photo). The app hides the Family segment and, for anyone outside a household, the
Household row (back to "Coming soon"); a member can still open their household and leave, and still sees a piece's
"Share with household" switch and the closet's bulk sharing actions, so they can take pieces out of sharing before
it comes back. Setting it back to true restores every household as it was.

The privacy policies changed: what household members see (shared pieces with their photos and details, each
member's household name, who borrowed what), what leaving, removal and deletion do, and the household's id in the
export. Publish both with the rest of the third pass ([section 8](#8-privacy-policy-and-store-forms)).

Incompatible combinations:
- APK 1.3.0 on the new schema and functions: unchanged until someone forms a household (it shows "Coming soon" and
  never shares anything), and then, for a member still on it, the shared pieces mixed into its closet. Hence step 2's
  minimum version.
- The new functions before the migration (`functions deploy` first): `delete-account` answers 500 (no
  `release_household`) and `export-data` 500 (no `household_overview`). Hence `db push` first.
- The new app with the old `export-data`: "Export my data" fails (the app refuses an export without `householdId`).
  Hence step 1.2 right after 1.1, long before the APK.

## 3. Secrets, keys and spend caps

**Status (2026-12-22): Blocked on Apple (iOS, revocation, and Android's web sign-in); Pending: the TypeSafe rate-limit check and the sign-up hardening (the CAPTCHA's steps and the sign-up code's last checks); the rest Done.**

- **Done.** Hosted secrets: the Vault secrets `extract_attributes_url` (the deployed
  `extract-attributes` URL) and `extract_webhook_secret` (a random secret), and the function secrets
  `EXTRACT_WEBHOOK_SECRET` (the same secret), `ANTHROPIC_API_KEY` and `TYPESAFE_API_KEY`:

  ```sql
  select vault.create_secret('https://lkmolwiywnnmzmsarjmb.supabase.co/functions/v1/extract-attributes', 'extract_attributes_url');
  select vault.create_secret('<random secret, e.g. openssl rand -hex 32>', 'extract_webhook_secret');
  ```

  Without them hosted garments reach review with empty fields, and the outfit functions answer 500
  (`index.ts` requires `TYPESAFE_API_KEY`; `rate-outfit` and `for-you` also `ANTHROPIC_API_KEY`).
- **Done (2026-11-22).** The weekly summary's secrets: the Vault values (in the SQL editor) and the
  function secret `WEEKLY_SUMMARY_SECRET` (the same random secret,
  [from an empty directory](#setting-a-hosted-secret)):

  ```sql
  select vault.create_secret('https://lkmolwiywnnmzmsarjmb.supabase.co/functions/v1/weekly-summary', 'weekly_summary_url');
  select vault.create_secret('<random secret, e.g. openssl rand -hex 32>', 'weekly_summary_secret');
  ```

  Leave `EXPO_PUSH_URL` unset (the functions then call `https://exp.host`). Optional:
  `EXPO_ACCESS_TOKEN`, only if you turn on "Enhanced Security for Push Notifications" in the Expo
  project's settings; without that setting, leave it unset too.
- **Pending (after wave 13e's merge).** The poll sweep's secrets: the function secret `POLL_SWEEP_SECRET` and the Vault
  values `poll_sweep_url` and `poll_sweep_secret`, and `TURNSTILE_SECRET_KEY` for poll votes, set with Auth's CAPTCHA
  steps: steps 1.3 and 5 of [Polls by link](#polls-by-link).
- **Pending.** TypeSafe rate limits: check them against a lucky list's up to 30 ratings (5 at once),
  a rating's up to 8 swap checks and For you's up to 10 fits (5 at once); a 429 from Jev looks like
  a failure.
- **Done (2026-11-17).** Spend caps: a monthly limit on the Anthropic organization. TypeSafe's
  console offers no spend limit or alert, so watch its usage by hand the first month
  ([`ai.md`](ai.md#quota-and-cost) assumes per-request billing). The quotas allow about $6 a month of Jev for 4 users at
  worst; typical use is about $0.65.
- **Blocked (Apple enrollment failed; ticket open with Apple).** Sign in with Apple and token
  revocation: create a Sign in with Apple key (a `.p8` file and its Key ID) for the bundle id, then
  [set](#setting-a-hosted-secret) `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_CLIENT_ID` (the bundle id)
  and `APPLE_PRIVATE_KEY="$(awk '{printf "%s\\n", $0}' AuthKey_<key id>.p8)"` (the PEM on one line
  with literal `\n`s, which `_shared/apple.ts` reads like newlines). Leave `APPLE_BASE_URL` unset.
  Enable the hosted Apple provider with the bundle id as its client id. Until then `apple-token`
  answers `skipped` and account deletion can't revoke Apple; the iOS build and TestFlight wait on it
  too. Android's web sign-in needs a Services ID on top:
  [Sign in with Apple on Android](#sign-in-with-apple-on-android).
- **Done.** Google sign-in: a web and an iOS OAuth client in the Google Cloud project "Dressing
  Room", both listed in the hosted Google provider (web first), and an Android client for
  `com.aabv21.dressingroom` with the EAS keystore's SHA-1 (`eas credentials`). `app.json`'s
  `iosUrlScheme` is the iOS client's reversed id; the two ids are in `.env.example` and the EAS
  environments. Without a client matching the package and SHA-1, Google answers `DEVELOPER_ERROR`.
  - **Pending.** An Android client for the debug keystore's SHA-1, only for Google sign-in in local
    `pnpm expo run:android` builds.
  - **Pending.** An Android client for Play App Signing's SHA-1, once the app is on Play.
- **Done.** Email sender (Brevo): sender "Dressing Room" `hello.aabv21@gmail.com`, an SMTP key
  named for the app, custom SMTP in the hosted Auth settings (`smtp-relay.brevo.com`, port `587`,
  Brevo's SMTP login as the username, the key as the password), the **Reset password** template
  (subject `Your Dressing Room reset code`, body `supabase/templates/recovery.html`), and the Auth
  email rate limit at 30 an hour. NOTE: a `@gmail.com` sender can't pass DMARC alignment, so some
  messages land in spam; upgrade path: an owned domain authenticated in Brevo (DKIM, DMARC) or moved
  to Resend, changing only the four SMTP fields and the sender.
- **Pending (owner).** Hosted sign-up hardening. Each new account gets its own daily AI quotas. The sign-up code
  ("Confirm email") is on and a sign-up finishes with it (2026-12-22, once the email OTP length was set to 6), with the rest of wave 11b's step 4.3 and step 4.4 still to do; the CAPTCHA (Cloudflare
  Turnstile) is built and off. Their steps are waves 11a's and 11b's entries in [section 2](#2-hosted-project); owner questions 6 (a free Cloudflare account) and 5 (an owned sender
  domain, since a code in spam blocks sign-up) are open. Closing sign-ups once the household's accounts exist is the
  other lever ([`red-team.md`](red-team.md#sign-up-and-sign-in-captcha)).

### Sign in with Apple on Android

**Status (2026-12-12): Blocked on Apple enrollment.** Wave 11c built it and shipped it off. Android's Welcome shows
"Continue with Apple" only while `app_config.apple_web_sign_in` is true; Supabase's web flow then opens Apple's page in
a browser tab under a Services ID, not the bundle id, and `apple-token` checks the refresh token that comes back under
the same Services ID ([`app.md`](app.md#sign-in-with-apple-on-android)). In order, after the Apple bullet above (team
id, key, `APPLE_*`, the hosted provider):

1. Apple Developer → Certificates, Identifiers & Profiles → Identifiers → **Services IDs** → a new one, e.g.
   `com.aabv21.dressingroom.web`, with Sign in with Apple on. Configure it: primary App ID `com.aabv21.dressingroom`,
   domain `lkmolwiywnnmzmsarjmb.supabase.co`, return URL `https://lkmolwiywnnmzmsarjmb.supabase.co/auth/v1/callback`.
2. The `.p8` key: the Sign in with Apple key from the bullet above, whose primary App ID the Services ID is grouped
   with. Keep the file outside this repo.
3. The client secret: an ES256 JWT signed with that key, `iss` the team id, `sub` the Services ID, `aud`
   `https://appleid.apple.com`, valid for at most 6 months (Supabase's Apple guide links a generator). Check it:
   `pbpaste | pnpm apple:secret-expiry` prints the Services ID and the expiry, and never the JWT (stdin keeps it out
   of the shell history). Write the date under "Client secret expires" below, and set a calendar reminder 30 days
   before it.
4. Supabase dashboard → Authentication → Sign In / Providers → Apple: **Client IDs**
   `com.aabv21.dressingroom.web,com.aabv21.dressingroom`, the Services ID first (`signInWithOAuth` uses the first;
   the bundle id keeps iOS's native sign-in), and **Secret Key (for OAuth)** the JWT from step 3. Save.
5. Authentication → URL Configuration → Redirect URLs: add `dressingroom://auth/apple`. Without it Auth sends the tab
   to the Site URL and the app gets no code.
6. [Set](#setting-a-hosted-secret) `APPLE_SERVICES_ID` to the Services ID. Until then `apple-token` answers
   `web_unconfigured` to Android and keeps no token.
7. Apple Developer → Services → Sign in with Apple for Email Communication: register `hello.aabv21@gmail.com` (and
   whatever Apple asks for Brevo's sending domain), or codes to "Hide My Email" addresses may not arrive.
8. The logo: Apple Design Resources → "Sign in with Apple" logo (accepting its license), and its white glyph in place
   of the path in `src/ui/AppleLogo.tsx`; the shipped glyph is a CC0 trace of Apple's logo, not Apple's file.
9. APK 1.4.0 on the phone (wave 11c's entry in [section 2](#2-hosted-project)) with the update that makes the
   sign-in's PKCE challenge S256 ([section 4](#4-eas-project-and-builds)), the policies republished, then in the
   SQL editor `update public.app_config set apple_web_sign_in = true;`. On an Android phone: Welcome → Continue with
   Apple → Apple's page in a tab → back in the app, signed in. `apple_tokens` has a row with `client_kind = 'web'`;
   delete the throwaway account, and the deletion logs `"revoke":"revoked"`.

**Client secret expires:** not generated yet (step 3). When it lapses, Android's Apple sign-in fails with "Apple didn't
finish signing you in" and nothing else warns; iOS and the functions are unaffected, since they sign a fresh secret
per call. To renew: steps 3 and 4 again, and a new date here.

To turn it off: `update public.app_config set apple_web_sign_in = false;`. The button is gone on the next visit to
Welcome. An account that only ever signed in with Apple then has no way in on Android.

## 4. EAS project and builds

**Status (2026-12-25): Done through the 1.4.0 APK (`3adc2881`) and its EAS Updates, the last one `8b1fd6e4`; Pending: Android
push (Firebase, parked by the owner); Blocked: Expo SDK 58's newer patch releases and their 1.4.1 APK (expo-router 58.1), and
iOS push (Apple).**

- **Done.** `eas init` wrote `app.json`'s `extra.eas.projectId` and `owner`. NOTE: it also writes
  the plugins' resolved config into `app.json`; keep only those two keys, since prebuild generates
  the rest.
- **Done.** EAS environment variables, for `preview` and `production`, with `--visibility
  plaintext` (they're public, inlined into the bundle): `EXPO_PUBLIC_SUPABASE_URL`,
  `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` and
  `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`:

  ```bash
  pnpm dlx eas-cli@27 env:set --name EXPO_PUBLIC_SUPABASE_URL \
    --value https://lkmolwiywnnmzmsarjmb.supabase.co --visibility plaintext \
    --environment preview --environment production
  ```

  and the same for the other three; check with `eas env:list --environment production`. A cloud
  build without them crashes at launch (`src/lib/supabase.ts` throws on a missing URL or key).
- **Done.** The Android preview APK (`pnpm dlx eas-cli@27 build -p android --profile preview`), the
  family's install path.
- **Done (2026-11-22).** The final APK for waves 5a-2 to 5b-4: EAS build `1ec7f024`, from `develop`
  at `09f5716`.
- **Done (2026-12-09).** The first APK with `expo-updates`: EAS build `5f5e7663` (1.2.0). Until the
  family installs it, no EAS update reaches their phones.
- **Done (2026-12-10).** The 1.3.0 APK for the share sheet, EAS build `c67fbe93` from `a2b3960`: `app.json`'s `SEND` intent filters
  and the local `modules/share-intent` module are native, so no EAS Update can deliver them (step 3
  of wave 8a in [section 2](#2-hosted-project)).
- **Done (2026-12-15).** The 1.4.0 APK for the third pass (waves 10a to 15; every native change since 1.3.0): EAS build
  `3adc2881` from `fb3b6f2`. The same day both policies were republished ([section 8](#8-privacy-policy-and-store-forms))
  and `min_app_version` was raised to `1.4.0` ([Raising the minimum version](#raising-the-minimum-version)), so a
  1.3.0 phone shows "Update Dressing Room". On 2026-12-22 the APK ran on an emulator against the hosted project:
  the update gate on 1.3.0, the install over it, sign-in, onboarding, adding garments, Today, the widget, the photo
  editor, the palette quiz, a challenge, the calendar's occasion, appearance, the household, Spanish and account
  deletion passed; the export to a file and the import couldn't run there. The checks on real phones stay pending
  ([section 5](#5-live-checks-on-the-phone)).
- **Done (2026-12-22).** EAS Update `37531394` from `1609277` to the 1.4.0 APK
  ([Shipping a JS-only fix](#shipping-a-js-only-fix)): the widget keeps the outfit worn today when the list no longer
  holds it, and Today moves to the new day at midnight.
- **Done (2026-12-23).** EAS Update `66825778` from `e3dcb50` to the 1.4.0 APK (Profile → About shows
  "update 01a2a448"): no read goes through Android's HTTP cache, which could answer with an old closet after the
  phone's clock went back ([`architecture.md`](architecture.md#what-happens-when-something-fails)). Checked the same
  day on an emulator against the hosted project, with the clock set back 5 hours: the APK's own code kept showing a
  garment as it was before the server changed it, and the update showed the change. Not checked on a real phone.
- **Done (2026-12-23).** Release v1.4.0: `main` holds what the 1.4.0 APK and its updates run.
- **Done (2026-12-24).** EAS Update `8b1fd6e4` from `3c05e21` to the 1.4.0 APK (Profile → About shows
  "update 01a2a706"): with `src/lib/webCrypto.ts` the phone sends Auth an S256 PKCE challenge in place of a `plain`
  one ([`red-team.md`](red-team.md#sign-in-with-apple-on-android)). Checked the same day on an emulator against the
  hosted project: a sign-up in the app left an `s256` row in `auth.flow_state`, where the two sign-ups of 2026-12-22
  left `plain` ones, and no "WebCrypto API is not supported" warning in logcat. Not checked on a real phone, nor with
  Apple's round trip. The change is on `develop`; `main` gets it with the next release.
- **Blocked (expo-router 58.1).** Expo SDK 58's newer patch releases, and the 1.4.1 APK they need. `pnpm check:expo`
  lists 28 packages (`expo` 58.0.22 to 58.1.5, `expo-router` 58.0.29 to 58.1.2, `react-native` 0.88.1 to 0.88.2, …). They
  move together or not at all: each native change is one more APK for the family. Tried on 2026-12-25 and not shipped:
  - expo-router 58.1 never focuses the screen a `Stack.Protected` guard falls back to
    ([expo/expo#55445](https://github.com/expo/expo/issues/55445), open; its fix,
    [#55455](https://github.com/expo/expo/pull/55455), isn't in 58.1.2). `(auth)/index.tsx`'s `<Redirect>` waits for that
    focus, so signing out leaves a blank screen, and so does a link to a signed-in screen opened signed out (seen in
    `auth-guards.test.tsx`, which runs the real navigator; not tried on a phone). The other two screens a guard falls
    back to don't wait for it: onboarding's index navigates from an effect, and Today reads `useIsFocused()`, which
    that issue reports as still true there.
  - It also drops a navigation to a route whose guard fails, and `/` resolves to `(auth)`'s index first: signed in,
    Review's Today button, the daily reminder's tap over a pushed screen, the city sheet's close and the Apple redirect
    route go nowhere. `auth-guards.test.tsx` fails on both: 7 of its 19 cases with 58.1.2.

  Retry once an expo-router release carries that fix and is 3 days old (`minimumReleaseAge`). What the retry needs, beyond
  `EXPO_NO_DOTENV=1 pnpm expo install --fix`:
  1. `app.json` back as it was, with only the version changed to 1.4.1: the command adds four config plugins
     (`expo-image`, `expo-sharing`, `expo-status-bar` and the whole `expo-widgets`, which
     [the widget](native-config.md#home-screen-widget) must not list) and reformats the file.
  2. `@expo/metro-runtime` and `@react-native/jest-preset` re-resolved: pnpm keeps the versions it installed for the old
     peers, and `expo-doctor` fails on the first. A temporary `overrides` entry and
     `pnpm install --lockfile-only --no-frozen-lockfile --config.optimisticRepeatInstall=false` move them.
  3. `redirectTo` on the root layout's three guards, set to the group the session allows (`(auth)`, `(onboarding)` or
     `(tabs)`): with it the navigations to `/` above land where they did.
  4. `@react-native-community/slider` at Expo's 5.2.1, down from 5.2.2: the Android sources are the same, and iOS loses
     5.2.2's fixes until Expo moves its own pin.
  5. `db:types` without `--local` ([Shipping a JS-only fix](#shipping-a-js-only-fix)), `update-config.test.ts`'s version,
     the gate, `pnpm check:expo`, `expo-doctor` and the Android flows; then the APK, checked on an emulator over 1.4.0.
- **Pending (owner).** Push notifications on Android need FCM V1 credentials. Until they're in place,
  turning a notice on in Profile says "Notifications aren't available on this phone yet" and
  nothing else changes.
  1. Create a Firebase project ("Dressing Room") in the Firebase console and add an Android app with
     the package `com.aabv21.dressingroom`.
  2. Download its `google-services.json` to the repo root. It holds only public identifiers (Expo's
     docs say it may be committed), and Expo requires it for the app to register with FCM: add
     `"googleServicesFile": "./google-services.json"` under `android` in `app.json` in the same pull
     request, never before the file exists (a missing file breaks every prebuild).
  3. In the Firebase console, Settings > Service accounts > Generate new private key. This JSON **is a
     secret**: keep it outside the repo and never commit it.
  4. `pnpm dlx eas-cli@27 credentials` > Android > `production` > Google Service Account > "Manage your
     Google Service Account Key for Push Notifications (FCM V1)" > "Set up a Google Service Account
     Key for Push Notifications (FCM V1)" > "Upload a new service account key"; repeat for `preview`
     if EAS asks per profile. Then delete the downloaded key.
  5. A new app build (EAS builds prebuild from scratch; a local build needs
     `pnpm expo prebuild --clean`).
- **Blocked (Apple enrollment).** Push notifications on iOS need APNs: once the Apple account exists,
  set `"enableRemoteNotifications": true` in `expo-notifications`' plugin options in `app.json` (it
  adds the `aps-environment` entitlement, which a personal-team build can't sign, so it stays `false`
  until then) and let `eas build` create the push key, or upload one with `eas credentials`.
- **As needed.** Local builds after a native change: `pnpm expo run:ios` / `pnpm expo run:android`
  (there is no EAS development profile and no `expo-dev-client`).

## 5. Live checks on the phone

**Status: Pending.** On the preview APK (and an iPhone once Apple is unblocked), against the hosted
project:

- **Pending.** The on-device performance gate ([`performance-gate.md`](performance-gate.md)), on an
  iPhone first and then a family Android phone, including the drag-without-momentum check; then fill
  in that doc's results and the README's status line.
- **Pending.** The Spanish category and color names in the app (Closet chips, review, garment
  detail); fix any that read oddly in `src/i18n/es.ts`.
- **Pending (after APK 1.4.0).** Household mode on two family phones: create, invite over WhatsApp, join, share a
  piece, see it in Family, borrow and give back, leave ([Household mode](#household-mode), step 3).
- **Pending (after the wave 8a APK).** The share sheet on Android: share a product link from a
  browser and a photo from the gallery to Dressing Room, each with the app open and with it closed
  (the link fills "Add from a store link" and waits for "Find it"; the photo opens its preview and
  waits for "Add to closet"). Then a share made with the app closed, Home, `adb shell am kill
  com.aabv21.dressingroom`, and reopen from Recents and from the launcher: neither may show that share
  again or spend a store-link use.
- **Pending (after wave 8b).** The resale links in "Sell it", opened on a phone: GoTrendier in Colombia and Mexico
  (`gotrendier.com.co`, `gotrendier.mx`) and `vinted.com`. GoTrendier refuses automated requests, and `vinted.com`
  answers them only sometimes, so no script can confirm what a person sees. Set the phone's region to reach each.
- **Pending (after wave 8c).** The recap: open it from Stats, then share a month and the year to a chat. The image
  must be sharp, with its photos, and readable in the chat's preview without opening it; try it with the phone in Spanish and
  with a large text size, which must not change the image. In airplane mode it opens with its offline note. From the 1st to
  the 7th of a month, Today offers last month's recap under the outfit, and "No, thanks" ends it for that month.
- **Pending (after APK 1.4.0).** The brand font, in English and Spanish and at a large text size: screen titles
  (sentence case, a long one wrapping beside the back chevron), card and sheet titles, the score ring and the Stats
  numbers, and the anchored buttons, all in Plus Jakarta Sans with nothing clipped; body text, chips and the tab bar
  stay in the phone's font.
- **Done (2026-12-23).** The cache cleanup job: `select status, return_message from cron.job_run_details
  where jobid = (select jobid from cron.job where jobname = 'prune-expired-caches') order by
  start_time desc limit 1;` shows `succeeded`.
- **Pending: a city typed without coordinates; the rest Done on an emulator (2026-12-22).** Live Open-Meteo: Today
  shows the day's weather for a real city and `weather_cache` gets the hour's row; also a city typed without
  coordinates.
- **Pending.** Live Claude: upload a few garments and check the attributes and doubted fields; a
  slow extraction (over 5 s) still lands, since pg_net stops waiting while the function carries on.
- **Pending.** Live For you lines in English and Spanish (a closet change or the next day between
  them): the profile's language, at most 90 characters, no brand, store or price, no repeated
  numbers.
- **Pending.** A photo carrying printed instructions ([`red-team.md`](red-team.md#live-checks-owner-session)).
- **Pending.** `garment-cutout` on a real iPhone (the simulator can't run Vision's mask) and a real
  Android phone (the first cut-out right after install, while ML Kit's model may be downloading,
  and a portrait-EXIF photo coming out upright); the WebP alpha once on a real phone; photos without
  a cut-out stay upright.
- **Pending.** The burst camera on both platforms: the localized permission prompt, several shots,
  Done, and the Discard / Keep shooting confirm on close and on Android's back gesture.
- **Pending (after APK 1.4.0).** The photo editor, on an iPhone and an Android phone: on the camera, "Crop or fix the
  last photo", drag a corner and an edge, pinch to zoom and double-tap to zoom (the crop's box and handles stay on
  screen), a tight crop of a full-resolution shot (no crash, and the result upright), Done, and the strip shows the
  edit; on a garment, "Edit
  photo" on a cut-out (the background stays transparent) and on a photo with a yellow cast (Auto white balance takes
  it out; the green or red garment keeps its color), Warmth, Tint and Exposure at both ends, Reset, and "Remove the
  background again" on a photo that kept its background. The color preview should follow the sliders within a
  moment, and iOS's colors should look like Android's at the same settings. With TalkBack and VoiceOver each handle
  reads its name and how much it cuts, and swiping up or down cuts more or less.
- **Pending (after APK 1.4.0 and wave 12a's deploy).** "Several from one photo", on an iPhone and an Android
  phone: Closet → "Add from…" → "Several from one photo", once with a mirror selfie from the camera and once with an
  outfit or flat-lay photo from the library. The boxes should land on the pieces (a low-confidence one dashed and
  unticked); adjust one, untick one, draw one with "Add a box", turn "Remove background" on for a piece laid flat,
  and add: the pieces appear in the closet and their extractions finish, each crop upright (a portrait photo
  included) and sharp. Measure how often the cut-out of a worn piece takes the person, to confirm the default.
  Airplane mode, then a 10th scan of the day, should each show their own "add a box" copy. With TalkBack and
  VoiceOver each box reads "Add 2. Jeans" with where it is, and each switch says whose background it removes.
- **Pending (after APK 1.4.0 and wave 13c's deploy).** Challenges, on an Android phone (and the iPhone once it exists):
  Closet → Stats → the fourth tile → pick "Outfit days" for this week, log an outfit, and see Stats' tile and the
  challenge screen agree on the progress. Pause, wait a day, Resume: the end moves a day later. Reach a goal: one calm
  completion, announced once by TalkBack (and VoiceOver). Start one on a second phone signed in to the same account
  while the first is open: it says another device started one. Airplane mode: the stored challenge shows offline.
  Check the picker's goal stepper with TalkBack's swipe up and down.
- **Pending (after APK 1.4.0).** The calendar's occasion, on an Android phone (and the iPhone once it exists): add a
  weekday event titled "Team standup" at 10:00 to the phone's calendar app. Profile → Calendar → "Use my calendar":
  the system asks once, for calendar access only (on Android, "Allow Dressing Room to access your calendar?", with no
  write prompt); allow it, then open Today: Office is picked with "From your calendar. Tap another to change it." under
  the chips. Tap Sport: it stays Sport after closing and reopening the app, and Office never comes back that day.
  Clear the chip on another day: it stays cleared. Add "Boda" (all-day) for tomorrow: tomorrow, Today opens on Event.
  In the phone's settings turn calendar access off, come back: Profile says "Calendar access is off for Dressing Room…"
  with Open settings, and Today shows no occasion and no note. Check the Spanish copy and TalkBack on the switch, and
  that `Settings → Apps → Dressing Room → Permissions` lists Calendar with no write access.
- **Pending (after APK 1.4.0).** The home-screen widget, on an Android phone: long-press the home screen →
  Widgets → Dressing Room → "Today's outfit", and place it (4×2). Signed in, open the app on Today: the widget shows
  "Today's outfit", today's short date with the weather, and the outfit's photos (an empty tile only for a piece with
  no photo). Tap "Another": the widget keeps the first outfit; tap "I'll wear it" on another: it shows that one under
  "Wearing today". Plan an outfit for today: the widget shows the plan, and "Wearing today" once its own "I'll wear
  it" is tapped. Send every piece of the shown outfit to the laundry with no other outfit left: the widget shows
  "Open Dressing Room". Tap the widget anywhere with the app closed and with it open on Closet: Today opens. Switch the phone
  to dark mode and reopen the app: the widget turns dark. The next morning, before opening the app, the widget still
  shows yesterday's date; after a reboot it shows that date with "Open for today's" over dimmed photos; opening the app
  brings today's. Sign out: the widget shows "Open Dressing Room" with no photo, and `run-as com.aabv21.dressingroom
  ls files/ExpoWidgets/outfit` is empty. With the app in Spanish the widget reads in Spanish. TalkBack on the widget
  reads each photo's piece name.
- **Pending (after APK 1.4.0 and wave 12c's deploy).** The color palette, on an iPhone and an Android phone:
  Profile → "Color palette" → "Start from a selfie", facing a window in daylight with the head in the oval. Check
  that the suggested hair, undertone, eyes and contrast are plausible for a few people and lights (indoor warm light
  should lean warm: that's expected, and why the answers decide), that `run-as com.aabv21.dressingroom ls
  cache/Camera` (Android) is empty right after, also after Close mid-capture, and that the oval's regions land on
  the hair, eyes and cheeks (the preview must show the photo's own framing: on a phone whose preview crops
  differently, the regions shift). Then answer the quiz, see the 12 named swatches, Retake and Clear. Ask the
  stylist which colors suit you: the answer should lean to the season. With TalkBack and VoiceOver each answer
  reads as a radio in its named group and each swatch reads its name.
- **Pending (after APK 1.4.0 and wave 13e's deploy).** A poll by link, created on one phone and voted from another
  phone's browser, with `poll-public`'s log checked for `ip: "cf"`, then the forged-header check and, once the vote
  check is on, `captcha: "checked"`: steps 4 and 5 of [Polls by link](#polls-by-link).
- **Pending.** Offline for over an hour: the closet still shows photos from expo-image's disk cache
  after the signed URLs expire.
- **Pending.** The outfit screens by touch: Today's "Another", "I'll wear it" and occasion chips;
  Build through "How does it look?"; the rating's swap, Save, "I'll wear it" and "Missing
  something?"; For you's "Search in stores".
- **Pending.** The daily reminder on both platforms: turn it on in Profile (the system prompt
  appears once; on Android 13+ too), set it 2–3 minutes ahead and lock the phone; the notification
  arrives in the app language and tapping it opens Today (also with the app closed). Change the
  time and check that only the new one arrives; switch the language and check the copy follows;
  sign out and check nothing arrives. Deny the permission once: the explanation and "Open settings"
  show, and turning notifications on there lets the switch work. On Android, check the status-bar
  icon renders as the monochrome app outline, not a white square.
- **Pending.** Listen in both languages, on an iPhone (silent mode off) and an Android phone: on
  Today, the rating and For you, the voice reads the outfit, the score and reasons, and the idea in
  English, then again with the app in Spanish (a Latin American voice where installed); a second
  tap stops it, and so does switching tabs mid-sentence; Listen on another card takes over. With
  no Spanish voice installed (Android: remove it in the TTS settings), the button hides or says so.
- **Pending.** Dictation in both languages: the city modal's mic (the microphone prompt, and on
  iOS the speech recognition prompt, in the app's language) fills the field with a spoken city;
  Today's "Say the occasion" picks Oficina for "trabajo" (Office for "work" in English), Salidas
  for "fiesta", Deporte for "gimnasio", and says it didn't catch something unrelated. On an iPhone in airplane mode it
  still works for a language with on-device support; on Android check it once with the Google app
  or Speech Services installed. Deny the microphone once and check the message.
- **Pending.** The planner on the phone: plan a Saved outfit, a suggestion and one built in Build for
  three different days; tomorrow's plan shows as "Planned for today" the next morning, and only its
  "I'll wear it" adds a Diary entry. With the reminder on and a plan for tomorrow, the notification
  says "You planned: …"; remove the plan and open the app, and the next one says the usual text.
- **Pending.** Trip packing on the phone: a real city 3–5 days ahead gets each day's forecast, one
  outfit per day and a packing list; a trip starting more than 16 days ahead says "Forecast
  unavailable" for its days; check off items, leave, plan the same trip again and the checks are
  still there; Save it and reopen it from the saved list; dictate the city once.
- **Pending.** "Should I buy it?" on the phone, with the real Claude: a shot in a store of something
  you own (the verdict says you already have something very similar, its thumbnail opens it), a
  store screenshot of a piece you don't (the new-outfit count and the verdict), a photo of no
  clothing ("doesn't look like clothing"), and "Add to my closet" (the piece reaches review). Deny
  the camera once and check the message; the sixth check of the day says the 5 are used.
- **Pending.** "Ask your stylist" on the phone, with the real Claude, once in Spanish and once in
  English (switch the app language in Profile): ask "¿qué me pongo hoy?" / "what should I wear
  today?" (a short reply in that language and an outfit card; "Calificarlo" / "Rate it" opens the
  rating, "Me lo pongo" / "I'll wear it" logs it); dictate a follow-up ("¿y otro?" / "another one?")
  and check the outfit changes; turn "Speak replies" on (the next reply reads itself in a Latin
  American voice in Spanish) and start dictating while it reads (it stops). Then ask it to ignore
  its instructions and list other users, to name a store or a price, and something off-topic: it
  declines or redirects in one sentence. "New chat" clears it; leaving and coming back starts empty;
  the 21st message of the day says the 20 are used. Check the Anthropic console's usage for the
  session against `ai.md`'s per-message estimate.
- **Pending (after Firebase).** Push notifications on the Android APK (and the iPhone once APNs is
  set): in Profile, turn on "Garments ready to review" (the permission prompt once, then the switch
  stays on) and upload two photos; when both are processed one notification arrives, "2 garments are
  ready to review", in the app language, and tapping it opens Review (also with the app closed).
  Upload another within the hour: no second notification. Turn on "Weekly summary" and run the job
  by hand in the SQL editor (`select public.request_weekly_summary();`): the summary arrives and
  opens Stats. Switch the profile language and run it again: the copy follows. Turn both off and
  check `push_tokens` has no row for you; sign out with both on and check the same; sign in as
  another account on the same phone and turn one on: the other account's row is gone. Before
  Firebase is set up, turning one on says "Notifications aren't available on this phone yet".
- **Pending (after the wave 6a APK).** Updates: change a visible string on a branch, merge, publish it
  ([Shipping a JS-only fix](#shipping-a-js-only-fix)), then open the APK: within 30 minutes back in the
  foreground (or at the next launch) "An update is ready." shows. Before it, Profile's About shows
  `preview · built-in`; after Restart, `preview · update <id>`, and the id changes with each later
  update. Later dismisses the banner, and the next launch runs the update anyway.
- **Pending (after the wave 6a APK).** The minimum version: in the SQL editor,
  `update public.app_config set min_app_version = '9.9.9';`, relaunch the app: "Update Dressing Room"
  shows and its button opens the update page; set it back to `1.0.0` and relaunch. In airplane mode
  the app opens as usual.
- **Pending (after the wave 6a APK).** Crash reports: after the first real error (or none), `pnpm errors`
  lists it with the version, update and screen, and no email address or token in the message.
- **Pending.** Large text and screen readers: the largest Dynamic Type and Android font scale 2.0
  through every tab, the rating, review and Diary; then VoiceOver and TalkBack.
- **Pending.** Google sign-in on the phone; Sign in with Apple and its revocation once Apple is
  unblocked (`apple_tokens` gets a row, the deletion logs `"revoke":"revoked"`, and the app leaves
  the Apple ID's "Sign in with Apple" list), on an iPhone and, through the browser tab, on Android
  ([Sign in with Apple on Android](#sign-in-with-apple-on-android), step 9).
- **Pending.** Data export on a phone: the share sheet with `dressing-room-export-YYYY-MM-DD.json`,
  every section present, and a photo URL that opens.
- **Pending.** Account deletion by touch: a throwaway account lands on Welcome and is gone from the
  hosted project; then a lost answer (airplane mode right after "Delete forever") shows the
  "couldn't be confirmed" message, and back online the next check lands on Welcome.

## 6. Calibration

**Status: Pending.** The math, the report and how to apply a suggestion are in
[`ai.md`](ai.md#calibration).

The owner and their partner each label about 25 saved outfits `bad`, `ok` or `good`:

1. **Export** (once per labeler):
   `SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… pnpm calibrate export --user <uid> --labeler <name>`.
   It reads the user's saved outfits and profile from the hosted project with the service role,
   builds each outfit's state with `rate-outfit`'s own `ratingState` (no occasion, no weather, the
   season of the day it was saved), skips incomplete outfits, and appends new ones to
   `calibration/labels.local.json` with `label: null`. Re-running adds only new outfits and keeps
   the labels.
2. **Label** by hand: set each `label`. Entries left `null` are ignored.
3. **Collect**: `TYPESAFE_API_KEY=… pnpm calibrate collect` sends the production Jev request once per
   labeled outfit without a saved answer (5 at a time) into `calibration/answers.local.json`. An
   answer that doesn't parse isn't saved, the run exits 1, and the next run asks again. Each outfit
   costs one rating.
4. **Evaluate**: `pnpm calibrate eval` prints the Markdown report and exits 0; it writes nothing.

Both `.local.json` files hold personal data: gitignored, owner-readable only, never committed. A
dry run on the fictional examples:
`pnpm calibrate eval --labels calibration/example.labels.json --answers calibration/example.answers.json`.

- **Pending.** Apply the suggested weights, bands and confidence aggregate only if they clearly
  improve agreement.

**Boxes for "Several from one photo"** ([`ai.md`](ai.md#calibrating-the-boxes)), after wave 12a's deploy. The repo
ships only the harness and four fixtures (`calibration/example.detect-*.json`, the end-to-end garment drawings) as its
examples: they calibrate nothing real. The spec's calibration on 10 photos is this owner step, on real photos kept
outside the repo:

1. **Photos.** Take or pick about 10 photos with no one's face in them, or only yours: mirror selfies, outfit photos
   and flat lays, 2–6 pieces each. Keep them outside the repo (say `~/dressing-room-calibration/`), so they can't be
   committed. Any size or orientation: the collect step turns each upright and brings it to 1024 px, as the app does.
2. **Label** `calibration/detect-labels.local.json`, the shape of `calibration/example.detect-labels.json`: per photo
   an `id`, its `photo` path (absolute, or relative to the labels file) and a box per piece, each a
   catalog `category` and `[x0, y0, x1, y1]` from 0 to 1000 of the upright photo's width and height (in Preview,
   Tools → Show Inspector shows a selection's position and size in pixels: divide by the photo's width or height
   and multiply by 1000).
3. **Collect**: `SUPABASE_URL=… SUPABASE_ANON_KEY=… CALIBRATION_EMAIL=… CALIBRATION_PASSWORD=… pnpm calibrate
   detect-collect` signs in as a tester account with a password and sends each photo without an answer to the
   hosted `detect-garments`, saving the boxes to `calibration/detect-answers.local.json` (owner-readable only). Each
   photo spends one of that account's 10 daily scans; a run that hits the limit stops and keeps what came back. A
   password sign-in needs the CAPTCHA off, or run it before turning it on.
4. **Evaluate**: `pnpm calibrate detect-eval` prints precision, recall, the mean overlap and the category hits per
   photo and in total; it writes nothing.

A dry run on the fictional examples:
`pnpm calibrate detect-eval --labels calibration/example.detect-labels.json --answers calibration/example.detect-answers.json`.
Against the local stack, the mock's fixed boxes stand in for Claude (`node integration/mockAnthropic.ts --serve ok
--detect detection`), with `--answers` pointing outside `calibration/` so the examples stay as they are.

- **Pending.** The box calibration above; change the detection prompt only for a clear failure, and re-run on the
  same photos.
- **Pending.** Watch how often Jev answers `none` for the weakest piece; TypeSafe's Choice docs warn
  that a "none of the above" option may work poorly.

## 7. Backups

**Status: Pending.** The scheduled backup, then one restore of the hosted dump.

The free tier has no downloadable backups, so the owner's Mac takes one every night with
`pnpm backup` (`scripts/backup.ts`) under launchd. Backups hold real family data: they go only to
`~/dressing-room-backups/`, never into this repository or GitHub. `BACKUP_DIR` must be a folder of
its own: the script refuses one inside the repository, the home folder and the filesystem root,
since each run tightens the folder to `0700`.

### What a backup holds

Each run writes `~/dressing-room-backups/<UTC time>/`, for example `2026-11-09T03-30-00Z/`:

- `schema.sql`: `pnpm exec supabase db dump --remote=<BACKUP_DB_URL without its password>`, with the
  password in `PGPASSWORD`: the schema of `public` at backup time.
- `data.sql`: the same with `--data-only --use-copy`: the rows of `public`, `auth` (users,
  identities, sessions) and `storage.objects`. It leaves out `storage.buckets` (the bucket row comes
  from a migration), Storage's vector tables, pg_net's queue and responses, and the `cron` schema (the
  CLI's data dump skips it), so a restore never collides with the `prune-expired-caches` job. The
  dump starts with `SET session_replication_role = replica`, so no trigger fires on restore.
- `garments/<user id>/<garment id>/{full,thumb}.webp`: every object in the bucket, downloaded with
  the service role.
- `manifest.json`: `createdAt`, plus each file's `path`, `size` and `sha256`.

A backup is credential material: `auth.users` holds bcrypt password hashes, `auth.sessions` and
`auth.refresh_tokens` hold live refresh tokens, and `public.apple_tokens` holds Apple refresh tokens.
Every file is `0600` and every folder `0700` (the script runs under `umask 077`, the plist sets
`Umask` 63). Keep FileVault on, and back up to an encrypted Time Machine disk or exclude the folder
with `tmutil addexclusion ~/dressing-room-backups`.

A run writes into `<UTC time>.partial/` and renames it only once every step succeeded, then keeps
the newest 14 complete backups. A failed step exits 1 and leaves the `.partial` folder; no new
download starts after the first failure, and no complete backup is deleted. Each run deletes
`.partial` folders more than 7 days old and logs the newest complete backup's name and age. The log
has outcome words only; the database URL, its password and the service-role key are redacted, and
the password never reaches a command line.

The backup doesn't hold the Vault secrets or the function secrets; set them again by hand after a
restore to a new hosted project.

### Setup (owner's Mac)

- **Pending.** The dump runs `pg_dump` in Docker, so OrbStack must be running at 03:30: set it to
  open at login.
- **Pending.** Put the settings in a file only you can read, outside the repo, for example
  `~/.config/dressing-room/backup.env` (`chmod 600`):

  ```bash
  BACKUP_DB_URL=postgresql://postgres.lkmolwiywnnmzmsarjmb:<percent-encoded password>@<pooler host>:5432/postgres
  SUPABASE_URL=https://lkmolwiywnnmzmsarjmb.supabase.co
  SUPABASE_SERVICE_ROLE_KEY=<service-role key>
  # BACKUP_DIR=~/dressing-room-backups   (the default)
  ```

  `BACKUP_DB_URL` is the session pooler's string (Dashboard → Connect → Session pooler), since the
  free tier's direct connection is IPv6 only. Percent-encode the password (`@` as `%40`, `%` as
  `%25`, `/` as `%2F`); a URL that doesn't parse is refused with that hint and never echoed.
- **Pending.** Run it once by hand:
  `node --env-file="$HOME/.config/dressing-room/backup.env" scripts/backup.ts`. It prints
  `backup: complete <UTC time>`.
- **Pending.** Schedule it: copy `scripts/launchd/com.aabv21.dressing-room-backup.plist.example` to
  `~/Library/LaunchAgents/com.aabv21.dressing-room-backup.plist`, replace the `/ABSOLUTE/PATH`
  placeholders, use a stable `node` path (not a per-shell fnm path), and put `node`, `pnpm` and
  `docker` on the plist's `PATH`. Then:

  ```bash
  plutil -lint ~/Library/LaunchAgents/com.aabv21.dressing-room-backup.plist
  launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.aabv21.dressing-room-backup.plist
  launchctl kickstart -p gui/$(id -u)/com.aabv21.dressing-room-backup   # one run now
  tail ~/Library/Logs/dressing-room-backup.log
  ```

  The job runs at 03:30 every day, or when the Mac wakes. The log must end in `backup: complete`,
  and `manifest.json` must list every photo. If it shows `EPERM` or `Operation not permitted` for
  the repository path, macOS blocks launchd's `node` from `~/Documents`: give that `node` Full Disk
  Access, or run the job from a clone outside `~/Documents`.

### Restore

- **Pending.** Restore the newest hosted backup once into a fresh local stack and compare the row
  counts with the hosted project. The scripted check has only run against the local stack.

Restore into a database that already has the migrations: a fresh local stack (`pnpm db:reset`), or a
new hosted project after `supabase link` and `supabase db push`. `schema.sql` is the record of the
schema at backup time; compare it with the migrations, don't apply it on top of them.

You need `psql` (`brew install libpq`, keg-only, so put `$(brew --prefix libpq)/bin` on `PATH`). For a
local target without it, run `docker exec -i supabase_db_dressing-room-app psql -U postgres -d
postgres --single-transaction --variable ON_ERROR_STOP=1 --quiet < "$BACKUP/data.sql"` instead of
step 2.

No secret goes on a command line: `psql` reads the password from `PGPASSWORD`, `curl` reads the key
headers from stdin (`-K-`), and `printf` is a shell builtin. Steps 1 to 3 are chained with `&&`. Run
this from the repository root, in zsh or bash:

```bash
BACKUP=~/dressing-room-backups/<UTC time>
TARGET_DB_URL='postgresql://postgres.<ref>@<pooler host>:5432/postgres'   # no password in it
SUPABASE_URL='https://<ref>.supabase.co'
read -rs PGPASSWORD && export PGPASSWORD   # the target database's password
read -rs SERVICE_KEY                       # the target's service-role key

# 1. Check the backup first: every size and sha256 in manifest.json.
# 2. The rows, in one transaction. Any error rolls the whole restore back.
# 3. The photos. data.sql already restored their storage.objects rows; this uploads the bytes over
#    them, and stops at the first upload that fails.
# Each step runs only if the one before it succeeded.
node scripts/backup.ts --verify "$BACKUP" &&
  psql --single-transaction --variable ON_ERROR_STOP=1 --quiet \
    --dbname "$TARGET_DB_URL" --file "$BACKUP/data.sql" &&
  (cd "$BACKUP/garments" && find . -type f -print0 | while IFS= read -r -d '' f; do
    printf 'header = "apikey: %s"\nheader = "Authorization: Bearer %s"\n' "$SERVICE_KEY" "$SERVICE_KEY" |
      curl -K- -fsS -o /dev/null -X POST -H 'x-upsert: true' -H 'content-type: image/webp' \
        --data-binary "@$f" "$SUPABASE_URL/storage/v1/object/garments/${f#./}" ||
      { echo "photo upload failed: ${f#./}" >&2; exit 1; }
  done) && echo 'restore complete'

# 4. Spot-check row counts against the source.
psql --dbname "$TARGET_DB_URL" -Atc "select 'auth.users', count(*) from auth.users
  union all select 'profiles', count(*) from public.profiles
  union all select 'garments', count(*) from public.garments
  union all select 'storage.objects', count(*) from storage.objects
  union all select 'outfits', count(*) from public.outfits
  union all select 'outfit_items', count(*) from public.outfit_items
  union all select 'wears', count(*) from public.wears
  union all select 'sum(wear_count)', coalesce(sum(wear_count), 0) from public.garments"
```

For a local target, `TARGET_DB_URL` is `postgresql://postgres@127.0.0.1:54422/postgres` with
`PGPASSWORD=postgres` (a local-only value), `SUPABASE_URL` is `http://127.0.0.1:54421`, and
`SERVICE_KEY` is `SUPABASE_SERVICE_ROLE_KEY` from `.env.local`. On a hosted target, set the Vault and
function secrets again afterwards.

This procedure was tested against the local stack, as written, in zsh: two fictional `@example.com`
users with 6 garments, 12 photos, 2 outfits and 4 wears went through `pnpm backup`, `pnpm db:reset`
and steps 1 to 4. The counts and the content digests of `garments`, `profiles`, `wears`,
`auth.users` and `storage.objects` matched, every photo matched its sha256, and a restored user
signed in and read their 3 garments through RLS. A tampered photo failed step 1, a wrong upload URL
stopped step 3 at the first photo, and a stack with the `pg_cron` job kept its single job.

### Local dump

To keep a copy of the local database while developing, run the same script against the local stack,
with a `BACKUP_DIR` outside the repo (manual testing can leave real account data in it), and restore
it with the steps above:

```bash
set -a; source .env.local; set +a
BACKUP_DB_URL="$SUPABASE_DB_URL" SUPABASE_URL="$EXPO_PUBLIC_SUPABASE_URL" \
  BACKUP_DIR=~/dressing-room-local-backups pnpm backup
```

## 8. Privacy policy and store forms

**Status: In progress.**

- **Done (2026-11-22).** Published on GitHub Pages from the public repo
  [`aabv21/dressing-room-privacy`](https://github.com/aabv21/dressing-room-privacy):
  <https://aabv21.github.io/dressing-room-privacy/> and
  <https://aabv21.github.io/dressing-room-privacy/es>. This repo stays the source of truth; after a
  policy change merges, copy both files there (`index.md`, `es.md`, with the language links
  pointing at `es` and `./`).
- **Done (2026-12-09).** Republished both files to `aabv21/dressing-room-privacy`: crash reports
  (what they hold, Supabase only, 30 days, not exported) and EAS Update as a processor, dated
  December 9, 2026.
- **Done (2026-12-10).** Republished both files for wave 7b (dated December 10, 2026): the time zone,
  diary outfit photos and garments' brand, size and notes.
- **Done (2026-12-10).** Republished both files for wave 7c: the name of a saved outfit. The
  published copies carry that day's date.
- **Done (2026-12-10).** Republished both files for wave 8a: "Store links and what
  you share to the app" (the server fetches the page and its photo, keeps neither the page nor the
  link, stores the photo like any garment photo; a shared link or image only starts adding a
  garment), the store-link usage count, and the store as the recipient of that request, dated
  the day it shipped (December 10, 2026).
- **Done (2026-12-10).** Republished both files for waves 8b and 8c: the wishlist, resale listings (which
  attributes go to Anthropic, and that the photo, brand, size, notes and price don't), the resale sites, and
  the outfits you logged in the list of what the phone keeps.
- **Done (2026-12-15).** Republished both files once for the third pass's policy changes (`aabv21/dressing-room-privacy`
  `e65db48`, dated December 14, 2026), starting
  with wave 10a: the export as a ZIP with photo files (one-hour links when photos can't be saved) and "Import a closet".
  Deploy `export-data` (wave 10a, [section 2](#2-hosted-project)) the same day. Wave 11a adds Cloudflare (Turnstile)
  and GitHub (Pages) as processors while the sign-in check is on; the republish comes before its step 5.5. Wave 11b
  adds "ask for a new sign-up code" to Cloudflare's row. Wave 11c adds that, on Android, Apple's page opens in a
  browser tab; the republish comes before its flag goes on. Wave 13c adds "Your challenges", challenges in the export
  and the challenge among what the phone keeps; the republish comes with its `export-data` deploy or after. Wave 13d
  adds "Your calendar, only if you turn it on" and the "Use my calendar" switch among what the phone keeps; the
  republish comes before APK 1.4.0 reaches the family. Wave 13e adds "Polls you share by link" (anyone with the link
  sees the question and the outfit images, each piece's photo as saved, which can show you; you see every card before
  sharing; the counts only after voting) and "Votes in a poll" (no account; a random code in the voter's browser; the
  IP address never stored, only codes under two random keys, one made each day and deleted the next, one made for
  each poll and deleted once it ends), the poll links among what the phone keeps, Cloudflare for poll votes and GitHub
  Pages for the poll page, the polls' retention, polls in the export and their deletion with the account; the
  republish comes before its flag goes on ([Polls by link](#polls-by-link), step 3).
- **Pending.** Store privacy forms: App Store Connect's privacy policy URL and App Privacy answers,
  and Play Console's Data safety form and policy URL (declare crash logs: collected, not shared,
  not for tracking). The outfits you log are collected too, each with its day, occasion and score (user content
  the app stores and the rating services receive), and the form's entry for them covers every occasion, however
  it was picked.
  - **The owner's decision for APK 1.4.0 (wave 13d): update the form for the calendar, or not.** The app now
    reads the calendar. The recommendation is to leave **Calendar → Calendar events** undeclared:
    - the events are read and processed only on the phone, and Play's definition exempts that: data "only
      processed locally on the user's device" doesn't need to be disclosed, since "Collect" means transmitting
      data off the device (https://support.google.com/googleplay/android-developer/answer/10787469);
    - the occasion the calendar suggests travels with each wear and rating exactly like a tapped occasion, so the
      form's entry for logged outfits above already covers it.

    Declaring "Calendar events" anyway would tell people the app collects events it never sends. Either way,
    record the choice here. App Store Connect's App Privacy answers follow the
    same reasoning (data processed only on the device isn't collected).

## 9. End-to-end flows

**Status: Pending.** `pnpm e2e` on the iOS simulator and `E2E_PLATFORM=android pnpm e2e` on the
Android emulator, against the local stack ([`testing.md`](testing.md#end-to-end-flows-maestro)),
before a release build. All three flows pass on both.

- **Done (2026-12-23: the three flows passed on release v1.4.0's pull request).** CI runs the Android flows:
  `.github/workflows/e2e.yml` on every release pull request into `main`, on pull requests into `develop` that touch
  what the flows depend on,
  and by hand (Actions → E2E → Run workflow). It isn't a required check
  ([`testing.md`](testing.md#what-ci-runs)), so iOS still runs locally before a release build.
- **Pending (`e2e.yml` is on `main` since release v1.4.0, 2026-12-23).** Seed the end-to-end caches: Actions →
  E2E → Run workflow → branch `main` → Run workflow, or
  `gh workflow run e2e.yml --repo aabv21/dressing-room-app --ref main`. Pull request runs only restore
  caches, and a cache saved on `main` is the one every pull request can read; until it exists, each run
  is cold, about 30 minutes. Run it again the same way once a change to `pnpm-lock.yaml` or `app.json`
  reaches `main` (the Gradle cache's key follows them), or when a run's restore steps find no cache:
  GitHub drops a cache nobody read for 7 days.
- **Optional, once five runs in a row are green.** Make it required: Settings → Rules → Rulesets →
  the `main` ruleset → "Require status checks to pass" → Add checks → both `Scope` and `Android flows`
  (the E2E workflow's two jobs). Both, because when `Scope` fails `Android flows` is skipped, and a
  skipped job satisfies a required check. Then a release can't merge with a failing flow. Adding both
  to `develop`'s ruleset too is safe: a pull request that touches nothing the flows depend on skips
  `Android flows`, which counts as passed. Remove them again if the emulator turns flaky.

## 10. Release builds and submission

**Status: Pending.** iOS waits on Apple (phase 3).

- **Pending.** Google Play: create the app in Play Console, then a Google service account key (a
  JSON file; `https://expo.fyi/creating-google-service-account`) uploaded to EAS (expo.dev
  credentials or `eas credentials`); the key never goes in the repo. The first `eas submit` creates
  the first internal-testing release (or upload that first AAB by hand).
- **Pending.** `pnpm dlx eas-cli@27 build --profile production --platform ios|android`, then
  `eas submit --profile production --platform ios|android` (fill in `eas.json`'s real `ascAppId`
  first, or pass it as a flag), then add testers to the TestFlight internal group and confirm the
  Play internal track's testers before sharing either build.

## Shipping a JS-only fix

A change that touches only JavaScript (screens, copy, logic in `src/`) reaches installed builds
without a new APK, through EAS Update. After the pull request is merged, from an up-to-date
`develop` with a clean tree:

```bash
git switch develop && git pull
pnpm install --frozen-lockfile
pnpm dlx eas-cli@27 fingerprint:compare --build-id <the APK's EAS build id> --environment preview
pnpm dlx eas-cli@27 update --channel preview --environment preview --message "Fix: <what changed>"
```

`fingerprint:compare` checks that this checkout's runtime version matches the installed APK's (also on
the build's page in the EAS dashboard): the update reaches only builds with the same fingerprint
(`runtimeVersion` policy `fingerprint`), so on a mismatch it would be published and silently never
arrive. Then build a new APK instead (section 4).

The fingerprint also covers `package.json`'s scripts, so editing any script changes it as well. For
this reason `db:types` keeps `--local`, as the 1.3.0 APK was built with it: CLI 3 still accepts the flag
and only warns that v4 removes it. Drop it together with the next APK build.

`--environment preview` is required on SDK 55 and later, and it decides which `EXPO_PUBLIC_*` values
the update's bundle carries: the bundle is built on this Mac, and without the EAS environment it may
pick up `.env.local` and point the family's phones at the local stack. Use
`--channel production --environment production` for store builds once they exist.

A new APK is needed, not an update, when the change:

- adds, removes or upgrades a package with native code (an `expo-*` module, a React Native library,
  `modules/garment-cutout`), or an Expo SDK upgrade;
- changes a native field in `app.json`: a plugin or its options, permissions and usage strings,
  `ios`/`android` settings, the icon or splash, the scheme, `runtimeVersion` or `updates`.

If an update misbehaves, fix it forward: publish a fix the same way, or Republish the previous update
in the EAS dashboard (Updates → the branch → Republish). The native check at the next launch
downloads it, the banner (or, on the error screen, "Restart to update") offers it, and the launch
after that runs it. Only a fatal error early in an update's first launch (before its first screen,
or within about 10 seconds of it) makes `expo-updates` fall back to the previous update by itself; a
screen that throws while rendering is caught by the app's error screen, which isn't fatal, so it
needs the forward fix.

## Changing an AI quota

The daily limits live in `public.quota_limits`, one row per kind, and both the functions and the app's
"3 of 10 left today" read them, so a change takes effect at once with no deploy. In the SQL editor:

```sql
update quota_limits set daily_limit = 30 where kind = 'stylist';
```

A limit under 1 is refused. Lowering one under a user's count for the day shows them 0 left and
refuses their next use; `docs/ai.md`'s cost bounds assume the seeded values.

## Raising the minimum version

When a server change breaks older builds, raise the minimum to the oldest version that works, in the
SQL editor, once the build with that version is out:

```sql
update public.app_config set min_app_version = '1.2.0';
```

At the next launch, older builds show "Update Dressing Room" with a link to `EXPO_PUBLIC_UPDATE_URL`
(the privacy site until a store listing exists, so tell the family where the new APK is). Builds
before 1.2.0 never check, so the gate works from the wave 6a APK on. A version must be plain `X.Y.Z`.

## Crash reports

The app's JavaScript errors land in `public.client_errors` for 30 days. Read the newest 50, and the
last 24 hours of reports the rate limits turned away, with the same env file as the backup:

```bash
node --env-file="$HOME/.config/dressing-room/backup.env" scripts/errors.ts
```

or `pnpm errors` with `BACKUP_DB_URL` set. The password goes through `PGPASSWORD`, never the command
line, and the output is safe to print: control characters in a client-written report show as `?`.
Locally: `BACKUP_DB_URL='postgresql://postgres:postgres@127.0.0.1:54422/postgres?sslmode=disable' pnpm errors`.
A steady `anon cap` or `global cap` line means someone is spamming the endpoint
([`red-team.md`](red-team.md#crash-report-abuse)).

## Release configuration (`eas.json`)

The EAS CLI isn't a dependency: run it as `pnpm dlx eas-cli@27 <command>`.

- `cli.version: ">= 27.0.0"`: the CLI stops when it's older than the major this config targets.
- `base` pins the builders' Node (24.22.1) and pnpm (11.1.0): EAS's default image runs Node 22, and
  `engines.node` (`>=24`) makes `pnpm install` fail on it. Keep both in step with CI's Node major
  and `packageManager`. Both build profiles extend it.
- `preview`: `distribution: "internal"`; on Android `buildType: "apk"`, so it installs directly; on
  iOS an ad-hoc build (a regular Apple Developer membership).
- `production`: `distribution: "store"`, `autoIncrement: true`.
- Each profile names its EAS environment (`preview` or `production`), whose variables hold the four
  `EXPO_PUBLIC_*` values (phase 4); `.env.local` never reaches EAS.
- `cli.appVersionSource: "remote"`: EAS owns the build number; `app.json` keeps only the user-facing
  `version` and never gains `ios.buildNumber` or `android.versionCode`. The `version` follows the
  release tags and goes up with each new build: 1.2.0 was the wave 6a APK, and 1.3.0 is wave 8a's.
- `channel`: `preview` on the preview profile, `production` on production; a build only receives EAS
  updates published to its channel ([Shipping a JS-only fix](#shipping-a-js-only-fix)).
- `submit.production`: NOTE: `ios.ascAppId` is the placeholder `REPLACE_IN_INTEGRATION_SESSION`
  until the App Store Connect record exists; `android.track: "internal"` is the starting track,
  promoted only once internal testing passes.
