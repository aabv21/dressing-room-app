# Database: schema, RLS and storage

The local backend is Supabase (Postgres 17) run via `pnpm db:*` scripts (see [`local-stack.md`](local-stack.md)). This
document covers every table in `public` (profiles, garments, outfits and wears, the planner, challenges,
polls, households, push tokens, the server-only caches and counters, crash reports and the app config), their enums,
triggers and RPCs, row level security, the `garments` storage bucket, and what account deletion and
data export do to them. See
`docs/testing.md` for how these are exercised by pgTAP and the integration Jest project.

## Tables and enums

### `public.profiles`

One row per `auth.users` row (`user_id uuid primary key references auth.users on delete cascade`),
created automatically on signup — see [Signup trigger](#signup-trigger) below. Clients never insert
a profile row (there is no insert policy); it already exists by the time a session has a user, so
every client write is an update — see [Writing a profile](#writing-a-profile-update-never-a-partial-upsert).

| Column                     | Type                  | Notes                                                           |
| -------------------------- | --------------------- | ---------------------------------------------------------------- |
| `user_id`                  | `uuid primary key`    | FK to `auth.users.id`, `on delete cascade`                      |
| `clothing_type`            | `clothing_type`       | nullable                                                         |
| `body_type`                | `body_type`           | nullable                                                         |
| `height_cm`                | `smallint`            | nullable; CHECK 120–230                                          |
| `chest_cm`, `waist_cm`, `hips_cm` | `smallint`      | nullable; CHECK 40–200 each                                     |
| `top_size`, `bottom_size`, `shoe_size` | `text`     | nullable; CHECK 1–10 chars after `btrim`                        |
| `age_group`                | `age_group`           | nullable                                                         |
| `styles`                   | `style[]`             | `not null default '{}'`                                         |
| `occasions`                | `occasion[]`          | `not null default '{}'`                                         |
| `city_name`                | `text`                | nullable; CHECK 1–80 chars after `btrim`                         |
| `city_lat`                 | `double precision`    | nullable; CHECK -90–90; must be null iff `city_lon` is null      |
| `city_lon`                 | `double precision`    | nullable; CHECK -180–180; must be null iff `city_lat` is null    |
| `language`                 | `app_language`        | nullable; null means "follow the device"                        |
| `color_season`             | `color_season`        | nullable; the color palette's season, set by the app's quiz ([`app.md`](app.md#the-color-palette-srcpalette)); nothing else about the palette is stored |
| `timezone`                 | `text`                | nullable; the phone's IANA zone, stored by the app when it changes; the trigger `profiles_check_timezone` refuses (`23514`) a name `pg_timezone_names` doesn't list ([Laundry](#laundry)) |
| `onboarding_completed_at`  | `timestamptz`         | nullable; CHECK requires `clothing_type` to be set when non-null |
| `laundry_auto`             | `boolean`             | `not null default true`; whether a wear moves a garment to the laundry ([Laundry](#laundry)) |
| `wash_after_top`, `wash_after_bottom`, `wash_after_one_piece`, `wash_after_outerwear`, `wash_after_shoes`, `wash_after_bag`, `wash_after_headwear`, `wash_after_accessory` | `smallint` | wears before a garment of that slot goes to the laundry; defaults 2, 4, 2, 8 and null (never) for the other four; CHECK 1–30 or null |
| `created_at`, `updated_at` | `timestamptz`         | `not null default now()`; `updated_at` set and `created_at` kept by triggers on update |

### Enums (exact values)

- `clothing_type`: `feminine`, `masculine`, `everything`.
- `body_type`: `hourglass`, `pear`, `apple`, `rectangle`, `inverted_triangle`, `trapezoid`,
  `triangle`, `oval`. Silhouette sets (enforced client-side, not by a DB constraint): feminine
  `[hourglass, pear, apple, rectangle, inverted_triangle]`; masculine
  `[trapezoid, triangle, oval, rectangle, inverted_triangle]`; everything uses the feminine set.
- `age_group`: `under_18`, `18_24`, `25_34`, `35_44`, `45_54`, `55_plus`.
- `style`: `casual`, `elegant`, `minimalist`, `sporty`, `urban`, `bohemian`, `classic`.
- `occasion`: `office`, `university`, `going_out`, `home`, `event`, `sport`.
- `app_language`: `en`, `es`.
- `color_season`: `light_spring`, `warm_spring`, `bright_spring`, `light_summer`, `cool_summer`,
  `soft_summer`, `soft_autumn`, `warm_autumn`, `deep_autumn`, `deep_winter`, `cool_winter`,
  `bright_winter` (`20261219120000_profile_color_season.sql`). The profile's own RLS and grants cover the
  column; the data export carries it with the rest of the row; account deletion removes it with the row;
  the closet import never writes the profile.

Weight is never collected — there is no column for it, by design: nothing in the app needs it.

### `public.garments`

One row per closet garment (`id uuid primary key`, generated by the client — never a DB default, so
the client can create the id before the photo upload finishes), owned by `user_id uuid not null
default auth.uid() references auth.users on delete cascade`. An index on `(user_id, created_at
desc)` backs the closet grid's per-user, newest-first query.

| Column                     | Type                       | Notes                                                              |
| --------------------------- | -------------------------- | ------------------------------------------------------------------- |
| `id`                        | `uuid primary key`         | no default; the client generates it                                 |
| `user_id`                   | `uuid`                     | `not null default auth.uid()`, FK to `auth.users`, `on delete cascade` |
| `category`                  | `garment_category`         | nullable until extraction/review fills it                           |
| `colors`                    | `garment_color[]`          | `not null default '{}'`; CHECK `cardinality(colors) <= 3`           |
| `pattern`                   | `garment_pattern`          | nullable                                                             |
| `material`                  | `garment_material`         | nullable                                                             |
| `formality`                 | `smallint`                 | nullable; CHECK 1–5                                                  |
| `warmth`                    | `smallint`                 | nullable; CHECK 1–3                                                  |
| `seasons`                   | `season[]`                 | `not null default '{}'`                                             |
| `fit`                       | `garment_fit`              | nullable                                                             |
| `occasions`                 | `occasion[]`               | `not null default '{}'` (reuses Plan 2's `occasion` enum)           |
| `uncertain_fields`          | `garment_field[]`          | `not null default '{}'`; server/function-only, never client-written |
| `extraction_status`         | `extraction_status`        | `not null default 'pending'`; server/function-only                  |
| `reviewed_at`                | `timestamptz`              | nullable                                                             |
| `status`                     | `garment_status`           | `not null default 'available'`                                      |
| `photo_version`              | `smallint`                 | `not null default 1`; CHECK `>= 1`                                   |
| `wear_count`                 | `integer`                  | `not null default 0`; CHECK `>= 0`; server/function-only (Plan 4)    |
| `last_worn_at`                | `timestamptz`              | nullable; server/function-only (Plan 4)                             |
| `pinned_on`                   | `date`                     | nullable; client-writable (Plan 5)                                   |
| `wears_since_wash`            | `integer`                  | `not null default 0`; CHECK `>= 0`; server-only; wears since the garment last left the laundry for available ([Laundry](#laundry)) |
| `washed_at`                   | `timestamptz`              | nullable; server-only; when it last left the laundry for available    |
| `laundry_wear_id`             | `uuid`                     | nullable; server-only; the wear that moved it to the laundry, while it's still there (no foreign key) |
| `count_from`                  | `timestamptz`              | `not null default now()`; server-only; when `wears_since_wash` began counting (the migration's time for older rows) |
| `counted_since`               | `date`                     | `not null`; server-only; the user's calendar day `wears_since_wash` counts from: the last wash's, else the one counting began on |
| `suggest`                     | `boolean`                  | `not null default true`; client-writable; false keeps the piece out of suggested outfits |
| `price`                       | `numeric(10,2)`            | nullable; CHECK `>= 0`; client-writable; what the user paid, for cost per wear; a store link prefills the page's price |
| `currency`                    | `text`                     | nullable; CHECK `~ '^[A-Z]{3}$'` (an ISO 4217 code); client-writable; set exactly when `price` is (CHECK `(price is null) = (currency is null)`) |
| `brand`, `size`, `notes`      | `text`                     | nullable; CHECK 1–60, 1–20 and 1–500 characters; client-writable; the user's own words, null when empty, never sent to an AI provider; a store link prefills `brand` and puts the product's name in `notes` (garments have no name column), and never stores the link |
| `sold`                        | `boolean`                  | `not null default false`; client-writable; CHECK `not sold or status = 'donated'`; the user marked it sold ([below](#a-sold-garment)) |
| `left_at`                     | `timestamptz`              | nullable; server-only; when the garment left the closet: stamped with `now()` by `garments_track_left_at` when the status moves to `donated` (or a garment is inserted donated, an import's), cleared when it leaves `donated`; a sale or any other update keeps it ([below](#when-a-piece-left-the-closet)) |
| `source_id`                   | `uuid`                     | nullable; the garment's id in the export it was imported from, unique per user, no foreign key ([Importing a closet](#importing-a-closet)) |
| `visibility`                  | `garment_visibility`       | `not null default 'private'`; client-updatable, never insertable; `household` lets the owner's household members read the row and its photos ([Household mode](#household-mode)) |
| `lent_to`                     | `uuid`                     | nullable; server-only; FK to `auth.users` `on delete set null`; the household member who borrowed it, while `status` is `lent` (CHECK `lent_to is null or (status = 'lent' and lent_to <> user_id)`); `garments_lent_to_idx` (partial, `where lent_to is not null`) serves a departure's lookup |
| `created_at`, `updated_at`   | `timestamptz`              | `not null default now()`; kept/set by the same triggers as `profiles` |

Enums added here (exact values):

- `garment_category`: tops (`t_shirt`, `blouse`, `shirt`, `polo`, `tank_top`, `sweater`, `hoodie`,
  `cardigan`), bottoms (`pants`, `jeans`, `shorts`, `skirt`, `leggings`), one-piece (`dress`,
  `jumpsuit`), outerwear (`jacket`, `blazer`, `coat`, `vest`), shoes (`sneakers`, `shoes`, `heels`,
  `flats`, `sandals`, `boots`, `loafers`), `bag`, `hat`, accessories (`belt`, `scarf`, `tie`,
  `jewelry`, `sunglasses`, `watch`, `accessory`).
- `garment_color`: `black`, `white`, `gray`, `navy`, `blue`, `light_blue`, `red`, `burgundy`, `pink`,
  `purple`, `green`, `olive`, `yellow`, `orange`, `brown`, `camel`, `beige`, `cream`, `gold`,
  `silver`. The UI hex for each is a TS-only constant (`PALETTE_HEX` in the shared catalog below),
  not a database column.
- `garment_pattern`: `solid`, `striped`, `checked`, `floral`, `polka_dot`, `animal_print`,
  `geometric`, `graphic`, `other`.
- `garment_material`: `cotton`, `denim`, `wool`, `knit`, `leather`, `synthetic`, `silk`, `linen`,
  `other`.
- `garment_fit`: `fitted`, `regular`, `loose`, `oversized`.
- `season`: `spring`, `summer`, `autumn`, `winter`.
- `garment_status`: `available`, `laundry`, `lent`, `donated` (`donated` added by `alter type …
  add value` in `20261109000000_insights_account.sql`, Plan 5). A donated garment is hidden from the
  closet grid, Build, review, slot counts, the goal card, colors, balance and the unused list, but
  its past wears stay in the diary and stats history.
- `extraction_status`: `pending`, `done`, `failed`, `over_quota`.
- `garment_field`: `category`, `colors`, `pattern`, `material`, `formality`, `seasons`, `warmth`,
  `fit`, `occasions` — the subset of fields extraction can mark `uncertain_fields` for review.
- `garment_visibility`: `private`, `household` (`20261222120000_households.sql`).

`garments_lending` (before an update of `status` or `lent_to`, `garments_keep_lending()`, security invoker, no
client execute) keeps the two together: any status but `lent` clears `lent_to`, so the owner's Available is a
return, and `lent_to` cleared while the status still says `lent` (a return, or the borrower's account deleted
through `on delete set null`) makes the piece `available`. An owner's own "Lent out" with nobody in the app
keeps `lent_to` null.

#### When a piece left the closet

`left_at` (`20261220120100_garment_left_at.sql`) is the one home of a piece's leaving day, which the recap and the
let-go challenge read (`leftClosetOn` in `src/closet/closetSelectors.ts`). `updated_at` can't stand in for it:
`maintain_wear_counts()` updates every garment of a wear's outfit, donated ones included, so deleting an old diary
entry would make a piece donated months ago look as if it left today. Two triggers set it, `garments_track_left_at`
(before an update of `status` that changes it) and `garments_track_left_at_insert` (before an insert of a donated
garment); a wear-count update never changes the status, so it never touches the column. The migration backfilled
the rows already donated with their `updated_at`, the best date there was, with `garments_set_updated_at` disabled
for that one statement. Clients have no grant on it; an imported donated garment is stamped on the import's day.
The export carries it with every other column.

#### A sold garment

"Mark as sold" writes `{ status: 'donated', sold: true }`: a flag on `donated`, not a fifth status. Every rule
that drops a donated garment (suggestions, the unused list, counts, review, the push claim) drops a sold
one with no change, while a new enum value would make every deployed function throw on it (`garmentFrom`
refuses an unknown status) until all were redeployed. The `garments_clear_sold` trigger (before an update
of `status`, when it leaves `donated`) sets `sold` back to false, so a Restore, an older app's included,
needs only the status.

**Slot (`top`, `bottom`, `one_piece`, `outerwear`, `shoes`, `bag`, `headwear`, `accessory`) is
derived in TypeScript, not a database column or enum.** `supabase/functions/_shared/catalog.ts`'s
`CATEGORY_SLOT`/`slotOf()` map every `garment_category` to its slot, and `categoriesFor(clothingType)`
filters the catalog by the feminine-only/masculine-only category sets (`FEMININE_ONLY` and
`MASCULINE_ONLY` in the same file). The app imports the same file through
`src/closet/catalog.ts`'s re-export, so the UI and the extraction function never disagree about
category/slot/color data; `src/closet/__tests__/catalog.test.ts` checks every tuple against the
generated `Constants.public.Enums.*`.

### `public.outfits`, `public.outfit_items`, `public.wears` (Plan 4)

One outfit is a set of garments, logged either through a wear (`public.log_wear()`) or saved on its
own (`public.save_outfit()`). `public.outfits (id uuid primary key default gen_random_uuid(),
user_id uuid not null default auth.uid() references auth.users on delete cascade, saved_at
timestamptz, created_at timestamptz not null default now(), score smallint check (score between 0
and 100), name text check (name = btrim(name, E' \t\r\n') and char_length(name) between 1 and 40),
occasion public.occasion)` —
`saved_at` is null unless the outfit was explicitly saved, and `score` is the rating shown when it was
saved (null for a worn outfit, or one an older build saved). `name` and `occasion`
(`20261212130000_saved_outfit_names.sql`) are a saved outfit's optional name (the app trims it and
sends null for a blank one; the check refuses `''`, a name of spaces and one padded with spaces, tabs
or line breaks) and the occasion picked in Build or on Rate when it was
saved; both null otherwise. `source_id uuid` (`20261215120000_closet_import.sql`) is an imported outfit's
id in its export, unique per user ([Importing a closet](#importing-a-closet)); null for one made here.
`public.outfit_items (outfit_id uuid references public.outfits on delete
cascade, garment_id uuid references public.garments on delete cascade, primary key (outfit_id,
garment_id))` is the join table between an outfit and its garments; it has no `user_id` of its own,
so its policies check the referenced outfit/garment instead. `public.wears (id uuid primary key
default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users on delete
cascade, outfit_id uuid not null references public.outfits on delete cascade, worn_on date not
null, occasion public.occasion, score smallint check (score between 0 and 100), created_at
timestamptz not null default clock_timestamp(), photo_updated_at timestamptz)` is one row per logged wear of an
outfit. `photo_updated_at` is set while the wear has an outfit photo (see [the bucket](#storagebuckets--storageobjects-garments-bucket)),
and `wears_worn_on_not_future` (`worn_on <= (created_at at time zone 'utc')::date + 1`) keeps every
wear at most a day after the UTC date it was logged on, which is still today east of UTC; how far
back a wear may be is the app's rule, since the offline queue can send an old day late.

Indexes: `outfits_user_id_idx` on `outfits (user_id)`; on `outfit_items`, `outfit_items_garment_id_idx`
on `outfit_items (garment_id)` — no separate index on `outfit_id` alone, since the primary key
`(outfit_id, garment_id)` already leads with `outfit_id` and serves that lookup; on `wears`,
`wears_user_id_worn_on_idx` on `wears (user_id, worn_on desc)` (backs Stats' and Diary's reads of a
user's wears by date, `src/stats/wearsRepository.ts`'s `listWears`, and every other lookup by
`user_id`, which is why `20261109151326_drop_redundant_wears_user_id_idx.sql` dropped the plain
`wears (user_id)` index Plan 4 also created) and `wears_outfit_id_idx` on `wears (outfit_id)` (backs the wear-count trigger's and
the RPCs' per-outfit lookups). `outfits_user_id_saved_at_idx` on `outfits (user_id, saved_at desc)
where saved_at is not null` backs the Closet's Saved list; it's partial, so worn outfits add nothing
to it (`20261121120000_suggestion_feedback.sql`).

**Clients never insert or update these tables directly in the documented path** —
`public.log_wear()`, `public.save_outfit()` and `public.update_saved_outfit()` (below) are the RPCs
the app calls; the direct writes are a wear's `photo_updated_at` and a saved outfit's `name` and
`occasion` (the Saved list's Rename). Clients may `select` all three
(own rows only), `delete` their own `wears` rows (Plan 5's diary undo) and `delete` their own saved
outfits that no wear points at (the Saved list's Delete; its `outfit_items` go with it through the
FK cascade). `outfit_items` has no delete policy (`delete` is revoked outright on it — see "RLS and
storage rules" below) and no update (revoked outright); on `outfits` only `name` and `occasion` are
granted back for update, under `outfits_update_saved_own` (own rows with `saved_at is not null`, in
`using` and `with check`), so a worn outfit, someone else's, its score or its `saved_at` can't be
changed. Because both RPCs are `security invoker`, the privilege to insert is
still there — gated by each table's own insert policy — so a direct client insert of the caller's
own row is technically possible; it's just never the app's path, and it carries its own self-only
integrity gaps (see "RLS and storage rules" below). See [Logging a wear](#logging-a-wear) and
[Wear count maintenance](#wear-count-maintenance-trigger) below.

**Deleting an outfit does not decrement any garment's wear count — a cascade trap.** `outfit_items.outfit_id
references public.outfits on delete cascade`, so deleting an `outfits` row deletes its
`outfit_items` rows as part of the same statement, before Postgres processes `wears.outfit_id
references public.outfits on delete cascade`'s cascade into `wears` and fires
`wears_maintain_counts` for each deleted wear. By the time that trigger runs, the `outfit_items`
rows it would join through to find "which garments" are already gone, so its `where … and g.id in
(select oi.garment_id from public.outfit_items oi where oi.outfit_id = old.outfit_id)` matches
nothing and no garment's `wear_count`/`last_worn_at` moves. The only client path to delete an
`outfits` row, `outfits_delete_saved_own`, allows it only for a saved outfit that no `wears` row
references, so this can't happen: `save_outfit()` never creates a wear, and `log_wear()` always
creates a new, unsaved outfit. Diary's Delete (`deleteWear`) deletes only the `wears` row, through
`wears_delete_own`, and the trigger lowers the counts; the outfit stays. Any future deletion of a
worn outfit must delete its `wears` rows first and only then the `outfits` row — never the other
order.

### `public.dismissed_outfits`

The combinations the user asked Today not to suggest again ("Not for me" → "Don't suggest this
combination"; `20261121120000_suggestion_feedback.sql`). `(user_id uuid not null default auth.uid()
references auth.users on delete cascade, outfit_key text not null, created_at timestamptz not null
default now())`, primary key `(user_id, outfit_key)`, which leads with `user_id` and so serves the
per-user read without another index. `outfit_key` is the app's outfit identity: the garment ids
sorted and joined by commas (`outfitIdentity` in `src/outfits/wornToday.ts`); a check constraint
holds it to 2–6 lowercase uuids. `lucky-list` reads the caller's rows with the user's token and
leaves those combinations out of its candidates ([`ai.md`](ai.md#the-lucky-list-function)). A
deleted garment leaves its keys behind; they never match again, and the cascade from `auth.users`
removes them with the account.

### `public.planned_outfits`

The outfit planner (`20261122120000_planner_trips.sql`): at most one outfit per user and day, up to
14 days ahead. `(id uuid primary key default gen_random_uuid(), user_id uuid not null default
auth.uid() references auth.users on delete cascade, planned_on date not null, garment_ids uuid[] not
null, occasion public.occasion, created_at timestamptz not null default now())`, unique `(user_id,
planned_on)` (which leads with `user_id`, so it serves the per-user reads by day without another
index), and a check holding `garment_ids` to 2–6 ids. An array can't carry a foreign key, so a
deleted garment's id stays in a plan; the app wears and shows only the pieces still there. A plan is
not a wear: nothing touches `wears` or the counts until Today's "I'll wear it" calls `log_wear`.
`prune_expired_caches()` deletes a plan 30 days after its day.

The app writes through `public.plan_outfit()` ([below](#planning-an-outfit)); the policies check the
same rules on a direct write.

### `public.saved_trips`

A trip the user saved from "Pack for a trip", with the `trip-plan` answer as shown (`result`).
Nothing is stored unless the user taps Save. `(id uuid primary key default gen_random_uuid(),
user_id uuid not null default auth.uid() references auth.users on delete cascade, city text not
null, start_on date not null, end_on date not null, occasion public.occasion, result jsonb not null,
created_at timestamptz not null default now())`. Checks: the trimmed city 1–100 characters, `end_on`
from `start_on` to 9 days after it (10 days at most), and `result` a JSON object of at most 64 KiB
(`pg_column_size`; a 10-day plan is a few KiB). The `saved_trips_limit` trigger (`security definer`,
execute revoked from clients) refuses a user's 51st trip with `23514` (`saved_trips: at most 50
saved trips per user`), holding a per-user advisory lock so two concurrent saves can't both pass
the count; the app lists the newest 50. Index
`saved_trips_user_id_created_at_idx` on `(user_id, created_at desc)` backs the saved list.

### `public.wishlist_items`

A piece the user checked with "Should I buy it?" and saved (`20261214120100_wishlist_resale.sql`). Nothing
is stored unless the user taps Save. Columns: `id`, which the app generates once per check, so a retried
save finds its own row; `user_id` (cascade); the nine attributes typed like `garments`' (`category` not
null), with the same checks; `price` with `currency` (both or neither), `brand` (1–60 characters) and
`note` (1–200); the check's last result, `verdict` (enum `buy_verdict`: `buy`, `think`, `skip`),
`duplicate_ids` (at most 3; no foreign key is possible on an array, so the app ignores ids no longer in the
closet), `new_outfits` (`>= 0`) and `checked_at`; `created_at` and `updated_at`. Its photo is
`{uid}/wishlist/{id}/{full,thumb}.webp`.

The `wishlist_items_limit` trigger (`security definer`, execute revoked from clients) refuses a user's
201st item with `23514`, after refusing another user's row with `42501` (so the limit never tells their
count), under a per-user advisory lock. `wishlist_items_user_id_created_at_idx` on `(user_id, created_at
desc)` backs the list and the count.

### `public.challenges`

One personal challenge at a time (`20261220120000_challenges.sql`): a kind, a target and a window the user
picked, in place of a streak. `(id uuid primary key default gen_random_uuid(), user_id uuid not null default
auth.uid() references auth.users on delete cascade, kind challenge_kind not null, target smallint not null,
starts_on date not null, ends_on date not null, paused_at timestamptz, completed_at timestamptz, ended_at
timestamptz, created_at timestamptz not null default now())`. The app generates the id and keeps it for one
pick across retries, so a retried start whose answer was lost finds its own row. Progress is never stored: the app computes it from the wears and garments it already
has, with one rule per kind ([`app.md`](app.md#challenges-srcchallenges)).

- `challenge_kind`: `log_days`, `rewear_forgotten`, `distinct_outfits`, `every_shoe`, `top_rated_again`,
  `let_go`, `color_variety`, `closet_share`. Adding a kind is a migration (`alter type … add value`) and an
  app change.
- Checks: `target` 1–100 for every kind (each kind's own bounds are the app's, so tuning one needs no
  migration); `ends_on >= starts_on` and `ends_on - starts_on <= 182` (the app picks at most 92 days, and
  resuming after a pause moves the end later, up to 182); never both `completed_at` and `ended_at`; no
  `paused_at` on a closed challenge.
- **Open** means neither `completed_at` nor `ended_at` is set. The partial unique index
  `challenges_one_open_key (user_id) where completed_at is null and ended_at is null` holds one open
  challenge per user, so a second open insert raises `23505`; the app then reloads and shows the open one
  (another phone's start, or its own retried one). A challenge past its `ends_on` stays open in the table
  until the user ends it or starts the next one, which closes it first with `ended_at`.
- Timestamps are written as `'now'`, the server's clock, like `wears.photo_updated_at`, and the guard below
  stamps them with `now()` whatever a client sends.
- `challenges_guard` (before each update, `security invoker`, execute revoked from clients): a completed or ended
  challenge stays closed for anyone (`23514`); for a client's write (`auth.uid()` set), `completed_at`, `ended_at`
  and `paused_at` take `now()` when they're set, and `ends_on` changes only on a resume (`paused_at` from set to
  null), later, by at most the UTC days it rested plus one (the user's own day may be a day off UTC), else
  `23514`. The server's own writes (no claims) skip those checks.
- `challenges_user_id_created_at_idx` on `(user_id, created_at desc)` backs the read of the newest one.
- Writes go through PostgREST, not an RPC: each one touches a single row, RLS and the column grants bound
  it, and the index already enforces the one-open rule, so an RPC would add code without adding a check.
- Household mode leaves it personal: ownership is `user_id` like every other table, and only garments gain
  a shared visibility.

### `public.polls`

"Which one do I wear?" polls shared by link (`20261221120100_polls.sql`): the user picks 2 to 4 saved
outfits, the app uploads each one's card as an image, and friends vote on a public page with no account
([`app.md`](app.md#polls-srcpolls), [`architecture.md`](architecture.md#how-a-poll-by-link-works)). Four
tables: the owner reads the first two under RLS, and the votes and the salts are server-only. The rules the
app and the functions share (the questions, 2 to 4 options, 72 hours, the token's shape) live in
`supabase/functions/_shared/pollRules.ts`, and the checks below hold the same ones.

- `polls`: `(id uuid primary key, user_id uuid not null references auth.users on delete cascade, token_hash
  bytea not null, question poll_question not null, option_count smallint not null, expires_at timestamptz not
  null, closed_at timestamptz, created_at timestamptz not null default now(), vote_salt bytea default
  extensions.gen_random_bytes(32))`. The app chooses the id,
  because it uploads the images under `<uid>/polls/<id>/` before `poll-create` stores the row
  ([`api.md`](api.md#poll-create)). `token_hash` is the SHA-256 of the link's token, unique
  (`polls_token_hash_key`) and exactly 32 bytes; the token itself exists only in the link's fragment and on
  the phone that made the poll. `vote_salt` is the poll's own random salt, 32 bytes or null: it keys the
  per-poll network cap's hashes (`poll_votes.net_hash`) for the poll's whole life, so that cap doesn't reset
  each UTC day, and `poll_cleanup()` sets it to null once the poll is closed or expired, after which its votes'
  `net_hash` can't be tied back to an address. No client can read it. Checks: `option_count` 2–4; `expires_at`
  after `created_at` and at most 72 hours later; `closed_at` null or not before `created_at`. Open means `closed_at` is null and
  `expires_at` is still ahead. Indexes: `polls_user_id_created_at_idx` on `(user_id, created_at desc)` for
  the app's list, and `polls_expires_at_idx` on `(expires_at)` for the sweep.
- `poll_question`: `which_one`, `today`, `tonight`, `work`, `event`. Fixed questions, so no free text
  reaches the public page; their en and es copy lives in the app and in `web/poll/index.html`. Adding one is
  a migration, an app change and a page change.
- `poll_options`: `(poll_id uuid references polls on delete cascade, position smallint, votes integer not
  null default 0, primary key (poll_id, position))`, `position` 1–4 and `votes` 0–200. One row per option,
  its image at `<uid>/polls/<poll>/<position>.webp`. The count is kept here rather than counted from
  `poll_votes`, so the owner reads the counts without any voter's row; only `cast_poll_vote()` writes it.
- `poll_votes`: `(poll_id uuid, voter_id uuid, position smallint, ip_hash bytea not null, net_hash bytea not
  null, created_at timestamptz not null default now(), primary key (poll_id, voter_id))`, with `(poll_id,
  position)` referencing `poll_options` `on delete cascade`. `voter_id` is a random id the voter's browser keeps
  for that poll. Two hashes of the voter's network, each exactly 32 bytes and computed in `poll-public`, so the
  address itself is never stored ([`red-team.md`](red-team.md#polls-by-link)): `ip_hash` is the HMAC-SHA-256 of
  the network (an IPv4 address, or an IPv6 /64) under that UTC day's salt, for the hourly limit; `net_hash` is
  the HMAC-SHA-256 of the wider network (an IPv4 address, or an IPv6 /56) under the poll's own `vote_salt`, for
  the per-poll cap. The rows exist only for the dedupe and the limits.
  `poll_votes_ip_hash_created_at_idx` on `(ip_hash, created_at)` backs the hourly limit across polls, and
  `poll_votes_poll_id_net_hash_idx` on `(poll_id, net_hash)` the per-poll network cap.
- `poll_salts`: `(day date primary key, salt bytea not null default extensions.gen_random_bytes(32))`,
  the salt exactly 32 bytes. One random salt per UTC day, made by the day's first vote and deleted the next
  day by `poll_cleanup()`; once it's gone, a stored `ip_hash` can't be tied back to an address (a poll's
  `vote_salt` does the same for `net_hash` once the poll ends). No secret of the owner's is involved.

The trigger, the service role's RPCs and the daily cleanup are in [Polls by link](#polls-by-link), and the
grants in [RLS and storage rules](#rls-and-storage-rules).

### `public.households`, `public.household_members`, `public.household_invites`, `public.household_join_attempts`

Household mode (`20261222120000_households.sql`): family members share the garments they choose and borrow them;
outfits, suggestions, quotas, challenges, polls and push stay personal ([Household mode](#household-mode)). No
client reads or writes these four tables: RLS is on with no policies and `revoke all` from `anon` and
`authenticated`, and everything goes through the security-definer RPCs below.

- `households`: `(id uuid primary key default gen_random_uuid(), name text not null, created_by uuid references
  auth.users on delete set null, created_at timestamptz not null default now())`. The name is 1–40 characters,
  trimmed, with no control characters, line or paragraph separators, or invisible format characters (soft hyphen,
  bidi marks and overrides, zero-width marks, word joiners, the byte-order mark), so one name can't display as
  another. `households_created_by_idx` serves the foreign key.
- `household_members`: `(household_id uuid not null references households on delete cascade, user_id uuid
  primary key references auth.users on delete cascade, role text not null, display_name text not null, joined_at
  timestamptz not null default now())`. The primary key holds one household per person. `role` is `owner` or
  `member`; the partial unique index `household_members_one_owner_key (household_id) where role = 'owner'` holds
  one owner. `display_name` is the name the household sees, typed when creating or joining (1–30 characters,
  trimmed, the same characters refused as the household's name): never the email, auth metadata or `profiles`,
  which stays own-only.
  `household_members_household_id_joined_at_idx` lists a household oldest first, which is also the hand-off order.
- `household_invites`: `(id uuid primary key default gen_random_uuid(), household_id uuid not null references
  households on delete cascade, code_hash bytea not null unique, created_by uuid not null references auth.users on
  delete cascade, expires_at timestamptz not null, used_at timestamptz, created_at timestamptz not null default
  now())`. `code_hash` is the SHA-256 of the 8-character code, exactly 32 bytes; the code itself is shown once to
  the owner and never stored. Indexes on `(household_id, created_at)` and `(created_by)`.
- `household_join_attempts`: `(id bigint generated always as identity primary key, user_id uuid not null references
  auth.users on delete cascade, attempted_at timestamptz not null default now())`, indexed on `(user_id,
  attempted_at)`: `join_household()`'s tries in the last hour. Each try deletes the caller's rows over an hour old;
  the sequence's usage is revoked from the client roles too.

### `public.push_tokens`

One opted-in phone per row for the server's two notices (`20261125120000_push_notifications.sql`):
`(user_id uuid not null default auth.uid() references auth.users on delete cascade, token text not
null, platform text not null, review_ready boolean not null default false, weekly boolean not null
default false, last_review_push_at timestamptz, updated_at timestamptz not null default now(),
device_secret_hash text not null, primary key (user_id, token))`. Checks: `platform in ('ios',
'android')`, the token `^(ExponentPushToken|ExpoPushToken)\[.+\]$` and at most 255 characters, and
`device_secret_hash` 64 lowercase hex characters. `push_tokens_token_idx` on `(token)` serves the
server's lookups by token alone (a dead token, a takeover, `push-unregister`). The row goes when
both switches are off, on sign-out, and with the account (the cascade).

- `device_secret_hash` is the SHA-256 of the phone's own random secret (256 bits, kv
  `push.deviceSecret`), so only that phone can register or unregister its token
  ([Push notifications](#push-notifications)).
- `last_review_push_at` is server-only: the 60-minute window between "ready to review" pushes.
- `updated_at` is stamped by the `push_tokens_stamp` trigger with `clock_timestamp()` on a
  registration (an insert, or an update of the token, platform or choices), never by a claim.
- Not exported with the token: `export-data` reads every other column but the hash.

### `public.rating_cache`, `public.lucky_cache`, `public.weather_cache` (Plan 4), `public.for_you_cache` (Plan 5), `public.trip_cache`

Server-only caches for the `rate-outfit`, `lucky-list`, `for-you` and `trip-plan` Edge Functions (the first two
share `weather_cache` through `_shared/weather.ts`'s `getLocalWeather`); no client ever reads or
writes them. `public.rating_cache`, `public.lucky_cache`, `public.for_you_cache` and
`public.trip_cache` share the same shape: `(user_id uuid references auth.users on delete cascade, cache_key text, result jsonb
not null, created_at timestamptz not null default now())`, primary key `(user_id, cache_key)`.
`public.weather_cache` is not user-scoped (weather is shared across users at the same place and
hour): `(location_key text not null, hour timestamptz not null, payload jsonb not null)`, primary key
`(location_key, hour)`. All five have RLS enabled with **no policies at all** and `revoke all` from
both `anon` and `authenticated` — same "no API surface" pattern as `usage_counters` below, except
nothing reads or writes them through a `security definer` function either; only `service_role` (the
Edge Functions) ever touches them, bypassing RLS entirely as that role.

`for_you_cache` holds one row per user: each new entry deletes the user's rows under every other key
once it is written (best effort, so a failed delete can leave an older row until the next write).

Nothing in the functions deletes old rows of the other three, and `for_you_cache`'s own delete is
best effort: a new day, occasion, closet edit or profile save writes new keys, and `weather_cache`
gains a row per place and hour. So
`public.prune_expired_caches()` (`20261109200000_prune_expired_caches.sql`) runs daily at 04:00
UTC as the `pg_cron` job `prune-expired-caches` and deletes the rows past each cache's lifetime
below. Each limit carries a margin, since the functions write `created_at` with their own clock:

| Table | Served for (code) | Deleted when |
|---|---|---|
| `rating_cache`, `lucky_cache` | A `degraded: true` result for 1 hour (`DEGRADED_TTL_MS`); any other result has no age limit | Degraded and over 2 hours old, or any row over 30 days old |
| `weather_cache` | The current UTC hour's weather; a typed city's newest row (any hour) also gives its coordinates, which each new hour's row carries on | `hour` over 2 days old |
| `for_you_cache` | 7 days (`FOR_YOU_TTL_MS`), degraded for 1 hour; on a spent quota the same key's expired entry, else the user's newest entry under any key | Over 8 days old and not the user's newest row (each user's newest row stays, whatever its age; an older row for a key that comes back after 8 days is gone, so a spent quota then gets the newest row instead, as `cachePrune` already does) |
| `trip_cache` | 6 hours (`TRIP_TTL_MS`), degraded for 1 hour | Over 7 hours old (`20261122120000_planner_trips.sql`) |
| `planned_outfits` (not a cache) | Today's plan and the 13 days after it | `planned_on` over 30 days before the UTC date, as the privacy policies say |
| `client_errors`, `client_error_drops` (not caches) | Read only by the owner's `pnpm errors` | `created_at` / `hour` over 30 days old (`20261209120000_client_errors.sql`), as the privacy policies say |
| `cron.job_run_details` (this job's rows) | pg_cron never deletes run history | `end_time` over 30 days old |

A rating or lucky list older than 30 days is simply recomputed (one quota use) the next time its
key is asked for. The function is `security definer`, owned by `postgres`, with `search_path = ''`,
and `execute` is revoked from `public`, `anon` and `authenticated`, so only `postgres` (the owner
and the job's role) and `service_role` (which Supabase's default privileges grant) can call it.
It deletes only rows past their retention, so a `service_role` caller gains nothing. `pg_cron` is created `with schema pg_catalog`, as Supabase's Cron
docs show; its tables live in the `cron` schema, and its schedule is in GMT (`cron.timezone`).
`cron.schedule` with an existing job name replaces that job, so scheduling it again under the same
name keeps one job (the migration itself runs once, like every migration). Check the runs with `select * from cron.job_run_details where jobid = (select jobid from
cron.job where jobname = 'prune-expired-caches') order by start_time desc limit 10;`.

### `public.apple_tokens` (Plan 5)

Server-only: one row per user who signed in with Apple and the app it signed into, holding the refresh
token account deletion revokes with Apple before removing the `auth.users` row. `(user_id uuid references
auth.users on delete cascade, refresh_token text not null, created_at timestamptz not null default
now(), client_kind text not null default 'native', primary key (user_id, client_kind))`. `client_kind`
(`20261217120000_apple_token_client_kind.sql`, checked by `apple_tokens_client_kind_check`) names the
Apple client id that issued the token, since Apple revokes only with that one: `native`, the bundle id
(iOS, and every row before it existed), or `web`, the Services ID (Android's web sign-in). The same
migration moved the primary key from `user_id` to `(user_id, client_kind)`, so a user who signs in on an
iPhone and on Android keeps both tokens and deletion revokes both; every existing row, one per user, became
that user's `native` row. RLS is enabled with **no policies at all** and `revoke all` from both `anon` and
`authenticated` — same server-only pattern as the caches above; only `service_role` (the
`apple-token` and `delete-account` Edge Functions) ever touches it. See "Account deletion and data
export" below for how the row is written and used.

### `public.usage_counters`

Backs the extraction quota (100 per user per UTC day), the rating quota (50 per user per day), the
feeling-lucky quota (10 per user per day), the For-you quota (1 per user per day, counting cache
misses only), the trip quota (5 per user per day), the buy-check quota (5 per user per day), the
stylist quota (20 messages per user per day), the store-link quota (20 links per user per day, no
AI: every page `import-link` fetches), the photo-scan quota (10 per user per day, `detect-garments`) and the
poll quota (5 polls per user per day, no AI: `poll-create`). The limits live in `public.quota_limits` (below), not
in the functions. All but extraction count the user's local day (see `quota_day` below), so they
reset at the user's midnight wherever they live.
`(user_id uuid references auth.users on delete cascade, day date, kind quota_kind, count integer
not null default 0 check (count >= 0))`, primary key `(user_id, day, kind)`. `quota_kind` has eleven
values: `extraction` (Plan 3), `rating`/`lucky` (Plan 4, added by `alter type … add value` in
`20261108120000_outfits_wears_caches.sql`), `for_you` (Plan 5, added the same way in
`20261109000000_insights_account.sql`), `trip` (`20261122120000_planner_trips.sql`), `buy_check`
(`20261123120000_buy_check_quota.sql`), `stylist` (`20261124120000_stylist_quota.sql`),
`link_import` (`20261213120000_link_import_quota_kind.sql`), `resale_draft`
(`20261214120000_resale_draft_quota_kind.sql`), `detection` (`20261218120000_detection_quota_kind.sql`) and
`poll` (`20261221120000_poll_quota_kind.sql`), these four alone in their files because the next one seeds their limit, each the same way — each `add value` is its own statement, and the new value
isn't referenced anywhere else in that migration, so it commits in the same transaction as the rest
of it; Postgres only forbids using a brand new enum value in the same transaction that added it, not
adding it). RLS is enabled with **no policies at all** and `revoke all` from
both `anon` and `authenticated` — the table has no API surface of its own; every read and write goes
through `public.consume_quota()` and `public.quota_status()`.

`public.quota_limits (kind quota_kind primary key, daily_limit integer not null check (daily_limit >=
1))` (`20261212120000_quota_status.sql`) holds each kind's daily limit, seeded with the values above
(the functions' former constants), plus `link_import` = 20 (`20261213120100_link_import.sql`), `resale_draft` = 10
(`20261214120100_wishlist_resale.sql`), `detection` = 10 (`20261218120100_detection_quota.sql`) and `poll` = 5
(`20261221120100_polls.sql`: a poll publishes up to four images for up to three days). A table rather than constants in SQL: the owner can raise a limit
for a demo day from the SQL editor with no deploy, as with `app_config`
([`owner-runbook.md`](owner-runbook.md#changing-an-ai-quota)). RLS with no policies and `revoke all`
from `anon` and `authenticated`; only the two definer functions read it. pgTAP pins one row per
`quota_kind` value, so a new kind without a limit fails CI.

`public.quota_day(p_day date) returns date` (stable, no client execute) is the day a counter counts on:
`p_day` when it is within one day of the UTC date (every time zone is), else, or for null, the UTC day.
NOTE: changing the device date can spread one user's calls over up to 3 day counters in 24 h,
acceptable at these limits; upgrade path: count on `profiles.timezone`'s day.

`public.consume_quota(p_user_id uuid, p_kind quota_kind, p_day date default null)` is what every
function calls: `security definer`, `search_path = ''`, executable only by `service_role`. It reads the
kind's `daily_limit` (no row: `false`), then upserts the counter for `(p_user_id, quota_day(p_day),
p_kind)` the same way as below and returns whether it moved. Rating, the lucky list, For you,
`trip-plan`, `buy-check`, `stylist`, `import-link`, `resale-draft`, `detect-garments` and `poll-create` pass the app's local day; `extract-attributes` passes null (its
trigger has no client day), so extraction counts on the UTC day.

`public.quota_status(p_local_day date) returns table (kind quota_kind, used integer, daily_limit
integer, resets_at timestamptz)` is the app's read: `security definer` (the counters and the limits
have no client grant), `search_path = ''`, executable by `authenticated` only, and only ever the
caller's (`auth.uid()`) counters. One row per kind with a stored limit (`poll`'s too, which Profile's "Daily
uses" lists with the rest: [`app.md`](app.md#quota-srcquota)); `used` is 0 without a counter
and is the raw count (the app clamps what's left at 0 when the owner lowers a limit under it). It reads
the same counter `consume_quota` spends: `quota_day(p_local_day)`, or the UTC day for extraction.
`resets_at` is null when that counter is the caller's local day (it resets at their midnight), and the
next UTC midnight for extraction or when `p_local_day` was over a day from UTC.

The older `consume_quota` overloads below take the limit as an argument. NOTE: they stay for
functions deployed before `20261212120000_quota_status.sql`; drop them in the next migration once
every function is redeployed.

`public.consume_quota()`'s limit-taking signatures ([`api.md`](api.md#rpcs)) are `security definer` with
`set search_path = ''`, `execute` revoked from `public`, `anon` and
`authenticated`, and granted only to `service_role` — only the Edge Functions call it (extraction,
rating, lucky list, For you, trips, buy checks and the stylist), never a client. It returns `false` immediately if `p_limit < 1`; otherwise it upserts the row for
`(p_user_id, today in UTC, p_kind)`, incrementing `count` only `where count < p_limit`, and returns
whether a row was actually written (an `on conflict … do update … where …` whose `where` excludes
the conflicting row makes `returning` produce no row, not a row holding `false` — the function
reads that absence as `false` via `coalesce`). Each call therefore does at most one state change:
either the counter moves up by one and the function returns `true`, or nothing changes and it
returns `false`.

The 4-argument limit-taking `consume_quota` (`20261120120000_quota_local_day.sql`) is the same with
the day given, using the same ±1-day rule `quota_day` now holds; the 3-argument one counts on the UTC
day.

### `public.client_errors`, `public.client_error_drops`

Crash reports from the app, kept in this project instead of a third-party service
(`20261209120000_client_errors.sql`). `client_errors`: `(id bigint identity primary key, user_id uuid
references auth.users on delete cascade, message text not null, stack text, route text, app_version
text, update_id text, platform text, created_at timestamptz not null default now())`, with length
checks matching the RPC's truncation (`message` 1–500, `stack` ≤4000, `route` ≤200, `app_version` and
`platform` ≤40, `update_id` ≤64). `user_id` is null for a signed-out caller. Indexes:
`(user_id, created_at)` for the per-user and anon counts (a btree serves `user_id is null`) and
`(created_at)` for the signed-in ceiling and the cleanup.

`client_error_drops`: `(hour timestamptz, reason text, count integer)`, primary key `(hour, reason)`,
`reason` one of `anon_cap`, `user_cap`, `global_cap` and `count > 0`: how many reports each limit
turned away in each UTC hour, so a full pool shows up in `pnpm errors` instead of looking like a quiet
day. It has no `user_id`.

Both have RLS with no policies and `revoke all` from `anon` and `authenticated`: no client reads or
writes them. Rows arrive only through `report_client_error()` ([Crash reports](#crash-reports)); the
owner reads them with `pnpm errors` ([`owner-runbook.md`](owner-runbook.md#crash-reports)), and
`prune_expired_caches()` deletes both after 30 days. Account deletion cascades a user's reports.

### `public.app_config`

One row of app-wide settings (`20261209130000_app_config.sql`): `(id boolean primary key default true
check (id), min_app_version text not null check (min_app_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'))`. The
always-true key allows exactly one row. `min_app_version` is the oldest app version the server still
supports, seeded `1.0.0` (every build before 1.2.0 reports it), so no installed app is blocked until
the owner raises it ([`owner-runbook.md`](owner-runbook.md#raising-the-minimum-version)). RLS with no
policies and `revoke all` from `anon` and `authenticated`; clients read it only through
`min_app_version()`, `email_change_enabled()` and `public_app_config()`.

`email_change_enabled boolean not null default false` (`20261212140000_email_change_flag.sql`) decides
whether the app offers "Change email"; it stays false until the hosted Auth refuses a change confirmed
by the new address's code alone ([`owner-runbook.md`](owner-runbook.md#2-hosted-project),
[`red-team.md`](red-team.md#parked)). `public.email_change_enabled() returns boolean` reads it like
`min_app_version()`: `stable`, `security definer`, `search_path = ''`, executable by `anon` and
`authenticated`, false without a row. pgTAP: `email_change_flag.test.sql`.

`20261216120000_public_app_config.sql` adds the third pass's public switches, each off until the owner
sets it from the SQL editor:

- `captcha_site_key text`, null by default, `check (captcha_site_key ~ '^[0-9A-Za-z_-]{10,100}$')`
  (so an empty or space-filled paste is refused): Cloudflare Turnstile's **site** key, which anyone can
  read. Null means the app sends no captcha token, so Auth's CAPTCHA must stay off
  ([`owner-runbook.md`](owner-runbook.md#2-hosted-project), [`app.md`](app.md#the-sign-in-check-srcauthcaptcha)).
- `apple_web_sign_in`, `studio_photo`, `try_on`, `connector`, `household`: `boolean not null default
  false`: Sign in with Apple on Android, the studio photo, virtual try-on, the closet connector and
  household mode, none built yet, so nothing reads them.
- `polls boolean not null default false` (`20261221120100_polls.sql`): polls by link. It gates the app's
  entry points, `poll-create` (403 while off) and the public page's answers (`poll-public` answers every
  token 404 while off), so it is also the feature's kill switch. The owner sets it once GitHub Pages serves
  `web/poll/` ([`owner-runbook.md`](owner-runbook.md#polls-by-link)).
- `public.public_app_config() returns jsonb`: the seven as one object (`captcha_site_key` text or null,
  the six booleans), all off and the key null without a row; `20261221120100_polls.sql` redefined it to add
  `polls`. `stable`, `security definer`,
  `search_path = ''`, owned by `postgres`, `execute` revoked from `public` and granted to `anon` and
  `authenticated`, so the signed-out sign-in screens read it. New flags go here, not in one function
  each; `min_app_version()` and `email_change_enabled()` stay for the builds that call them.
  pgTAP: `public_app_config.test.sql`; integration: `integration/appConfig.int.test.ts`.

## RLS and storage rules

### `public.profiles`

RLS is enabled with two policies for `authenticated`, both comparing `user_id = (select auth.uid())`
(wrapped in `select` so Postgres evaluates it once per statement, not once per row):

- `profiles_select_own` — `select`
- `profiles_update_own` — `update`, with the check in both `using` and `with check`

**There is no insert policy** (the first migration had one; `20261107171540_profiles_value_limits_and_write_rules`
dropped it): the signup trigger creates every row, so a client insert — including the insert half
of an upsert — is rejected with `42501`. **There is no delete policy** either: a client delete
removes nothing, and a profile row only goes away via `on delete cascade` from `auth.users`
(account deletion goes through the `delete-account` function; see "Account deletion and data
export"). The `anon` role has no privileges on the table at all (nothing reads profiles while
signed out), and neither client role has `truncate`, `trigger` or `references`.

### `public.garments`

RLS is enabled with four policies for `authenticated` (`insert` and `update` are also narrowed by column grants
— see below). The three writes compare `user_id = (select auth.uid())`; the read also lets a household member
see a shared piece:

- `garments_select_own_or_household` — `select`: `user_id = (select auth.uid()) or (visibility = 'household' and
  user_id = any ((select public.household_peer_ids())::uuid[]))`. `household_peer_ids()` runs once per statement
  (an initPlan), not once per row ([Household mode](#household-mode) has the cost). Every function and every
  app read of the user's own closet names `user_id` in the query too, so this read never widens what they build
  on ([`red-team.md`](red-team.md#household-mode)).
- `garments_insert_own` — `insert`, with `with check`
- `garments_update_own` — `update`, with the check in both `using` and `with check`
- `garments_delete_own` — `delete`

`revoke all on public.garments from anon` (no signed-out access), and `truncate`, `trigger` and
`references` are revoked from both `anon` and `authenticated`.

**Column grants narrow insert and update further than the row-level policies do.** After `revoke
insert, update on public.garments from authenticated` (removing Supabase's default wide-open
privileges), the client gets back only:

- `grant insert (id)` plus `grant insert (user_id)` (migration `…_garments_insert_user_id.sql`)
  — a client insert supplies `id` and may state `user_id` (default `auth.uid()`); and
  `grant insert (price, currency, brand, notes)` (`20261213120100_link_import.sql`), so a garment
  added from a store link carries what the page said in the same insert (a retried commit stays a
  no-op), under the columns' own checks; and `grant insert (category, colors, pattern, material,
  formality, seasons, warmth, fit, occasions)` (`20261214120100_wishlist_resale.sql`), so a bought wishlist
  item arrives with what its check read ([Extraction trigger](#extraction-trigger)); and
  `grant insert (source_id, size, status, sold, suggest, reviewed_at, created_at)`
  (`20261215120000_closet_import.sql`), so an imported garment arrives as its export had it
  ([Importing a closet](#importing-a-closet)). `extraction_status` stays out. Every other
  column takes its own default (`status = 'available'`, `extraction_status = 'pending'`, empty
  arrays, `photo_version = 1`, `wear_count = 0`, …). The app always states the owner it queued the
  photo for, so `garments_insert_own`'s `with check (user_id = (select auth.uid()))` rejects
  (`42501`) a commit that runs after a sign-out or user switch instead of the default filing the
  garment under whoever is signed in; the upload queue retries that error rather than failing the
  photo.
- `grant update (category, colors, pattern, material, formality, seasons, warmth, fit, occasions,
  status, photo_version, reviewed_at)` — the client can edit a garment's attributes and status, but
  **can never write** `user_id`, `extraction_status`, `uncertain_fields`, `wear_count`,
  `last_worn_at`, `wears_since_wash`, `washed_at`, `laundry_wear_id`, `count_from`, `counted_since`, `created_at` or
  `updated_at`. Attempting to `set extraction_status = …` (or any
  other ungranted column) in the same `update` statement as a granted column raises `42501` for the
  whole statement, even if the row would otherwise be the caller's own — a column-privilege
  violation is checked before row filtering, so it fails the same way regardless of which row is
  targeted.
- `grant update (pinned_on)` (Plan 5, `20261109000000_insights_account.sql`) — the client can also
  set `pinned_on` on their own garment. Unused-for-6-months' "Suggest tomorrow" sets it to tomorrow's local
  date; `lucky-list` includes the garment in that day's outfits when any complete outfit with it
  passes the rules. Nothing clears it automatically — the day simply passes.
- `grant update (sold)` (`20261214120100_wishlist_resale.sql`): "Mark as sold", together with `status =
  'donated'` ([A sold garment](#a-sold-garment)).
- `grant update (suggest)` (`20261121120000_suggestion_feedback.sql`) — Today's "Don't suggest
  this piece" sets it to false, and the garment detail's "Use in suggestions" switch sets it either
  way. `lucky-list` and `for-you` build no outfit with a garment whose `suggest` is false.
- `grant update (visibility)` (`20261222120000_households.sql`) — the garment detail's "Share with household"
  switch and the closet's bulk Share with household and Stop sharing. `lent_to` has no grant: only
  `lend_garment()`, `return_garment()` and a departure write it.
- `grant update (brand, size, notes)` (`20261211120000_diary_build_detail.sql`) — the garment
  detail's own-words fields: trimmed, null once cleared (the length CHECKs reject an empty string).
  The closet search matches brand and notes; the Edge Functions' garment read (`GARMENT_COLUMNS`)
  never asks for them, so they never reach Claude or TypeSafe.
- `grant update (price, currency)` (`20261121130000_garment_price.sql`) — the garment detail's
  optional price. Both change in the same update: the pair CHECK rejects a price without its
  currency, and the app clears both together. Cost per wear (`price / max(wear_count, 1)`) is
  computed on the device; nothing on the server reads the price, and amounts in different
  currencies are never summed ([`app.md`](app.md#the-closet-srccloset)).

`created_at`/`updated_at` follow the same pair of trigger functions `profiles` uses:
`garments_set_updated_at` (`public.set_updated_at()`) sets `updated_at = now()` before every
update, and `garments_keep_created_at` (`public.keep_created_at()`) copies the old `created_at`
back over whatever an update sends — both revoked from direct `execute` by clients, same as on
`profiles`.

### `public.outfits`, `public.outfit_items`, `public.wears` (Plan 4)

RLS is enabled on all three, all comparing against `(select auth.uid())`:

- `outfits` — `outfits_select_own` (select), `outfits_insert_own` (insert, `with check`) and
  `outfits_delete_saved_own` (delete): own, `saved_at is not null`, and `not exists` a `wears` row
  for it, which keeps the cascade trap above out of reach. `outfits_update_saved_own` (update): own
  and `saved_at is not null` in both `using` and `with check`; `update` is revoked at the
  table-privilege level (see below) and granted back on `name` and `occasion` only
  (`20261212130000_saved_outfit_names.sql`), so the Saved list's Rename can change those two and a
  score, `saved_at` or worn outfit still can't be; `delete` was revoked too until
  `20261121120000_suggestion_feedback.sql` granted it back for this policy.
- `outfit_items` — `outfit_items_select_own` (select) via `exists (select 1 from public.outfits o
  where o.id = outfit_id and o.user_id = (select auth.uid()))`; `outfit_items_insert_own` (insert,
  `with check`) requiring both the referenced outfit and the referenced garment to be the caller's.
  No update or delete policy, and `update`/`delete` are revoked at the table-privilege level too.
- `wears` — `wears_select_own` (select), `wears_insert_own` (insert, `with check`),
  `wears_delete_own` (delete) and `wears_update_own` (update, own rows). `update` is revoked at the
  table-privilege level (see below) and granted back on one column, `photo_updated_at`
  (`20261211120000_diary_build_detail.sql`), so a client can set or clear a wear's photo and nothing
  else: changing the day, occasion, score or outfit still raises `42501`. `delete` stays granted,
  since `wears_delete_own` is a real policy (Plan 5's diary undo).
  `wears_insert_own`'s `with check` requires **both** `user_id = (select auth.uid())` **and**
  `exists (select 1 from public.outfits o where o.id = outfit_id and o.user_id = (select
  auth.uid()))` — checking `user_id` alone would let a caller insert a wear naming their own
  `user_id` but someone else's `outfit_id` (a uuid they could have seen or guessed from
  elsewhere), and the `security definer` wear-count trigger would then update that other user's
  garments. The outfit-ownership check closes that; see "Wear count maintenance" below for the
  trigger's own, second layer of defense against the same thing.

`revoke all on <table> from anon` and `revoke truncate, trigger, references on <table> from anon,
authenticated` on all three. **Unlike an earlier draft of this migration, a missing policy alone is
not what blocks `update`/`delete` here.** Supabase's default ACL (`pg_default_acl`) grants
`authenticated` every table privilege on a new table, including `update` and `delete` — with no
policy for either, an `update` with no matching row count (not a `42501`) rather than a policy
error, exactly like `garments_rls.test.sql`'s cross-user update/delete demonstrates for a table that
*does* have other policies. Since there is no legitimate update path on any of the three tables, and
no delete path on `outfit_items`, the migrations run `revoke update, delete on public.outfits,
public.outfit_items from authenticated` and `revoke update on public.wears from authenticated` —
so a client `update` anywhere, or a `delete` on `outfit_items`, raises `42501` (a real privilege
error) rather than silently touching zero rows. `20261121120000_suggestion_feedback.sql` grants
`delete` on `outfits` back for `outfits_delete_saved_own`, so deleting a worn outfit (or someone
else's) now matches zero rows instead of raising, and `20261212130000_saved_outfit_names.sql` grants
`update (name, occasion)` back on `outfits` for `outfits_update_saved_own`. There is no column-grant
narrowing here the way `garments` has: `insert` stays at the row-policy level because
`public.log_wear()`/`public.save_outfit()` are `security invoker` and rely on the caller's own
insert privilege and policies (see below) — the policies above are the only gate on insert, and
they're already as narrow as the RPCs need.

**Direct inserts are self-only, not fully equivalent to the RPCs.** Because insert privilege and the
row policies are the whole gate, a client that insists on inserting directly into `outfits`,
`outfit_items` or `wears` instead of calling `log_wear()`/`save_outfit()` can still build a
logically broken state the RPCs never produce: an `outfits` row with no `outfit_items`, a `wears`
row for an outfit nobody put any garments in, or an `outfit_items` row whose outfit has no `wears`
row at all. Every one of those rows would still only ever be the caller's own (RLS guarantees that
part), so this is a self-inflicted data-integrity gap, never a cross-tenant one — but it's real, and
it's the reason `log_wear()`/`save_outfit()` are documented as the only intended path rather than
merely "a convenience."

### `public.dismissed_outfits`

RLS is enabled with three policies for `authenticated`, all comparing `user_id = (select
auth.uid())`: `dismissed_outfits_select_own`, `dismissed_outfits_insert_own` (`with check`) and
`dismissed_outfits_delete_own`. `revoke all from anon`, and `revoke update, truncate, trigger,
references from authenticated`: a dismissal is added or removed, never edited, so an update raises
`42501` instead of matching zero rows.

### `public.planned_outfits`

Four policies for `authenticated`: `planned_outfits_select_own` and `planned_outfits_delete_own`
compare `user_id = (select auth.uid())`; `planned_outfits_insert_own` (`with check`) and
`planned_outfits_update_own` (`using` own, `with check` own) also require
`public.planned_outfit_allowed(planned_on, garment_ids)`: a day from the UTC date − 1 to + 14 (every
time zone's local today to today + 13 fits; the app holds its local day to the exact 14 days) and
distinct garments that are all the caller's own (`security invoker`, so it counts garments under
the caller's RLS; `execute` for `authenticated` only). The policies check `now()` only on a write,
so an old row stays readable and deletable. `revoke all from anon`; `revoke truncate, trigger,
references from authenticated`. RLS runs before the check constraint, so a single garment raises
`23514` and a foreign one `42501`.

### `public.saved_trips`

`saved_trips_select_own`, `saved_trips_insert_own` (`with check`) and `saved_trips_delete_own`, all
comparing `user_id = (select auth.uid())`. `revoke all from anon`; `revoke update, truncate,
trigger, references from authenticated`: a saved trip is kept or deleted, never edited.

### `public.wishlist_items`

`wishlist_items_select_own`, `_insert_own`, `_update_own` and `_delete_own`, all comparing `user_id = (select
auth.uid())`. `revoke all from anon`. Insert is granted on every column the save writes (not `checked_at` or
the row's times); update on `verdict`, `duplicate_ids`, `new_outfits` and `checked_at`, which `buy-check`
rewrites with the caller's token, and on `price`, `currency`, `brand` and `note`, for a retried save that finds its
earlier row. The attributes are never updated: there is no edit screen.

### `public.challenges`

`challenges_select_own`, `challenges_insert_own` (`with check`) and `challenges_update_own` (`using` and
`with check`), all comparing `user_id = (select auth.uid())`. `revoke all from anon`; `revoke insert, update,
delete, truncate, trigger, references from authenticated`, then `grant insert (id, kind, target, starts_on,
ends_on)` and `grant update (ends_on, paused_at, completed_at, ended_at)`. So a kind, target or start never
changes and a challenge is never deleted by a client: each of those raises `42501` instead of matching zero
rows. The account's deletion removes them through the cascade.

### `public.polls`, `public.poll_options`, `public.poll_votes`, `public.poll_salts`

RLS is enabled on all four, and `revoke all` from `anon` and `authenticated` first. Then, for `authenticated`:

- `polls`: `grant select` on every column but `token_hash` and `vote_salt`, `grant update (closed_at)` and
  `grant delete`, under `polls_select_own`, `polls_update_own` (`using` and `with check`) and `polls_delete_own`,
  all comparing `user_id = (select auth.uid())`. So the owner reads their polls, closes one early and deletes
  one (its options and votes cascade); selecting `token_hash` or `vote_salt`, even on their own row, raises
  `42501`, and so does any insert: polls are created only by `poll-create`, with the service role.
- `poll_options`: `grant select`, under `poll_options_select_own`, which matches an option whose poll is the
  caller's. The counts are written only by `cast_poll_vote()`.
- `poll_votes` and `poll_salts`: no grant and no policy, like the caches: only the service role's RPCs
  touch them, so no client, the poll's owner included, reads a vote, a hash or a salt.

`polls_guard` (before each update, execute revoked from clients) refuses (`23514`) reopening a closed poll
or moving its `closed_at`, for anyone; a client's close (`auth.uid()` set) is stamped with `now()`, whatever
time it sent. pgTAP: `polls.test.sql`; integration: `integration/polls.int.test.ts` (user B reads, closes and
deletes none of A's polls).

### `public.households`, `public.household_members`, `public.household_invites`, `public.household_join_attempts`

RLS is enabled with **zero policies** on all four, and `revoke all` from `anon` and `authenticated` (and the
attempts' identity sequence): no client reads or writes them, and every read and write goes through the
security-definer RPCs in [Household mode](#household-mode). pgTAP: `households.test.sql`; integration:
`integration/household.int.test.ts` (a member's select of each answers `42501`).

### The policy inventory

`supabase/tests/policy_inventory.test.sql` lists every table in `public` (`tables_are`) and each one's exact policy
set (`policies_are`, an empty set where only RPCs or the service role reach it), plus the garments bucket's four
on `storage.objects`; it also checks that RLS is on for every table, that every policy is `to authenticated`, and
that every policy names `auth.uid()`. Each policy's body is pinned too: an md5 of its command, roles, `using` and
`with check` per `pg_policies` row, so a widened `using` fails as surely as a new policy. And it lists exactly the
security-definer functions a signed-in user may execute, with their arguments, so a definer RPC added or granted
later fails until it's reviewed. Household mode widened two reads (garments and their photos) and nothing else, so
a table added later fails this file until its policies are reviewed and listed. When a change is intended,
regenerate the two lists from the queries in the file and review the diff.

### `public.push_tokens`

`push_tokens_select_own` and `push_tokens_delete_own`, comparing `user_id = (select auth.uid())`.
`revoke all from anon`; `revoke select, insert, update, truncate, trigger, references from
authenticated`, then `grant select` on every column but `device_secret_hash`: clients read their own
choices and delete their own rows, and write only through `register_push_token()`. A direct insert or
update raises `42501`, and so does selecting the hash, even on the caller's own row.

### `public.rating_cache`, `public.lucky_cache`, `public.weather_cache` (Plan 4), `public.for_you_cache`, `public.apple_tokens` (Plan 5), `public.trip_cache`

RLS is enabled with **zero policies** on all six, and `revoke all on <table> from anon,
authenticated` — same "no RLS-mediated access path at all" pattern as `usage_counters` below, except
nothing reads or writes them through a `security definer` function either: only `service_role`
(`rate-outfit`, `lucky-list`, `for-you` and `trip-plan` for the caches; `apple-token` and
`delete-account` for `apple_tokens`) ever touches them, bypassing RLS entirely as that role. A
direct `select`/`insert`/`update`/`delete` from `authenticated` or `anon` is rejected by the table
grant revoke before RLS is even consulted.

### `public.client_errors`, `public.client_error_drops`, `public.app_config`

RLS is enabled with **zero policies** on all three, and `revoke all` from `anon` and `authenticated`.
Clients reach them only through `security definer` functions: `report_client_error()` writes the first
two; `min_app_version()`, `email_change_enabled()` and `public_app_config()` read the third. pgTAP: `client_errors.test.sql`, `app_config.test.sql`.

### `public.usage_counters`

RLS is enabled with **zero policies**, and `revoke all on public.usage_counters from anon,
authenticated` (and on `public.quota_limits`) — these tables have no RLS-mediated access path at all;
they are only ever touched inside `public.consume_quota()` and `public.quota_status()`, which run as
their definer (effectively `postgres`) and therefore bypass RLS entirely; `quota_status` filters on
`auth.uid()` itself. A direct `select`/`insert`/`update`/`delete` from `authenticated` or `anon` is
rejected by the table grant revoke before RLS is even consulted.

### `storage.buckets` / `storage.objects` (`garments` bucket)

The `garments` bucket is created by SQL insert (not the dashboard), so it is reproducible from
migrations:

- `public = false` (private — every read goes through an authenticated request)
- `file_size_limit = 2097152` (2 MiB)
- `allowed_mime_types = ['image/webp', 'image/png', 'image/jpeg']`

Object paths are namespaced per user: `<user_id>/<anything>`: a garment's photos at
`{uid}/{garmentId}/{full,thumb}.webp` and a diary outfit photo at
`{uid}/wears/{wearId}/{full,thumb}.webp` (uploaded by the Diary without the background cut-out, the
full image up to 1280 px), a wishlist item's at `{uid}/wishlist/{itemId}/{full,thumb}.webp`, and a poll
option's card at `{uid}/polls/{pollId}/{n}.webp` (`n` 1–4, at most 600 px a side). The app
deletes an outfit, wishlist or poll image before its row, so a failure
part-way leaves the row to retry, never an image nobody can see. Three policies on `storage.objects`
(insert, update, delete) require:

```sql
bucket_id = 'garments'
and (storage.foldername(name))[1] = (select auth.uid())::text
```

The fourth, `garments_select_readable` (`20261222120000_households.sql`), reads through `public.can_read_photo(name)`:

```sql
bucket_id = 'garments' and public.can_read_photo(name)
```

`can_read_photo` (security definer, `search_path = ''`, `authenticated` only) answers true for anything in the
caller's own folder, and otherwise only for a path shaped exactly `<uuid>/<uuid>/(full|thumb).webp` whose garment
has the folder's owner as `user_id`, `visibility = 'household'`, an owner in the caller's household and the
household flag on, checked in one query per object. So a household member reads a shared piece's two photos and
nothing else of the owner's folder (outfit photos, wishlist, poll cards, any other file); nobody else reads
anything. A user can never write or delete another user's objects, even with a guessed path — the folder-name
check runs server-side on every request.

The Edge Functions reach the bucket only through `supabase/functions/_shared/photoStore.ts`, always
with the service role (which bypasses these policies, so every caller passes a uid it has verified):

- `photoPath(uid, garmentId, 'full' | 'thumb')` builds `{uid}/{garmentId}/{kind}.webp`, and
  `wearPhotoPath(uid, wearId, kind)` `{uid}/wears/{wearId}/{kind}.webp`, `wishlistPhotoPath(uid, itemId, kind)`
  `{uid}/wishlist/{itemId}/{kind}.webp`, `pollImagePath(uid, pollId, n)` `{uid}/polls/{pollId}/{n}.webp`; each
  throws when an id isn't a uuid (and `pollImagePath` when `n` isn't 1–4);
- `listUserObjects` lists everything under `{uid}/` at any depth (1000 entries a page, the garment
  folders 5 at a time), `listPollImages` only the files directly in one poll's folder, and `removeObjects`
  removes paths 1000 per call;
- `signedUrls` signs up to 500 paths per call;
- `downloadObject` reads an object's bytes.

A missing object is `null` from `downloadObject` and simply absent from `signedUrls`'s map. Storage
reports one as a 404, or, in the version the local stack runs, as a 400 whose body says
`"statusCode": "404"`; both count as missing. Any other failure throws, and every call stops after
10 s. No other function file builds a `/storage/v1/` URL; `_shared/__tests__/photoStore.test.ts` fails if one does.

### Writing a profile: update, never a partial upsert

`saveProfile` sends `update … where user_id = <me>` with only the columns that changed, and treats
an update that reaches no row as an error. Never use an upsert for a partial patch: Postgres checks
an `INSERT … ON CONFLICT DO UPDATE`'s proposed insert row against every CHECK constraint *before* it
finds the conflict, and that row has only the patch's columns. Saving just `city_lat`, for example,
failed `profiles_city_lat_lon_pair_check` even though the stored row had both coordinates. The
client also sends the coordinates as a pair (both, or both null when the city is cleared) and each
style or occasion once. (Duplicates aren't blocked in the database: a CHECK can't contain a
subquery, and the helper function it would need would also be exposed as an RPC.)

`created_at` can't be rewritten either: `public.keep_created_at()` (`before update`) copies the old
value back over whatever an update sends.

### Extraction trigger

`public.request_garment_extraction()` (migration `20261108025224_garment_extraction_trigger`,
redefined by `20261108110716_garment_extraction_trigger_never_blocks_insert`) fires
`after insert on public.garments for each row` as the trigger `garments_request_extraction`. It is
`security definer` with `set search_path = ''`, so it can read the Vault, and `execute` is revoked
from `public`, `anon` and `authenticated`. It reads two secrets from `vault.decrypted_secrets`:

- `extract_attributes_url` — the `extract-attributes` Edge Function URL as the database sees it;
- `extract_webhook_secret` — the shared secret the function checks in the `x-webhook-secret`
  header (its `EXTRACT_WEBHOOK_SECRET`).

The trigger fires only `when (new.extraction_status = 'pending')` (`20261214120100_wishlist_resale.sql`): a
garment inserted with a category (a bought wishlist item) is marked `done` by the
`garments_prefilled_extraction` trigger before the insert, so it asks for no reading, and it still goes to
review. An imported garment (`source_id` set) is never pending either: `garments_imported_extraction`
(`20261215120000_closet_import.sql`, before insert) marks it `done` with a category and `failed` without
one, so it goes to review instead of asking for a reading ([Importing a closet](#importing-a-closet)).

With both present it calls `net.http_post` (the `pg_net` extension, created `with schema
extensions`; its functions live in the `net` schema) with body `{"garment_id": <id>}` and a 5 s
timeout. If either secret is missing it does nothing, so inserts keep working on a project that
isn't configured yet; those garments stay `pending` until the app's 10-minute rule sends them to
review. Any error inside it (the Vault read, or `net.http_post` rejecting the URL or misbehaving
after a pg_net change) is caught the same way: `exception when others` raises a warning carrying
only the SQLSTATE (never the message, which could echo the URL) and returns the row, so the insert
commits and the garment takes the same path to review.

pg_net queues the request in the inserting transaction and sends it after commit. So a rolled-back
insert calls nothing, and an `insert … on conflict do nothing` duplicate (the app's retried upload)
inserts no row and fires no trigger. The 5 s timeout only ends pg_net's wait for the response: the
function keeps running, finishes its own 30 s Claude timeout and writes the result back
(`net._http_response` then shows `timed_out` for that request, which is expected).

**Local values** come from `supabase/seed.sql`, recreated by every `pnpm db:reset`:
`extract_webhook_secret = 'local-only-not-a-secret'` (matching `[edge_runtime.secrets]` in
`supabase/config.toml`), and `extract_attributes_url =
'http://supabase_kong_dressing-room-app:8000/functions/v1/extract-attributes'`. pg_net runs inside
the db container, where `127.0.0.1:54421` is the container itself, so the URL uses Kong's container
name on the stack's Docker network. `integration/extraction.int.test.ts` proves the whole path.

**Hosted values** are set by hand from the owner runbook (`docs/owner-runbook.md`), never from a file in this
repo:

```sql
select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/extract-attributes', 'extract_attributes_url');
select vault.create_secret('<random secret, e.g. openssl rand -hex 32>', 'extract_webhook_secret');
```

and the function's own secrets with
`supabase secrets set EXTRACT_WEBHOOK_SECRET=<same random secret> ANTHROPIC_API_KEY=<key> --remote=<ref>`,
run from an empty directory: from the repo, the CLI may also push `config.toml`'s local-only
`[edge_runtime.secrets]` ([`owner-runbook.md`](owner-runbook.md#setting-a-hosted-secret)). `ANTHROPIC_BASE_URL` stays unset there, so the function uses
`https://api.anthropic.com`.

### Push notifications

The server's two notices to opted-in phones, sent through Expo's push service
([`api.md`](api.md#extract-attributes)); the table is [`push_tokens`](#publicpush_tokens).

**`public.register_push_token(p_token, p_platform, p_review_ready, p_weekly, p_device_secret)`**
is the only client write: `security definer`, `set search_path = ''`, execute granted to
`authenticated` only. It takes the caller from `auth.uid()`, refuses (`22023`) a token outside the
format, a platform other than `ios` or `android`, or a secret that isn't 32 to 128 hex characters
(128 to 512 bits), and hashes the secret with `extensions.digest(…, 'sha256')`. Holding a per-token
advisory lock, it then:

- refuses with `42501` when another account holds the token under a **different** hash: someone who
  only knows the token can neither register nor take it over;
- deletes the other accounts' rows for the token when they hold the **same** hash: that phone, with
  a new account signed in, takes the token over cleanly;
- upserts the caller's row with both choices and the hash. The caller's own row may change hash: a
  reinstall can keep the token but not the secret.

A phone that gets `42501` for its own token (it lost its secret: restored app data, a kv reset) or a
user whose token someone else registered first reclaims it by proving receipt of a push
(`push_claims` below).

NOTE: whoever holds the unlocked phone holds its secret and its pushes; upgrade path: OS-backed device
attestation, if the app ever holds data worth it.

**`public.push_claims`** (`token text, user_id uuid references auth.users on delete cascade,
code_hash text not null, nonce_hash text not null, created_at, expires_at timestamptz not null,
attempts smallint not null default 0 check (attempts between 0 and 5), primary key (token,
user_id)`, index on `user_id`) is a reclaim in flight: the SHA-256 of a code the `push-claim` function
pushed to the token, and of the nonce the claiming phone made, which the push echoes so a phone
answers only its own claim's code. Keyed by account too, so one account's open claim never blocks
another's. **`public.push_claim_starts`**
(`id identity primary key, token, user_id … on delete cascade, started_at`, indexes on
`(user_id, started_at)` and `(token, started_at)`) logs each start that sent a code, for the limits.
Both have RLS on with no policies and `revoke all` from `anon` and `authenticated`, like the caches.
Three `security definer` RPCs, `service_role` only:

- `start_push_claim(p_user_id, p_token, p_code_hash, p_nonce_hash)`, under the same per-token
  advisory lock as `register_push_token`, answers false (and logs nothing) for a token no row holds
  (it can simply be registered) or one the caller already holds, and false when a limit is reached:
  a start by that account on that token in the last 10 minutes, 5 starts by the account in the last
  hour across tokens, or 6 distinct other accounts already claiming the token in the last hour (a
  spam guard for the phone). Otherwise it starts or replaces the caller's claim for 10 minutes with
  0 attempts, logs the start and answers true.
- `push_claim_attempt(p_user_id, p_token, p_nonce_hash)` adds one to the caller's own unexpired claim
  with that nonce while under 5 attempts and answers its `code_hash` (the function compares in
  constant time), else null; a code carrying another claim's nonce spends nothing. It takes no lock:
  `finish_push_claim` re-checks the claim under the token's lock.
- `finish_push_claim(p_user_id, p_token, p_platform, p_review_ready, p_weekly, p_device_secret)`,
  under the token's lock, deletes the caller's own unexpired claim, and only if it did: deletes every other claim on the
  token and its other rows, and upserts the caller's row with the new secret's hash and both choices,
  all in one transaction.

NOTE: the per-token cap is a spam guard, so locking a token's claims for an hour takes the token plus 6
accounts (Auth rate-limits sign-ups); upgrade path: a per-device quota, if it ever happens.

`prune_expired_caches()` (redefined by this migration, the rest unchanged) deletes expired claims and
starts over an hour old daily.

**`public.claim_review_push(p_user_id)`** (`security definer`, `service_role` only; `extract-attributes`
calls it after each matched write-back) answers nothing while the user has a live extraction
(`pending`, unreviewed, not donated, created under 10 minutes ago, the app's stale timeout) or no
unreviewed `done` garment. Otherwise it counts the review queue (unreviewed, not donated) and, in one
`update … returning`, stamps `last_review_push_at = now()` on each `review_ready` row not pushed in
the last 60 minutes (a token has one holder; the check that no other account registered it later
stays as defense in depth); it returns those tokens with the
profile language (`'en'` when unset) and the count. The update is the claim: a concurrent call waits
on the row lock and then sees the new time, so two garments finishing together push once.

**`public.weekly_summary_targets()`** (`security definer`, `stable`, `service_role` only) returns one
row per `weekly` token (a token has one holder; the newest-holder check stays as defense in depth) with the profile language, `outfits` (wears with
`worn_on` in the 7 UTC days ending today) and `unused` (Stats' rule: not donated, added over 182 days
ago, never worn or last worn over 182 days ago); a user with both at 0 is left out.

**The weekly job.** `public.request_weekly_summary()` (`security definer`, owned by `postgres`,
execute revoked from clients) reads `weekly_summary_url` and `weekly_summary_secret` from the Vault
and `net.http_post`s `{}` with `x-webhook-secret` and a 30 s timeout; without either value it does
nothing, and any error is a warning carrying only the SQLSTATE, as in the extraction trigger. The
pg_cron job `weekly-summary` runs it on Sundays at 13:00 UTC (`0 13 * * 0`). Its run history stays
in `cron.job_run_details` (52 rows a year; `prune_expired_caches()` only prunes its own job's).

**Local values** come from `supabase/seed.sql`: `weekly_summary_secret = 'local-only-not-a-secret'`
(matching `WEEKLY_SUMMARY_SECRET` in `config.toml`) and `weekly_summary_url =
'http://supabase_kong_dressing-room-app:8000/functions/v1/weekly-summary'`. **Hosted values** are set
by hand ([`owner-runbook.md`](owner-runbook.md#3-secrets-keys-and-spend-caps)):

```sql
select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/weekly-summary', 'weekly_summary_url');
select vault.create_secret('<random secret, e.g. openssl rand -hex 32>', 'weekly_summary_secret');
```

### Logging a wear

`public.log_wear()` (its signature, return value and error codes are in
[`api.md`](api.md#rpcs)) is the documented, and only intended, way to log a wear. It is
`security invoker` with `set search_path = ''`, `execute` revoked from
`public` and `anon`, granted to `authenticated` only. Being `security invoker` (not `security
definer`) is deliberate: the actual inserts into `outfits`, `outfit_items` and `wears` run as the
calling role, so they're still gated by those tables' own insert policies — the function doesn't
bypass RLS, it just saves the client three round trips and the chance of a half-written outfit.

**Idempotent on `p_wear_id`** (double-tapping "I'll wear it", or retrying after a lost response,
must log exactly one wear). The app generates `p_wear_id` once per tap
(client-side, a plain random uuid) and sends the same value on every retry of that same tap.

1. `select id from public.wears where id = p_wear_id` — if a row comes back, the wear already
   exists and is visible to the caller (RLS means visible ⇒ the caller's own), so the function
   returns that id immediately and inserts nothing. This is the retry path: the first call's insert
   landed but its response was lost, so the retry just re-confirms the same id.
2. Otherwise, validates `p_garment_ids`: raises `22023` (`invalid_parameter_value`) if it's null,
   has fewer than 2 elements, or contains a duplicate (`cardinality` compared against a `distinct
   unnest` count).
3. Checks ownership: `select count(*) from public.garments where id = any(p_garment_ids)` runs under
   the caller's own RLS, so it only counts garments that are both in the array *and* the caller's
   own. If that count is short of the array length — some id doesn't exist, or belongs to someone
   else, the two cases are indistinguishable from outside and deliberately so — it raises `42501`
   (`insufficient_privilege`).
4. Inserts an `outfits` row (defaults: `user_id = auth.uid()`, `saved_at` stays null), one
   `outfit_items` row per garment id, and one `wears` row with `id = p_wear_id` (`worn_on`,
   `occasion`, `score` from the arguments), returning the new wear's id.

**If `p_wear_id` belongs to someone else's wear,** step 1's select finds nothing (RLS hides it), so
the function falls through to step 4's insert, whose primary key conflict on `wears.id` then raises
— a uuid collision with another user's row is vanishingly unlikely in practice (the app generates a
fresh random uuid per tap), but the behavior is still "raise," never "silently attach to or
overwrite someone else's wear."

`public.save_outfit()` is the sibling RPC for saving a combination
without logging a wear: same garment-array validation and ownership check as steps 2–3 above (not
idempotent — it has no caller-supplied id to check against), but it inserts only `outfits` (with
`saved_at = now()`, the optional `p_score` (the rating the app showed), `p_name` and `p_occasion`) and
`outfit_items`, no `wears` row, and returns the outfit id instead. Its signature is
`(p_garment_ids uuid[], p_score smallint default null, p_name text default null, p_occasion occasion
default null)`; `20261212130000_saved_outfit_names.sql` dropped the 2-argument one so PostgREST never
sees two candidates, and older builds' calls resolve through the defaults. Calling
it never creates a `wears` row and never fires `wears_maintain_counts`, so it never changes any
garment's `wear_count`/`last_worn_at`.

`public.update_saved_outfit(p_outfit_id uuid, p_garment_ids uuid[], p_score smallint default null,
p_name text default null, p_occasion occasion default null) returns uuid` is "Save changes" on a saved
outfit adjusted in Build. It validates the garments like `save_outfit` (`22023`, `42501`), then
deletes the saved outfit and re-inserts it with the same `id`, `saved_at` and `created_at` (so it
keeps its place in Saved), the new items and `p_score`, and `p_name`/`p_occasion` or, when null, the
ones it had (a client clears them by renaming), so an older caller never wipes them. The delete
runs under `outfits_delete_saved_own`, so an id that isn't one of the caller's saved, never-worn
outfits (deleted elsewhere, worn, someone else's) reaches no row and the function raises `P0002`
with nothing written. `security invoker`, `search_path = ''`, execute for `authenticated` only: no
table gains an update grant for it.

Because both are `security invoker`, `authenticated` keeps `insert` on `outfits`, `outfit_items` and
`wears`, gated by each table's own insert policy (see "RLS and storage rules" above). A client can
therefore insert directly into any of the three tables instead of calling the RPC — but only ever
rows that pass those same policies (the caller's own `user_id`, their own outfit, their own
garment); see "RLS and storage rules" above for the self-only integrity gaps that direct path still
has. The RPCs are the app's only path in practice: they're the one place the array validation, the
idempotency check and the all-or-nothing multi-table insert live.

### Planning an outfit

`public.plan_outfit(p_planned_on date, p_garment_ids uuid[], p_occasion occasion default null)
returns uuid` follows `save_outfit`: `security invoker` (so the table's policies gate the write
too), `search_path = ''`, `execute` for `authenticated` only. It raises `22023` for a null array,
fewer than 2 or more than 6 ids or a duplicate, and for a day outside the UTC date − 1 to + 14;
`42501` when the caller's RLS shows fewer garments than were sent (a foreign or deleted id). It then
inserts or, on `(user_id, planned_on)`, replaces that day's garments and occasion (and `created_at`),
returning the row's id: a second plan for a day keeps its id. The app removes a plan with a plain
delete of its own row.

### Wear count maintenance (trigger)

`public.maintain_wear_counts()` fires as the trigger `wears_maintain_counts`
(`after insert or delete on public.wears for each row`). It is `security definer` with
`set search_path = ''` (so it can write `garments.wear_count`/`last_worn_at`, which no client role
can — see the garments column grants above) and `execute` is revoked from `public`, `anon` and
`authenticated` (the trigger still fires on every insert/delete; only a *direct* call is blocked).

- **On insert:** every garment referenced by the new wear's outfit (through `outfit_items`) **and
  belonging to the same user as the wear** (`g.user_id = new.user_id`) gets `wear_count =
  wear_count + 1`, and `last_worn_at` moves forward to the wear's `worn_on` if that's later than
  what's stored (`greatest(coalesce(last_worn_at, worn_on), worn_on)`, so a `null` `last_worn_at`
  is always replaced, and a past day logged later never moves it back). This also bumps `updated_at` on every affected garment — see the note
  below, "Logging a wear bumps garments.updated_at," before keying any cache on that column.
- **Both ways it also keeps the laundry count** (`wears_since_wash`, `laundry_wear_id`); see
  [Laundry](#laundry).
- **On delete:** every garment referenced by the deleted wear's outfit **and belonging to the same
  user as the wear** (`g.user_id = old.user_id`) gets `wear_count = greatest(wear_count - 1, 0)`
  (never negative), and `last_worn_at` is recomputed from scratch as the max `worn_on` across that
  garment's *remaining* wears **by that same user** — joining `wears` back through `outfit_items`
  for that garment, excluding the row being deleted and filtering `w.user_id = old.user_id` — or
  `null` if none remain. This is a full recompute rather than "move it back one step" because a
  garment can appear in several outfits worn on different dates; only a fresh `max()` over what's
  left is correct after a delete.

**`worn_on` (a `date`) is always converted with `at time zone 'UTC'`, never a bare `::timestamptz`
cast.** A bare cast interprets the date in the database session's `TimeZone` setting, which could
in principle differ between connections (pooled connections, a future session-level `set
timezone`); pinning it to UTC means `last_worn_at` always lands on the same instant for the same
`worn_on`, regardless of what produced the connection.

**The `g.user_id = new.user_id` / `g.user_id = old.user_id` filters are defense in depth, not the
primary guard.** `wears_insert_own`'s policy (above) already stops a `wears` row from referencing
another user's outfit in the first place, so in practice every garment this trigger touches is
already the wear's own user's garment. The filters mean that even if some future change ever let a
cross-tenant `wears` row land here — a new insert path, a bug in the policy, a direct write as a
role that bypasses RLS — this `security definer` trigger still could not move another user's
`wear_count`/`last_worn_at`, because it's scoped to `g.user_id = new/old.user_id` on top of the
`outfit_items` join. Two independent layers (the policy and the trigger) have to both be wrong at
once for a cross-tenant write to happen.

A garment can be in the same outfit as other garments that are deleted independently (`garments …
on delete cascade` from `outfit_items`), but the trigger is on `wears`, not `outfit_items` or
`garments`, so deleting a garment never fires it — the garment's own row is just gone, and any
other garment that shared an outfit with it is unaffected (its own wear_count/last_worn_at came from
its own wears, not from what else was in the outfit).

**Logging a wear bumps `garments.updated_at` (confirmed empirically — see below), so neither
the rating cache (`rate-outfit`) nor the lucky fingerprint (`lucky-list`) may key on it.** The trigger's `update
public.garments set wear_count = …, last_worn_at = …` is an ordinary `update` statement, which fires
`garments_set_updated_at` (`public.set_updated_at()`, `before update on public.garments`) exactly
like any other garment update — there is nothing wear-count-specific that would exempt it. A quick
same-transaction check can look like a no-op (`now()` is stable for the whole transaction in
Postgres, so an insert and a trigger-fired update inside one transaction can share a timestamp down
to the microsecond), but across separate statements the bump is real: inserting a garment, then
(in a later statement) inserting a wear that references it through `outfit_items`, moves that
garment's `updated_at` forward. Both caches must hash each garment's *rating-relevant* columns
(`category`, `colors`, `pattern`, `formality`, `fit`, `seasons`, `warmth`, `status`) instead of
`updated_at`, or every "I'll wear it" tap would invalidate both caches for every garment in the
outfit — a quota-counted recompute (`rating`/`lucky` consume_quota) on an action that changed
nothing about how any of those garments should be rated.

### Laundry

`20261210120000_laundry.sql`. A garment counts its wears since it was last washed, and goes to the
laundry on its own when the count reaches its slot's threshold.

- **The thresholds** are the profile's `wash_after_<slot>` columns, one per slot of the app catalog
  (`top`, `bottom`, `one_piece`, `outerwear`, `shoes`, `bag`, `headwear`, `accessory`), with the
  defaults as column defaults (2, 4, 2, 8, then never), so `add column` filled every existing row and
  the app keeps no copy. Null is "never". The catalog has no underwear, socks or activewear category,
  and leggings stay a bottom. `laundry_auto` (default true, existing users included) turns the move
  off; the count goes on either way. Profile's Laundry section writes them like any profile column.
- **`public.garment_slot(garment_category) returns text`** (`immutable`, `search_path = ''`) mirrors
  `CATEGORY_SLOT` in `_shared/catalog.ts`; `integration/laundry.int.test.ts` compares the two for
  every category. Execute for `service_role` only (that test). **`public.wears_before_wash(p_user_id,
  p_category) returns smallint`** (`stable`) answers the caller's threshold for the category's slot,
  or null when `laundry_auto` is off, the slot is "never" or the category is null. No client execute.
- **A wear** (`maintain_wear_counts()` on insert, so inside `log_wear`'s transaction, and the same
  for a wear queued offline and sent later) adds 1 to `wears_since_wash` of every garment in the
  outfit that `counts_since_wash()` puts it in. A garment that is `available` and reaches
  `wears_before_wash` goes to `laundry`, and `laundry_wear_id` records the wear; a lent garment, or
  one already in the laundry, only counts.
- **Which wears are in the count** (`20261211120000_diary_build_detail.sql`):
  `public.counts_since_wash(wears, garments) returns boolean` (`immutable`, no client execute) asks two
  things. The wear's day is `counted_since` or later, so a past day logged after a wash doesn't count;
  and the wear was logged (`created_at`) at or after the later of `count_from` and `washed_at`, which
  tells apart a wear and a wash on the same day.
- **The day is the user's own.** `counted_since` is `public.user_day(user_id, timestamptz)` (`stable`, no
  client execute) at the moment of the wash, or of the garment's insert (trigger
  `garments_start_wash_count`): that instant's calendar day in `profiles.timezone`. Washed at 09:00 in
  Bogotá, Madrid or Tokyo, yesterday doesn't count and today does. The app stores the phone's zone at
  sign-in or launch when it changed (`syncTimeZone` in `src/auth/AuthProvider.tsx`).
- **It's stored, not derived,** so the zone may change between logging a wear and deleting it (a trip)
  and both compare with the same day. One column holds both the wash's day and the day counting began,
  because only the later one is ever compared and a wash always comes after.
- **Limits.** With no zone stored (a phone not yet updated, or one that names none) the day is the one at
  UTC−12, the earliest anywhere: today's wear is never skipped, but the day before a morning wash may
  still count. And a wear logged right after flying west across midnight from where the piece was washed
  can be dated before the wash, so it adds nothing. Either way it's one wear early or late.
- **Overlapping requests.** The trigger's update reads the garment itself, so a wear that waits on a wash
  holding the row is tested again on what the wash left. `washed_at` and `wears.created_at` use
  `clock_timestamp()`, not `now()` (a transaction's start): the wash is stamped once it holds the row,
  so it's later than every wear already counted.
- **Deleting a wear** (Today's Undo, Diary's Delete) lowers `wears_since_wash` by 1 (floor 0) when
  `counts_since_wash()` still says it's in the count: never for one from before the migration, the
  garment or the last wash, nor for a past day that didn't count. A garment whose
  `laundry_wear_id` is that wear and is still in the laundry goes back to `available`, and its
  `laundry_wear_id` is cleared, so no wash is recorded.
- **Washing** is any client update from `laundry` to `available` (the garment detail, a bulk update,
  Laundry day, the first-move note's Undo): `public.track_laundry()` (`before update` trigger
  `garments_track_laundry`, execute revoked) sets the count to 0, `washed_at` to
  `clock_timestamp()` and `counted_since` to that moment's day for the user. Because
  a client can't write `laundry_wear_id`, an update that clears it is the wear trigger taking its own
  move back, which the reset skips, whether or not the count could drop. `lent → available` keeps the
  count; leaving the laundry for any status clears `laundry_wear_id`.
- **No backfill:** every count started at 0 on deploy, and `count_from` (the migration's time for
  existing rows) keeps a deleted older wear from lowering it; a count rebuilt from the wear history
  would send garments washed long ago to the laundry.
- **No new index:** every new path filters by a primary key (the outfit's garment ids, the
  profile's `user_id`, a bulk update's ids).

pgTAP: `supabase/tests/laundry.test.sql`; past days in `supabase/tests/diary_build_detail.test.sql`.

### Signup trigger

`public.handle_new_user()` is `security definer` with `set search_path = ''` (every name inside it
is fully qualified — `public.profiles`, not `profiles`) so it cannot be tricked by a search_path
manipulation into writing to the wrong table. It runs `after insert on auth.users` and inserts a
bare `public.profiles` row (`user_id` only; every other column takes its default/null). The
`updated_at` trigger (`public.set_updated_at()`, `before update on public.profiles` and
`public.garments`) also uses `set search_path = ''`, but isn't `security definer`: it only sets a
column on the row being written. Both have `execute` revoked from `public`, `anon` and
`authenticated` (`set_updated_at()` by `20261109151323_revoke_set_updated_at_execute.sql`);
`schema_hygiene.test.sql` fails if any trigger function in `public` is executable by a client.

### Onboarding completion clock

`public.stamp_onboarding_completed_at()` (migration `20261105120000_onboarding_completed_at_server_clock`)
fires `before insert or update of onboarding_completed_at on public.profiles`. When the column goes
from null to non-null it replaces whatever the client sent with `now()`, so the completion time
always comes from the server clock, never a device's. Once set, it keeps the old value: a later
write (another timestamp, or a null) cannot change it, so no client can move a finished profile
back into onboarding. The app's `completeOnboarding` sends Postgres's `'now'` literal and filters on
`onboarding_completed_at is null`.

NOTE: the trigger also blocks the service role, so an admin reset of onboarding (back to null) must
run with the trigger disabled: `set local session_replication_role = replica;` in the same
transaction as the `update` (as the table owner).

### Keep-alive

Supabase pauses a free project after 7 days without activity. `public.keep_alive()` returns
`now()` and reads no table. `anon` may execute it (granted explicitly, like `report_client_error()` and
`min_app_version()` below, the only other two) so that
`.github/workflows/keepalive.yml` can call it daily with the public anon key. Without users for a
week, the hosted project still sees activity. The workflow reads the repository variables
`SUPABASE_URL` and `SUPABASE_ANON_KEY` ([`owner-runbook.md`](owner-runbook.md#2-hosted-project)). pgTAP:
`supabase/tests/keep_alive.test.sql`.

### Crash reports

`public.report_client_error(p_message text, p_stack text default null, p_route text default null,
p_app_version text default null, p_update_id text default null, p_platform text default null) returns
void` (`20261209120000_client_errors.sql`) is `security definer`, owned by `postgres`, with
`search_path = ''`; `execute` is revoked from `public` and granted to `anon` and `authenticated`, since a
crash on Welcome is worth knowing about too. The app calls it from `src/lib/errorReport.ts`
([`app.md`](app.md#crash-reports-srcliberrorreportts)). It:

1. returns at once for a null or blank message;
2. counts the caller's pool for the last hour, holding a transaction advisory lock on that pool first
   so concurrent calls can't pass a cap:
   - **signed out** (`auth.uid()` null): one pool shared by every anon caller (lock
     `client_errors:anon`), 30 an hour. Nothing a signed-out client sends (a device id, a forwarded
     IP) tells callers apart without letting an attacker rotate it, and only Welcome, sign-in and the
     reset code are signed out, so a shared pool bounds anon spam exactly;
   - **signed in**: 20 an hour per user (lock `client_errors:user:<uid>`), then a ceiling of 2,000 an
     hour for every signed-in user together (lock `client_errors:signed_in`), which counts signed-in
     rows only. The locks are always taken in that order, so two calls can't deadlock;
   - so anon spam can never use up signed-in capacity, and one user at the limit never blocks another;
3. on a full pool, upserts `client_error_drops` for the UTC hour and the reason (`anon_cap`,
   `user_cap` or `global_cap`, adding 1 to an existing row) and returns;
4. otherwise inserts the report with `user_id = auth.uid()`, every field cut to its column limit;
5. answers void either way: the app has nothing to do with a refusal, and a spammer learns nothing. A
   deleted account's still-valid token hits the foreign key, which the function catches and answers
   void too.

45 concurrent anon calls against an empty pool stored exactly 30 and counted 15 drops locally.
pgTAP: `supabase/tests/client_errors.test.sql`; integration: `integration/clientErrors.int.test.ts`.

### Minimum app version

`public.min_app_version() returns text` (`20261209130000_app_config.sql`) is a `stable`,
`security definer` SQL function with `search_path = ''` that answers `app_config.min_app_version`.
`anon` and `authenticated` may execute it: the app checks it at launch, signed in or not
([`app.md`](app.md#updates-and-the-minimum-version)), and it answers one public version string.
pgTAP: `supabase/tests/app_config.test.sql`; integration: `integration/appConfig.int.test.ts`.

### Polls by link

The tables are [`public.polls`](#publicpolls) and its three neighbors. The app reads and closes its own
polls under RLS; everything else goes through five `security definer` RPCs (`search_path = ''`, execute
revoked from `public`, `anon` and `authenticated`, granted only to `service_role`), called by the three poll
functions ([`api.md`](api.md#poll-create)). Hashes travel as hex text, since PostgREST's JSON has no `bytea`.

- **`create_poll(p_id, p_user_id, p_token_hash, p_question, p_option_count, p_hours)`** (`poll-create`)
  inserts the poll, expiring `p_hours` from `now()`, and its option rows at 0 votes, in one transaction,
  and answers `{ id, expires_at }`. `22023` for hours outside 1–72; `23505` for a reused id or token hash;
  `23514` for fewer than 2 or more than 4 options, or a hash that isn't 32 bytes.
- **`poll_vote_salts(p_token_hash)`** (`poll-public`) answers `{ day_salt, poll_salt }` as hex: today's (UTC)
  salt, inserting the day's row on its first use, and the poll's own `vote_salt`, null for a hash no poll has or
  a poll whose salt the cleanup dropped.
- **`poll_view(p_token_hash, p_voter_id)`** (`poll-public`, `stable`) answers the poll a hash names, as
  `{ id, user_id, question, option_count, expires_at, closed_at, open, my_vote, counts }`, or null when no
  poll has it. `my_vote` is that voter id's option, and `counts` (in option order) are there only when
  they voted: the page shows the counts after the vote.
- **`cast_poll_vote(p_token_hash, p_voter_id, p_ip_hash, p_net_hash, p_position)`** (`poll-public`) answers
  one word. It first takes a transaction advisory lock on the IP hash, then locks the poll's row (`for
  update`), so no cap below can be raced by one network or within one poll. In order: `not_found` (no such
  poll), `closed` (closed or expired), `invalid` (no such option), `already_voted` (this voter id voted in this
  poll), `full` (200 votes), `network_limit` (3 votes with this `net_hash` in this poll, not 1, so a
  household's Wi-Fi or a carrier's shared address still gets a few in; under the poll's own salt, so the cap
  holds for the poll's whole life, not per UTC day) and `rate_limited` (30 with this `ip_hash` in the last
  hour, across polls). Otherwise it inserts the vote with both hashes, adds 1 to the option's count and
  answers `voted`.
- **`polls_to_sweep(p_limit)`** (`poll-sweep`, `stable`) answers `(id, user_id, option_count)` of the polls
  over 7 days past their expiry, oldest first, at most `p_limit` (1–1000, 100 when null).

**The daily cleanup.** `public.poll_cleanup()` (`security definer`, owned by `postgres`, no client
grants) deletes the votes of polls over 7 days past their expiry, deletes every salt before today (UTC),
sets `vote_salt` to null on every poll that is closed or expired (it takes no more votes, so its salt has
nothing left to key), prunes its own job's run history over 30 days old, then `net.http_post`s `{}` to `poll-sweep` with
`x-webhook-secret` and a 30 s timeout, the URL and secret read from the Vault (`poll_sweep_url`,
`poll_sweep_secret`) like `request_weekly_summary()` ([Push notifications](#push-notifications)); without
either it sends nothing, and any error is a warning carrying only the SQLSTATE. The votes and salts go in
SQL, but the images need Storage's API, so `poll-sweep` removes those polls' images and then their rows
([`api.md`](api.md#poll-sweep)). The pg_cron job `poll-cleanup` runs it daily at 04:10 UTC (`10 4 * * *`).
The owner's early delete from the app takes the images first and then the row, whose options and votes
cascade.

**Local values** come from `supabase/seed.sql`: `poll_sweep_secret = 'local-only-not-a-secret'` (matching
`POLL_SWEEP_SECRET` in `config.toml`) and `poll_sweep_url =
'http://supabase_kong_dressing-room-app:8000/functions/v1/poll-sweep'`. **Hosted values** are set by hand
([`owner-runbook.md`](owner-runbook.md#polls-by-link)):

```sql
select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/poll-sweep', 'poll_sweep_url');
select vault.create_secret('<the POLL_SWEEP_SECRET function secret>', 'poll_sweep_secret');
```

pgTAP: `polls.test.sql`; integration: `integration/polls.int.test.ts`.

### Household mode

The tables are in [`public.households` and its neighbors](#publichouseholds-publichousehold_members-publichousehold_invites-publichousehold_join_attempts),
the columns in [`public.garments`](#publicgarments) (`visibility`, `lent_to`), and the two widened reads in [RLS and
storage rules](#publicgarments-1). Every function below is `security definer` with `search_path = ''` and
fully qualified names; `execute` is revoked from `public`, `anon` and `authenticated` and granted back as noted.
Each answers one word (or `jsonb`), so a refused call still commits what it must, such as a join try.

- **The flag.** `app_config.household` defaults to true and the migration set the seeded row true; a missing row
  reads off. Off, `household_peer()`, `household_peer_ids()` and `can_read_photo()` share nothing (a member reads no
  sibling's garment or photo), and create, invite, join and borrow answer `disabled` or `not_found`; overview,
  leave and remove keep working, so a member can still leave. It is `public_app_config()`'s `household`.
- **`household_peer(p_owner uuid) → boolean`** (`stable`, `authenticated`): the caller and `p_owner` are two members
  of one household, with the flag on. Used by `lend_garment` and `return_garment`.
- **`household_peer_ids() → uuid[]`** (`stable`, `authenticated`): the same peers as a list, for the garments read
  policy, evaluated once per statement.
- **`can_read_photo(p_name text) → boolean`** (`stable`, `authenticated`): the bucket's read rule, above.
- **`household_overview() → jsonb`** (`stable`, `authenticated`): null outside a household, else `{ id, name, role,
  members: [{ user_id, display_name, role, joined_at }] }`, oldest first. The one place a member's name is read.
- **`create_household(p_name, p_display_name) → text`**: `created` | `already_member` | `invalid_name` | `disabled`.
  The caller becomes the owner.
- **`create_household_invite() → jsonb`**: `{ outcome: 'created', code, expires_at }` | `{ outcome: 'not_owner' |
  'not_member' | 'disabled' }`. Only the owner invites. The code is 8 characters from
  `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no 0, O, 1, I or L), drawn from `gen_random_bytes` with bytes over 247 skipped
  so each character is equally likely, valid 48 hours. Each call deletes the household's expired and used invites
  and keeps at most five live: a sixth replaces the oldest live one. It checks the caller's membership, locks the
  household row, then reads the membership and role again, so an owner removed meanwhile can't mint a code.
- **`join_household(p_code, p_display_name) → text`**: `joined` | `invalid_code` | `rate_limited` | `already_member`
  | `full` | `invalid_name` | `disabled`. In order: the flag; the name's shape (no try counted); a per-caller
  advisory lock; the caller's tries over an hour old deleted; 10 left answers `rate_limited` without counting
  another; the try recorded; already a member; the code normalized (upper case, anything but `A–Z0–9` dropped)
  and its shape checked; the household of the unused, unexpired invite with that hash looked up without a lock,
  the household row locked, then the invite locked `for update` (two joins racing on one code: the second finds it
  used); 10 members answers `full`; the invite marked used and the member added. The household before the invite
  is the order every household RPC takes, so a join never deadlocks against an invite or a removal.
- **`leave_household() → text`**: `left` | `not_member`. **`remove_member(p_user_id) → text`**: `removed` |
  `not_owner` | `not_found` | `self`; owner only, checked again after the household row is locked. A removal also
  deletes the household's unused invites, so a code shared before it can't bring the person straight back.
- **`lend_garment(p_garment_id) → text`**: `lent` | `own` | `unavailable` | `not_found`. A member borrows a shared,
  available piece of another member's, at once (no approval step: there is no push this wave); a private piece or a
  stranger's reads as `not_found`, so existence never leaks. It locks the caller's household row first, checks the
  membership again, then locks the garment `for update` and checks the peer, so a removal can't land between the
  check and the loan.
- **`return_garment(p_garment_id) → text`**: `returned` | `not_lent` | `not_borrower` | `not_found`. The owner can
  always mark it returned (also through the Available status, by the trigger above); the borrower can give it back.
- **`release_household(p_user_id) → text`** (`service_role` only): `released` | `not_member`; `delete-account`'s
  step before the auth user goes.
- **`household_depart(p_user_id)`** (internal, no grant to anyone): what leave, remove and release share. It locks
  the household, puts back to `available` the pieces the person borrowed and their own pieces lent to members,
  sets every piece of theirs shared with the household back to `private` (so joining another household later
  shares nothing until they choose again), deletes the invites they created, and deletes the membership row. The `household_members_after_delete` trigger
  (`household_after_leave()`, definer, no client execute) then makes the oldest remaining member the owner when
  the owner left, or deletes the household (invites cascade) when nobody is left. The trigger runs on every
  membership delete, so the auth user deleted outside `delete-account` (the owner's dashboard) hands off and
  dissolves the same way, and `lent_to`'s `on delete set null` returns what that person had borrowed.

**What a member sees.** RLS is per row, so a member can read every column of a shared piece, its notes and price
included; the app's Family view asks only for its photo, kind, colors, pattern, material, seasons, brand, size and
status, and the share switch's hint says the rest is readable. A piece made private while lent stays lent: the
borrower stops seeing it until the owner marks it returned.

**The outfit RPCs.** `log_wear`, `save_outfit`, `update_saved_outfit` and `plan_outfit` count the garments they're
given under RLS; the migration re-created them (same bodies) to count only `user_id = (select auth.uid())`, so a
sibling's shared piece answers `42501` as before. `planned_outfit_allowed` and `outfit_items_insert_own` already named
the caller.

**The cost of the widened reads**, measured with `EXPLAIN ANALYZE` on the local stack (Postgres 17, 3,000 garments:
500 for the caller, 500 shared by a household member, 2,000 for 20 other users; 6,000 `storage.objects` rows), as
the member, three runs each:

| Read | Before (own-only policies) | `household_peer(user_id)` per row | Shipped (`household_peer_ids()` once, one-query `can_read_photo`) |
| --- | --- | --- | --- |
| Own closet, `user_id = me` (500 rows) | 0.31–0.38 ms | 0.20–0.29 ms | 0.21–0.49 ms |
| No `user_id` filter (an old build) | 0.12–0.18 ms (500 rows) | 11.2–11.6 ms (1,000 rows) | 0.66–0.88 ms (1,000 rows) |
| Family view, the member's shared pieces | n/a | 2.4–2.8 ms | 0.25–0.34 ms |
| Storage, 100 own thumbnails | 0.28–0.30 ms | 0.37–0.51 ms | 0.41–0.44 ms |
| Storage, 100 of the member's thumbnails | 0.21–0.22 ms (none readable) | 5.4–5.6 ms | 1.89–1.96 ms |

The first design, `household_peer(user_id)` per row, cost about ten times the own read; the shipped policy calls
`household_peer_ids()` once per statement, and `can_read_photo` checks membership in its own single query instead
of calling `household_peer()` for each object. A signed thumbnail costs about 20 µs of database time per object.

### Account deletion and data export (Plan 5)

Three Edge Functions, all `verify_jwt = true` and called by the signed-in user
(`supabase/functions/{apple-token,delete-account,export-data}/`). The service-role key is used only
inside them, never in `src/`.

- **`apple-token`** — `signInWithIdToken` keeps no Apple refresh token, and Apple's `/auth/revoke`
  needs one. Right after Sign in with Apple the app sends the credential's one-time
  `authorizationCode` (fire-and-forget, `src/auth/socialAuth.ts`); the function exchanges it at
  Apple's `/auth/token` with an ES256 client secret (`_shared/apple.ts`, signed with WebCrypto from
  the `.p8` key). The token is bound to the caller: the exchange's id_token must be issued by Apple
  (`iss`) for this app (`aud` = `APPLE_CLIENT_ID`), and its `sub` must be one of the caller's
  `auth.identities` with provider `apple` (read with the service role through
  `GET /auth/v1/admin/users/{uid}`). Only then does it upsert `public.apple_tokens (user_id,
  refresh_token, client_kind)` with the service role, on the primary key `(user_id, client_kind)`: a new
  sign-in replaces only its own platform's token; otherwise it stores nothing and revokes the new token,
  best effort. It answers 200 with an outcome word
  ([`api.md`](api.md#apple-token)); the token never leaves the server.

  Android's web sign-in sends instead the `provider_refresh_token` Auth returned with its session
  (`src/auth/appleWebAuth.ts`). Without `APPLE_SERVICES_ID` the function answers `web_unconfigured`
  and calls nothing. With it, Apple's `refresh_token` grant under the Services ID must accept the
  token (else `exchange_failed`, nothing stored or revoked), and the answer's id_token must be issued by
  Apple for the Services ID and name one of the caller's Apple identities. Whether Apple's refresh
  grant returns an id_token at all isn't documented; when it doesn't, any Apple identity of the
  caller's is enough, so the worst case is a caller storing, and at deletion revoking, a live token
  they handed in themselves. A token it doesn't keep is revoked with the Services ID; one it keeps is
  stored as `web`.
- **`delete-account`** — in this order:
  0. confirms the caller with `GET /auth/v1/user` and the caller's own token, before anything
     irreversible; only Auth's `user_not_found` means an earlier attempt already finished, so it
     sweeps `garments/{uid}/` once more (a photo that landed while that attempt's answer was lost)
     and answers `deleted`, with no revoke or user deletion; any other failure, a bare 404
     included, answers 500;
  1. with the service role, lists every object under `garments/{uid}/` at any depth, outfit photos
     and poll images included (Storage's list, 1000 entries a page, the garment folders 5 at a time) and only then
     removes them, 1000 paths per call;
  2. revokes every `apple_tokens` refresh token the user has with Apple, each with the client id its
     `client_kind` names (the bundle id, or the Services ID for `web`; anything else reads as native) —
     a failed revoke, a failed read of the rows, or a `web` row without `APPLE_SERVICES_ID` makes the logged
     outcome `revoke_failed`, stops neither the other rows' revokes nor the deletion;
  2a. with the service role, `rpc/release_household(p_user_id)`: the user leaves their household, which passes to
     the oldest remaining member or dissolves, and the pieces they borrowed come back ([Household
     mode](#household-mode)); any answer but `released` or `not_member` answers 500 with the user kept;
  3. with the service role, `DELETE /auth/v1/admin/users/{uid}`, after which every public table cascades away:
     `profiles`, `garments` (and through them `outfit_items`), `outfits`, `wears`,
     `dismissed_outfits`, `planned_outfits`, `saved_trips`, `wishlist_items`, `challenges`, `polls` (and through
     them `poll_options` and `poll_votes`), `push_tokens`, `push_claims`, `push_claim_starts`, `client_errors`, `usage_counters`, `rating_cache`,
     `lucky_cache`, `for_you_cache`, `trip_cache`, `apple_tokens`, `household_members`, `household_join_attempts`
     and `household_invites` (by `created_by`) all
     reference `auth.users` with `on delete cascade` (pinned by `insights_account.test.sql`); `households.created_by`
     and another member's `garments.lent_to` are set null.
  4. once this call has deleted the user, sweeps `garments/{uid}/` one last time, best effort:
     another device (or a token that is still valid) can upload between steps 1 and 3, because the
     storage insert policy only checks the folder's uid. A failed final sweep still answers
     `deleted`; a retry sweeps again at step 0.

  Safe to retry: a failed caller check, listing, removal or user deletion answers 500 with the user
  still there, so the next attempt starts over with whatever is left; once the user is gone, a retry
  (the access token stays valid until it expires) sweeps the folder at step 0 and answers 200
  `{ outcome: 'deleted' }`; a 404 from the admin delete (a concurrent attempt won) sweeps the folder
  again and counts as deleted too; a failed sweep on either path answers 500. The uid is always the
  verified JWT's `sub`. Storage objects are removed first because nothing cascades into
  `storage.objects`.

  What the app does around the call (the marker, the paused queue, `reauth`, the local cleanup and
  the later checks) is in [`app.md`](app.md#account-deletion-on-the-device).
- **`export-data`** — reads `profiles` and `garments` (every column, so `price`, `currency`, `brand`,
  `size`, `notes`, the time zone, the wash thresholds and the laundry columns too), `outfits` (with
  `items:outfit_items(garment_id)`),
  `wears`, `dismissed_outfits`, `planned_outfits`, `saved_trips`, `wishlist_items`, `challenges`, `polls` (every column
  but `token_hash`, which has no grant, with `options:poll_options(position, votes)`) and `push_tokens` (every
  column but the token and its secret's hash) with the caller's own token, so RLS applies, in pages (at most 1000 rows each, the
  `max_rows` cap) until a page comes back empty, and drops any row whose `user_id` isn't the
  caller's. Each page starts after the rows already received, so a lower hosted `max_rows` still
  reads every row. Photo URLs are signed with the service role for one hour (the app downloads them
into its export file at once: [Importing a closet](#importing-a-closet)), only for
  `{uid}/{garmentId}/{full,thumb}.webp` paths built from the caller's own garments and
  `{uid}/wears/{wearId}/{full,thumb}.webp` paths of the caller's own wears whose `photo_updated_at` is
  set, and `{uid}/wishlist/{itemId}/{full,thumb}.webp` of the caller's own wishlist items (a missing variant is
  `null`, and a garment, wear or item with no photo at all is left out of `photos`, `wearPhotos` and
  `wishlistPhotos`). A poll's images aren't exported, only its row and counts. `householdId` is the user's
  household's id from `household_overview()` (read with the caller's token), or null: never the other members'
  names or pieces; a garment row carries its `visibility` and, while lent, `lent_to`. The answer's
  shape is in [`api.md`](api.md#export-data). It leaves out `client_errors`: crash reports are kept
  only to fix errors, are scrubbed on the phone and go after 30 days, as the privacy policies say,
  though a message may quote what the user typed and the route can carry a garment id.

NOTE: locally the signed export URLs start with the Edge Runtime's internal `SUPABASE_URL`
(`http://kong:8000`), so they only open after swapping in `http://127.0.0.1:54421`; hosted, it's the
public project URL. Upgrade path: a public-URL function secret, if a local export ever needs to
open on a device.

### Importing a closet

The app writes "Export my data" as a ZIP that holds the export and its photos, and "Import a closet"
rebuilds a closet from that file in the signed-in account ([`app.md`](app.md#account-privacy-srcaccount),
[`architecture.md`](architecture.md#exporting-and-importing-a-closet)). The database side
(`20261215120000_closet_import.sql`, pinned by `closet_import.test.sql`):

- **Every row gets a new id**, which the app generates. Garments and outfits also store the id they had
  in the export as `source_id`, so a second import of the same file finds them and skips them. The
  lookup also matches a row whose own id is a file row's `source_id`, so a closet imported from A into B
  and exported back to A maps to A's original rows. The
  partial unique indexes `garments_user_id_source_id_key` and `outfits_user_id_source_id_key` on
  `(user_id, source_id) where source_id is not null` hold that to once per account (`23505`), and serve
  the import's lookup; a `23505` from a row another phone imported since the lookup maps to that row.
  Another account may import the same file.
- **The import writes through the user's own token**, like any other client write: RLS pins `user_id`,
  and the column grants and checks apply. Garments gained the insert grant on `source_id`, `size`,
  `status`, `sold`, `suggest`, `reviewed_at` and `created_at`. All but `source_id` and `created_at`
  were already updatable, so a client could set them one statement later anyway; `created_at` keeps
  an imported garment's place in the closet, the recap's "added" month and the stale-reading rule on
  its real date. `outfits`, `outfit_items`, `wears`, `planned_outfits`, `saved_trips` and
  `dismissed_outfits` already took inserts on every column; `wishlist_items` takes its usual columns,
  so its times are the import's.
- **No AI reading.** `garments_imported_extraction` sets an imported garment's `extraction_status`
  before the insert (above), so `garments_request_extraction` never fires for it.
- **The triggers still run.** A wear inserted for an imported outfit raises its garments'
  `wear_count` and `last_worn_at` like a logged wear, so the counts come back from the wears. Its
  laundry count starts from the garment's `counted_since`, the import's day, so past wears don't send
  pieces to the laundry. The 50-trip and 200-item limits refuse the rest (`23514`), and the planner's
  policy refuses a plan outside yesterday to 14 days ahead; the app skips and counts those rows.
- **A garment imported donated is stamped `left_at` on the import's day** (`garments_track_left_at_insert`):
  the export carries `left_at`, but the import doesn't write it, so its leaving day is the import's.
- **Challenges aren't imported.** The export carries them, but a challenge is a goal over dates that have
  passed, counted from the source account's own wears; and an open one would collide with the account's
  own open challenge (`challenges_one_open_key`). The import reads no `challenges` section, so the file's
  format stays version 2.
- **Polls aren't imported either.** The export carries them, but no client may insert a poll (only
  `poll-create` does, with its images and a new link's hash), and the file holds neither the images nor the
  hash. The import reads no `polls` section, so the format stays version 2.
- **Household data isn't imported.** The file's `householdId` names a household of the source account's, which
  the importing account can only join with a code, and a garment's `visibility` and `lent_to` are left out of the
  insert, so every imported piece arrives private and with nobody. The lookup of existing rows also names the
  account (`user_id`), so a household member's shared piece never counts as "already there".

## New table checklist

Supabase's default privileges (`pg_default_acl`; `\ddp` in psql) grant `anon`, `authenticated` and
`service_role` every privilege on each new table and sequence in `public`, and `execute` on each new
function (on top of Postgres's own default `execute` for `public`). So a new table starts wide open
to the API until RLS and these revokes close it:

- `alter table … enable row level security`.
- Policies `to authenticated`, comparing against `(select auth.uid())` (not a bare `auth.uid()`).
  An `update` policy has both `using` and `with check`, so a row can't be moved to another user.
- No insert, update or delete policy the app doesn't need (a missing policy is a denial).
- `revoke all on <table> from anon` unless signed-out access is really needed.
- `revoke truncate, trigger, references on <table> from anon, authenticated`.
- `revoke execute on function <fn> from public, anon, authenticated` for every new function,
  including trigger functions (a trigger still fires; only direct calls are blocked;
  `schema_hygiene.test.sql` checks every trigger function).
- An index on the column per-user queries filter by (`user_id`), unless it's already the primary
  key or leads another index (`schema_hygiene.test.sql` fails on an index another one makes
  redundant).
- Tests: pgTAP for the policies and constraints, and supabase-js integration tests that user A
  can't select, update, delete or list user B's rows.
- List the table and its exact policies (and their bodies' hashes) in `supabase/tests/policy_inventory.test.sql`
  ([The policy inventory](#the-policy-inventory)); it fails until you do.
- A security-definer function: `set search_path = ''`, fully qualified names, `execute` revoked from `public`,
  `anon` and `authenticated` and granted back only to the role that calls it; one granted to `authenticated` goes
  in the policy inventory's list.
- `pnpm db:types` and commit the generated types (CI fails on drift).

## How to add a migration

```bash
pnpm exec supabase migration new <descriptive_name>
```

This writes an empty, timestamped file under `supabase/migrations/`. Write plain SQL into it —
`create table`, `alter table`, new policies, etc. Then:

```bash
pnpm db:reset   # drops and recreates the local DB from every migration + supabase/seed.sql
pnpm db:test    # runs the pgTAP suite under supabase/tests/
pnpm db:types   # regenerates src/lib/database.types.ts — commit it alongside the migration
```

**Migrations are append-only once merged.** Never edit a migration file that has already landed on
`main` — even to fix a typo. Write a new migration that corrects it instead. This keeps
`pnpm db:reset` reproducible for every other clone of the repo (and for CI) at every point in
history, and avoids a merged migration's hash diverging from what's already been applied to any
running database.

## pgTAP tests

`supabase/tests/*.test.sql` run under `pg_prove` via `pnpm db:test`. Each file wraps its assertions
in `begin; select plan(N); ... select * from finish(); rollback;` so nothing it does persists. pgTAP
is not installed by default in the local Postgres image; rather than ship it as a migration (which
would install its ~1000 functions into every environment, including the hosted database), each test
file enables it for itself as its first statement after `begin;`
(`create extension if not exists pgtap with schema extensions;`) and the closing `rollback;` removes
it again. `supabase test db` also manages this on its own, so the per-file statement
is a belt-and-suspenders guard, not the only thing making pgtap available.

Tests impersonate a user without needing a real JWT, by setting the two GUCs PostgREST reads:

```sql
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '<uuid>', 'role', 'authenticated')::text, true);
```

(`set local ... = <expression>` is not valid SQL for a non-literal value — `SET` only accepts
literals — hence `set_config()`, which accepts any text expression, with `is_local = true` to
scope it to the transaction like `set local` would.)

Test users are created by inserting directly into `auth.users` with explicit, fixed UUIDs inside
the test transaction; the insert fires the signup trigger, and the rollback at the end of the file
discards both the user and its profile row — no cleanup step is needed.

Every test file and what it pins is listed in [`testing.md`](testing.md#pgtap-supabaseteststestsql).

See `docs/testing.md` for how this suite fits alongside the Jest projects, and which commands need
Docker.

## Hosted backups

The nightly backup of the hosted project, what it holds, its setup and the tested restore are in
[`owner-runbook.md`](owner-runbook.md#7-backups).
