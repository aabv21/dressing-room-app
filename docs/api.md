# API: every endpoint the app and the server call

One place for every contract between the app, the Supabase project and the outside services: the
Edge Functions, the RPCs, the tables and Storage paths the app touches, the Auth calls, the work the
server starts by itself, and the providers the functions call. Algorithms, prompts and costs are in
[`ai.md`](ai.md); policies, grants and triggers in [`database.md`](database.md).

## Conventions

**Base URLs.** Hosted: `https://<ref>.supabase.co` (the project ref is in
[`owner-runbook.md`](owner-runbook.md)). Locally: `http://127.0.0.1:54421`
([`local-stack.md`](local-stack.md)). Functions live under `/functions/v1/<name>`, PostgREST under
`/rest/v1/`, Storage under `/storage/v1/`, Auth under `/auth/v1/`.

**Auth modes.**

| Mode | Header | Who uses it |
| --- | --- | --- |
| User JWT | `apikey: <anon key>`, `Authorization: Bearer <session token>` | The app, for every table, RPC, Storage and function call; the user-called functions re-use it to read the caller's rows under RLS, each read of `garments`, `dismissed_outfits` and `wishlist_items` naming `user_id=eq.<caller>` too, since RLS also shows a household member's shared garments (`_shared/__tests__/ownRows.test.ts` fails on a URL without it; [`red-team.md`](red-team.md#household-mode)) |
| Webhook secret | `x-webhook-secret: <EXTRACT_WEBHOOK_SECRET>`, `<WEEKLY_SUMMARY_SECRET>` or `<POLL_SWEEP_SECRET>` | The garments insert trigger calling `extract-attributes`, and the `weekly-summary` and `poll-cleanup` cron jobs calling `weekly-summary` and `poll-sweep` (all `verify_jwt = false`) |
| A poll link's token | No `apikey` or `Authorization`; the token in the JSON body, from the page's `Origin` | The public poll page (`web/poll/index.html`) calling `poll-public` (`verify_jwt = false`) |
| Anon key | `apikey` and `Authorization: Bearer <anon key>` | `.github/workflows/keepalive.yml` calling `rpc/keep_alive`; the app before sign-in (Auth, `rpc/report_client_error` and `rpc/min_app_version`); the app's pending-list flush calling `push-unregister` (`verify_jwt = false`) |
| Service role | `apikey` and `Authorization: Bearer <service-role key>` | Inside the functions only (quota, caches, `apple_tokens`, Storage, the Auth admin API), and the owner's scripts (`pnpm backup`, `pnpm calibrate export`). Never in `src/` |
| Tester session | `apikey: <anon key>`, `Authorization: Bearer <a password sign-in's token>` | The owner's `pnpm calibrate detect-collect`, which calls `detect-garments` as a tester account ([`owner-runbook.md`](owner-runbook.md#6-calibration)) |
| Database URL | `BACKUP_DB_URL`, its password in `PGPASSWORD` | The owner's `pnpm backup` and `pnpm errors`, through `supabase db dump` / `supabase db query`; no API involved |

Every user-called function has `verify_jwt = true` in `supabase/config.toml`, so the gateway checks
the token's signature first; the anon key passes the gateway but has no `sub`, and the function
answers 401. The five exceptions never read a caller id: `extract-attributes`, `weekly-summary` and
`poll-sweep` check their own secret, `push-unregister` deletes only rows matching the push token and the
phone's device secret, and `poll-public` reads a poll only by its link token's hash, for the poll page's
origin only.
`gateway.test.ts` pins the setting per function.

**Bodies.** Requests and responses are JSON. An error is `{ "error": "<word>" }` with a non-2xx
status. A 200 either carries the result or, for the fire-and-forget and account functions,
`{ "outcome": "<word>" }`.

**Environment.** Each `index.ts` reads its variables once at startup through `_shared/env.ts`'s
`readEnv`, asking only for what that function uses. A missing required variable throws there, so the
worker never boots: the gateway answers an error (most likely a 503, which the app shows as
"unavailable") instead of the function running half-configured. The Apple variables are the
exception: `appleEnvFrom` answers null without them and the Apple calls are skipped. Its optional
`APPLE_SERVICES_ID` (Android's web sign-in) only turns `apple-token`'s web path on.

**Shared code.** `_shared/http.ts` holds `json` and `reply` (the answer, with any extra headers, plus its logged outcome
word), `readJson`, `readBoundedText` (a body read as a stream that stops past a byte cap: 413 for a declared
`Content-Length` over the cap, unread, or once the bytes read pass it; a missing length changes nothing, since
the stream's count is the limit), `callerOf` (the bearer and its `sub`), `secretMatches` (the
webhooks' constant-time compare) and `fetchWithDeadline`, which every outbound call uses so a stalled body
can't outlive its timeout.
`_shared/push.ts` sends Expo push messages and deletes dead tokens; `_shared/pushCopy.ts` holds the
notices' en/es copy. `_shared/guards.ts` holds `isRecord` and the `UUID`
pattern. `_shared/pollRules.ts` holds what a poll may be (the questions, 2 to 4 options, 72 hours, the
token's shape), which the app imports too; `_shared/polls.ts` the link token and its hash, the voter's
network (`clientNetwork`, a bucket for each cap) and its salted hash, and the poll page's origins and CORS
headers; `_shared/turnstile.ts` the
Turnstile check of a vote.

**Logs.** Each function logs one JSON line per call with an outcome word (and the garment id for
`extract-attributes`), never a photo, profile, prompt, token or model answer. The words per function
are in [`ai.md`](ai.md) and in each section below.

**Idempotency.** `extract-attributes` writes back only while the garment is unchanged; `log_wear` is
keyed by a client wear id; `delete-account` is safe to retry; Storage uploads are upserts; the garment
insert is `on conflict do nothing`; `poll-create` stores a poll id once and answers 409 for it again; a
second vote by the same voter id in a poll answers the first.

**Timeouts.**

| Where | Limit | Source |
| --- | --- | --- |
| App: any Supabase request | 12 s | `REQUEST_TIMEOUT_MS`, `src/lib/fetchWithTimeout.ts` |
| App: a `POST` to `/functions/v1/` | 45 s | `FUNCTION_TIMEOUT_MS` |
| App: a Storage upload | 60 s | `UPLOAD_TIMEOUT_MS` (signing and listing keep 12 s) |
| Functions: each PostgREST call | 8 s | `POSTGREST_TIMEOUT_MS`, `_shared/rest.ts` |
| Functions: each Storage call | 10 s | `STORAGE_TIMEOUT_MS`, `_shared/photoStore.ts` |
| Functions: each Auth call in `delete-account` | 10 s | `AUTH_TIMEOUT_MS`, `delete-account/handler.ts` |
| Claude: extraction | 30 s | `CLAUDE_TIMEOUT_MS`, `extract-attributes/handler.ts` |
| Claude: `buy-check` and `detect-garments` | 30 s | `EXTRACTION_CLAUDE_TIMEOUT_MS`, `_shared/extraction.ts` |
| Claude: rating fallback and For you lines | 20 s | `CLAUDE_TIMEOUT_MS`, `_shared/providers.ts` (For you's lines also stop 38 s after the request arrived) |
| Claude: the stylist's calls | what's left of 25 s from the request's arrival; none starts with under 3 s left | `STYLIST_DEADLINE_MS`, `MIN_CALL_MS`, `stylist/handler.ts` |
| Jev | 10 s | `JEV_TIMEOUT_MS` |
| Open-Meteo forecast and geocoding | 5 s each | `WEATHER_TIMEOUT_MS` |
| Apple `/auth/token` and `/auth/revoke` | 10 s | `APPLE_TIMEOUT_MS`, `_shared/apple.ts` |
| Expo push send, each batch of up to 100 | 5 s | `EXPO_PUSH_TIMEOUT_MS`, `_shared/push.ts` |
| App: the sign-out delete and each `push-unregister` call | 5 s | `FORGET_TIMEOUT_MS`, `src/push/pushRegistration.ts`; on a timeout the token stays pending |
| pg_net, trigger → `extract-attributes` | 5 s | the trigger's `timeout_milliseconds`; the function keeps running after pg_net stops waiting |
| pg_net, cron → `weekly-summary` | 30 s | `request_weekly_summary()`'s `timeout_milliseconds`; same |
| pg_net, cron → `poll-sweep` | 30 s | `poll_cleanup()`'s `timeout_milliseconds`; same |
| Cloudflare Turnstile `siteverify` (a poll vote) | 5 s | `VERIFY_TIMEOUT_MS`, `_shared/turnstile.ts`; a timeout fails the check |

**Quotas and caches.** Quotas count cache misses only, through `consume_quota`, before any paid
call (or, for `trip-plan`, any outbound call), against the limit stored in `public.quota_limits`
(the functions send none). Rating, the lucky list, For you, trips, buy checks, the stylist, photo scans and polls count the user's local day sent in the request, accepted
when it is within one day of the server's UTC date (else the UTC day); extraction, started by a
trigger with no client day, counts the UTC day. The app reads what's left with `quota_status`.

| Function | Quota per user per day | Cache |
| --- | --- | --- |
| `extract-attributes` | 100 (`extraction`, UTC day) | none |
| `rate-outfit` | 50 (`rating`) | `rating_cache`; no age limit, a degraded result 1 hour |
| `lucky-list` | 10 (`lucky`) | `lucky_cache`; no age limit, a degraded list 1 hour; one ranked without weather after a failed weather call is ranked again once a request has the weather and it's 15 minutes old |
| `for-you` | 1 (`for_you`) | `for_you_cache`; 7 days, a degraded answer 1 hour; one entry per user |
| `trip-plan` | 5 (`trip`) | `trip_cache`; 6 hours, a degraded answer 1 hour |
| `buy-check` | 5 (`buy_check`), a saved item checked again included | none |
| `detect-garments` | 10 (`detection`) | none |
| `resale-draft` | 10 (`resale_draft`) | none |
| `stylist` | 20 messages (`stylist`), one per request whatever its tool rounds | none |
| `poll-create` | 5 polls (`poll`); no AI, but each publishes up to four images for up to three days | none |
| any weather read | none | `weather_cache`, shared by place and UTC hour; a typed city's newest entry (any hour) also lends its coordinates, which each new hour's entry carries on, so the geocoder is called again only after 2 days without a read |

A daily `pg_cron` job prunes the caches ([Server-started work](#server-started-work)).

## Summary

| Endpoint | Caller (app module) | Auth | Request | Response | Errors |
| --- | --- | --- | --- | --- | --- |
| `POST /functions/v1/extract-attributes` | The garments insert trigger, through pg_net | Webhook secret | `{ garment_id }` | 200 `{ outcome }` | 400, 401, 405, 500 |
| `POST /functions/v1/rate-outfit` | `src/outfits/aiClient.ts` `rateOutfit` | User JWT | `{ garment_ids, occasion, date }` | 200 `RatingResult` | 400, 401, 404, 405, 422, 429, 500, 503 |
| `POST /functions/v1/lucky-list` | `aiClient.ts` `fetchLuckyList` | User JWT | `{ date, occasion }` | 200 `LuckyResponse` | 400, 401, 405, 429, 500 |
| `POST /functions/v1/for-you` | `aiClient.ts` `fetchForYou` | User JWT | `{ language, date? }` | 200 `ForYouResponse` | 400, 401, 405, 429, 500 |
| `POST /functions/v1/trip-plan` | `aiClient.ts` `planTripRequest` | User JWT | `{ city, start, end, occasion?, language, date }` | 200 `TripResponse` | 400, 401, 404, 405, 429, 500, 503 |
| `POST /functions/v1/buy-check` | `src/buyCheck/buyCheckClient.ts` `checkPurchase` | User JWT | `{ image, mediaType, date, language }`, or `{ wishlistItemId, date, language }` (`recheckWishlistItem`) | 200 `BuyCheckResponse` | 400, 401, 404, 405, 413, 429, 500, 503 |
| `POST /functions/v1/detect-garments` | `src/closet/findGarments/findGarmentsClient.ts` `detectGarments` | User JWT | `{ image, mediaType, date }` | 200 `DetectGarmentsResponse` | 400, 401, 405, 413, 429, 500, 503 |
| `POST /functions/v1/resale-draft` | `src/resale/resaleClient.ts` `draftListing` | User JWT | `{ garmentId, date, language }` | 200 `ResaleDraftResponse` | 400, 401, 404, 405, 422, 429, 500, 503 |
| `POST /functions/v1/stylist` | `src/stylist/stylistClient.ts` `askStylist` | User JWT | `{ messages, date, language }` | 200 `StylistResponse` | 400, 401, 405, 429, 500, 503 |
| `POST /functions/v1/import-link` | `src/linkImport/linkImportClient.ts` `importLink` | User JWT | `{ url, date }` | 200 `ImportLinkResponse` | 400, 401, 405, 429, 500 |
| `POST /functions/v1/apple-token` | `src/auth/appleToken.ts` (fire-and-forget) | User JWT | `{ code }` or `{ refreshToken }` | 200 `{ outcome }` | 401, 405 |
| `POST /functions/v1/delete-account` | `src/account/accountClient.ts` `deleteAccount` | User JWT (sent explicitly) | `{}` | 200 `{ outcome: 'deleted' }` | 401, 405, 500 |
| `POST /functions/v1/export-data` | `accountClient.ts` `exportData` | User JWT | `{}` | 200 `DataExport` | 401, 405, 500 |
| `POST /functions/v1/weekly-summary` | The `weekly-summary` pg_cron job, through pg_net | Webhook secret | `{}` | 200 `{ outcome, targets, sent, failed, removed }` | 401, 405, 500 |
| `POST /functions/v1/push-claim` | `src/push/pushRegistration.ts` (after a `42501` from `register_push_token`) | User JWT | `{ token, step: 'start', nonce }` or `{ token, step: 'confirm', code, nonce, device_secret, platform, review_ready, weekly }` | 202 `{ outcome: 'accepted' }` / 200 `{ outcome: 'claimed' }` | 400, 401, 403, 405, 500 |
| `POST /functions/v1/push-unregister` | `src/push/pushRegistration.ts` (the pending-list flush) | Anon key or user JWT; the device secret is the credential | `{ token, device_secret }` | 204 | 400, 405, 413, 500 |
| `POST /functions/v1/poll-create` | `src/polls/pollRepository.ts` `invokePollCreate` (through `createPoll`) | User JWT | `{ pollId, question, options, hours, day }` | 200 `PollCreateResponse` | 400, 401, 403, 405, 409, 429, 500 |
| `POST /functions/v1/poll-public` | The public poll page, `web/poll/index.html` | A poll link's token, from the page's origin only | `{ op: 'view', token, voterId }` or `{ op: 'vote', token, voterId, option, captchaToken? }` | 200 `PollView` (204 for a preflight) | 400, 403, 404, 405, 409, 410, 413, 429, 500 |
| `POST /functions/v1/poll-sweep` | The `poll-cleanup` pg_cron job, through pg_net | Webhook secret | `{}` | 200 `{ swept }` | 401, 405, 500 |
| `POST /rest/v1/rpc/log_wear` | `src/outfits/outfitRepository.ts` `logWear` | User JWT | wear id, garment ids, day, occasion?, score? | the wear id | `22023`, `42501`, `23505` |
| `POST /rest/v1/rpc/save_outfit` | `outfitRepository.ts` `saveOutfit` | User JWT | garment ids, score?, name?, occasion? | the outfit id | `22023`, `42501`, `23514` (a name over 40) |
| `POST /rest/v1/rpc/update_saved_outfit` | `outfitRepository.ts` `updateSavedOutfit` ("Save changes") | User JWT | saved outfit id, garment ids, score?, name?, occasion? | the same outfit id | `22023`, `42501`, `P0002`, `23514` |
| `POST /rest/v1/rpc/quota_status` | `src/quota/quotaClient.ts` `fetchQuotaStatus` | User JWT | local day | one row per kind: used, limit, reset instant or null | — |
| `POST /rest/v1/rpc/plan_outfit` | `src/planner/plannedOutfits.ts` `planOutfit` | User JWT | day, garment ids, occasion? | the plan id | `22023`, `42501` |
| `POST /rest/v1/rpc/keep_alive` | `.github/workflows/keepalive.yml` | Anon key | `{}` | the server time | none |
| `POST /rest/v1/rpc/report_client_error` | `src/lib/errorReport.ts` (the root `ErrorBoundary`, the global error handler, the launch flush) | Anon key or user JWT | message, stack?, route?, app version?, update id?, platform? | 204, nothing (stored or dropped alike) | 400 for a body PostgREST can't take (a NUL or a lone surrogate, which the app removes first; it drops a report refused this way instead of retrying it) |
| `POST /rest/v1/rpc/min_app_version` | `src/lib/minVersion.ts` (at launch) | Anon key or user JWT | `{}` | the minimum version, `"X.Y.Z"` | — |
| `POST /rest/v1/rpc/email_change_enabled` | `src/auth/accountSecurity.ts` `fetchEmailChangeEnabled` (Profile, the change-email screen) | Anon key or user JWT | `{}` | `true` / `false` (a failure counts as `false`) | — |
| `POST /rest/v1/rpc/public_app_config` | `src/lib/publicAppConfig.ts` `fetchPublicAppConfig` (the sign-in screens, once per visit; the Saved segment's poll entry, once per mount) | Anon key or user JWT | `{}` | the captcha site key and six flags (a failure counts as all off) | — |
| `POST /rest/v1/rpc/consume_quota` | The functions | Service role | user, kind, day (null for extraction) | `true` / `false` | — |
| `POST /rest/v1/rpc/register_push_token` | `src/push/pushRegistration.ts` `setPushPreferences` | User JWT | token, platform, both choices, device secret | — | `22023`, `42501` |
| `POST /rest/v1/rpc/claim_review_push`, `weekly_summary_targets` | `extract-attributes`, `weekly-summary` | Service role | user / `{}` | rows | — |
| `POST /rest/v1/rpc/create_poll`, `poll_vote_salts`, `poll_view`, `cast_poll_vote`, `polls_to_sweep` | `poll-create`, `poll-public`, `poll-sweep` | Service role | see [RPCs](#rpcs) | the poll, the salts, the view, an outcome word, rows | `22023`, `23505`, `23514` (`create_poll`) |
| `/rest/v1/profiles`, `garments`, `wears`, `outfits`, `dismissed_outfits`, `planned_outfits`, `saved_trips`, `wishlist_items`, `challenges`, `polls`, `poll_options`, `push_tokens` | The repositories | User JWT + RLS | select, update, insert, delete | rows | `42501`, `23514` |
| `/storage/v1/object/garments/…` | Upload queue, `garmentRepository.ts`, functions, backup | User JWT or service role | upload, sign, remove, download | — | Storage error statuses ([Storage](#storage)) |
| `/auth/v1/*` | `src/auth/emailAuth.ts`, `socialAuth.ts`, `accountSecurity.ts`, `accountClient.ts` | Anon key or session | sign-up, sign-in, recovery (the first three with a captcha token while a site key is set), ID tokens, password and email changes | session | Auth error codes, `captcha_failed` included |
| `https://aabv21.github.io/dressing-room-app/captcha.html` | `src/auth/captcha/CaptchaSheet.tsx`, in a WebView | none (a public page from `web/`) | `?sitekey=…&theme=light\|dark` | the Turnstile widget, which posts the token back | the sheet's retryable message |
| `https://aabv21.github.io/dressing-room-app/poll/#<token>` | `src/polls/pollLink.ts` `pollUrl`: the link the app shares, opened in any browser | none (a public page from `web/`); the token stays in the fragment | — | the poll, its vote buttons, and the counts after a vote | a broken-link message (404 or 400), a retryable offline one |

## Edge Functions

The functions that read the profile (`_shared/closetData.ts`'s `PROFILE_COLUMNS`) select `color_season`
too, so the migration that adds it goes to a project before any of them is deployed. `rate-outfit`,
`for-you` and `stylist` pass it to Claude as text ([`ai.md`](ai.md#the-color-season)); their requests and
responses are unchanged.

Each function's logic is in `supabase/functions/<name>/handler.ts`, which exports its response
types; `index.ts` only wires Deno's environment to it.

### `extract-attributes`

Called by `public.request_garment_extraction()` after a garment insert, never by the app.

- Request: `POST { "garment_id": "<uuid>" }` with `x-webhook-secret`.
- Response: 200 `{ outcome }`, `ExtractOutcome` = `done` | `failed` | `over_quota` | `skipped`.

| Status | Body | When |
| --- | --- | --- |
| 405 | `{ error: 'method_not_allowed' }` | Not `POST` |
| 401 | `{ error: 'unauthorized' }` | Missing or wrong secret (constant-time compare) |
| 400 | `{ error: 'invalid_body' }` | Not `{ garment_id: <uuid> }` |
| 200 | `{ outcome: 'skipped' }` | Missing, no longer pending, reviewed, or edited before the write-back |
| 200 | `{ outcome: 'over_quota' }` | The 100-a-day quota is used up; Claude isn't called |
| 200 | `{ outcome: 'failed' }` | Quota or profile read error, photo missing, Claude error, refusal, timeout or invalid output |
| 200 | `{ outcome: 'done' }` | Attributes and `uncertain_fields` written |
| 500 | `{ error: 'internal' }` | Loading the garment or writing back failed |

The write-back filters on `extraction_status=eq.pending`, `reviewed_at=is.null` and the
`updated_at` read before the Claude call; why each guard is there:
[`ai.md`](ai.md#failure-mapping).

**"Ready to review" push.** After a write-back that matched (any outcome but `skipped`), the function
calls `rpc/claim_review_push` with the garment's user. The RPC answers nothing unless the user has no
live extraction left (pending, unreviewed, under the app's 10-minute timeout), at least one
unreviewed `done` garment, and a `review_ready` phone not pushed in the last 60 minutes; the claim
stamps `last_review_push_at` atomically, so two garments finishing together push once. Each claimed
phone gets one message in the profile's language, "N garments are ready to review" / "N prendas
listas para revisar", with `data: { kind: 'reviewReady', url: '/review' }`. The claim spends the hour
even if Expo then fails. A `DeviceNotRegistered` ticket deletes that token. The push never changes
the answer: the log line gains `push: 'sent' | 'none' | 'failed'`, never a token.

### `weekly-summary`

Called by the `weekly-summary` pg_cron job (Sundays 13:00 UTC) through `public.request_weekly_summary()`,
never by the app.

- Request: `POST {}` with `x-webhook-secret` (`WEEKLY_SUMMARY_SECRET`, constant-time compare).
- Reads `rpc/weekly_summary_targets` with the service role in pages of 1000: one row per `weekly`
  phone (a token has one holder) with the outfits logged in the last 7 UTC days and the active pieces
  unused for 6 months; users with both at 0 are left out.
- Sends each one message in the profile's language, "This week: 4 outfits logged · 3 pieces waiting
  to be worn" / "Esta semana: 4 outfits registrados · 3 prendas esperando a que las uses", with
  `data: { kind: 'weeklySummary', url: '/closet?segment=stats' }`, in batches of 100; a failed batch
  doesn't stop the next. `DeviceNotRegistered` tokens are deleted.
- Response: 200 `{ outcome: 'sent', targets, sent, failed, removed }`; 405, 401 before any read; 500
  `{ error: 'internal' }` when the targets read fails (nothing sent). Logs the outcome and the counts.

### `push-claim`

Reclaims a push token another account holds under another device secret, by proving this phone
receives the token's pushes: this phone lost its secret (restored app data, a kv reset) while the
token survived, or someone who learned the token registered it first. `verify_jwt = true`.

- `{ token, step: 'start', nonce }`: `nonce` is 32 to 128 hex characters the phone makes for this
  claim. `rpc/start_push_claim` stores the SHA-256 of a fresh 8-character code (`CLAIM_CODE_LENGTH`,
  32 symbols without 0/O/1/I) and of the nonce as the caller's own claim in `push_claims` for 10
  minutes, only for a token another account holds and within the limits: once per token and account
  per 10 minutes, 5 starts per account per hour, at most 6 distinct accounts claiming a token per
  hour. Another account's open claim never blocks this one. The function then sends the code and the
  nonce as a data-only push (`{ type: 'push-claim', code, nonce }`, high priority, no title) to that
  token only. Always 202 `{ outcome: 'accepted' }`, sent or not; its timing can reveal whether a token
  is held, which `register_push_token`'s `42501` already does.
- `{ token, step: 'confirm', code, nonce, device_secret, platform, review_ready, weekly }`: the app
  confirms only a code whose nonce is its own pending claim's. `rpc/push_claim_attempt` spends one of
  the caller's 5 attempts on their own unexpired claim with that nonce and answers the code's hash; the function compares the code's hash in constant time; on a match
  `rpc/finish_push_claim` deletes the token's other rows and every claim on it, and upserts the
  caller's row with the new secret's hash and both choices, in one transaction. 200
  `{ outcome: 'claimed' }`; a wrong, expired or spent code (or another caller's claim) answers 403
  `{ error: 'invalid_code' }`.
- 400 `{ error: 'invalid_body' }`, 401, 405 before any read; 500 when a call fails. Logs outcome words,
  never the token, code or secret.

### `push-unregister`

Called by the app's pending-list flush (at launch and after a sign-in) for a token a sign-out
couldn't delete, with or without a session.

- Request: `POST { "token": "<Expo push token>", "device_secret": "<hex>" }`: one token, a body of at
  most 1 KiB (`MAX_BODY_BYTES`), the table's token format and 255-character cap, and a secret of 32
  to 128 hex characters (the app sends 64).
- Deletes, with the service role, only the `push_tokens` rows holding that token **and** the
  SHA-256 of that secret: knowing a token alone deletes nothing.
- Response: 204, whether or not a row matched, so it can't tell which tokens or secrets exist; 400
  `{ error: 'invalid_body' }`, 405, 413 `{ error: 'payload_too_large' }` before any read; 500 when the
  delete fails (the app keeps the token pending).

### `rate-outfit`

- Request: `POST { "garment_ids": [2–6 unique uuids], "occasion": <Occasion> | null, "date": "YYYY-MM-DD" }`.
  `occasion` is required: send `null` for none; a body without the key is a 400. `date` is the
  app's local day (`localDate()` in `aiClient.ts`).
- Response: `RatingResult` (`rate-outfit/handler.ts`): `score`, `label`, `confidence` (null for a
  Claude estimate), `estimated`, `reasons`, `weakestSlot`, `swap` (`{ fromId, toId, score }` or
  null) and `noBetterSwap`.

| Status | Body | Logged | When |
| --- | --- | --- | --- |
| 405 | `{ error: 'method_not_allowed' }` | `invalid` | Not `POST` |
| 401 | `{ error: 'unauthorized' }` | `invalid` | No user in the token |
| 400 | `{ error: 'invalid_input' }` | `invalid` | Malformed body |
| 404 | `{ error: 'garment_not_found' }` | `invalid` | An id that is gone or not the caller's (before any quota) |
| 422 | `{ error: 'incomplete' }` | `invalid` | A garment without a category, or no (top + bottom or one-piece) + shoes |
| 200 | `RatingResult` | `cached` | Cache hit; a cached swap whose target is no longer available is answered as `swap: null` |
| 429 | `{ error: 'over_quota' }` | `over_quota` | 50 misses already today |
| 200 | `RatingResult` | `rated` / `fallback` | Jev rated it, or Claude did (`estimated: true`) |
| 503 | `{ error: 'rating_unavailable' }` | `unavailable` | Jev and Claude both failed; nothing cached, the quota is spent |
| 500 | `{ error: 'internal' }` | `error` | Loading garments or the profile, or the quota RPC, failed |

### `lucky-list`

- Request: `POST { "date": "YYYY-MM-DD", "occasion": <Occasion> | null }` (`occasion` required, as
  above).
- Response: `LuckyResponse` (`lucky-list/handler.ts`): `{ kind: 'too_small', missing, weather }` or
  `{ kind: 'ok', weather, outfits: { garmentIds, score, freshThisWeek }[] }`, where `score` is null
  for an outfit whose rating failed or was skipped.
- Reads the caller's garments, profile and `dismissed_outfits` (every page, 1,000 rows each) with the
  user's token. No outfit is a dismissed combination or holds a garment with `suggest = false`. Neither is in the cache key: a
  hit drops those outfits (logged `cached`, no quota), and only a hit left with fewer than 3 of
  more is ranked again ([`ai.md`](ai.md#the-lucky-list-function)). `rate-outfit` never proposes a
  swap to a garment with `suggest = false`.

| Status | Body | Logged | When |
| --- | --- | --- | --- |
| 405 / 401 / 400 | as in `rate-outfit` | `invalid` | Method, token, body |
| 200 | `too_small` | `too_small` | A required slot has no available garment; no cache, quota or Jev |
| 200 | cached list | `cached` | Cache hit, with this hour's weather |
| 429 | `{ error: 'over_quota' }` | `over_quota` | 10 misses already today |
| 200 | list | `ranked` / `degraded` / `empty` | Ranked; a rating, the geocoder or the forecast failed; no candidate passes the rules (`outfits: []`) |
| 500 | `{ error: 'internal' }` | `error` | Loading garments, the profile or the dismissed outfits, or the quota RPC, failed |

### `for-you`

- Request: `POST { "language": "en" | "es", "date"?: "YYYY-MM-DD" }`. `date` is optional: the app's
  local day picks the season and the quota day; an older app that sends none (or an invalid one)
  gets the UTC day. With no stored coordinates, a typed city takes its latitude from
  its newest `weather_cache` hour, else from the geocoder (`geocodedLatitude`, 5 s); without one there
  is no season rule.
- Response: `ForYouResponse` (`for-you/handler.ts`): `{ kind: 'too_small' }` or
  `{ kind: 'ok', ideas: ForYouCard[] }`, each card `{ id, category, colors, newOutfits,
  combinesWith, line, lineKey, lineParams, searchQuery }`. A garment with `suggest = false` still
  owns its archetype but counts in no idea's outfits.

| Status | Body | Logged | When |
| --- | --- | --- | --- |
| 405 / 401 | as in `rate-outfit` | `invalid` | Method, token |
| 400 | `{ error: 'invalid_input' }` | `invalid` | Malformed body or another language |
| 200 | `too_small` | `too_small` | Fewer than 3 wardrobe garments with a category |
| 200 | ideas | `cached` | A fresh entry for the key |
| 200 | ideas | `stale` | Over the quota: the key's expired entry, else the user's newest entry minus owned ideas |
| 429 | `{ error: 'over_quota' }` | `over_quota` | Over the quota with nothing left to show |
| 200 | ideas | `ranked` / `degraded` / `empty` | Computed; a fit or line fell back; no archetype with gain |
| 500 | `{ error: 'internal' }` | `error` | Loading garments or the profile, or the quota RPC, failed |

### `trip-plan`

- Request: `POST { "city": string, "start": "YYYY-MM-DD", "end": "YYYY-MM-DD", "occasion"?: <Occasion> |
  null, "language": "en" | "es", "date": "YYYY-MM-DD" }`. The city is trimmed, 1–100 characters; the
  trip is 1 to 10 days, starting at most one day before the server's UTC date and at most 365 days
  after it; `occasion` may be left out; `date` is the app's local day (the quota's day);
  `language` names the place in that language.
- Response: `TripResponse` (`trip-plan/handler.ts`): `{ kind: 'too_small', missing }` or
  `{ kind: 'ok', city, days: { date, weather, garmentIds }[], packing: { slot, items: { garmentId,
  days }[] }[] }`. `city` is the geocoder's name for the place; `weather` is null for a day past the
  16-day forecast (or every day when the forecast failed); `garmentIds` is null for a day no outfit
  passes. Nothing is stored for the user: the app writes `saved_trips` only on Save.
- Reads the caller's garments and `dismissed_outfits` with the user's token; geocoding and the daily
  forecast come from Open-Meteo (5 s each). No Jev or Claude call. Algorithm:
  [`ai.md`](ai.md#trip-packing).

| Status | Body | Logged | When |
| --- | --- | --- | --- |
| 405 / 401 | as in `rate-outfit` | `invalid` | Method, token |
| 400 | `{ error: 'invalid_input' }` | `invalid` | Malformed body, a trip over 10 days or outside the start window, another language |
| 200 | `too_small` | `too_small` | A required slot has no available garment; no cache, quota or Open-Meteo |
| 200 | the cached answer | `cached` | The same trip and closet within 6 hours (1 hour when degraded) |
| 429 | `{ error: 'over_quota' }` | `over_quota` | 5 misses already today |
| 404 | `{ error: 'city_not_found' }` | `not_found` | The geocoder has no match (the quota is spent) |
| 503 | `{ error: 'geocoding_unavailable' }` | `unavailable` | The geocoder failed or timed out (the quota is spent, as for a 404: both come after it) |
| 200 | the plan | `planned` / `degraded` | Planned; the forecast failed, so every day has no weather |
| 500 | `{ error: 'internal' }` | `error` | Loading garments or the dismissed outfits, or the quota RPC, failed |

### `buy-check`

"Should I buy it?": a photo of a garment the user is thinking of buying, compared with their closet.

- Request: `POST { "image": "<base64>", "mediaType": "image/webp" | "image/jpeg", "date": "YYYY-MM-DD",
  "language": "en" | "es" }`. `image` is the photo's bytes in standard base64, at most 1.5 MB decoded
  (`MAX_IMAGE_BYTES`), starting with the declared type's signature (a WebP's `RIFF…WEBP` header, a
  JPEG's `FF D8 FF`); the app sends a 784 px WebP. `date` is the app's local day (the quota's day).
  `language` is validated, but the answer carries no text, so nothing reads it yet.
- Response: `BuyCheckResponse` (`buy-check/handler.ts`): `{ kind: 'not_garment' }` or `{ kind: 'ok',
  item, duplicates: { id }[], newOutfits, verdict: 'buy' | 'think' | 'skip' }`. `item` holds the nine
  sanitized extraction attributes; `duplicates` are the caller's garment ids, closest first, at most
  3. A photo check stores nothing: no Storage object, no cache row, no garment.
- A saved item, checked again: `POST { "wishlistItemId": "<uuid>", "date", "language" }`, never with an
  `image`. The function reads the item's attributes with the caller's token, compares them with
  today's closet without calling Claude, spends one `buy_check` use, writes the new `verdict`,
  `duplicate_ids`, `new_outfits` and `checked_at` to the row with the same token, and answers the `ok`
  shape above.
- Reads the caller's garments and profile (for the clothing type) with the user's token (8 s each),
  then the quota, then Claude with the extraction request (30 s). Algorithm and thresholds:
  [`ai.md`](ai.md#should-i-buy-it).

| Status | Body | Logged | When |
| --- | --- | --- | --- |
| 405 / 401 | as in `rate-outfit` | `invalid` | Method, token |
| 400 | `{ error: 'invalid_input' }` | `invalid` | Malformed body or base64, another media type, bytes that aren't the declared type, no local day, another language, both an image and a saved item, an item id that isn't a uuid |
| 404 | `{ error: 'not_found' }` | `not_found` | The saved item is gone or another user's (no quota spent) |
| 413 | `{ error: 'image_too_large' }` | `too_large` | A body over 2.1 MB (`MAX_BODY_BYTES`, counted while it's read, or a declared `Content-Length` over it), or an image over 1.5 MB decoded |
| 429 | `{ error: 'over_quota' }` | `over_quota` | 5 checks already today; Claude isn't called |
| 200 | `{ kind: 'not_garment' }` | `not_garment` | Claude says the photo shows no garment (the quota is spent) |
| 503 | `{ error: 'analysis_unavailable' }` | `unavailable` / `unreadable` | Claude failed or timed out / refused or answered outside the schema (the quota is spent) |
| 200 | the comparison | `checked` or `checked_again`, with the verdict | Compared |
| 500 | `{ error: 'internal' }` | `error` | Loading garments, the profile or the saved item, or the quota RPC, failed (no quota spent on a failed read); or the new result couldn't be written (quota spent) |

### `detect-garments`

"Several from one photo": the pieces in one mirror or outfit photo, as boxes for the app to show.

- Request: `POST { "image": "<base64>", "mediaType": "image/webp" | "image/jpeg", "date": "YYYY-MM-DD" }`.
  `image` passes the same checks as `buy-check`'s (`_shared/imageInput.ts`): standard base64, at most
  1.5 MB decoded, starting with the declared type's signature, in a body read through the same 2.1 MB cap.
  The app sends its 1024 px copy as a WebP. `date` is the app's local day (the quota's day). No language:
  the answer carries no text.
- Response: `DetectGarmentsResponse` (`detect-garments/handler.ts`): `{ garments: { category, box: [x0, y0,
  x1, y1], confidence: 'high' | 'medium' | 'low' }[] }`, at most 8, ordered top to bottom then left to right.
  `category` is a `garment_category`; each box value is an integer from 0 to 1000 of the photo's width (x)
  or height (y), with x0 < x1 and y0 < y1 and each side at least 20. An empty list is a valid answer.
  The function stores nothing: no Storage object, no row, no cache.
- No table read: the quota (service role) first, then Claude (30 s). Prompt, schema and parser:
  [`ai.md`](ai.md#finding-the-pieces-in-one-photo).

| Status | Body | Logged | When |
| --- | --- | --- | --- |
| 405 / 401 | as in `rate-outfit` | `invalid` | Method, token |
| 400 | `{ error: 'invalid_input' }` | `invalid` | Malformed body or base64, no local day, another media type, bytes that aren't the declared type |
| 413 | `{ error: 'image_too_large' }` | `too_large` | A body over 2.1 MB, or an image over 1.5 MB decoded |
| 429 | `{ error: 'over_quota' }` | `over_quota` | 10 scans already today; Claude isn't called |
| 503 | `{ error: 'analysis_unavailable' }` | `unavailable` / `unreadable` | Claude failed or timed out / refused or answered outside the schema (the quota is spent) |
| 200 | the boxes | `detected`, with the count (and `truncated: true` when the answer was cut at `max_tokens`) | Found (none is a valid answer); an answer cut at `max_tokens` keeps the pieces it finished |
| 500 | `{ error: 'internal' }` | `error` | The quota RPC failed; Claude isn't called |

### `resale-draft`

"Sell it": Claude drafts a second-hand listing for one garment.

- Request: `POST { "garmentId": "<uuid>", "date": "YYYY-MM-DD", "language": "en" | "es" }`. `date` is the
  app's local day (the quota's day); the draft is written in `language`.
- Response: `ResaleDraftResponse` (`resale-draft/handler.ts`): `{ kind: 'ok', title, lines }`, a title of
  at most 60 characters and exactly two lines of at most 90. The size, brand, condition and price aren't
  in it: the app adds them ([`app.md`](app.md#resale-srcresale)).
- Reads only the garment's `category, colors, pattern, material, fit, seasons, formality`, with the
  caller's token (8 s), then the quota, then Claude (15 s). Nothing is stored or cached.
  Prompt and parser: [`ai.md`](ai.md#resale-drafts).

| Status | Body | Logged | When |
| --- | --- | --- | --- |
| 405 / 401 | as in `rate-outfit` | `invalid` | Method, token |
| 400 | `{ error: 'invalid_input' }` | `invalid` | Malformed body, an id that isn't a uuid, no local day, another language |
| 404 | `{ error: 'not_found' }` | `not_found` | The garment is gone or another user's (no quota spent) |
| 422 | `{ error: 'incomplete' }` | `incomplete` | The garment has no category yet (no quota spent) |
| 429 | `{ error: 'over_quota' }` | `over_quota` | 10 drafts already today; Claude isn't called |
| 503 | `{ error: 'draft_unavailable' }` | `unavailable` | Claude failed, timed out, refused or drafted nothing usable (the quota is spent) |
| 200 | the draft | `drafted` | Drafted |
| 500 | `{ error: 'internal' }` | `error` | The garment read or the quota RPC failed |

### `stylist`

"Ask your stylist": a chat about the caller's own closet, with Claude using server-side tools.

- Request: `POST { "messages": [{ "role": "user" | "assistant", "text": "…" }], "date": "YYYY-MM-DD",
  "language": "en" | "es" }`. 1–12 turns (`MAX_TURNS`), each 1–500 characters after trimming
  (`TURN_MAX_CHARS`, counted in code points), 4,000 in all (`TOTAL_MAX_CHARS`); the first and the last
  turn are the user's (two user turns in a row are fine). The app sends the last turns that fit.
  `date` is the app's local day (the quota's day); `language` is the reply's.
- Response: `StylistResponse` (`stylist/handler.ts`): `{ kind: 'ok', reply, outfit?: { garment_ids } }`.
  `reply` is plain text of at most 500 characters; `outfit` is present when Claude's latest outfit
  request this turn found one (a later "none fits" clears it), and holds only the caller's own
  available garment ids, which never pass through the model. Nothing is stored or cached.
- Reads the caller's garments and profile with the user's token (8 s each), then the quota (once per
  request), then up to 4 Claude calls (at most 3 tool rounds) within 25 s of the request's arrival;
  the weather tools read through `weather_cache` like the other functions. Prompt, tools and loop:
  [`ai.md`](ai.md#ask-your-stylist).

| Status | Body | Logged | When |
| --- | --- | --- | --- |
| 405 / 401 | as in `rate-outfit` | `invalid` | Method, token |
| 400 | `{ error: 'invalid_input' }` | `invalid` | Not JSON, turns outside the limits above, an assistant turn first or last, no local day, another language |
| 429 | `{ error: 'over_quota' }` | `over_quota` | 20 messages already today; Claude isn't called |
| 503 | `{ error: 'analysis_unavailable' }` | `unavailable` / `unreadable` | Claude failed or timed out, or the deadline left no time for another call / refused, answered no text, or still asked for a tool on the last call (the quota is spent) |
| 200 | the reply | `answered` with `rounds` (the tool rounds used, 0–3) | Answered |
| 200 / 503 | the reply's complete sentences / `{ error: 'analysis_unavailable' }` | `truncated` (with `rounds` on a 200) | The reply stopped at `max_tokens` (4,096): it's cut to its last complete sentence, or 503 when none is left (the quota is spent) |
| 500 | `{ error: 'internal' }` | `error` | Loading garments or the profile, or the quota RPC, failed (no quota spent on a failed read) |

### `import-link`

"Add from a store link": a product page read without AI, and its photo, for the upload queue.

- Request: `POST { "url": "https://…", "date": "YYYY-MM-DD" }`. `url` is at most 2,048 characters;
  `date` is the app's local day (the quota's day). The app sends the first link of what was pasted or
  shared, and checks the link's syntax itself first.
- Response: `ImportLinkResponse` (`import-link/handler.ts`): `{ kind: 'ok', product, image }` or
  `{ kind: 'failed', reason, product }`. `product` is `{ sourceUrl, name?, imageUrl?, price?, currency?,
  brand?, color? }`: `sourceUrl` is the page after redirects; name ≤ 120, brand ≤ 60, color ≤ 40
  characters, tags, entities and control or bidi characters removed; `price` (> 0, ≤ 99,999,999.99,
  rounded half up to cents) only with its ISO `currency`; one separator before exactly three digits
  ("1.299") reads as a decimal point in JSON-LD (schema.org), and in meta text as a decimal for a
  three-decimal currency (BHD, IQD, JOD, KWD, LYD, OMR, TND), as thousands for one priced in whole units
  (COP, CLP, PYG, VND, IDR, JPY, KRW and similar), and as no price for any other. The page is decoded in
  the Content-Type's charset, else a `<meta>` charset in its first 1 KB, else UTF-8. `image` is `{ data: base64, mediaType: 'image/jpeg' |
  'image/png' | 'image/webp' }`, at most 5 MB. `reason` is `blocked`, `unreachable`, `timeout`,
  `not_a_page`, `too_large`, `no_product` (no name and no image) or `no_image` (the product without a
  usable photo); `product` is null when the page wasn't read. Nothing is stored or cached.
- Both fetches (the page, then `imageUrl`) go through `_shared/guardedFetch.ts`: https on the default
  port, no credentials, no IP literal or internal name (`localhost`, `.local`, `.internal`, …), every
  A and AAAA answer public (no private, loopback, link-local, CGNAT, metadata, documentation or
  multicast address; a lookup that fails other than "no such record" refuses the host), at most 3
  redirects with each hop checked again, one 10 s deadline for DNS, hops
  and body together, the body streamed and cut past its cap (page 2 MB, image 5 MB), `text/html` for
  the page and the declared image type matching its first bytes, `User-Agent:
  DressingRoom-LinkImport/1.0 (+https://aabv21.github.io/dressing-room-privacy/)`, no cookie.
  Parsing order and limits: `_shared/productPage.ts`; the defenses: [`red-team.md`](red-team.md#link-import-ssrf).

| Status | Body | Logged | When |
| --- | --- | --- | --- |
| 405 / 401 | as in `rate-outfit` | `invalid` | Method, token |
| 400 | `{ error: 'invalid_input' }` | `invalid` | Malformed body, a `url` that isn't text, over 2,048 characters or not a URL, no local day |
| 200 | `{ kind: 'failed', reason: 'blocked', product: null }` | `link_failed`, `reason`, `step: link` | Not https, another port, credentials, an IP literal or an internal name: refused before any network use, no quota spent |
| 429 | `{ error: 'over_quota' }` | `over_quota` | 20 links already today (`link_import`); nothing is fetched |
| 200 | `{ kind: 'failed', reason, product: null }` | `link_failed`, `reason`, `step: page` | The page: a non-public address (`blocked`), DNS, connection, TLS, an error status or a 4th redirect (`unreachable`), the deadline (`timeout`), not `text/html` (`not_a_page`), over 2 MB (`too_large`) |
| 200 | `{ kind: 'failed', reason: 'no_product' \| 'no_image', product }` | `link_failed`, `reason`, `step: page` / `image` | Nothing to show, or no image URL, or the image failed any check |
| 200 | `{ kind: 'ok', product, image }` | `imported`, `from: json_ld \| meta \| title` | Read |
| 500 | `{ error: 'internal' }` | `error` | The quota RPC failed; nothing is fetched |

### `apple-token`

Sent right after Sign in with Apple; the app never waits for it. iOS sends the credential's one-time
authorization code, which the function exchanges under the bundle id. Android's web sign-in sends
the provider refresh token Auth handed back, which the function checks with Apple's `refresh_token`
grant under the Services ID. Either way the row records which client id it belongs to, one row per
user and client id ([`database.md`](database.md#account-deletion-and-data-export-plan-5)).

- Request: `POST { "code": "<authorization code>" }` or `POST { "refreshToken": "<Apple refresh token>" }`,
  exactly one, at most 2,048 characters.
- Response: 200 `{ outcome }`, `AppleTokenOutcome` (`apple-token/handler.ts`) = `stored` |
  `skipped` (no `APPLE_*` secrets) | `web_unconfigured` (a refresh token without `APPLE_SERVICES_ID`;
  nothing called) | `invalid` (no usable code or token, or both) | `exchange_failed` (Apple refused
  the code or the token, or couldn't be reached) | `identity_mismatch` | `lookup_failed` |
  `store_failed`. The log line adds `kind` (`native` or `web`). The token never leaves the server.
- 405 `{ error: 'method_not_allowed' }` for another method, 401 `{ error: 'unauthorized' }` for a
  token without a user. Everything past the caller check answers 200.

### `delete-account`

- Request: `POST {}` with the session's token set explicitly in `Authorization`.
- Response: 200 `{ outcome: 'deleted' }`, also for a retry after the user is already gone. Every stored Apple
  token is revoked first, each with its own client id; the log's `revoke` word is `revoked`, `no_token`,
  `skipped` or, when any one failed, `revoke_failed`. Then `rpc/release_household` with the service role takes the
  user out of their household before the auth user goes (the oldest member takes over, or it dissolves, and what
  they borrowed comes back).
- 405 and 401 as above; 500 `{ error: 'internal' }` when the caller check, the listing, the removal, the household
  release, the user deletion or a sweep fails, with the user still there (or already gone, swept again next
  time). Steps and retries: [`database.md`](database.md#account-deletion-and-data-export-plan-5).
- The app counts a 401 as deleted only when Auth's `GET /user` with that same token answers
  `user_not_found` ([`app.md`](app.md#account-deletion-on-the-device)).

### `export-data`

- Request: `POST {}`.
- Response: `DataExport` (`export-data/handler.ts`): `{ exportedAt, profile, garments (every column but `lent_to`, `price`, `currency`, `brand`, `size` and `notes` included; who has a lent piece is another account's id, so it stays out), outfits (each
  with items: [{ garment_id }]), wears (with `photo_updated_at`), dismissedOutfits, plannedOutfits, savedTrips (each with its
  `result` snapshot), pushPreferences (each phone's `platform`, `review_ready`, `weekly`,
  `last_review_push_at` and `updated_at`, never the token), photos: [{ garmentId, full, thumb }],
  wearPhotos: [{ wearId, full, thumb }], wishlistItems (every column), wishlistPhotos: [{ itemId, full,
  thumb }], challenges (every column, open and closed), polls (every column but `token_hash`, each with
  options: [{ position, votes }]), householdId (the user's household's id from `rpc/household_overview`, read with
  the caller's token, or null) }` (`wearPhotos` are the diary's outfit photos; a poll's images aren't
  exported). Every table read names `user_id=eq.<caller>` and drops any other row, so a household member's shared
  garment, which RLS lets the caller read, never reaches the file. The app refuses a document without `dismissedOutfits`, `plannedOutfits`, `savedTrips`, `pushPreferences`, `wearPhotos`, `challenges`, `polls` or `householdId`
  (`isDataExport`), so the function ships before or with an app that reads it. Rows are read with
  the caller's token in pages of 1000 (`PAGE`); photo URLs are signed for one hour
  (`SIGNED_URL_TTL_S`), since the app downloads them into its ZIP right away
  ([`app.md`](app.md#account-privacy-srcaccount)).
- 405 and 401 as above; 500 `{ error: 'internal' }` when a read or the signing fails.

### `poll-create`

Publishes a "which one do I wear?" poll whose images the app already uploaded
([`app.md`](app.md#polls-srcpolls)). `verify_jwt = true`.

- Request: `POST { "pollId": "<uuid>", "question": <PollQuestion>, "options": 2–4, "hours": 1–72, "day": "YYYY-MM-DD" | null }`.
  The app chooses `pollId` and uploads option n's image to `{uid}/polls/{pollId}/{n}.webp` first;
  `question` is one of `which_one`, `today`, `tonight`, `work`, `event`; the app offers 3, 24 or 72 hours.
  `day` is the app's local day (the quota's day); left out, the quota counts the UTC day.
- In order: reads `public_app_config`'s `polls` flag; lists the poll's folder with the service role and
  requires exactly `1.webp` to `n.webp` (a missing upload, or one left from a bigger attempt, isn't
  published); spends one `poll` use; makes a 128-bit token (16 random bytes as 22 base64url characters);
  and stores its SHA-256 through `rpc/create_poll`, which also writes the option rows.
- Response: 200 `PollCreateResponse` (`poll-create/handler.ts`) = `{ pollId, token, expiresAt }`. The token
  is answered once and never stored or logged by the server: the app keeps it on the phone and shares it
  as `https://aabv21.github.io/dressing-room-app/poll/#<token>`.

| Status | Body | Logged outcome | When |
| --- | --- | --- | --- |
| 405 | `{ error: 'method_not_allowed' }` | `invalid` | Not `POST` |
| 401 | `{ error: 'unauthorized' }` | `invalid` | No bearer with a user |
| 400 | `{ error: 'invalid' }` | `invalid` | Not the body above |
| 403 | `{ error: 'disabled' }` | `disabled` | The owner's `polls` flag is off; nothing spent |
| 409 | `{ error: 'images_missing' }` | `images_missing` | The folder doesn't hold exactly the options' images; nothing spent |
| 429 | `{ error: 'over_quota' }` | `over_quota` | Today's 5 polls are spent; nothing stored |
| 409 | `{ error: 'conflict' }` | `conflict` | The poll id (or, in theory, the token's hash) was used before. The app's retry after an unclear answer looks its poll up first, so it doesn't send one. The use is spent |
| 200 | `PollCreateResponse` | `created` | Stored |
| 500 | `{ error: 'internal' }` | `error` | A read, the listing, the quota RPC or the insert failed |

### `poll-public`

The public poll page's one backend: views a poll and takes an anonymous vote, by the link's token only,
for the page's origin only. It reads no caller id, and the voter needs no account. `verify_jwt = false`.
Why each limit is there: [`red-team.md`](red-team.md#polls-by-link).

- **Who may call.** Only a request whose `Origin` is `https://aabv21.github.io` (`PAGE_ORIGIN`), plus
  `POLL_LOCAL_ORIGIN` when it is a loopback origin (`http://127.0.0.1:<port>` or `http://localhost:<port>`;
  local config only). Any other origin, or none, answers 403 `{ error: 'forbidden' }` with no CORS
  headers, so a page elsewhere can't read even the refusal. A preflight (`OPTIONS`) answers 204 with
  `access-control-allow-origin: <that origin>`, `access-control-allow-methods: POST, OPTIONS`,
  `access-control-allow-headers: content-type`, `access-control-max-age: 600` and `vary: Origin`; every
  other answer to an allowed origin carries the same headers plus `cache-control: no-store`.
- **The body** is read as a bounded stream (`readBoundedText`, `MAX_BODY_BYTES` = 2,048): 413
  `{ error: 'too_large' }` for a declared `Content-Length` over 2,048 bytes, unread, or once the bytes read
  pass 2,048, whatever the header said. A body without a `Content-Length` (a chunked one) is read the same way,
  under the same cap. Then one of:
  - `{ "op": "view", "token": "<22 base64url>", "voterId": "<uuid>" }`;
  - `{ "op": "vote", "token", "voterId", "option": 1–4, "captchaToken"?: "<at most 2,048 characters>" }`.

  `voterId` is the random id the page keeps for this poll in the voter's browser. The token travels only
  in the body; the function looks the poll up by its SHA-256.
- **View.** With the `polls` flag off, every token answers 404, as if no poll had it. Otherwise
  `rpc/poll_view` and 200 `PollView` (`poll-public/handler.ts`) = `{ question, optionCount, expiresAt,
  open, closed, myVote, counts, options: [{ position, imageUrl }], captchaSiteKey }`. `closed` means its
  owner closed it early. `counts` (in option order) and `myVote` come only to a voter id that voted.
  `options` carries each image's signed link, valid 15 minutes (`SIGNED_URL_TTL_S`), only while the poll
  is open or for someone who voted; someone who never voted on an ended poll gets an empty list. An image
  Storage no longer has comes back with `imageUrl: null`. `captchaSiteKey` is `public_app_config`'s
  `captcha_site_key` when it has the stored shape, else null.
- **Vote.** While `TURNSTILE_SECRET_KEY` is set **and** `captcha_site_key` is (the page shows the widget
  only then), the vote needs a `captchaToken` Cloudflare's `siteverify` accepts for the action `poll_vote`
  (5 s, never throws; a refusal or timeout answers 403 `{ error: 'captcha' }`). Then
  `rpc/poll_vote_salts` with the token's hash, two HMAC-SHA-256 hashes of the voter's network (computed here,
  so the address never leaves the function), and `rpc/cast_poll_vote` with both: `p_ip_hash`, the network
  under the day's salt, which the hourly cap counts, and `p_net_hash`, the wider network under the poll's own
  salt, which the per-poll cap counts for the poll's whole life. Without the poll's salt (no such poll, or one
  the cleanup dropped once it ended) `p_net_hash` takes the day's salt; that poll refuses the vote anyway. The
  network is Cloudflare's `cf-connecting-ip` only (`clientNetwork`): an IPv4 address is itself for both caps;
  an IPv6 address is its /64 for the hourly cap and its /56 for the per-poll cap, since a subscriber usually
  holds a /56 or more and could rotate through its /64s. A missing, listed, port-carrying or malformed value
  counts in one shared `unknown` bucket under the same limits, and `x-forwarded-for` and `x-real-ip` are never
  read.

| Status | Body | Logged outcome | When |
| --- | --- | --- | --- |
| 403 | `{ error: 'forbidden' }`, no CORS headers | `forbidden` | No `Origin`, or not an allowed one |
| 204 | none | none | A preflight from an allowed origin |
| 405 | `{ error: 'method_not_allowed' }` | `invalid` | Not `POST` |
| 413 | `{ error: 'too_large' }` | `too_large` | A declared or read body over 2,048 bytes |
| 400 | `{ error: 'invalid' }` | `invalid` | Not JSON, or not a view or vote above; a vote for an option the poll doesn't have |
| 404 | `{ error: 'not_found' }` | `not_found` | No poll has that token, or the `polls` flag is off |
| 200 | `PollView` | `viewed` | A view |
| 200 | `PollView`, with the counts | `voted` / `already_voted` | A vote counted, or this voter id had voted before (the answer shows their first vote) |
| 410 | `{ error: 'closed' }` | `closed` | Closed early or expired |
| 409 | `{ error: 'full' }` | `full` | 200 votes already |
| 409 | `{ error: 'network_limit' }` | `network_limit` | 3 votes from this network in this poll already |
| 429 | `{ error: 'rate_limited' }` | `rate_limited` | 30 votes from this network in the last hour, across polls |
| 403 | `{ error: 'captcha' }` | `captcha` | The Turnstile check is on and the token is missing or refused |
| 500 | `{ error: 'internal' }` | `error` | A read failed, or an answer of an unexpected shape |

A vote's log line adds `ip: 'cf' | 'none'`, the source of the network (Cloudflare's header, or the shared
bucket), and `captcha: 'checked' | 'off'`, whether the Turnstile check ran (the secret and the site key both
set); never the address, the token or the voter id. `captcha: 'off'` while `captcha_site_key` is set means
the secret is missing: the page shows a widget nothing verifies. After the first live vote, `ip: 'cf'` and,
once the check is on, `captcha: 'checked'` are what the owner checks for
([`owner-runbook.md`](owner-runbook.md#polls-by-link)).

### `poll-sweep`

Called by the `poll-cleanup` pg_cron job (daily 04:10 UTC) through `public.poll_cleanup()`, never by the
app. `verify_jwt = false`.

- Request: `POST {}` with `x-webhook-secret` (`POLL_SWEEP_SECRET`, constant-time compare).
- Reads `rpc/polls_to_sweep` with the service role, 100 polls at a time (`SWEEP_BATCH`), up to 5 batches a
  run (`SWEEP_BATCHES`); a bigger backlog waits for the next day. For each batch it lists each due poll's
  folder (`listPollImages`, 5 folders at a time), removes `1.webp` to `n.webp` and any other file listed there
  through `_shared/photoStore.ts`, then deletes the rows (`DELETE /rest/v1/polls?id=in.(…)`; options and votes
  cascade). Images first: a row left behind is retried the next day, while an image without its row would
  never be found again.
- Response: 200 `{ swept }` (the polls removed); 405, 401 before any read; 500 `{ error: 'internal' }` when
  a read, a listing, a removal or a delete fails, keeping the rows that remain for the next run. Logs the outcome and
  `swept`.

## RPCs

| RPC | Signature | Who may call | Notes |
| --- | --- | --- | --- |
| `log_wear` | `(p_wear_id uuid, p_garment_ids uuid[], p_worn_on date, p_occasion occasion default null, p_score smallint default null) returns uuid` | `authenticated` | `security invoker`. Idempotent on `p_wear_id`. `22023` for fewer than 2 or duplicate ids, `42501` for a garment that isn't the caller's, `23505` for another user's wear id. In the same transaction its wear counts toward each garment's wash and may move one to the laundry ([`database.md`](database.md#laundry)) |
| `save_outfit` | `(p_garment_ids uuid[], p_score smallint default null, p_name text default null, p_occasion occasion default null) returns uuid` | `authenticated` | Same validation; stamps `saved_at` and stores `p_score` (0–100), the name (1–40 characters, else `23514`) and the occasion, logs no wear. A call with `p_garment_ids` and `p_score` only (older builds) still resolves to it |
| `update_saved_outfit` | `(p_outfit_id uuid, p_garment_ids uuid[], p_score smallint default null, p_name text default null, p_occasion occasion default null) returns uuid` | `authenticated` | `security invoker`. Replaces a saved outfit's pieces and score, keeping its id, `saved_at` and `created_at`, and its name and occasion unless new ones are given. Same validation; `P0002` when the id isn't one of the caller's saved, never-worn outfits (deleted elsewhere, worn, another account's), with nothing written ([`database.md`](database.md#logging-a-wear)) |
| `quota_status` | `(p_local_day date) returns table (kind quota_kind, used integer, daily_limit integer, resets_at timestamptz)` | `authenticated` | `security definer`, `stable`. The caller's own uses of each kind on `p_local_day` (the UTC day for extraction, or when the day is over a day from UTC) with the stored limit; `resets_at` null at the caller's midnight, else the next UTC midnight ([`database.md`](database.md#publicusage_counters)) |
| `plan_outfit` | `(p_planned_on date, p_garment_ids uuid[], p_occasion occasion default null) returns uuid` | `authenticated` | `security invoker`. Plans the day, replacing its plan (same id). `22023` for fewer than 2, more than 6 or duplicate ids, or a day outside the UTC date − 1 to + 14; `42501` for a garment that isn't the caller's |
| `keep_alive` | `() returns timestamptz` | `anon` | Answers `now()`, reads no table |
| `report_client_error` | `(p_message text, p_stack text default null, p_route text default null, p_app_version text default null, p_update_id text default null, p_platform text default null) returns void` | `anon`, `authenticated` | `security definer`. Stores a crash report for `auth.uid()` (null signed out), each field cut to its limit (message 500, stack 4000, route 200, version and platform 40, update id 64); a blank message stores nothing. Two pools, each advisory-locked before it's counted: signed-out callers share 30 an hour; signed-in users get 20 an hour each under 2,000 an hour together. A full pool adds 1 to `client_error_drops` for the hour and reason. Void either way ([`database.md`](database.md#crash-reports)) |
| `min_app_version` | `() returns text` | `anon`, `authenticated` | `security definer`, `stable`. The oldest supported app version, `app_config.min_app_version` ([`database.md`](database.md#minimum-app-version)) |
| `email_change_enabled` | `() returns boolean` | `anon`, `authenticated` | `security definer`, `stable`. `app_config.email_change_enabled`, false without a row: whether the app offers "Change email" ([`database.md`](database.md#publicapp_config)) |
| `public_app_config` | `() returns jsonb` | `anon`, `authenticated` | `security definer`, `stable`. `{ captcha_site_key, apple_web_sign_in, studio_photo, try_on, connector, household, polls }` from `app_config`: the Turnstile site key (text or null) and six booleans, all off and the key null without a row. The sign-in screens read it once per visit, and the Saved segment's poll entry once per mount; a failed read means all off. `poll-create` and `poll-public` read `polls` and the site key with the service role ([`database.md`](database.md#publicapp_config)) |
| `garment_slot` | `(p_category garment_category) returns text` | `service_role` | `immutable`. The catalog slot of a category, for the laundry thresholds; only the drift check in `integration/laundry.int.test.ts` calls it |
| `consume_quota` | `(p_user_id uuid, p_kind quota_kind, p_day date default null) returns boolean` | `service_role` | The limit from `quota_limits` (no row: `false`); `p_day` when within one day of the UTC date, else (or null) the UTC day (`20261212120000_quota_status.sql`) |
| `consume_quota` | `(p_user_id uuid, p_kind quota_kind, p_limit integer)`, `(…, p_limit integer, p_day date)` | `service_role` | The limit as an argument; kept only for functions deployed before `20261212120000_quota_status.sql`, to drop in the next migration |
| `start_push_claim`, `push_claim_attempt`, `finish_push_claim` | `(user, token, code hash, nonce hash) returns boolean`, `(user, token, nonce hash) returns text`, `(user, token, platform, review_ready, weekly, device secret) returns boolean` | `service_role` | `security definer`. The reclaim steps ([`push-claim`](#push-claim)) |
| `register_push_token` | `(p_token text, p_platform text, p_review_ready boolean, p_weekly boolean, p_device_secret text) returns void` | `authenticated` | `security definer`. Stores the caller's token, both choices and the secret's SHA-256. `22023` for a bad token, platform or secret (under 128 bits); `42501` when another account holds the token under another secret; the same secret (that phone, a new account) deletes the other accounts' rows first ([`database.md`](database.md#push-notifications)) |
| `claim_review_push` | `(p_user_id uuid) returns table (token text, language text, ready integer)` | `service_role` | `security definer`. The "ready to review" check and the 60-minute claim ([`extract-attributes`](#extract-attributes)) |
| `weekly_summary_targets` | `() returns table (user_id uuid, token text, language text, outfits integer, unused integer)` | `service_role` | `security definer`. One row per weekly phone with something to say ([`weekly-summary`](#weekly-summary)) |
| `create_poll` | `(p_id uuid, p_user_id uuid, p_token_hash text, p_question poll_question, p_option_count smallint, p_hours integer) returns jsonb` | `service_role` | `security definer`. The poll and its option rows in one transaction; answers `{ id, expires_at }`. `22023` for hours outside 1–72, `23505` for a reused id or hash, `23514` for under 2 or over 4 options ([`poll-create`](#poll-create)) |
| `poll_vote_salts` | `(p_token_hash text) returns jsonb` | `service_role` | `security definer`. `{ day_salt, poll_salt }` as hex: today's (UTC) salt, made on first use, and the poll's own salt, null for no such poll or one whose salt the cleanup dropped ([`poll-public`](#poll-public)) |
| `poll_view` | `(p_token_hash text, p_voter_id uuid) returns jsonb` | `service_role` | `security definer`, `stable`. The poll a hash names with that voter's vote, and the counts only when they voted; null for none ([`poll-public`](#poll-public)) |
| `cast_poll_vote` | `(p_token_hash text, p_voter_id uuid, p_ip_hash text, p_net_hash text, p_position smallint) returns text` | `service_role` | `security definer`. `voted`, `already_voted`, `not_found`, `closed`, `invalid`, `full`, `network_limit` (3 with this `p_net_hash` in the poll) or `rate_limited` (30 with this `p_ip_hash` in the last hour), under an advisory lock on the IP hash and the poll's row lock ([`database.md`](database.md#polls-by-link)) |
| `polls_to_sweep` | `(p_limit integer) returns table (id uuid, user_id uuid, option_count smallint)` | `service_role` | `security definer`, `stable`. Polls over 7 days past their expiry, oldest first, at most `p_limit` (1–1000) ([`poll-sweep`](#poll-sweep)) |
| `household_overview` | `() returns jsonb` | `authenticated` | `security definer`, `stable`. Null outside a household, else `{ id, name, role, members: [{ user_id, display_name, role, joined_at }] }`, oldest first: the one place a member's household name is read ([`database.md`](database.md#household-mode)) |
| `create_household` | `(p_name text, p_display_name text) returns text` | `authenticated` | `security definer`. `created`, `already_member`, `invalid_name` (household 1–40, member 1–30 characters, no control characters) or `disabled`; the caller becomes the owner |
| `create_household_invite` | `() returns jsonb` | `authenticated` | `security definer`. `{ outcome: 'created', code, expires_at }` (8 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, 48 hours, single use, stored only as its SHA-256; at most five live, a sixth replacing the oldest) or `{ outcome: 'not_owner' \| 'not_member' \| 'disabled' }` |
| `join_household` | `(p_code text, p_display_name text) returns text` | `authenticated` | `security definer`. `joined`, `invalid_code`, `rate_limited` (10 tries in a rolling hour per caller), `already_member`, `full` (10 members), `invalid_name` (also a name with an invisible format character: bidi controls, zero-width marks, the byte-order mark) or `disabled`. The code is read upper-cased with anything but letters and digits dropped (the app sends only the code, even from a pasted invite message) |
| `leave_household`, `remove_member` | `() returns text`, `(p_user_id uuid) returns text` | `authenticated` | `security definer`. `left` or `not_member`; `removed`, `not_owner`, `not_found` or `self` (owner only). Either way the person's borrowed pieces and their own lent ones come back, their shared pieces go back to private, their invites go (a removal deletes all the household's unused ones), and an owner's household passes to the oldest member or dissolves |
| `lend_garment`, `return_garment` | `(p_garment_id uuid) returns text` | `authenticated` | `security definer`. Borrow a member's shared, available piece: `lent`, `own`, `unavailable` or `not_found` (private, a stranger's, or the flag off). Give it back, or the owner marks it returned: `returned`, `not_lent`, `not_borrower` or `not_found` |
| `household_peer`, `household_peer_ids`, `can_read_photo` | `(p_owner uuid) returns boolean`, `() returns uuid[]`, `(p_name text) returns boolean` | `authenticated` | `security definer`, `stable`. What the garments read policy and the bucket's read policy call; callable, but they answer only what the caller may already read |
| `release_household` | `(p_user_id uuid) returns text` | `service_role` | `security definer`. `released` or `not_member`: [`delete-account`](#delete-account)'s step before the auth user goes |

`prune_expired_caches()`, `request_weekly_summary()` and `poll_cleanup()` are not callable from the API
(execute revoked from `anon` and `authenticated`); only their cron jobs run them. Details: [`database.md`](database.md#logging-a-wear).

## Tables the app reads and writes

All through PostgREST with the user's JWT; RLS limits every row to the caller's own, except that `garments` also
shows a household member's shared pieces to read, so every read of the user's own closet names `user_id`.

| Table | App calls | Client grants beyond RLS | Module |
| --- | --- | --- | --- |
| `profiles` | select own; update changed columns only (never upsert); `completeOnboarding` sends `'now'`; the color palette updates `color_season` alone (one of 12 or null) | No insert or delete policy; `created_at` kept and `onboarding_completed_at` stamped by triggers | `src/profile/profileRepository.ts`, `src/app/palette.tsx` |
| `garments` | select all own (`user_id=eq.<me>`), newest first; the Family view selects `id, user_id, category, colors, pattern, material, seasons, status, lent_to, photo_version, brand, size, created_at` with `user_id=in.(<the other members>)`, `visibility=eq.household`, `status=neq.donated` (`listFamilyGarments`); update `visibility` (the share switch, and the bulk Share with household and Stop sharing); upsert `{ id, user_id }` ignoring duplicates (with `price`, `currency`, `brand` and `notes` when a store link found them, and the attributes too for a bought wishlist item); update attributes, status, `sold`, `pinned_on`, `suggest`, `price` with `currency`, `brand`, `size`, `notes`, `photo_version`, `reviewed_at`; the closet's bulk actions and Laundry day update `status` or `suggest` with `id=in.(…)`, at most 100 ids a request (`updateGarments`); delete | Insert only `id`, `user_id`, `price`, `currency`, `brand`, `notes` and the attribute columns; update only the attribute columns, `status`, `sold`, `photo_version`, `reviewed_at`, `pinned_on`, `suggest`, `price`, `currency`, `brand`, `size`, `notes`, `visibility` (the laundry columns, `left_at` and `lent_to` are server-only); writes stay the owner's alone | `src/closet/garmentRepository.ts`, `src/closet/upload/queueSteps.ts`, `src/household/householdRepository.ts` |
| `wears` | select by `worn_on` range with `outfits(outfit_items(garment_id))`, pages of 1000, at most 20; a garment's history ([below](#garment-wear-history)); update `photo_updated_at` (`'now'` once an outfit photo is uploaded, null once removed); delete own, its photo first | Update only `photo_updated_at`; insert only through `log_wear` in practice | `src/stats/wearsRepository.ts`, `src/closet/garmentWears.ts` |
| `outfits`, `outfit_items` | select saved outfits with `name`, `occasion` and `outfit_items(garment_id)`, newest first, at most 200; update a saved one's `name` and `occasion` (Rename); delete a saved one (its items cascade); otherwise through the RPCs and inside `wears` selects | Update only `name` and `occasion` of a saved outfit; delete only on `outfits`, and only a saved outfit no wear points at | `src/outfits/savedOutfits.ts` |
| `planned_outfits` | select own by `planned_on` range (today to today + 13); delete one by id; writes through `plan_outfit` | Select, insert, update, delete own; insert and update only for the caller's own distinct garments on a day in the window | `src/planner/plannedOutfits.ts` |
| `saved_trips` | select own, newest first (at most 50); insert `{ city, start_on, end_on, occasion, result }`; delete one by id | Select, insert, delete own; no update | `src/trips/savedTrips.ts` |
| `wishlist_items` | count own (head); select own, newest first (at most 200); upsert one ignoring duplicates, after its photos; after a failed or repeated save, select its `price, currency, brand, note` and update them when they differ; delete one by id, after its photos (a new check's result is written by `buy-check`) | Select, insert, delete own; update only `price`, `currency`, `brand`, `note`, `verdict`, `duplicate_ids`, `new_outfits`, `checked_at` | `src/wishlist/wishlistRepository.ts` |
| `challenges` | select own, newest by `created_at` (one row); insert `{ id, kind, target, starts_on, ends_on }`, a `23505` read as "one is already open" (reload); update one by id while open (`completed_at` and `ended_at` null): `paused_at: 'now'` while running and `ends_on` is on or after the phone's day, `{ paused_at: null, ends_on }` while paused and `starts_on` is within the 182 days before the phone's day, `completed_at: 'now'` while running, `{ ended_at: 'now', paused_at: null }`; a write that reaches no row reloads the newest | Select, insert, update own; insert only `id`, `kind`, `target`, `starts_on`, `ends_on`; update only `ends_on`, `paused_at`, `completed_at`, `ended_at`, held by `challenges_guard` (no reopening, server-clock stamps, the end moved only by a resume); no delete | `src/challenges/challengeRepository.ts` |
| `dismissed_outfits` | insert `{ outfit_key }` ignoring duplicates (upsert on `user_id,outfit_key`); delete one by key (Today's Undo) or all own (Profile's restore); count own (head) | Select, insert, delete own; no update | `src/outfits/suggestionFeedback.ts` (which also sets `garments.suggest` false, or true for the Undo) |
| `push_tokens` | writes through `rpc/register_push_token`; select own; delete own by token (both switches off, sign-out, an old token) | Select every column but `device_secret_hash`, delete own; no insert or update | `src/push/pushRegistration.ts` |
| `polls`, `poll_options` | select own `id, question, option_count, expires_at, closed_at, created_at, options:poll_options(position, votes)`, newest first (at most 20), or one by id; update one's `closed_at` while it is null (Close poll; the server stamps the time); delete one by id, after its images (its options and votes cascade); created only by `poll-create` | `polls`: select every column but `token_hash`, update only `closed_at` (held by `polls_guard`: no reopening, a server-clock stamp), delete own; no insert. `poll_options`: select own; no write | `src/polls/pollRepository.ts` |

**"Import a closet"** (`src/account/importStore.ts`, through the user's own client): selects `id, source_id`
of `garments` and `outfits` with `user_id=eq.<me>` and `or=(id.in.(…),source_id.in.(…))`, 50 ids a request; selects `saved_trips`'
`city, start_on, end_on` and `wishlist_items`' attributes to skip one already there; then upserts ignoring
duplicates, every column stated: `garments` (`onConflict: id`, 100 rows a request, with `source_id`, `status`,
`sold`, `suggest`, `size`, `reviewed_at` and `created_at` under their insert grant), `outfits` (with
`source_id`), `outfit_items` (`outfit_id,garment_id`, 500 a request), `wears` (with `created_at` and
`photo_updated_at`), `planned_outfits` and `saved_trips` and `wishlist_items` one at a time (`id`), and
`dismissed_outfits` (`user_id,outfit_key`). A `23505` on a plan is a day already planned; a refused value or
limit (`23514` and kin) is a skipped row ([`database.md`](database.md#importing-a-closet)).

A bulk update is one statement per chunk, so a chunk lands whole or not at all; an id it didn't reach
(deleted on another device, or not the caller's) is reported as failed, and offline the chunks after
the failed one aren't sent. No RPC: RLS and the column grants already cover the plain update, and a
chunk of 100 uuids keeps the request line under the gateway's 8 KB. A bulk delete is
`deleteGarment` per garment (photos first), three at a time.

#### Garment wear history

The garment detail reads `wears` twice, in parallel (`garmentWearSummary`): the latest 20 with
`select=id,worn_on,outfits!inner(outfit_items!inner(garment_id))&outfits.outfit_items.garment_id=eq.<id>`
by `worn_on` then `created_at`, newest first (at most 10 distinct days shown), and a `head` count with
the same filter from the first of the month. The inner join runs on indexes that already exist:
`wears_user_id_worn_on_idx` for the caller's wears, then the `outfits` and `outfit_items (outfit_id,
garment_id)` primary keys (or, from the garment, `outfit_items_garment_id_idx` and
`wears_outfit_id_idx`), so no new index.

The caches, `usage_counters`, `quota_limits`, `apple_tokens`, `poll_votes`, `poll_salts` and the four household
tables have no client grants at all; the household is read and changed only through its RPCs.

## Storage

Bucket `garments`: private, 2 MiB per object, `image/webp`, `image/png` or `image/jpeg`. Paths are
`{user id}/{garment id}/full.webp` (784 px) and `thumb.webp` (256 px), and for a diary outfit photo
`{user id}/wears/{wear id}/full.webp` (1280 px, no background cut-out) and `thumb.webp` (256 px). A wishlist item's are
`{user id}/wishlist/{item id}/full.webp` (784 px, cut out like a garment's) and `thumb.webp`. A poll's are
`{user id}/polls/{poll id}/{n}.webp`, option n's outfit card (at most 600 px a side).

| Operation | Caller | Auth | Notes |
| --- | --- | --- | --- |
| Upload (upsert) | Upload queue, `uploadGarmentPhotoBytes` (an imported garment's photos too, queued already prepared); the Diary, `attachWearPhoto` (not queued: offline it fails); "Import a closet", a wear's and a wishlist item's photos under their new ids, before their rows; a new poll's option images, `uploadPollImages`, before `poll-create` (not queued) | User JWT | Folder policy: the first path segment must be the caller's id. 60 s app timeout. A 4xx other than 401, 403, 408 and 429 is a `PermanentUploadError`, which retrying can't fix; for a poll's images any 4xx is `refused` (the create screen's `upload_refused`) |
| Sign (`createSignedUrls`) | `signedPhotoUrls` (used by `ClosetProvider`, `GarmentPhoto.tsx`, `useWearPhotos` and `WearPhotoSheet`, and by `garmentPhotoFile.ts`, which downloads a garment's `full.webp` for the photo editor and a wishlist item's for the queue; `HouseholdProvider` signs the Family view's thumbnails at each owner's path); `signPollImages` for the poll screen | User JWT | 1 hour. Reads go through `can_read_photo`: the caller's own folder, or a household member's shared garment's `full.webp` and `thumb.webp` ([`database.md`](database.md#storagebuckets--storageobjects-garments-bucket)) |
| Remove | `deleteGarment` and `deleteWear` (photos before the row), `removeWearPhoto`; `queueSteps.ts` for a replacement (or an imported garment's photos) whose garment was deleted meanwhile; an imported wishlist item the full list refused; `deletePoll` (images before the row), and `removePollImages` after a failed upload or a refusal from `poll-create`, and before a retry reuses a poll id that made no poll (all four paths) (best effort) | User JWT | A missing object isn't an error |
| List, remove, sign, download | Functions, only through `_shared/photoStore.ts` | Service role | Download for extraction; 1-hour signing for the export; list and remove for deletion; a poll folder's listing for `poll-create`; 15-minute signing for `poll-public`; a due poll's folder listing and remove for `poll-sweep` |
| List and download | `scripts/backup.ts` | Service role | Every object, into the nightly backup |

## Auth calls the app makes

All through supabase-js against `/auth/v1/`; the session is stored in SQLite (`src/lib/supabase.ts`).

| Call | Module | Notes |
| --- | --- | --- |
| `signUp({ email, password })` | `emailAuth.ts` | With `options: { captchaToken }` while `captcha_site_key` is set ([below](#the-captcha-token)). 8 characters minimum on the server too. Email confirmation is on locally and off on the hosted project until the owner's steps ([`owner-runbook.md`](owner-runbook.md#2-hosted-project)). Off: a session at once. On: no session, and a 6-digit code (`supabase/templates/confirmation.html`), so the app opens its code screen; an address already confirmed gets the same answer and no email (GoTrue answers `user_already_exists` instead, `auth.error.emailInUse`, while email or phone confirmations auto-confirm, so locally `[auth.sms] enable_confirmations` is on too); an address still waiting gets a new code and keeps its first password until the code screen replaces it. `over_email_send_rate_limit` inside the address's resend window is `auth.error.rateLimited`, any other (the hourly cap, no email sent) `auth.error.tooManyEmails` |
| `verifyOtp({ email, token, type: 'email' })`, then `updateUser({ password })`, then `setSession(...)` on the app's client | `emailAuth.ts` `verifySignUpCode`, `claimSignUpPassword`, `startSession` | The sign-up code, checked on a detached client (`createDetachedClient` in `src/lib/supabase.ts`: in-memory session, no listener); it answers the account's first session. After a sign-up, `updateUser` there makes the password typed at sign-up the account's (`same_password` counts as done), since Auth keeps an address's first password when it's signed up again before its code. Then the session's tokens go to the app's client, whose `SIGNED_IN` reaches `AuthProvider`. `otp_expired` → `auth.error.invalidCode`. A new code replaces the last |
| `resend({ type: 'signup', email })` | `emailAuth.ts` `resendSignUpCode` | "Send a new code" on the code screen, with `options: { captchaToken }` while `captcha_site_key` is set. An unknown or already confirmed address answers 200 and gets nothing; inside the resend window it reads as sent, the hourly cap as `auth.error.tooManyEmails` |
| `signInWithPassword({ email, password })` | `emailAuth.ts` | With `options: { captchaToken }` while `captcha_site_key` is set. An account that never confirmed its address answers `email_not_confirmed` (after a right password only) → `auth.error.emailNotConfirmed`, which opens the code screen |
| `resetPasswordForEmail(email)` | `emailAuth.ts` | With `{ captchaToken }` as its second argument while `captcha_site_key` is set, a fresh token for each send and resend. Sends the 6-digit recovery code (`supabase/templates/recovery.html`); `over_email_send_rate_limit` inside the address's resend window is reported as sent, any other (the hourly cap) as `auth.error.tooManyCodes`. Mailpit catches it locally (`http://127.0.0.1:54424`); hosted, Brevo sends it from `hello.aabv21@gmail.com` |
| `verifyOtp({ email, token, type: 'recovery' })`, then `updateUser({ password })` | `emailAuth.ts` | The reset's second step; a failed update signs out locally |
| `getUser()`, else `getSession()` offline | `accountSecurity.ts` `loadSecurityState` | Profile's "Sign-in and security": the identities (an `email` one may change its password and email) and `new_email` (a change waiting for its code) |
| `updateUser({ password })`, then `reauthenticate()` and `updateUser({ password, nonce })` | `accountSecurity.ts` | "Change password". `reauthentication_needed` only with "Secure password change" on (local `secure_password_change = false`) and a session over 24 h old; the code uses `supabase/templates/reauthentication.html`. `same_password` → `auth.error.samePassword` |
| `updateUser({ email })`, then `verifyOtp({ email, token, type: 'email_change' })` | `accountSecurity.ts` | "Change email", offered only while `email_change_enabled` answers true. A code goes to the new address and, with `double_confirm_changes` ("Secure email change"), one to the current one (`supabase/templates/email_change.html`); each is tried against the new address, then the current one. Done once the answer's user has the new email; with both required (locally, since confirmations are on, and hosted with both settings on), the first leaves the other due. While Auth auto-confirms, either code alone finishes it. `email_exists` → `auth.error.emailInUse`; `over_email_send_rate_limit` → `rateLimited` inside the resend window, `tooManyCodes` at the hourly cap |
| `signOut()` / `signOut({ scope: 'local' })` | `emailAuth.ts` (through `authService.ts`, used by `useSignOut.ts`) | Offline falls back to a local sign-out |
| `signInWithIdToken({ provider: 'apple', token, nonce })` | `socialAuth.ts` | iOS only; the raw nonce is sent, its SHA-256 went to Apple |
| `signInWithOAuth({ provider: 'apple', options: { redirectTo: 'dressingroom://auth/apple', skipBrowserRedirect: true } })`, then `exchangeCodeForSession(code, { flowId })` | `appleWebAuth.ts` | Android only, while `apple_web_sign_in` is on. The client's flow type is PKCE (`src/lib/authFlow.ts`), so the first only builds `/authorize`'s URL with a code challenge, opened in a browser tab (`expo-web-browser`); Auth's callback redirects to the app with a one-time code (5 minutes, this phone's verifier only), and the exchange answers the session with Apple's `provider_refresh_token`, which goes to `apple-token`. An error in the redirect or no code → `auth.error.appleIncomplete`; a closed tab → `auth.error.cancelled` |
| `signInWithIdToken({ provider: 'google', token })` | `socialAuth.ts` | No nonce, so `skip_nonce_check` is on (see [`red-team.md`](red-team.md#parked)) |
| `getSession()` | `queueSteps.ts`, `accountClient.ts` | The session check before a queued step or a deletion |
| `getUser(token)` | `accountClient.ts` | `user_not_found` proves a deletion; never refreshes |

### The captcha token

With CAPTCHA on in the hosted Auth (Attack Protection), GoTrue checks a Turnstile token on `/signup`
(anonymous sign-ins too), `/token?grant_type=password`, `/otp`, `/magiclink`, `/recover`, `/resend` and
`/sso`, and not on the `id_token`, `pkce` or `refresh_token` grants (Android's Apple code exchange is the `pkce` one), `/verify`, `/authorize`, `/user`
or `/reauthenticate` (`internal/api/api.go` and `middleware.go` in `github.com/supabase/auth`; the
docs name only sign-in, sign-up and password reset). So of the calls above, `signUp`,
`signInWithPassword`, `resetPasswordForEmail` and `resend` carry one; the Apple and Google sign-ins, the
code checks, refreshing a session and the account changes don't. A missing or refused token answers `400`
with code `captcha_failed` (an older release answered a missing one with a `500` "captcha
verification process failed"); both read as `auth.error.captcha`, and the app re-reads
`public_app_config` once, shows the check and retries once
([`app.md`](app.md#the-sign-in-check-srcauthcaptcha)). With CAPTCHA off, as locally, a token is
ignored. GoTrue sends the token to Cloudflare's `siteverify` with the caller's IP.

The functions also call Auth: `GET /auth/v1/user` with the caller's token (`delete-account`), and the
admin API with the service role (`GET` and `DELETE /auth/v1/admin/users/{uid}`, in `apple-token` and
`delete-account`).

## Server-started work

| Job | Schedule | What it calls |
| --- | --- | --- |
| Extraction trigger | After each garment insert | `garments_request_extraction` → `net.http_post` (5 s) to `extract-attributes`, URL and secret from the Vault; nothing when either is missing |
| `prune-expired-caches` | `pg_cron`, daily at 04:00 UTC | `public.prune_expired_caches()`, which deletes cache rows past their lifetime, and crash reports and drop counts over 30 days old ([`database.md`](database.md)) |
| `weekly-summary` | `pg_cron`, Sundays at 13:00 UTC (`0 13 * * 0`) | `public.request_weekly_summary()` → `net.http_post` (30 s) to `weekly-summary`, URL and secret from the Vault (`weekly_summary_url`, `weekly_summary_secret`); nothing when either is missing |
| `poll-cleanup` | `pg_cron`, daily at 04:10 UTC (`10 4 * * *`) | `public.poll_cleanup()`, which deletes the votes of polls over 7 days past their expiry and the salts before today (UTC), drops the vote salt of every poll that ended, then `net.http_post` (30 s) to `poll-sweep`, URL and secret from the Vault (`poll_sweep_url`, `poll_sweep_secret`); nothing sent when either is missing ([`database.md`](database.md#polls-by-link)) |
| Keep-alive | GitHub Actions, daily at 14:23 UTC (`23 14 * * *`), and by hand | `POST rpc/keep_alive` with the anon key, from the repository variables `SUPABASE_URL` and `SUPABASE_ANON_KEY`; GitHub stops it after 60 days without repo activity |
| Backup | launchd on the owner's Mac, daily at 03:30 local time | `pnpm backup`: two `supabase db dump` runs and every Storage object ([`owner-runbook.md`](owner-runbook.md#7-backups)) |

## Outside providers and their local mocks

Only the Edge Functions call them. Locally every base URL points at a mock on the host
(`http://host.docker.internal:<port>`), set in `supabase/config.toml`'s `[edge_runtime.secrets]`;
hosted, the URLs stay unset and default to the real hosts.

| Provider | Endpoint | Default host | Local mock |
| --- | --- | --- | --- |
| Anthropic (Claude Haiku 5.5) | `POST /v1/messages` | `https://api.anthropic.com` | `integration/mockAnthropic.ts`, port 54499 |
| TypeSafe (Jev) | `POST /v1/systemone` | `https://api.typesafe.ai` | `integration/mockServices.ts`, port 54498 |
| Open-Meteo forecast (current and daily) | `GET /v1/forecast` | `https://api.open-meteo.com` | `mockServices.ts`, 54498 |
| Open-Meteo geocoding | `GET /v1/search` | `https://geocoding-api.open-meteo.com` | `mockServices.ts`, 54498 |
| Apple | `POST /auth/token` (the code exchange and the refresh-token check), `POST /auth/revoke` | `https://appleid.apple.com` | `mockServices.ts`, 54498 |
| Expo push service | `POST /--/api/v2/push/send` (`EXPO_PUSH_URL`; `Authorization: Bearer <EXPO_ACCESS_TOKEN>` only when Expo's enhanced push security is on) | `https://exp.host/--/api/v2/push/send` | `mockServices.ts`, 54498 |
| Brevo (Auth's SMTP) | SMTP `smtp-relay.brevo.com:587` | hosted Auth only | Mailpit, port 54424 |
| Cloudflare Turnstile (Auth's CAPTCHA) | `POST /turnstile/v0/siteverify` | `https://challenges.cloudflare.com`, hosted Auth only while CAPTCHA is on | none: CAPTCHA stays off locally; a manual check uses Cloudflare's test keys ([`testing.md`](testing.md#the-sign-in-check-by-hand-cloudflares-test-keys)) |
| Cloudflare Turnstile (a poll vote) | `POST /turnstile/v0/siteverify` (form: `secret`, `response`), from `poll-public` (`_shared/turnstile.ts`); the answer must say `success` for the action `poll_vote` | `https://challenges.cloudflare.com` (fixed, no variable), only while `TURNSTILE_SECRET_KEY` and `captcha_site_key` are both set | none: `TURNSTILE_SECRET_KEY` stays unset locally, so votes skip the check; the handler tests fake the call |

How to run the mocks: [`local-stack.md`](local-stack.md#mocks).

While `captcha_site_key` is set, the sign-in sheet's WebView also loads `web/captcha.html` from
**GitHub Pages** and Turnstile's widget from **`challenges.cloudflare.com`** ([above](#the-captcha-token)).
A poll's link opens `web/poll/` from GitHub Pages in the voter's own browser, which calls `poll-public`
and, while the vote check is on, loads the same widget ([`poll-public`](#poll-public)).

Besides Supabase and that check, the app calls one outside service: **EAS Update**
(`https://u.expo.dev/<extra.eas.projectId>`), through `expo-updates` in a release build only (off in
dev builds, so it has no local mock). It asks for the newest update on its build's channel and
runtime version, at launch and back in the foreground at most every 30 minutes
([`app.md`](app.md#updates-and-the-minimum-version)); updates are published with `eas update`
([`owner-runbook.md`](owner-runbook.md#shipping-a-js-only-fix)).

## How the app maps errors

`src/outfits/aiClient.ts` turns a function failure into an `AiError` the screens translate:

| Function answer | `AiError` |
| --- | --- |
| 404 | `not_found` |
| 422 | `incomplete` |
| 429 | `over_quota` |
| 503 | `unavailable` |
| Any other HTTP status (400, 401, 413, 500…) or an empty body | `unknown` |
| `FunctionsFetchError` or `TypeError` (no answer, a timeout) | `network` |

The status is read off the error's `context` whatever its class: on a phone the client's fetch is Expo's, whose
answer (`FetchResponse`) isn't the global `Response`.

`src/account/accountClient.ts` maps to `network` | `unknown` | `reauth` (a 401 Auth doesn't explain
as a deleted user, or no session).

`src/polls/pollRepository.ts` maps `poll-create`'s answer to a `CreatePollError`: 403 → `disabled`, 409 →
`images_missing` (a `conflict` too, since the app reads only the status), 429 →
`over_quota`, any 5xx → `server`, any other status or an answer of another shape → `unknown`, and no answer →
`network`. Its `uploadPollImages` answers `refused` for a 4xx from Storage, which `createPoll` reports as
`upload_refused`, and `network` for no answer or a 5xx. `network` and `server` leave it unclear whether the
poll was made, so the create screen keeps the poll id for a retry, which looks the poll up first. `createPoll`
keeps the uploaded images after `poll-create`'s `network` or `server`, since the poll may exist; a failed
upload, or any other refusal, takes them back down ([`app.md`](app.md#polls-srcpolls)). The repositories map
write results through
`src/lib/requestResult.ts`'s `runRequest` to `network` | `invalid` | `unknown`.

## Changing an endpoint

1. Change the handler and its `handler.test.ts`; keep `index.ts` Deno-only and the logic in
   `handler.ts`.
2. If the response shape changes, update the exported type; `src/outfits/types.ts` re-exports it,
   so the app's typecheck follows. Bump the function's `CACHE_VERSION` when cached results change.
3. Update the app's caller and its error mapping (`aiClient.ts` or `accountClient.ts`) and tests.
4. A new function needs its `[functions.<name>]` section in `supabase/config.toml`
   (`gateway.test.ts` checks it) and its integration test.
5. A table, RPC or grant change is a new migration, `pnpm db:types` and pgTAP
   ([`database.md`](database.md#how-to-add-a-migration)).
6. Update this file, [`ai.md`](ai.md) for prompts or costs, and [`architecture.md`](architecture.md)
   for a changed lifecycle.
7. Old app builds keep calling the old contract: accept the old request (as `for-you` does for a
   missing `date`) until every installed build sends the new one.
