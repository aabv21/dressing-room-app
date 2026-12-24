# How Dressing Room works

This page follows a garment from the camera to a rated outfit, then covers the other request
paths, the data model, failures, security, scaling and costs, the reasons behind each design
choice, and how to regenerate the diagrams.

![System context: the Expo app talks only to the Supabase project through its API gateway; the Edge Functions reach Postgres and Storage with the user's token or the service role and call Anthropic, TypeSafe, Open-Meteo, Apple and Expo's push service and fetch the public store pages users paste or share, a garment insert starts the extraction function and cron jobs the weekly summary and the daily poll sweep, Auth mails through Brevo and checks the sign-in check's token with Cloudflare Turnstile, whose page the app loads from GitHub Pages, friends open a poll's link on the GitHub Pages poll page, which calls poll-public through the gateway with no account, GitHub Actions calls the keep-alive daily, and the owner's Mac backs up the database and photos](diagrams/system-context.svg)

System context: [interactive page](diagrams/system-context.html) · [source](diagrams/system-context.json)

The diagram tool [archify](https://github.com/tt-a1i/archify) generates the four diagrams on this
page from their JSON sources, and [Regenerating the diagrams](#regenerating-the-diagrams) below
shows how. Each interactive page adds search, focus and both color themes; open it in a browser.

## What the system does and where it runs

Dressing Room is a digital closet with an AI outfit rater. You photograph your clothes once; the
app then suggests an outfit each day, rates an outfit you build piece by piece, tracks what you
wear and suggests what's missing. It speaks English and Spanish.

It runs in three places, and fetches public store pages from one of them; a poll's link also opens a
public page in a friend's browser:

- **The phone.** An Expo SDK 58 app (React Native 0.88, strict TypeScript, Expo Router) for iOS
  and Android. Background removal, resizing and the upload queue run here, and so do Stats and
  Diary, which are computed from the garments and wears already on the device.
- **One Supabase project.** Auth, Postgres 17 with row-level security on every table, a private
  Storage bucket, and nineteen Edge Functions. Every request from the app goes through the project's
  API gateway with the user's session token; the app holds no other credential.
- **Three AI and data services,** called only from the Edge Functions: Anthropic (Claude Haiku
  5.5), TypeSafe (its Jev judgment model) and Open-Meteo (weather and geocoding). One function,
  `import-link`, also fetches the public store page a user pastes or shares, and its product photo,
  through an SSRF guard ([`red-team.md`](red-team.md#link-import-ssrf)). Apple and Google
  only take part in sign-in, and Apple once more when an account is deleted. On Android, once the owner
  turns it on, Sign in with Apple opens Auth's Apple page in a browser tab
  ([`app.md`](app.md#sign-in-with-apple-on-android)). Auth sends its emails
  (the 6-digit codes: sign-up, password reset, email change and reauthentication) through Brevo's SMTP relay, and the functions send the opted-in push
  notices through Expo's push service, which hands them to FCM and APNs. The app itself also asks
  EAS Update for JavaScript-only updates of its build ([`app.md`](app.md#updates-and-the-minimum-version)),
  and, once the owner turns the sign-in check on, loads its page from GitHub Pages and Cloudflare
  Turnstile's widget, whose token Auth checks with Cloudflare ([`app.md`](app.md#the-sign-in-check-srcauthcaptcha)).
- **A friend's browser,** for a poll by link: the link opens a static page from the same GitHub Pages
  site, which calls one Edge Function with the link's token and no account
  ([How a poll by link works](#how-a-poll-by-link-works)).

Locally, the same Supabase stack runs in Docker (`pnpm db:start`), and every Claude, Jev,
Open-Meteo, Apple and Expo push call goes to a mock on the host (`integration/mockAnthropic.ts`,
`integration/mockServices.ts`), so nothing local reaches a real API.

## What each component does

| Component | Runs | What it does |
|---|---|---|
| Expo app | Phone | Five tabs (Today, Closet, Build, For you, Profile) plus the camera, review, garment detail, rating and city screens. Keeps the closet, today's lucky list, the last For you ideas and the last fetched wear history in a key-value store for offline reading. With "Use my calendar" on, reads today's calendar events on the phone and sends only the occasion they name, as a tapped chip would. A root error boundary and a global handler report JavaScript errors to `report_client_error`; `expo-updates` fetches JavaScript-only updates; a launch check against `min_app_version` asks a build the server no longer supports to update. |
| Upload queue | Phone | `src/closet/upload/`: a SQLite queue that takes each photo through prepare, upload and commit, saving the stage reached before the next starts. Two items at a time, backoff from 5 s doubling to 10 min, 8 attempts. |
| `garment-cutout` | Phone | A local native module: iOS 17+ Vision foreground masks and Android ML Kit subject segmentation remove the photo's background. Without it, the original photo is kept. From APK 1.4.0 its `crop` and `adjust` serve the photo editor: a crop that decodes only the region (Android's `BitmapRegionDecoder`; a bounded ImageIO decode on iOS) and a color fix (warmth, tint, exposure and auto white balance: a `ColorMatrix` on Android, Core Image on iOS), and its `averageColors` reads the mean color of a few regions of the color palette's selfie (a 512 px decode; Core Image on iOS), since JavaScript can't read pixels. |
| Sign-in check | Phone, GitHub Pages, Cloudflare | `src/auth/captcha/`: while `app_config.captcha_site_key` is set, a bottom sheet with a locked-down WebView loads `web/captcha.html` from GitHub Pages (`pages.yml`), which renders Turnstile; its token goes with the password sign-in, the sign-up, a new sign-up code and the reset code, and Auth checks it with Cloudflare. Off by default. |
| Poll page | A friend's browser, GitHub Pages | `web/poll/index.html`, the page a poll's link opens: one static file whose inline script and style its CSP pins by hash, published by `pages.yml`. It reads the token from the URL fragment, keeps a random voter id per poll in `localStorage`, and calls only `poll-public` (plus Turnstile's widget while the vote check is on). English or Spanish from the browser's languages, light or dark from the system. |
| `share-intent` | Phone (Android) | A local native module that reads what another app shares to Dressing Room (a link or an image) from the `SEND` intents `app.json` registers; the app opens the add flow with it. |
| Home-screen widget | Phone (Android) | `src/widget/` on `expo-widgets` (Glance): a 4×2 widget with today's outfit, up to four thumbnail copies, the day and the weather, drawn by its own JavaScript runtime from the props the app last wrote. Today writes it when its list settles (the worn outfit, else today's plan, else the first; the empty state when there's none), after a wear, and on each return to the foreground or reconnect; every sign-out, an account switch and a deletion's cleanup empty it. A tap opens Today. |
| Auth | Supabase | Email and password (8 characters or more; with "Confirm email" on, a new account's 6-digit code before its first session; with CAPTCHA on, the password sign-in, the sign-up, a new sign-up code and the reset code need a Turnstile token), Sign in with Apple and Sign in with Google through native ID tokens (and, on Android while `apple_web_sign_in` is on, Sign in with Apple through Auth's own Apple page and a PKCE code), a 6-digit password-reset code by email, and, signed in, a password change (with a 6-digit reauthentication code when the project asks) and an email change confirmed by a 6-digit code to each address, sent through Brevo's SMTP relay (Mailpit catches them locally). |
| Postgres 17 | Supabase | Profiles, garments, outfits, wears, the daily quota counters and their limits (`quota_limits`, read back by the app through `quota_status`), the AI result caches, the Apple refresh tokens, the opted-in phones' push tokens, the polls users share by link with their counts and anonymous votes, the app's crash reports (30 days), the minimum app version and the public switches (`public_app_config`: the captcha site key and feature flags). RLS on every table. Garment writes are narrowed by column grants; the app creates outfits and wears through the `log_wear` and `save_outfit` RPCs (and changes a saved outfit through `update_saved_outfit`), and RLS limits any direct insert, a wear's photo update or delete, or a saved outfit's rename, to the caller's own rows. |
| Storage | Supabase | The private `garments` bucket: `{user id}/{garment id}/full.webp` and `thumb.webp`, the diary's outfit photos at `{user id}/wears/{wear id}/`, and a poll's option images at `{user id}/polls/{poll id}/`, 2 MiB at most per object, with folder policies that match RLS. |
| `extract-attributes` | Edge Function | Called by the garment insert trigger through `pg_net`, with a shared secret header. Sends the photo to Claude and writes back enum-only attributes and the fields Claude doubted; once the user's batch is done, at most hourly, pushes "N garments are ready to review" to opted-in phones. |
| `weekly-summary` | Edge Function | Called by a Sunday `pg_cron` job through `pg_net`, with its own secret header. Pushes each opted-in phone its week: outfits logged and pieces unused for 6 months, in the profile language. |
| `push-claim` | Edge Function | Reclaims a push token another account holds under another device secret: pushes a code to that token and takes it over when the code comes back. |
| `push-unregister` | Edge Function | Deletes the push token a sign-out couldn't, when called with the token and the phone's device secret; no session needed. |
| `rate-outfit` | Edge Function | Rates a built outfit with Jev, falls back to Claude, and searches a swap for a weak outfit. |
| `lucky-list` | Edge Function | Generates up to 200 candidate outfits from the closet, ranks the top 30 with Jev, and returns them with the day's weather. |
| `for-you` | Edge Function | Ranks the wardrobe staples for the user's clothing type (41–58) by how many new outfits each opens, weighted by a Jev fit, and returns 3–5 with a Claude line and a store-search query. |
| `trip-plan` | Edge Function | Plans a trip's outfits day by day from the closet, the destination's daily forecast and the lucky rules, with a packing list; no model call. |
| `buy-check` | Edge Function | "Should I buy it?": sends a photo the user takes or picks through the extraction request, then finds duplicates in the closet, counts the new outfits the piece opens and picks a rule verdict. Stores nothing for a photo; given a saved wishlist item instead, it compares it again without Claude and rewrites its result. |
| `detect-garments` | Edge Function | "Several from one photo": has Claude find up to 8 pieces in one mirror or outfit photo and answers a catalog category and a 0–1000 box for each, for the user to confirm. Stores nothing. |
| `resale-draft` | Edge Function | "Sell it": has Claude write a listing's title and two lines from one garment's enum attributes. Stores nothing. |
| `import-link` | Edge Function | "Add from a store link": fetches a product page and its photo through an SSRF guard (https, public addresses only, re-checked redirects, a deadline and size caps), reads JSON-LD, Open Graph and the title without AI, and returns the product and the photo. Stores nothing. |
| `stylist` | Edge Function | "Ask your stylist": a chat with Claude about the caller's closet. Sends an enum-only closet summary and runs three tools for the model (an outfit from the lucky rules, a garment search, today's weather) over the caller's own rows, in at most three rounds within 25 s. Stores nothing. |
| `apple-token` | Edge Function | Exchanges an iOS Sign in with Apple authorization code for the refresh token deletion needs, or checks the one Android's web sign-in hands back, and stores it, tagged with its client id, only when the token's Apple user is the caller. |
| `delete-account` | Edge Function | Removes the caller's photos, revokes each stored Apple token (an iPhone's and an Android one) with the client id that issued it and deletes the auth user, whose rows cascade. Safe to retry. |
| `poll-create` | Edge Function | Publishes a poll whose images the app uploaded: checks the `polls` flag and the images, spends one of 5 daily `poll` uses, and stores only the hash of the link's new 128-bit token, which it answers once. |
| `poll-public` | Edge Function | The poll page's one backend, with no account: a view or a vote by the link's token, answered only for the page's origin. Counts a vote under two hashes of the voter's network (the day's salt for the hourly cap, the poll's own salt for the per-poll cap), and checks Turnstile while the owner has it on. |
| `poll-sweep` | Edge Function | Called by the daily `poll-cleanup` job with its own secret: removes the images, then the rows, of polls a week past their end. |
| `export-data` | Edge Function | Returns the caller's profile, garments, outfits, wears, plans, saved trips, notification choices (never the push token) and 7-day signed photo URLs as one JSON document. |
| Backup job | Owner's Mac | `pnpm backup` under launchd at 03:30: a database dump, every photo and a sha256 manifest, keeping the newest 14. |

Every user-called function runs with `verify_jwt = true`, so the gateway checks the session token
before the function runs. The exceptions read no caller id: `extract-attributes`, `weekly-summary` and
`poll-sweep` check their own secret, `push-unregister` the phone's device secret, and `poll-public`, which
the poll page calls with no account, the link's token. Each function folder has a runtime-neutral `handler.ts`, which the Jest
`functions` project tests under Node, and a small Deno `index.ts`. Every endpoint's request,
response, statuses and auth mode are in [`api.md`](api.md); the prompts, schemas, questions and
weights in [`ai.md`](ai.md); and the tables, policies and grants in [`database.md`](database.md).

## How a garment gets into the closet

![Upload pipeline: a photo goes from the camera, the gallery, a cropped screenshot, a store link's product photo or an Android share, optionally through the photo editor (crop and color fix, which also takes a stored full.webp back as a replacement), into the upload queue; "Several from one photo" sends one mirror or outfit photo's 1024 px copy to detect-garments, which has Claude propose a box per piece, and its crops (each box checked in the same crop canvas) join the queue too; which uploads both WebP files and inserts the garment row; the insert trigger calls extract-attributes, which reads the photo, asks Claude and writes the attributes back only while the garment is still pending, unreviewed and unedited, and the app polls until the review queue can ask about the doubts](diagrams/upload-pipeline.svg)

Upload pipeline: [interactive page](diagrams/upload-pipeline.html) · [source](diagrams/upload-pipeline.json)

1. **Capture.** The burst camera takes one garment per shot; the gallery takes up to 30 photos at
   once; a screenshot is picked alone and cropped with the system's editor; a store link's product
   photo comes back from `import-link` and a photo shared from another app (Android) comes from
   `share-intent`, both through the app's cache and each added only on a tap after its preview. The
   camera's last shot can go through the photo editor first (crop, and color where the build has it),
   and the edit takes its place. "Several from one photo" turns one mirror or outfit photo into
   several: its 1024 px copy goes to `detect-garments`, which spends one of 10 daily scans and has Claude
   propose a box per piece; the user ticks, adjusts or draws the boxes (by hand when it can't help:
   offline, over the quota, nothing found), and each kept box is cropped from the photo on the phone and
   queued like any photo, keeping its background unless the user asks for the cut-out. The photo itself is
   never uploaded or stored. Each photo is copied into the app's own folder and
   gets a queue row with a garment id the phone generates (and, from a store link, the page's price,
   currency, brand and name). A stored photo comes back this way too: a garment's "Edit photo"
   downloads its `full.webp`, edits it in the same editor and queues the result as a replacement,
   which skips the cut-out unless the user asks for it again.
2. **Prepare.** `garment-cutout` removes the background where it can. `preparePhoto` decodes the
   result once, capped at 784 px on the longest side, saves it as WebP at quality 0.8, and builds a
   256 px thumbnail at quality 0.7 from that image.
3. **Upload.** Both files go to `garments/{user id}/{garment id}/` as upserts, so a retried upload
   overwrites instead of duplicating. Uploads get 60 s; other requests 12 s.
4. **Commit.** The queue inserts the garment row with its id and owner, plus a store link's price,
   currency, brand and notes when the row carries them (`on conflict do nothing`, so a retry inserts
   nothing new), and deletes its local copy. A bought wishlist item's row also carries the attributes its
   check read, so the database marks it `done` and step 5 is skipped. A step
   that runs under another account's session refuses to run and waits for its owner.
5. **Extraction.** The insert trigger reads the function URL and secret from the Vault and queues a
   `pg_net` request, sent after the insert commits. `extract-attributes` counts the garment
   against the 100-a-day quota, downloads `full.webp` and asks Claude for its category, colors,
   pattern, material, formality, seasons, warmth, fit and occasions. The parser keeps only catalog
   values and marks anything dropped or low-confidence as doubtful. The write-back applies only
   while the garment is still `pending`, not yet reviewed and not edited since it was read (its
   `updated_at`).
6. **Review.** While a garment is pending, the closet refreshes every 5 s. The review queue then
   asks only the doubted fields, as quick choices, and notes when the piece looks like one already in the
   closet. Any failure (over quota, a refusal, a timeout,
   or a row still pending after 10 minutes) sends the garment to review with empty fields, so the
   user fills it in by hand.

## How an outfit gets rated

![Rating sequence: the rating screen calls rate-outfit with the garment ids; the function reads the garments and profile with the user's token, gets the weather, checks the cache and the quota, asks Jev, falls back to Claude (or answers 503 when both fail), searches a swap for a weak outfit, caches the result and answers](diagrams/rating-sequence.svg)

Rating sequence: [interactive page](diagrams/rating-sequence.html) · [source](diagrams/rating-sequence.json)

Build or Today pushes the rating screen with the outfit's garment ids (the function takes 2–6) and an
optional occasion:

1. **Request.** The app posts the ids, the occasion and its local date with the user's token, and
   gives function calls 45 s. A malformed body is a 400, a garment that isn't the caller's a 404,
   and a garment without a category, or an outfit without (a top and a bottom, or a one-piece) and
   shoes, a 422.
2. **Read with the user's token.** The garments and the profile are read through PostgREST with the
   caller's JWT, so RLS applies to the function too.
3. **Weather.** With the profile's coordinates, or a geocoded city name, the forecast for the hour
   comes from `weather_cache` or Open-Meteo (5 s each). A typed city reuses the coordinates of its
   newest cached hour, so the geocoder is called only when none is left. With no city, the weather is unknown and
   rates as neutral.
4. **Cache and quota.** The cache key hashes each garment's rating-relevant columns, the profile's
   rating-relevant fields (`profileIdentity()`, not its `updated_at`), the occasion, the season, the
   weather band and rain. A hit answers at once and calls no
   model. A miss counts against 50 ratings a day; over it, the answer is 429.
5. **Jev.** One TypeSafe request holds eight Score questions, two hard-failure Nouls and the
   weakest-piece Choice, about a state of buckets and enum values only (10 s timeout). Code turns
   the answers into a 0–100 score with fixed weights; a hard failure caps it at 40.
6. **Claude fallback.** Only when Jev fails, Claude rates the same state against the same levels.
   That score is marked "estimated". If both fail, the answer is 503.
7. **Swap.** Below 70, with a weakest slot named, up to 8 other available garments of that slot
   that pass the outfit rules are rated with Jev, 5 at a time, and none starts after 15 s. The best
   is offered only when it beats the score by 5 points or more.
8. **Answer.** The result is cached (a degraded one, such as a Claude estimate, for an hour only),
   and the app shows the score, its label, template reasons and the swap, plus a line in words when
   Jev's confidence is below 60 or the score is a Claude estimate.

## The other request paths

**Sign-up.** Welcome sends `signUp` (with a Turnstile token while the check is on). With "Confirm
email" off, as on the hosted project until the owner's steps, Auth answers a session at once and
`AuthProvider` moves the guard to onboarding. With it on, as locally, Auth answers no session and Brevo
(Mailpit locally) delivers a 6-digit code. Welcome hands the address and the password just typed to
`verify-email` in memory (never in the route, so a link can't open the screen) and opens it. The code is
checked (`verifyOtp`, type `email`) on a client of its own whose session nothing else sees; that client
makes the typed password the account's (`updateUser`), since Auth keeps the first password of an address
signed up twice before its code, which may be someone else's. Only then does the session go to the app's
client (`setSession`), and the guard moves on to onboarding the same way. An address already confirmed
gets the same answer as a new one and no email, so the screen's copy is conditional and offers sign-in.
A password sign-in to an account that never confirmed lands on the same screen (its password is already
the account's, so no update), and "Send a new code" is a covered `resend`, at most once a minute
([`app.md`](app.md#the-sign-up-code)).

**Sign in with Apple on Android.** Only while `public_app_config()` says `apple_web_sign_in`. Welcome asks
supabase-js, whose flow type is PKCE, for Auth's `/authorize` URL (an S256 code challenge, the verifier kept on the
phone) and opens it in a browser tab with `expo-web-browser`. Apple's page signs the user in under the
Services ID, Auth's callback creates or finds the account, and the tab returns to
`dressingroom://auth/apple?code=…`. The app exchanges the code with its verifier for the session (the
guard moves on as after any sign-in), then hands Apple's refresh token to `apple-token`, which checks it
with Apple and stores it as `web` for deletion's revoke. Android also hands the redirect to the router,
whose `auth/apple` route goes back to the waiting Welcome, or, signed out on Android only, finishes the
sign-in itself if Android restarted the app meanwhile, a refusal shown on Welcome
([`app.md`](app.md#sign-in-with-apple-on-android)).

**Feeling lucky (Today).** Today calls `lucky-list` with the date and the day's optional occasion,
on focus and after a closet change (debounced). A closet without a top and bottom or one-piece,
and shoes, gets `too_small` with the missing slots and no model call. Otherwise a cache keyed by
the date, occasion, place, profile and a closet fingerprint answers (minus any combination the user
dismissed or piece they took out of suggestions since), or, within 10 misses a day, the function draws up to 200 candidate outfits that pass the season,
formality and weather rules, avoiding pieces worn in the last 7 days, pieces the user took out of
suggestions and combinations they dismissed ("Not for me"). It keeps the 30 best by a freshness
and rotation pre-score, spread over
the closet, and ranks them with Jev (5 at once, none after 15 s, no Claude fallback). The app keeps
the last good list per occasion for the day, so Today stays readable offline. "I'll wear it" calls
the `log_wear` RPC with a wear id generated once per tap, so a retry never logs twice.

**For you.** The tab calls `for-you` with the app's language on focus, one request at a time. Fewer
than 3 wardrobe garments gets `too_small`. Otherwise a cache keyed by the wardrobe, the profile, the
season and the language answers for up to 7 days; a miss counts against 1 a day. The function
counts, for each staple the user doesn't own, the complete outfits it would make with the wardrobe
(up to 5,000), asks Jev for the top 10 how well each suits the user's body and style, and keeps
3–5 (at most 2 per slot). One Claude request writes a line for each idea, with no user data in it;
a missing line falls back to a template. Over the quota, the function serves the last entry it has
rather than a 429.

**Planner.** The Plan screen writes one plan per day through the `plan_outfit` RPC (own garments,
14 days ahead, checked again by RLS) and keeps the window in kv for Today, which shows "Planned for
today" first. A plan is never a wear: only its "I'll wear it" calls `log_wear`. The daily reminder
stays local: with a plan in the next seven firings, the phone schedules one weekly notification per
weekday instead of the daily one, the planned days naming their pieces.

**Trip packing.** "Pack for a trip" calls `trip-plan` with a city, dates (up to 10 days), an
optional occasion and the language. A closet missing a required slot gets `too_small`. Otherwise a
cache keyed by the trip and the closet answers for 6 hours; a miss counts against 5 a day before
the function geocodes the city and reads Open-Meteo's 16-day daily forecast. Each day gets the
lucky rules under its own weather (the season alone past the forecast), ranked by how few new pieces
it adds and then the pre-score, with no Jev or Claude call, and the answer carries a packing list by
slot. Nothing is stored for the user unless they tap Save (`saved_trips`); check-offs stay on the
phone.

**Should I buy it?** For you's header opens a check: the app takes or picks one photo, cuts it out
and resizes it to a 784 px WebP on the phone, and sends it with the local day to `buy-check`. The
function validates the image, reads the closet and the profile with the caller's token, spends one
of 5 daily checks, and sends the photo through the extraction request (same model, prompt and
sanitizer). Code then finds up to 3 duplicates, counts the new outfits with For you's gain and picks
the verdict; the model never decides it. No photo, cache row or answer is stored; "Add to my closet"
hands the same photo to the upload queue.

**Several from one photo.** The closet's "Add from…" opens it: the app makes the photo's 1024 px copy
with `garment-cutout`'s native crop (a region decode, upright), sends it as a WebP with the local day to
`detect-garments`, and the function validates it, spends one of 10 daily scans and has Claude answer up
to 8 boxes through a JSON schema. The parser keeps catalog categories and boxes it can clamp to 0–1000;
the app pads each box 6 % and draws them for the user to confirm. Each kept box is then cut from the
source with the same native crop (never a whole decode in JavaScript) and goes through the upload
queue, so each piece costs one extraction like any photo. No photo, box or answer is stored.

**The color palette.** Profile's "Color palette" row opens five questions (veins, jewelry, hair, eyes,
contrast) that fixed rules map to one of 12 seasons; only the season is saved, with the profile's own
update (`profiles.color_season`). An optional selfie prefills the answers: the front camera shoots against
an oval guide, `garment-cutout`'s `averageColors` reads the hair, eyes and cheeks on the phone, fixed Lab
rules suggest answers for the person to check, and the file is deleted as soon as it's read, whatever happens
(a killed app's copy at the next launch). Nothing
of the selfie leaves the phone. The stylist, For you's lines and the rating's Claude fallback then get the
season as one fixed line of text ([`ai.md`](ai.md#the-color-season)).

**Ask your stylist.** For you's header opens a chat. The app keeps the conversation in memory and
sends the last turns that fit (12, 4,000 characters) with the local day and language to `stylist`.
The function reads the closet and profile with the caller's token, spends one of 20 daily messages,
and runs a manual tool loop with Claude: up to 3 rounds in which the model may call
`suggest_outfit`, `find_garments` or `today_weather`, which the function runs itself over the
caller's rows (the weather through `weather_cache`), each call bounded by what's left of 25 s. The
reply is sanitized; the outfit is the server's own suggestion, filtered to the caller's available
garments, and the app shows it with "Rate it" and "I'll wear it". Dictation and Listen run on the
phone. Nothing is stored ([`ai.md`](ai.md#ask-your-stylist)).

**Data export and import.** Profile → "Export my data" writes a ZIP of the caller's rows and photos,
and "Import a closet" rebuilds a closet from one ([below](#exporting-and-importing-a-closet)).

**Polls by link.** "Which one do I wear?" sends saved outfits to friends as a link, and they vote on a
public page with no account ([below](#how-a-poll-by-link-works)).

**Account deletion.** Profile → "Delete account" asks twice, writes a device marker, pauses the
upload queue and calls `delete-account`. The function confirms the caller with Auth, lists and
removes every object under the caller's folder, revokes the Apple token if there is one, deletes
the auth user (every table cascades) and sweeps the folder once more. The app reports the account
deleted only on that answer, or when Auth says the same token's user is gone; then it clears the
queue, signs out on the device, and removes every per-user key, the data exports and the image
caches. Any other failure keeps the marker and the paused queue, and the next launch, foreground or
reconnect only asks Auth whether the account still exists.

## Exporting and importing a closet

**Export.** `export-data` reads the caller's rows with the caller's token and signs each photo for one
hour with the service role. The app then builds `dressing-room-export-<day>.zip` itself
(`src/account/exportArchive.ts`, `archiveFiles.ts`):

1. `manifest.json` first: the function's document with `formatVersion: 2` and each photo link replaced
   by its entry name (`photos/<garment>/full.webp`, `photos/wears/<wear>/…`, `photos/wishlist/<item>/…`).
2. Then each photo, four downloads at a time into `export-photos/` in the cache, appended in order to
   the ZIP through a `FileHandle` and deleted once appended. A failed download is tried once more.
   Only the downloads in flight are held in memory: a photo is let go once appended, never the whole
   closet.
3. The central directory and the end record, then the share sheet (`public.zip-archive`).

If any photo still fails (a link that expired, the network, a photo over 2 MiB), the partial ZIP and the
downloads are deleted and the app shares the function's JSON instead, saying its photo links work for
an hour. The entries are stored, not compressed: WebP doesn't shrink, and a stored ZIP needs no
inflater on either side. The writer states version 2.0, no flags, no extra fields and no comment.

**Import.** Profile → "Import a closet" opens the system picker (`expo-document-picker`, copied into the
cache). The reader (`zipReader.ts`) is the trust boundary ([`red-team.md`](red-team.md#closet-import)):
it takes only what the writer makes, and the manifest is read row by row against the columns' own
rules (`importManifest.ts`), dropping and counting any row that fails. The screen shows the counts
before anything is written. Then `runImport` (`closetImport.ts`), through the user's own client:

1. Gives every row a new id and saves the map in kv `closetImport.<uid>`, keyed to the file (its
   manifest's CRC and size).
2. Looks up garments and outfits whose `source_id` or own id is in the file, or whose own id is a file
   row's `source_id`: a re-import, an import into the account it came from, or a round trip (A to B and
   back to A) maps to those rows and writes nothing of theirs again.
3. Inserts the garments with their source ids; an imported garment is never `pending`, so the
   extraction trigger never fires and no AI use is spent ([`database.md`](database.md#importing-a-closet)).
   Their photos go to the upload queue as `prepared` items, so the queue skips the cut-out and only
   uploads them.
4. Inserts the outfits, their items and the wears (each wear's photo uploaded first). An outfit already
   in the account keeps the wears it has, matched by day, and gains the ones it lacks (a newer export).
   The wear trigger rebuilds every garment's wear count and last-worn day.
5. Inserts the plans still in the planner's window, the trips and the wishlist (both skipped when the
   account already holds the same one), with every garment id inside them remapped, and the dismissed
   combinations.

Every write is an upsert that ignores a row already there, and each finished step is recorded, so a
run cut off by the network resumes from the same map with Import again, and nothing doubles. A photo
the run can't read (anything but a damaged entry, which is skipped and counted) stops it the same way,
so no garment is left without its photo. A finished run clears its map, so the same file imported
again starts over and finds its rows already there. While a run is going the screen can't be left (the
back button, gesture and hardware back wait), and only one run goes at a time. Not imported: the
profile (the account has its own from onboarding), push choices, challenges (goals over dates that have
passed, and an open one would collide with the account's own), polls (only `poll-create` makes one),
caches and quota counters. The app
deletes its copy of the picked file when the import ends or fails, or the screen closes; on iOS the
system also keeps a copy in the app's temporary folder, which iOS clears by itself.

## How a poll by link works

"Which one do I wear?" sends 2 to 4 saved outfits to friends as a link. They vote in their own browser,
anonymously and with no account, and the result shows in the app ([`app.md`](app.md#polls-srcpolls)). No
feed, no comments, no free text. It ships off behind `app_config.polls`, which the owner turns on once
GitHub Pages serves the page ([`owner-runbook.md`](owner-runbook.md#polls-by-link)).

**Create.** While `public_app_config()` says `polls`, the Closet tab's Saved segment offers "Ask friends".
The user picks the outfits, one of five fixed questions and 3, 24 or 72 hours, then Preview.

1. The preview shows each outfit as the `ShareCard` friends will get, made of its pieces' photos as they were
   saved: cut out, or with the background a piece kept (one added from "Several from one photo" keeps it by
   default, so a card can show the user). Create link lives on that step, so every card is seen before it's
   shared. The app captures each card as a PNG and turns it into a WebP of at most 600 px a side
   (`src/polls/pollImage.ts`).
2. It uploads the images to `{user id}/polls/{poll id}/{n}.webp`, in the user's own folder under the usual
   Storage policies, with a poll id it chose.
3. `poll-create` checks the flag, lists that folder and requires exactly those images, spends one of 5
   daily `poll` uses, makes a 128-bit token and stores only its SHA-256 ([`api.md`](api.md#poll-create)).
4. The app keeps the token in kv for this account, opens the share sheet with the question and
   `https://aabv21.github.io/dressing-room-app/poll/#<token>`, and shows the poll. "Share link" works later
   only on this phone, since the server never sees the token again.

A refusal removes the uploaded images. An unclear answer (none, or a 5xx) keeps them and the poll id, since
the poll may exist: the next try looks the poll up first and opens it if it's there (without sharing: its link
was in the lost answer), or clears the old uploads and reuses the id.

**Vote.** The link opens `web/poll/index.html` from GitHub Pages. The token sits in the URL fragment, which
a browser never sends to a server, and the page sends it only in a POST body to `poll-public`.

1. The page makes a random voter id for this poll and keeps it in `localStorage` (for this visit only when
   storage is blocked).
2. A view answers the question, the time left and each option's image as a 15-minute signed link. The
   counts come only after this voter id has voted.
3. A vote passes Turnstile while the owner has the check on. Then `poll-public` hashes the voter's network
   (Cloudflare's `cf-connecting-ip`) twice: with the UTC day's random salt (an IPv6 address as its /64) and
   with the poll's own random salt (an IPv6 address as its /56). `cast_poll_vote` holds one vote per voter id,
   3 per network in a poll for its whole life (the poll's hash), 30 per network an hour (the day's hash) and
   200 per poll, under locks ([`database.md`](database.md#polls-by-link)).
4. The page shows the counts and the voter's pick. The app's poll screen reads the counts under RLS, every
   15 s while the poll is open and on screen.

**Close, delete and cleanup.** The owner can close a poll early (the server stamps the time, and a closed
poll stays closed) or delete it: the images first, then the row with its options and votes. After a poll
ends, a voter still sees the final result, and someone who never voted sees nothing of it. Each day at
04:10 UTC the `poll-cleanup` job deletes the votes of polls over 7 days past their end and every salt
before today, drops the own salt of every poll that ended, then calls `poll-sweep`, which removes those
polls' images (and any other file in their folders) through Storage and then their rows. So a poll lives at most 72 hours, and its images and votes about a week longer; deleting the
account removes them at once.

## How household sharing works

A family shares the pieces each one chooses, and borrows them; each person keeps their own closet, outfits,
suggestions, quotas, challenges, polls and notices ([`app.md`](app.md#household-srchousehold),
[`database.md`](database.md#household-mode)). It's on behind `app_config.household` (default on), which is also
the feature's kill switch.

**Joining.** In Profile → Household, one person starts a household (its name and their own name in it) and, as
its owner, makes an invite: an 8-character code, valid 48 hours and once, that the app shares as plain text
through the system share sheet (WhatsApp, a message, read aloud). The other person chooses "Join with a code",
types their name and the code. The server stores only the code's SHA-256, allows 10 join tries an hour per
account and 10 members per household, and names the members only to each other, through `household_overview()`;
`profiles` stays own-only. Nobody but the owner invites or removes; anyone can leave.

**Sharing.** A garment is private until its owner turns on "Share with household" (its page) or chooses Share with
household for several (the closet's Select). Two read rules then let the other members see it: the garments read
policy (`user_id = me`, or shared and owned by someone in my household) and the photo bucket's read rule
(`can_read_photo`: my folder, or a shared piece's `full.webp` and `thumb.webp`). Writes stay the owner's. The
Closet tab's Family segment lists the other members' shared pieces, each labelled with whose it is and who has
it, their photos signed for 10 minutes (the user's own get an hour); a tap opens it read-only with Borrow, which
marks it lent to the borrower at once (`lend_garment`). The borrower gives it back, or the owner marks it
returned with Available. Every household RPC locks the household row before an invite or a garment, so a loan,
an invite or a join never races a removal, and two of them never deadlock.

**What stays personal, and how.** Every function reads with the caller's token, so the wider read policy would
have reached them; each read of `garments` (and the dismissed outfits and wishlist) names `user_id=eq.<caller>`
in the query, and a source guard fails on one that doesn't. The app's own closet list, an import's lookup and a
photo replacement do the same, and the outfit RPCs count only the caller's own pieces. So a borrowed piece never
enters the borrower's suggestions, stats, challenges or export; sharing pieces in suggestions would be a
separate, later opt-in. An integration suite with two members, each sharing a whole closet, checks every
function's answer and every request to the model for the other's pieces.

**Leaving and deletion.** Leaving or being removed takes the person's shared pieces out of the others' view at
once (the read rules check membership on every read; the app drops the family list and its photo links as soon as
it reads the change, and a link already opened works for 10 minutes at most), sets those pieces back to private,
so joining another household later shares nothing until the person chooses again, puts back to available what
they borrowed and their own pieces lent out, and deletes their invites; a removal also deletes the household's
unused invites. When the owner goes, the oldest remaining member owns the household;
when the last one goes, it's dissolved. `delete-account` releases the household this way right before the auth
user goes, and a trigger does the same if the user is deleted any other way. The export carries the household's
id alone, never who has a piece the user lent; the import skips household data, so imported pieces arrive private.

## What gets stored where

![Data model: auth.users owns every row through on-delete-cascade user_id keys; outfit_items and wears cascade from their outfit and garment, and poll votes from their poll; profiles, garments, outfits, outfit_items, wears, dismissed outfits, plans, saved trips, the wishlist, challenges, push tokens, polls with their options and the photos are client tables under RLS, garments and their photos also readable by a household member when shared; households, their members, invites and join tries are reached only through security-definer RPCs; and the quota counters, result caches (trip plans included), Apple tokens, push claims, weather cache, poll votes and poll salts are service-role only](diagrams/data-model.svg)

Data model: [interactive page](diagrams/data-model.html) · [source](diagrams/data-model.json)

| Store | What it holds | How long |
|---|---|---|
| `public.profiles` | One row per user: clothing type, body type, height, optional chest, waist, hips and sizes, age group, styles, occasions, city and its coordinates, language, time zone, the color palette's season | Until the account is deleted |
| `public.garments` | One row per garment: enum attributes, doubted fields, extraction status, status (available, laundry, lent, donated), whether a donated one was sold and when it left, photo version, wear count, last worn, a "Suggest tomorrow" pin, the user's own price, brand, size and notes, whether it's shared with the household, and who in it has it | Until the user deletes it or the account |
| `public.outfits`, `outfit_items`, `public.wears` | Saved and worn outfits, their pieces, a saved outfit's name and occasion, and each wear's day, occasion, score and photo time | Until deleted (a wear from the diary) or the account |
| `garments` bucket | `full.webp` (784 px) and `thumb.webp` (256 px) per garment; `full.webp` (1280 px) and `thumb.webp` per diary entry with an outfit photo; both sizes per wishlist item; one card of at most 600 px per poll option | Until the garment, the photo, its diary entry, the wishlist item or the account is deleted; a poll's until it is deleted or the daily cleanup, about a week after it ends |
| `public.planned_outfits`, `public.saved_trips` | One planned outfit per day (garment ids and occasion); trips the user saved with their plan's snapshot | Until the user removes them or the account |
| `public.wishlist_items` | Checked pieces the user saved: attributes, price, brand, note and the check's last result | Until removed, bought or the account is deleted |
| `public.households`, `household_members`, `household_invites`, `household_join_attempts` | A household's name and creator; each member's household-only name, role and join time; each invite's code hash, expiry and use; the last hour's join tries. No client grant: only the household RPCs | Members until they leave, are removed or delete their account; a household until its last member goes; invites until used or expired and the owner's next invite, or their creator leaves; join tries for an hour |
| `public.challenges` | Each challenge the user started: its kind, goal, window, and when it was paused, completed or ended; never its progress | Until the account is deleted |
| `public.polls`, `poll_options` | Each poll the user shared: its question, number of options, expiry and early close, each option's vote count, and the SHA-256 of the link's token and the poll's own random salt for its votes, neither of which a client can read | Until the user deletes it, the daily cleanup about a week after it ends, or the account's deletion; the poll's salt until the first daily cleanup after it ends |
| `public.poll_votes`, `poll_salts` | Per vote: the voter's random id, their option and two HMACs of their network, one under that UTC day's salt and one under the poll's own salt; one random salt per UTC day. No client grant | Votes until the poll's cleanup or deletion; each day's salt until the next day's cleanup |
| `public.usage_counters` | Per user, day and kind: extraction (UTC day); rating, lucky, for_you, trip, buy_check, stylist, link_import, resale_draft, detection, poll (the user's local day) | Until the account is deleted |
| `public.quota_limits` | Each quota kind's daily limit, with no user id | Until the owner changes it |
| `public.rating_cache`, `lucky_cache`, `for_you_cache` | AI results by cache key; a degraded entry is served for an hour (a lucky list ranked without weather after a failed weather call, until a request has the weather and it's 15 minutes old), a For you entry for 7 days | A daily `pg_cron` job deletes degraded entries after 2 hours, rating and lucky entries after 30 days and For you entries after 8 days, except each user's newest For you entry; the account's deletion removes the rest |
| `public.trip_cache` | Trip plans by trip and closet; a degraded one is served for an hour, others for 6 hours | The daily job deletes entries after 7 hours |
| `public.weather_cache` | Forecast summaries by place and hour, with no user id | 2 days (the same daily job; [`database.md`](database.md) has the details) |
| `public.apple_tokens` | The Sign in with Apple refresh token, for revocation | Until the account is deleted |
| `public.push_tokens` | Per opted-in phone: its Expo push token, platform, the two choices, the SHA-256 of its device secret and the last "ready to review" push time | Until both notices are turned off, the user signs out on that phone, Expo reports the token gone, or the account is deleted |
| `public.push_claims` | A token reclaim in flight: the SHA-256 of the pushed code | 10 minutes (the daily job deletes expired ones) |
| Phone | The session, the upload queue and its photo copies, the newest data export and the picked copy of a file being imported (both in the cache), an import's id map, offline copies of the closet, lucky list, For you ideas, wear history, plans and the current challenge, a trip's packing check-offs, the link tokens of the polls made on it (the newest 50), cached images, the daily reminder's time and its scheduled notification, the "Use my calendar" switch, the notices' choices and push token, the device secret, and on Android the home-screen widget's last outfit (its props in `expo-widgets`' preferences, up to four thumbnail copies in the app's files) | Copies go after upload; the widget's until the next outfit replaces them or a sign-out empties it; the rest until sign-out or deletion clears it (sign-out turns the reminder off and keeps its time and the calendar switch, keeps the poll links (a poll's goes when it's deleted, and all of them with the account), and deletes the push token); the device secret stays with the app's data |
| A voter's browser | A random voter id per poll, in the poll page's `localStorage` (only in memory when storage is blocked) | Until the voter clears the site's data |
| `~/dressing-room-backups/` | Nightly dumps and photos on the owner's Mac | The newest 14 complete backups |

## What happens when something fails

| Failure | Behavior | Recovery |
|---|---|---|
| The phone is offline or the app is killed mid-upload | The queue keeps each item's stage in SQLite, and the next launch, foreground or reconnect resumes it. Upserts and the client-generated id make a repeated stage harmless. | Automatic; after 8 attempts the item shows as failed, with retry and discard. |
| The insert's webhook never arrives, or the function answers 500 | The garment stays `pending`; 10 minutes after `created_at` the app sends it to review. | The user fills in the fields. |
| Claude refuses, times out (30 s) or answers outside the schema | `extract-attributes` marks the garment `failed` with empty attributes; nothing is retried. | The user fills in the fields. |
| The extraction quota is used up | `over_quota`, with no Claude call. | Manual entry; the quota resets at the next UTC day. |
| Finding the pieces fails: offline, over the 10 daily scans, Claude failing or refusing (30 s), or no piece found | The app keeps the photo and asks the user to draw a box around each piece, with copy for each case; nothing is queued until they add. | The user draws the boxes, or tries again the next day. |
| A crop of a kept box fails on the phone | Nothing is queued and the crops already made are deleted; the screen says so. | The user taps Add again. |
| Jev fails, times out (10 s) or answers something that doesn't parse | `rate-outfit` falls back to Claude ("estimated", no swap); `lucky-list` keeps the pre-score order for unrated outfits; `for-you` ranks that idea at the fit floor of 0.3. Each such result is cached for an hour only. | Automatic; the next call after the hour recomputes. |
| Both Jev and Claude fail a rating | 503 `rating_unavailable`, nothing cached. | The user taps again. |
| The stylist's Claude call fails, refuses, or the 25 s run out | 503 `analysis_unavailable`, the quota spent; the app keeps the user's message and offers "Try again". | The user retries (another of the day's 20 messages). |
| Open-Meteo fails or the city can't be geocoded | The weather is unknown: weather fit is neutral and the unsafe-for-weather check is ignored. A failed or slow geocode or forecast keeps that lucky list degraded (an hour) until the weather is back (a typed city read within the last 2 days reuses the coordinates of its first geocode, so only a slow forecast does); a city the geocoder doesn't know keeps it for the day. | Automatic: the first visit with the weather, 15 minutes or more after, ranks it again. |
| A daily quota is used up | Rating and lucky answer 429, and the app says so; For you serves its last entry first. | The user's next local day. |
| The network fails on Today or For you | The app shows the last good answer with an offline note. | The next focus or reconnect refetches. |
| The phone's clock goes back (set by hand, or corrected by the network) | Android's HTTP disk cache keeps every GET answer, and Supabase's carry no cache headers, so until the clock passed the stored answer's time the same request would be answered from disk without reaching the server: the closet would show rows from before the last edits. Every GET the app sends carries `Cache-Control: no-cache, no-store` (`fetchWithTimeout.ts`), so that cache neither answers nor stores one. | None needed. |
| "I'll wear it" without a connection (Today or the rating) | The wear goes to an on-device queue, the outfit shows Logged ✓ with "Logged — it syncs when you're back online.", and Stats and Diary count it. The queue is sent on the next launch, foreground or reconnect; the client wear id makes a resend harmless. A wear the server refuses (a garment deleted meanwhile) is dropped. | Automatic. Every other write (saving an outfit, garment edits and status changes, Donate, the "Suggest tomorrow" pin, a Diary delete of a sent wear) needs the connection and shows its error instead: the owner's 2026-11-11 decision, so no edit can conflict with a later one. |
| The network fails on Stats or Diary | Both show the stored wear history with an "Offline — your history as of …" note; Diary's Delete is disabled meanwhile. A Diary month older than the stored range shows the load error. The recap uses the same copy, and can't be shared from one too old to have the whole period. | The next focus refetches. |
| A photo can't be downloaded during an export (an expired link, the network), twice | The partial ZIP and the downloaded photos are deleted, and the export falls back to the function's JSON, whose photo links work for an hour; the app says so. | The user exports again. |
| An import is cut off (offline, the app killed, a photo it can't read) or the database refuses a row | A network failure or an unreadable photo stops the run with the id map and the finished steps saved in kv; a refused row (a plan for a past day, a full trip or wishlist list, a value outside a check) is skipped and counted, and the rest go in. | Import again with the same file resumes; nothing is written twice. |
| A deletion answer is lost | The marker stays, uploads stay paused, and the app says the deletion couldn't be confirmed. | The next check asks Auth: gone means the local cleanup; still there after 10 minutes lifts the marker. |
| Expo's push service fails or times out (5 s) | The notice is dropped and logged as `push: 'failed'`; the extraction's own result is written all the same. A `DeviceNotRegistered` ticket deletes the token. | The next batch, at most an hour later; the next Sunday. |
| Sign-out can't reach the server | The phone keeps the push token in a device-wide pending list. | The next launch or sign-in sends it to `push-unregister` with the device secret. |
| A backup step fails | The run exits 1 and leaves its `.partial` folder; no complete backup is rotated away. | Fix the cause; the next run starts clean. |
| A screen throws while rendering | The root `ErrorBoundary` shows "Something went wrong" with Try again and reports the error; any other uncaught JavaScript error is reported, then React Native's own handler runs as before. | Try again renders the route again; the owner reads the report with `pnpm errors`. |
| A crash report can't be sent (offline, the process ended, or a server without the RPC) | It waits in kv (the newest 10) and is sent at the next launch, under its own account only. A full rate-limit pool drops it and counts the drop. | Automatic; `pnpm errors` shows the drop counts. |
| An update check or download fails | Nothing shows; launch never waited for it. | The native check at the next launch, or the next foreground after 30 minutes. |
| A published update breaks the app | Only a fatal error early in its first launch (before its first screen, or within about 10 seconds of it) makes `expo-updates` fall back to the previous update by itself. A screen that throws while rendering is caught by the error screen, which isn't fatal, so nothing rolls back. | A forward fix: a new update, or Republish of the previous one. The native check at every launch downloads it whatever state the JavaScript is in, and the error screen looks for it too and offers "Restart to update". |
| The minimum-version check fails or can't compare | The app opens as usual; only a clean lower version blocks. | The next launch. |
| The sign-in check can't load (offline, GitHub Pages or Cloudflare down, the page not published) | The sheet says "The check didn't load" with Try again, after a load error, an HTTP error, a WebView renderer or content process ending, or 30 s ("The check couldn't start" for Turnstile's own error, a key or hostname problem); Try again reads the config again first. Cancel goes back to the form. While CAPTCHA is on, no password sign-in, sign-up, new sign-up code or reset code goes through meanwhile; Google, Apple and signed-in phones are unaffected. | Try again once the page loads. If Pages is down for long, the owner turns CAPTCHA off in the dashboard, then sets the key to null ([`owner-runbook.md`](owner-runbook.md#2-hosted-project)). |
| The app reads no site key while CAPTCHA is on (a failed read, or the key set after the screen opened) | Auth answers `captcha_failed`; the app reads the config once more, shows the check and retries once. | Automatic; a second refusal shows "The check didn't go through. Try again." |
| The sign-up code is right, but the password can't be saved (offline at that moment) | Nothing signs in yet: "Your email is confirmed, but your password couldn't be saved." with Try again (saves it again) and Continue (signs in without it). | Try again; after Continue, Profile → Change password. |
| The Apple provider's client secret lapses (it lasts at most 6 months) | Android's Apple sign-in fails at Auth's callback: the tab comes back with an error and the app says "Apple didn't finish signing you in", with nothing else to warn. iOS and the functions are unaffected (they sign a fresh secret per call). | The owner renews it ([`owner-runbook.md`](owner-runbook.md#sign-in-with-apple-on-android)); `pnpm apple:secret-expiry` reads its date, and the runbook keeps it. |
| Creating a poll fails (an image capture, an upload, Storage refusing the images, polls turned off, the 5 a day used, an image missing, a server error, or no answer) | The create screen says which, and nothing is shared. A refusal removes the uploaded images; an unclear answer (none, or a 5xx from `poll-create`) keeps them and the poll id, since the poll may exist (an orphan stays until the account's deletion if the user never tries again). | The user taps Create link again: after an unclear answer it looks the poll up first, opening it if the first try made it, or clearing the old uploads and reusing the id; or tries tomorrow. |
| The poll page can't reach `poll-public` (offline, Supabase down) or can't load (GitHub Pages down, not yet published) | The page says it couldn't reach the poll, with Try again; a broken or deleted link, or polls turned off, reads as "This link doesn't work". Before Pages serves the page, the owner keeps `polls` off, so the app makes no link. | Try again once it loads. |
| A vote is refused (the poll ended or is full, the network's limits, the check failed) | The page says why, and an ended poll shows its final state; nothing is counted. | The voter tries later, or the check again. |
| `poll-sweep` fails, or its Vault secrets are missing | The cleanup still deletes the votes and old salts in SQL; the due polls' images and rows stay, images removed before rows, so no image is left without its row. The app hides a poll past its removal date. | The next day's run takes them. |
| Hosted requests carry no usable `cf-connecting-ip` | Every vote counts in the one shared `unknown` bucket: 3 votes a poll and 30 an hour for everyone together. The log says `ip: "none"`. | The owner keeps `polls` off ([`red-team.md`](red-team.md#polls-by-link)). |
| `captcha_site_key` is set but `TURNSTILE_SECRET_KEY` isn't | The poll page shows Turnstile's widget, but `poll-public` checks nothing, so scripted votes meet only the network caps. Each vote's log line says `captcha: "off"`. | The owner sets the secret ([`owner-runbook.md`](owner-runbook.md#polls-by-link)); the next votes log `captcha: "checked"`. |
| The household can't be read (offline, a server error) | The Household screen says "Couldn't load your household." with Try again, never the setup form; the Family segment keeps the last list with an offline note, or only the note when nothing loaded; a member's piece opened cold says "Couldn't load your family's pieces." with Try again. Profile's entry shows the last state it read, and a failed flag read keeps the last answer. | Try again, or the next foreground. |
| A join is refused (a wrong, used or expired code, the hour's 10 tries, a full household, already in one) | The join form stays filled and says which, without saying whether a code exists elsewhere. | A new code from the owner, or an hour later. |
| A piece is borrowed by someone else first, or stops being shared, while its page is open | Borrow answers "It isn't available anymore." or "It's no longer shared with you." and the Family list is read again. | Automatic. |
| The owner turns `household` off | Nothing is shared any more (no garment, no photo) and the entry points hide; a member can still open their household and leave. Turning it on again restores every household as it was. | The owner's flag. |
| A sign-up code doesn't arrive (spam, a typo in the address, the hourly email cap, Brevo down) | The code screen waits with no session; it says to check the spam folder and offers "Send a new code" after a minute (past the cap, "Too many emails sent. Try again in a while."). Back returns to the filled form to fix the address. | A new code, or sign-up again; an unconfirmed account stays harmless until a code confirms it. |

## Security and privacy

- **No keys in the app.** The bundle holds only public values (the Supabase URL and anon key, the
  Google OAuth client ids), never a secret. Model keys and the service-role key live only in the
  Edge Functions' secrets and in owner scripts.
- **Isolation.** Every client table has RLS policies on the caller's own rows
  (`(select auth.uid())`), and Storage's folder policies do the same for photos. The one exception is a garment
  its owner shared with their household, readable (with its two photos) by the other members and never writable
  by them ([How household sharing works](#how-household-sharing-works)); `policy_inventory.test.sql` lists every
  table's policies so no other read widens unnoticed. Column grants stop
  the client from writing `extraction_status`, `wear_count` or `user_id`. The app creates outfits
  and wears only through `log_wear` and `save_outfit`; a client can still insert into `outfits`,
  `outfit_items` and `wears`, or delete a wear, directly, but RLS limits that to its own rows, so
  the worst it can do is leave its own data inconsistent, never touch another user's
  ([`database.md`](database.md) has the details). The server-only tables have no policies and no
  client grants. pgTAP and integration tests try user A against user B's rows and objects.
- **Functions act as the caller.** The user-called functions read the caller's rows with the
  caller's token, so RLS applies to them too, and each read of garments, dismissed outfits and the wishlist names
  `user_id=eq.<caller>`, so a household member's shared pieces never reach a function's answer or a model. The service role is used for the quota, the caches,
  the Apple tokens, the caller's own photo folder and, in `delete-account`, the auth user; the
  `extract-attributes` webhook, which has no user token, uses it for the one garment it was sent.
- **What reaches the models.** Claude sees a garment photo (cut out where possible, 784 px) and the
  clothing type for extraction (and a "Should I buy it?" photo the same way, stored only if the user saves it to the wishlist), a 1024 px copy of a "Several from one photo" photo (which may show the person; never stored, only the crops the user keeps are), one garment's enum attributes for a resale draft, and the same bucketed state as Jev for a fallback rating.
  For the stylist it sees the user's own chat turns, the clothing type and styles, the color season's
  fixed text (also in For you's lines and a fallback rating, never Jev's state), an enum-only
  closet summary without ids, and tool results with enum values only (the server keeps a suggested
  outfit's ids); never
  photos, measurements or anyone else's rows. Jev sees
  only buckets and enum values: clothing type, body type, a height bucket, age group, styles,
  occasion, a weather band, season and each piece's attributes. Exact measurements, sizes, names and
  photos never reach Jev, and the rating functions never read chest, waist, hips or sizes.
- **Untrusted model output.** Every model answer goes through structured outputs and a parser that
  keeps only catalog values; reasons and swap wording come from templates, and For you's free-text
  lines and the stylist's replies are length-checked, sanitized and shown as plain text. The
  stylist's tools are fixed, enum-checked and read only the caller's rows. [`red-team.md`](red-team.md) maps each attack to
  its defense and test.
- **Server-side fetches of user links.** `import-link` is the one function that fetches a URL a
  user chose. Every hop is checked (https, the default port, no credentials, no IP literal or
  internal name, every resolved address public), redirects are followed by hand (at most 3), one 10 s
  deadline and streamed size caps bound it, and only parsed, capped fields and a verified image leave
  it; 20 links a day per user ([`red-team.md`](red-team.md#link-import-ssrf)).
- **Spend limits.** Per-user daily quotas (100 extractions, 50 ratings, 10 lucky lists, 1 For you,
  5 trips, 5 buy checks, 20 stylist messages, and 20 store links and 5 polls, which cost no model call)
  count before any paid call, and caches answer repeats for free.
- **Logs.** Functions log an outcome word per call (and the garment id for extraction), never a
  photo, the profile, a prompt or a model answer.
- **Personal data.** Weight is never collected. The city is typed, or read once from the phone's
  location (when-in-use permission) and kept as a city name with coordinates rounded to two
  decimals. With "Use my calendar" on, today's events are read on the phone and only the occasion
  they name is sent; titles, times and calendar names are never stored, logged or reported, and
  Android declares no permission to write the calendar. The [privacy policy](privacy-policy.md)
  ([español](privacy-policy.es.md)) lists every processor.
- **The sign-in check** is a WebView kept to this repo's Pages site and Cloudflare's challenges, with
  no injected script and no file access; a token counts only from the page, and the page's CSP pins its
  own script by hash ([`red-team.md`](red-team.md#sign-up-and-sign-in-captcha)).
- **Polls by link** are the app's one public surface besides the sign-in check's page. The link's token is
  128 random bits, stored only as its hash, carried in the URL fragment and sent only in a POST body.
  `poll-public` answers only the poll page's origin, reads a poll only by that hash, and logs outcome words
  and the IP's source, never the address. A vote is anonymous: a random id in the voter's browser and two
  HMACs of their network, one under a salt that is deleted the next day and one under the poll's own salt,
  dropped once the poll ends. Turnstile, once the owner turns it on, is the real defense against scripted
  votes; the network caps only bound casual repeats. The images are the outfits' pieces as saved (cut out, or
  with the background a piece kept, which can show the user), never a diary photo or a selfie; the user sees
  every card before Create link. They're signed for 15 minutes and deleted about a week after the poll ends
  ([`red-team.md`](red-team.md#polls-by-link)).
- **Crash reports** are scrubbed of emails and credential-shaped text on the phone, written only
  through `report_client_error` (two rate-limit pools, so anon spam can't silence signed-in users),
  never readable by a client, and deleted after 30 days ([`red-team.md`](red-team.md#crash-report-abuse)).
- **Backups** hold password hashes and live refresh tokens, so they stay on the owner's Mac, at
  `0600`/`0700`, never in the repository or GitHub.

## Scaling and costs

The app is sized for the owner's family, about 4 users, on Supabase's free tier. These are the
limits it would meet first:

- **Supabase free tier.** At the time of writing it allows 500 MB of database, 1 GB of storage and
  5 GB of egress, and the family needs about 100 MB of photos. Thumbnails download once into expo-image's
  disk cache. Free projects pause after a week without use, so
  `.github/workflows/keepalive.yml` calls `public.keep_alive()` daily with the anon key. GitHub stops
  scheduled workflows after 60 days without repository activity (Dependabot's weekly pull requests
  normally prevent that). The upgrade is Supabase Pro, which never pauses.
- **Cache tables.** A daily `pg_cron` job prunes them (`prune_expired_caches()`), so they stay at
  about a month of rows. Its deletes scan each table, which is fine at a few thousand rows; an index
  on `created_at` would be the upgrade if they ever grow far larger.
- **TypeSafe rate limits.** A lucky-list miss makes up to 30 Jev requests, a swap search up to 8 and
  a For you miss up to 10, each at most 5 at once. A 429 from Jev looks like a failure, and each
  path degrades as the table above says.
- **The upload queue** runs two items at a time on the phone; the server work per garment is one
  function call and one Claude request.
- **Polls.** Each poll stores at most four small WebP images until about a week after it ends, and at most
  200 votes. Every view and vote on the public page is a `poll-public` call, counted against the plan's
  function invocations, and each image it shows is Storage egress. The 5-a-day quota and the 72-hour life
  bound them; views aren't rate-limited, and a call with a junk token or no `Origin` counts as an invocation
  too, `polls` off or not ([`red-team.md`](red-team.md#parked)).

Costs, from [`ai.md`](ai.md)'s "Quota and cost":

| Item | Cost |
|---|---|
| Extraction | about $0.0003 per garment (Claude Haiku 5.5), so about $0.18 for a 600-garment first load |
| A Jev rating | about $0.00004–0.00007 per request |
| Jev, typical use | about $0.65 a month for 4 users |
| Jev, worst case at the quotas | about $6 a month for 4 users |
| For you | about $0.0005 per cache miss, at most about $0.06 a month for 4 users |
| Should I buy it? | about $0.0003 per check, at most about $0.18 a month for 4 users |
| Several from one photo | about $0.0003 per scan, at most about $0.36 a month for 4 users, plus one extraction per piece kept |
| Resale drafts | about $0.0001 per draft, at most about $0.30 a month for 4 users |
| Ask your stylist | about $0.0013 per typical message, $0.0134 at worst; at most 20 a day per user |
| Open-Meteo | free, no key |
| Supabase | free tier |

Typical use fits a $1-a-month target. The quotas bound the spend but don't enforce that
target, so the owner sets spend caps or alerts with Anthropic and TypeSafe
([`owner-runbook.md`](owner-runbook.md#3-secrets-keys-and-spend-caps)).

## Design decisions and their trade-offs

- **Household mode as shared visibility, over a household-owned closet or managed profiles.** Each garment keeps
  one owner and gains `visibility`; members read shared pieces and borrow them, and nothing else is shared. A
  closet owned by the household would break the per-person AI context (body type, clothing type) and make
  deletion ambiguous; several people in one account would change every per-user query. The cost is that every
  read of the user's own rows must now name `user_id`, which a source guard and a two-member integration suite
  hold.
- **The read policy calls a peer list once per statement, not a peer check per row.** `household_peer(user_id)`
  per row measured about ten times the own read (2.4 ms for 500 shared pieces, 11 ms for an unfiltered read of
  3,000); `user_id = any((select household_peer_ids())::uuid[])` runs once (0.3 ms and 0.7 ms), and the photo rule
  checks membership in one query per object ([`database.md`](database.md#household-mode)).
- **Names live in the household, not the profile.** Each member types the name the household sees; the email and
  `profiles` stay private, and leaving removes the name with the membership.
- **Borrowing is immediate, without the owner's approval.** A family in one home, and no push this wave; the
  owner sees who has each piece and marks it returned with one tap. A request-and-approve flow can follow if a
  family asks.
- **The household flag on by default, and a full kill switch.** The family uses it with the next build without
  an owner step; off, the read rules share nothing and the entry points hide, while a member can still leave.
- **Expo and React Native, over native SwiftUI and Jetpack Compose.** One TypeScript codebase for
  iOS and Android, with one small native module where it matters (background removal). The closet
  grid's scroll performance is the go/no-go check ([`performance-gate.md`](performance-gate.md)).
- **Supabase, over a custom backend.** Auth, Postgres with RLS, Storage and functions in one free
  project, all reproducible from migrations and testable locally in Docker.
- **Two kinds of AI, with code in charge.** Claude labels photos, where a vision model is needed;
  Jev answers narrow typed questions about outfits, which code combines with fixed weights into a
  score. Reasons and swap wording are templates, so the app never shows a model's prose except For
  you's short lines and the stylist's replies.
- **Buckets, not measurements, in every prompt.** Height becomes short, medium or tall, and the
  rest of the state is enums, so the models can't leak or be steered by personal detail.
- **On-device background removal and resizing, over server processing.** The photo leaves the phone
  already cut out and small, which saves upload time, storage and model tokens, and there's no
  image-processing server to run.
- **The color fix in our own native module, over Skia or a server.** `@shopify/react-native-skia` would
  give live shaders, but it's a large native dependency for three sliders, and an Edge Function has no
  image library (no third-party imports). `garment-cutout` already decodes photos on both platforms, so
  `adjust` adds one `ColorMatrix` draw on Android and three Core Image filters on iOS.
- **The crop in our own native module too, over expo-image-manipulator.** The manipulator's Android loader
  (Glide's `centerInside`) rounds its sample for quality, so a small crop of a 50 MP photo decoded the whole
  photo first (the emulator measured about 155 MB over the app). `crop` decodes only the region
  (`BitmapRegionDecoder`, the EXIF orientation mapped onto the stored image), so memory follows the crop.
  The manipulator stays as the fallback for a build without it. The cost is a
  preview that isn't live: the sliders recolor a 1024 px copy a moment after they rest, and the full-size
  render waits for Done. Auto white balance reads the brightest fifth of the photo (the surface behind a
  garment) rather than the whole of it, since plain gray-world turns a one-color garment gray.
- **The crop as an image in and a rect out.** `CropCanvas` knows nothing of the queue or the camera, and
  its rect is fractions of the photo, so the same rect crops the 1024 px preview and the full-size decode,
  and "Several from one photo" adjusts each box with it, one at a time, on the same preview.
- **Claude's boxes, confirmed by the user, over on-device detection or Gemini.** ML Kit's object detection
  gives coarse labels and poor boxes for clothes on a body, and adds a native dependency; Gemini's box
  detection is better, but its API terms bar apps likely used by people under 18, and profiles can be
  `under_18`. Claude's box accuracy is unverified, so every box is shown, adjustable, and drawn by hand when
  the call can't help; the boxes are padded so a sleeve or a heel stays inside, and the calibration harness
  ([`ai.md`](ai.md#calibrating-the-boxes)) measures them. The crops keep their background by default: on a
  worn piece, the cut-out finds the person.
- **The color palette from a quiz the selfie only prefills, over sending the face to Claude.** Claude would
  read a selfie's light better, but a face would leave the phone, minors' included. Instead `averageColors`
  samples it on the phone and fixed rules suggest answers; since light skews every sample, the person's
  answers decide. The quiz alone is the floor on a build without the native sampling. Only the season is
  stored, and it reaches Claude as fixed text, never Jev: no new Jev question, so the rating's calibration
  stands, and in the usual rating path the season plays no part.
- **A server-triggered extraction, over the app calling Claude.** The insert trigger starts it, so
  extraction finishes even when the app closes right after the upload.
- **The export's ZIP built on the phone, stored and append-only, over one built by a function.** A
  function has 2 s of CPU per request, too little for CRC-32 over tens of MB, and the phone already
  has the photos' links. Stored entries need no deflater or inflater: WebP doesn't shrink anyway. The
  same file rebuilds a closet, so the reader accepts only what the writer makes and nothing else.
- **Import through the user's own client, over a privileged restore.** RLS and the column grants
  still apply to every imported row; the only new grants are on columns a client could already update
  one statement later, plus `source_id` and `created_at`.
- **Stats and Diary on the device.** They're arithmetic over rows the app already has, so they cost
  no AI call and work offline.
- **A server-stamped leaving day (`garments.left_at`), over reading `updated_at`.** The wear-count trigger
  updates every piece of a wear's outfit, donated ones included, so `updated_at` moves whenever an old wear is
  deleted; the recap and the let-go challenge need the day a piece actually left. A trigger on the status change
  stamps it, so no client path has to remember to.
- **Personal challenges instead of a streak, computed on the phone.** A streak counts days in a row, so one
  missed day resets it; a challenge is a goal over a window the user picks, and a day off costs nothing. The
  eight kinds are arithmetic over the same wears and garments Stats reads, in one module both Stats' tile
  and the challenge screen call, so their numbers can't disagree. Only the choice is stored
  (`public.challenges`), so the export, the account's deletion and later household mode all see it. Rejected:
  server-computed challenges with push reminders (Android push is parked, and a reminder is a nag), and
  challenges written by Claude (free text, a cost, nothing to check progress against). One open challenge per
  user is a partial unique index, not an RPC: every write touches one row that RLS and the column grants
  already bound.
- **Quotas and caches before any paid call.** Each function checks its cache, then the per-user
  quota, before it calls a model; a degraded result is cached for only an hour.
- **A manual tool loop for the stylist, over an agent framework.** The function owns the loop:
  three fixed tools over the caller's rows, at most three rounds, a deadline, and the outfit taken
  from the server's own suggestion, so the model can talk but not act outside them. The Edge
  Functions take no third-party imports, so the loop is a few dozen lines over `runClaude`.
- **Templates and fallbacks everywhere a model can fail.** Extraction falls back to manual review,
  the rating to Claude, the lucky list to the pre-score, and For you's lines to templates.
- **A nightly backup on the owner's Mac, over a cloud copy.** The free tier has no downloadable
  backups, and the data is family data, so it stays local, encrypted at rest when FileVault is on.
- **For you refreshes on demand, not on a schedule.** The spec's §5.2 lists a weekly pg_cron
  refresh, but §3.7 only asks that the ideas change at most weekly. The function recomputes on the
  tab's focus once its 7-day entry has expired (or the closet changed), so nothing runs, and costs,
  for an account that never opens the tab.
- **Only "I'll wear it" queues offline.** It is the morning's one write, and `log_wear` is already
  idempotent by its client wear id, so a resend can't double-log. Garment edits, statuses (one or a
  selection), Donate, pins, saved outfits and a Diary delete need the connection and show their error: queuing them
  would mean ordering and merging edits that can conflict, for a case the owner accepted on
  2026-11-11.
- **"Missing something?" names a piece from the stored For you answer.** Mockup 01 screen 3 names
  the piece that would lift the outfit. The rating screen takes it from the last For you ideas on the
  device for the outfit's weakest slot, which costs no Jev call; computing it per rating would add
  up to 10 Jev calls to every low score.
- **A local daily reminder, and server push only for what the server knows.** The phone schedules
  the reminder at its own wall clock ([`app.md`](app.md#the-daily-reminder-srcreminder)), so it
  needs no token and follows the user's time zone. "Garments ready to review" and the weekly summary
  depend on server state, so they come from the functions through Expo's push service: one sender for
  FCM and APNs, no third-party SDK in the functions, both notices opt-in and off by default.
- **A device secret behind every push token.** A token alone never proves a phone: registration
  (`register_push_token`) and the session-less `push-unregister` both need the phone's own random
  secret, whose SHA-256 the row keeps, and a phone that lost its secret proves receipt of a pushed
  code instead (`push-claim`). The ceiling is someone holding the unlocked phone
  ([`red-team.md`](red-team.md)).
- **Crash reports in Supabase, over Sentry.** No third-party account, no SDK and no new processor:
  the reports go to the project the app already talks to, behind a security-definer RPC with rate
  limits, and the owner reads them with `pnpm errors`. The ceiling is JavaScript errors only; Sentry's
  React Native SDK is the upgrade once a native crash needs tracing.
- **EAS Update with a fingerprint runtime, and a minimum version on the server.** A JavaScript-only
  fix reaches the family's APK without a new install, and the fingerprint keeps an update off any
  build whose native code differs, so a native change always means a new build. `min_app_version`
  covers the rest: when a server change breaks an old build, the owner raises it and that build asks
  to be updated instead of failing on every screen. Neither ever blocks launch: native checks at every
  launch in the background (`ON_LOAD` with no wait), so even an app stuck on its error screen gets the
  fix, and a failed check lets the app open.
- **The laundry move in the wear trigger, over the app.** `log_wear`'s insert fires
  `maintain_wear_counts()`, which counts the wear toward each garment's wash and moves one that
  reaches its slot's threshold, in the same transaction: a wear queued offline and sent later, a
  retried wear and any app version all behave the same, and the count stays server-only. Deleting
  that wear takes the move back ([`database.md`](database.md#laundry)). A wear that moves a piece
  changes Today's closet fingerprint, so `lucky-list` ranks once more that day; Today keeps showing the
  outfit just worn.
- **Bulk closet writes as a plain update, over an RPC.** One PostgREST `update … in (ids)` per 100
  ids is atomic per chunk and one round trip, and RLS and the column grants already cover it, so no
  function surface is added; ids it didn't reach come back as failed. Deletes stay one garment at a
  time through the shared path, photos first.
- **The daily limits in a table, over constants in each function.** `quota_limits` is the one home
  both `consume_quota` and the app's `quota_status` read, so the "3 of 10 left today" line can't drift
  from what the functions enforce, and the owner can raise a limit for a demo day from the SQL editor
  without a deploy, as with `app_config`. The app caches the answer for a minute and refreshes it after
  each AI call; it never waits on it, so a slow read only hides the line.
- **"Change email" behind a server flag, off until the hosted Auth is checked.** An email change is
  confirmed by a 6-digit code in the app (like the reset, no browser round trip). But Auth asks for the
  current address's code only with both "Confirm email" and "Secure email change" on: while it
  auto-confirms (until the owner turns on the sign-up code), the new address's code alone finishes the
  change, so anyone holding an unlocked phone could move the account to an address they own and then
  reset the password. `app_config.email_change_enabled` (false; read with `email_change_enabled()`,
  a failed read counting as off) hides the row until the owner has turned both settings on and seen
  the new address's code refused on its own ([`owner-runbook.md`](owner-runbook.md#2-hosted-project)).
  The app still treats a change as done only when Auth answers with the new email, so it follows
  whichever rule the project applies. What the flag can't close: a stolen access token can call
  `PUT /auth/v1/user` directly, which was true before the screen existed
  ([`red-team.md`](red-team.md#parked)).
- **Sign-up confirmed by a 6-digit code, over a link or none.** The app takes codes everywhere else
  (the reset, an email change, reauthentication), so the same field and screen pattern serve; a magic
  link would need deep-link handling and a browser round trip. The code is checked on a second, detached
  Supabase client so the password typed at sign-up becomes the account's before `AuthProvider` sees a
  session: checked on the app's client, the guard would move on mid-update and a failed update would
  reach nobody. Staying with auto-confirm would leave
  "Change email" closed: Auth asks for the current address's code only once it stops auto-confirming,
  and it can't check a current password instead. The switch is the owner's, after APK 1.4.0 and a raised
  `min_app_version`: a 1.3.0 build expects a session from sign-up and has no code screen
  ([`owner-runbook.md`](owner-runbook.md#2-hosted-project)).
- **Cloudflare Turnstile in a WebView on a GitHub Pages page, for the sign-in check.** Turnstile is free
  and usually asks nothing of the user, and Supabase Auth supports it. It doesn't run natively, so the
  app loads a page, and a Turnstile widget is bound to the hostnames it lists (any hostname is an
  Enterprise feature), so the page is served from a real one, `aabv21.github.io`, rather than inline
  HTML. Edge Functions can't serve HTML on the default domain, and GitHub Pages is free and lives in
  this repo (`web/`, the same site later pages can use). hCaptcha's React Native package needs no
  hosted page and stays the fallback; there is one implementation and no provider interface, so moving
  to it would change the page and the Auth setting, not the screens. The check ships off: CAPTCHA and
  a 1.3.0 build can't coexist (that build sends no token), so the owner turns it on only after APK
  1.4.0 and a raised `min_app_version` ([`owner-runbook.md`](owner-runbook.md#2-hosted-project)).
- **A static page on GitHub Pages and one JSON function for polls, over a function on a custom domain or a
  chat app's poll.** Edge Functions can't serve HTML on the default domain, and a Supabase custom domain is a
  paid add-on; the page lives in `web/` next to the sign-in check's, on the same free site and Turnstile
  hostname. Sending the images to a group chat and using its own poll needs no code, but the result never
  reaches the app. The token rides in the URL fragment, which a browser never sends, and the page posts it
  in a body, so it reaches no access log or `Referer`. The server keeps only its hash, so a database leak
  opens no poll, and "Share link" works only on the phone that made it. The voter's network is counted as two
  HMACs under random salts: one made each UTC day and deleted the next, for the hourly cap across polls, and
  one made with each poll and dropped once it ends, for the per-poll cap, so that cap holds for the poll's whole
  life instead of resetting at midnight. Once a salt is gone no stored value can be tied to an address, and no
  owner secret is needed. A network gets 3 votes a poll, not 1, because a household's Wi-Fi or a carrier's
  shared address is many people; an IPv6 network counts as its /56 there (a subscriber's usual allocation, so it
  can't rotate through its /64s) and as its /64 for the hourly cap. The voter id keeps one vote per browser.
  These caps only bound casual repeats; Turnstile is what stops scripted votes. Ships off behind `polls`, which
  is also the kill switch
  ([`owner-runbook.md`](owner-runbook.md#polls-by-link)).
- **Sign in with Apple on Android through Supabase's web flow, with PKCE.** Android has no native Apple sign-in,
  and Auth's OAuth flow is the supported path: a Custom Tab, not an in-app WebView, so the user signs in on
  Apple's own page with the browser's session, and the one-time code is useless without this phone's verifier.
  The whole client moved to the PKCE flow type for it; the email codes don't depend on it (the integration
  suites run on it and Auth records their flows). The refresh token Auth returns is checked by `apple-token` with
  Apple's refresh grant under the Services ID, since the app could hand in any string; a native and a web token
  revoke with different client ids, hence `client_kind`, and the key `(user_id, client_kind)` keeps both when one
  account signs in on both platforms, so deletion revokes both. Ships off behind `apple_web_sign_in`; the dashboard's
  client secret must be renewed every 6 months ([`owner-runbook.md`](owner-runbook.md#sign-in-with-apple-on-android)).
- **A store link read without AI, and its photo proxied by the function.** JSON-LD, Open Graph and
  the title cover the shops users paste, for free and deterministically; a model would add cost and a
  prompt-injection surface for no gain. The product photo comes through the same function instead of
  the phone downloading it: the function can resolve and vet every address (the phone could be
  pointed at the user's own network by a public name) and abort a body past its cap, which React
  Native's `fetch` and `File.downloadFileAsync` can't. The cost is up to 5 MB through the function
  per import, at most 20 a day per user. The photo then joins the upload queue like any other, so the
  cut-out and Claude's attribute reading are unchanged; the name lands in `notes` (garments have no
  name column) and the link is never kept.
- **The duplicate note on the phone, over a step in `extract-attributes`.** Review already has the closet
  loaded and imports the rule `buy-check` uses (stricter: the fabric and fit count too), so the note needs no column, no redeploy and no stored
  answer that goes stale when the original is deleted.
- **Sold as a flag on `donated`, over a fifth status.** Everything that leaves donated pieces out leaves sold
  ones out too, with one column; a new status would break every deployed function until all were
  redeployed ([`database.md`](database.md#a-sold-garment)).
- **Only enum attributes in a resale draft.** The brand and size help a listing, but the app can add them
  itself, so no free text has to enter the prompt. The price range is arithmetic, which a model adds nothing to.
- **The share sheet for copying, over a clipboard module.** The system sheet already has Copy; a clipboard
  module is native code, so it would have needed a new build for one button.
- **A local share-intent module, over `expo-share-intent`.** One Android intent read: `app.json`'s
  `intentFilters` declare the filters with Expo's own plugin, and about 150 lines of Kotlin read them.
  The library would bring a single-maintainer package without provenance, three dependencies and a
  config plugin that rewrites native projects. iOS waits for its share extension and the Apple
  account ([`native-config.md`](native-config.md#share-sheet)).
- **The phone's own voices and recognizer for Listen and dictation.** `expo-speech` and the
  community `expo-speech-recognition` cost nothing per use and keep the server out of it; iOS
  recognizes on the device when it can, and Android uses its default recognizer (usually Google's),
  as the privacy policies say. A voice stylist that talks to Claude is a later, metered step.
- **One brand face for titles, numbers and main buttons, embedded at build time.** Plus Jakarta Sans in two
  weights gives the app its voice where it speaks loudest, and everything else stays in the phone's own font,
  so body text reads as native. `expo-font`'s config plugin builds the two faces into the binary, over
  `useFonts` at launch: no splash wait or flash of the system font, at the cost of a native build for any
  change of face ([`native-config.md`](native-config.md#fonts)).
- **Dark mode as a second palette read through one hook, over a styling library or a remount.** Every color,
  gradient and shadow is a token in `palettes.light` and `palettes.dark`, and every screen reads them through
  `useTheme`/`makeStyles`, which build one stylesheet per scheme, so a scheme change re-renders in place.
  `react-native-unistyles` would skip those re-renders, but it's a large native dependency touching every file, and
  remounting the app on a change flashes. The dark palette is designed, not inverted: the frosted cards stay frosted
  at the same alphas, shadows become 1 pt hairlines, the commit button turns light, and the garment tiles stay a light
  neutral, since photos and cut-outs were shot for a light frame. The cost is that a new color needs both values,
  and that `theme.test.ts`'s contrast table is the only check that a pair reads in both. Profile's System, Light or
  Dark is a React context at the root plus React Native's `Appearance.setColorScheme`: the context re-renders our
  screens (on Android `Appearance` doesn't notify `useColorScheme` of its own override), and `Appearance` carries the
  choice to what React doesn't draw, native dialogs, pickers and the iOS keyboard; the provider re-applies it after
  each change and on each return to the foreground, since Android's native side settles late and resets the night mode
  when it recreates the activity. The choice is a device kv key, since it
  applies before sign-in, and the native splash still follows the phone's setting for its moment on screen.
- **The occasion from the phone's calendar by keywords on the device, over sending titles to Claude or Google
  Calendar's API.** Claude would read "Sync with Ana re: launch" better than a keyword map, but event titles name
  people, places and health, would cost quota, and would leave the phone; Google Calendar's OAuth needs Google's
  app verification and reaches only Google calendars. `expo-calendar` reads every calendar the phone has, and a
  keyword map in both languages (with an unmatched weekday event in work hours meaning the office) turns today's
  events into the same enum a tap sends. Misses are the cost: the chip says it came from the calendar and one tap
  overrides it for the day. Android asks only `READ_CALENDAR` (the write permission is blocked), which is why the
  app asks through `PermissionsAndroid` rather than expo-calendar's paired calls
  ([`native-config.md`](native-config.md#calendar)). Today waits up to 3 s for the calendar, so the lucky list is
  fetched once, with that occasion, instead of a no-occasion list first.

- **The home-screen widget on `expo-widgets`, written by the app, over a widget that refreshes itself.**
  `expo-widgets` is first-party and versioned with the SDK, and draws with Glance from a layout in TypeScript;
  `react-native-android-widget` could refresh in a background task every 30 minutes, but it renders React Native
  views to a bitmap and has one maintainer. Android widgets have no timeline, so the app writes a snapshot when
  Today settles, after a wear, and on each return to the foreground or reconnect; a widget redrawn on a later day says so
  ("Open for today's") instead of passing yesterday's outfit off as today's, and the always-visible date covers a
  widget that isn't redrawn at all. Only the plugin's Android half is configured: the whole plugin adds an iOS
  widget extension and an app group, even with no iOS widget, which an iOS build would have to provision. The
  cost is a deep path into the package (`scripts/__tests__/widget-config.test.ts` pins it) and a widget that
  can be a day behind until the app opens.

## Regenerating the diagrams

Each diagram's source is a JSON file in `docs/diagrams/`. archify renders the `*.html` page from it,
and the `*.svg` image is that page's own export. Edit only the JSON, then regenerate the other two.

The diagram tool is [archify](https://github.com/tt-a1i/archify), a Node.js command-line tool that
needs no install. Keep it outside this repo, so `pnpm lint` doesn't scan its files, and set
`ARCHIFY` to its `bin/archify.mjs`. These sources were last validated, delivered and exported with
archify's 2.17 skill package (`2.17.0-dev.1`).

| Diagram | Type |
|---|---|
| `system-context.json` | `architecture` |
| `upload-pipeline.json` | `dataflow` |
| `rating-sequence.json` | `sequence` |
| `data-model.json` | `architecture` |

Run the commands from the repo root, because each source's `meta.output` path is relative to it.
For the system context:

1. `node "$ARCHIFY" validate architecture docs/diagrams/system-context.json --quality showcase --json`,
   after every edit, until it reports all 9 artifact checks passing with 0 composition errors and
   0 warnings.
2. `node "$ARCHIFY" deliver architecture docs/diagrams/system-context.json docs/diagrams/system-context.html --quality showcase --json`
   writes the page.
3. Open the page in a browser, choose **Export**, then **SVG**, and save the download over
   `docs/diagrams/system-context.svg`, which `README.md` and this page embed.
4. `node "$ARCHIFY" visual-check <copy>.html --json` checks a copy of the page in a real browser at
   four desktop sizes. It writes PNG screenshots next to the page, so run it on a copy outside the
   repo.

For the other three, run the same steps with each one's type and file names.
