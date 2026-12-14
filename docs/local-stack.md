# The local stack

The local backend is Supabase in Docker (via OrbStack), driven only through the `supabase` npm
devDependency (`pnpm exec supabase …` or the `db:*` scripts), never a global or Homebrew install.
Nothing local reaches a real AI, weather or Apple API: every outside call goes to a mock on the host.

## Commands

- `pnpm db:start`: starts the stack (Postgres, Auth, REST, Storage, Studio, Mailpit, Edge Runtime)
  through `scripts/db-start.ts`, which first generates the local Apple test key (see
  [Mock Apple](#mock-apple)). The first run pulls Docker images and can take minutes.
- `pnpm db:start:ci`: the lean stack CI starts (Postgres, Auth, REST, Storage, Kong, postgres-meta,
  Mailpit, Edge Runtime), without Studio, Realtime, analytics or the image proxy.
- `pnpm db:reset`: recreates the database from `supabase/migrations/` and `supabase/seed.sql`.
- `pnpm db:test`: the pgTAP suite under `supabase/tests/` ([`testing.md`](testing.md#pgtap-supabaseteststestsql)).
- `pnpm db:types`: regenerates `src/lib/database.types.ts`; commit it with the migration that
  changed it.
- `pnpm env:local`: writes `.env.local` (gitignored) from `supabase status -o env`: the app's
  `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` and
  `SUPABASE_DB_URL` for scripts and integration tests only. It writes only those four keys, in that
  order, and keeps every other line, so the Google client ids copied from `.env.example` survive.
- `pnpm db:stop`: stops the stack. Leave it stopped when you're done.
- A new function folder (or a new `[functions.<name>]` section) is served only after a restart:
  the Edge Runtime reads its function list when the stack starts, so `pnpm db:stop && pnpm db:start`
  (the database keeps its data). Until then the gateway answers "Function not found". An edited
  function can also keep serving its old code until then (seen with `apple-token`), so restart before
  an integration run that must exercise an edit.

## Ports and endpoints

The stack uses its own port block, 54420–54429 (`supabase/config.toml`):

| Service | Address |
| --- | --- |
| API gateway (REST, Auth, Storage, functions) | `http://127.0.0.1:54421` |
| Postgres | `127.0.0.1:54422` (user and password `postgres`) |
| Studio | `http://127.0.0.1:54423` |
| Mailpit | `http://127.0.0.1:54424` |
| The poll page, served from `web/` by hand ([below](#the-poll-page)) | `http://127.0.0.1:54497` on the host |
| Mock Jev, Open-Meteo, Apple and Expo push | `54498` on the host |
| Mock Claude | `54499` on the host |

The Edge Runtime serves every function at `http://127.0.0.1:54421/functions/v1/<name>` and reloads
on file changes; its logs are in `docker logs supabase_edge_runtime_dressing-room-app`. A new
function directory is only found at start: until `pnpm db:stop && pnpm db:start`, it answers 404
`Function not found`.

## Auth and email

- Mailpit catches local email (sign-up codes and every other code) instead of sending it
  ([`testing.md`](testing.md#reading-codes-from-mailpit)).
- Email confirmation is on (`[auth.email] enable_confirmations = true`), as the hosted project will
  be: a sign-up gets no session until its 6-digit code (`{{ .Token }}` in
  `supabase/templates/confirmation.html`) is entered on the app's code screen. Read it at
  `http://127.0.0.1:54424`. `[auth.sms] enable_confirmations` is on too, though SMS is off: while either
  auto-confirms, Auth answers a sign-up for an already confirmed email "already registered" instead of
  the answer a new address gets ([`api.md`](api.md#auth-calls-the-app-makes)). The users the integration
  tests make with `createUser` (the admin API, `email_confirm: true`) are confirmed already, and pgTAP's
  rows in `auth.users` never sign in.
- Password reset uses a 6-digit code (`recovery.html`), not a link, and so do sign-up
  (`confirmation.html`), an email change (`email_change.html`, one code to each address with
  `double_confirm_changes`) and a password change's reauthentication (`reauthentication.html`).
  `config.toml` points Auth at all four; a template or Auth setting change needs
  `pnpm db:stop && pnpm db:start`. For about ten seconds after a start, Auth can't fetch the templates
  yet (from the stack's own gateway) and sends its default emails, a link with no code: give it a moment,
  or `pnpm db:reset`, before `pnpm test:int`. Since Auth doesn't auto-confirm, an email change needs both codes,
  as the hosted gate wants. `app_config.email_change_enabled` stays false here too and Profile shows no
  "Change email"; to try the screen, `update app_config set email_change_enabled = true;` in Studio
  (`pnpm db:reset` turns it off again).
- Passwords need at least 8 characters on the server too (`minimum_password_length`); the hosted
  project mirrors it.
- CAPTCHA stays off (`[auth.captcha]` commented out in `config.toml`) and `app_config.captcha_site_key`
  null, so the sign-in screens show no check and send no token, as the Maestro flows expect. GoTrue
  would ask Cloudflare's `siteverify` about every token, so there is no mock; a manual check with
  Cloudflare's test keys is in [`testing.md`](testing.md#the-sign-in-check-by-hand-cloudflares-test-keys).
- GoTrue answers `over_email_send_rate_limit` both inside an address's resend window and at the
  project-wide hourly cap (`[auth.rate_limit].email_sent`, 2 locally; 30 an hour hosted,
  [`owner-runbook.md`](owner-runbook.md#3-secrets-keys-and-spend-caps)); `requestPasswordReset`
  reads the window as sent and the cap as "Too many codes sent", sign-up reads the cap as "Too
  many emails sent", and "Send a new code" the window as sent and the cap as "Too many emails sent".
  Locally the cap never applies: without `[auth.email.smtp]` the CLI ignores `email_sent` and gives
  GoTrue 360000 an hour. The per-address window is `max_frequency`, 1 s here (so tests can ask again)
  and 60 s hosted.

## Function secrets

The local secrets are literal, local-only values in `supabase/config.toml`'s
`[edge_runtime.secrets]` (`EXTRACT_WEBHOOK_SECRET`, `WEEKLY_SUMMARY_SECRET`, `ANTHROPIC_API_KEY`,
`ANTHROPIC_BASE_URL`, `TYPESAFE_API_KEY`, `TYPESAFE_BASE_URL`, `OPEN_METEO_URL`,
`OPEN_METEO_GEOCODING_URL`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_CLIENT_ID`, `APPLE_SERVICES_ID`, `APPLE_BASE_URL`,
`EXPO_PUSH_URL`, `POLL_LOCAL_ORIGIN`, `POLL_SWEEP_SECRET`; `APPLE_PRIVATE_KEY` comes from the environment;
`EXPO_ACCESS_TOKEN` and `TURNSTILE_SECRET_KEY` stay unset). They apply when the stack starts, so restart it after changing them.
`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected by the runtime.

- `POLL_LOCAL_ORIGIN = "http://127.0.0.1:54497"` lets `poll-public` answer the poll page served from the host
  ([below](#the-poll-page)) besides `https://aabv21.github.io`. The function honors it only when it is a loopback
  origin (`http://127.0.0.1` or `http://localhost` with a port), so the value can't admit a real site even if it
  reached a hosted project.
- `POLL_SWEEP_SECRET = "local-only-not-a-secret"` is the `x-webhook-secret` `poll-sweep` checks; it matches the
  `poll_sweep_secret` Vault secret `seed.sql` creates ([below](#the-vault-secrets)).
- Without `TURNSTILE_SECRET_KEY`, `poll-public` never checks a vote with Cloudflare, whatever
  `app_config.captcha_site_key` holds.

Those values must never reach the hosted project: `supabase secrets set` run from this repo can push
them too. Hosted secrets are set from an empty directory
([`owner-runbook.md`](owner-runbook.md#setting-a-hosted-secret)).

`rate-outfit`, `lucky-list`, `for-you`, `trip-plan`, `buy-check`, `detect-garments`, `resale-draft`, `stylist`,
`import-link`, `push-claim`, `apple-token`, `delete-account`, `export-data` and `poll-create` run with
`verify_jwt = true`: the anon key passes the gateway but has no user, and the function answers 401.
`extract-attributes`, `weekly-summary`, `poll-sweep`, `push-unregister` and `poll-public` run with
`verify_jwt = false`: the first three check their own secret, `push-unregister` the phone's device secret, and
`poll-public` reads no caller at all, only the link's token in the body.

## The Vault secrets

The garments insert trigger reads the function URL and webhook secret from the Vault secrets
`extract_attributes_url` and `extract_webhook_secret`, which `supabase/seed.sql` creates on every
`pnpm db:reset`. The URL uses Kong's container name, since pg_net runs inside the db container
([`database.md`](database.md#extraction-trigger)).

The weekly-summary job reads `weekly_summary_url` and `weekly_summary_secret` the same way (seeded
too; the secret matches `WEEKLY_SUMMARY_SECRET`). The job only fires on Sundays at 13:00 UTC; to run
it by hand, `select public.request_weekly_summary();` in Studio's SQL editor
([`database.md`](database.md#push-notifications)).

The `poll-cleanup` job reads `poll_sweep_url` and `poll_sweep_secret` the same way (seeded too; the secret
matches `POLL_SWEEP_SECRET`). It runs daily at 04:10 UTC; to run it by hand, `select public.poll_cleanup();` in
Studio's SQL editor deletes the votes of polls over 7 days past their expiry and every salt before today (UTC),
drops the vote salt of every poll that ended, then asks `poll-sweep` to remove those polls' images and rows
([`database.md`](database.md#publicpolls)).

## The poll page

`web/poll/index.html`, the page a poll's link opens, is a static file GitHub Pages serves; locally nothing serves
it until you do:

```bash
python3 -m http.server 54497 --bind 127.0.0.1 --directory web
```

Then open `http://127.0.0.1:54497/poll/#<token>`. Served over http from `127.0.0.1` or `localhost`, the page
calls the local stack (`http://127.0.0.1:54421`) instead of the hosted project, and its CSP allows both. Use
`127.0.0.1`, not `localhost`: `poll-public` answers only the origin `POLL_LOCAL_ORIGIN` names, exactly, so the page
at `http://localhost:54497` gets a 403.

- **Polls are off** here as on a new hosted project: `app_config.polls` is false, so the Saved segment shows no
  poll entry, `poll-create` answers 403 and `poll-public` 404. To try them, `update app_config set polls = true;`
  in Studio's SQL editor (`pnpm db:reset` turns it off again); `integration/polls.int.test.ts` turns it on for its
  run and off after.
- **The token** comes from a poll made in a dev build pointed at the local stack: its share text links to the
  GitHub Pages page, which calls the hosted project, so open the local page with the same token after `#`.
- **Images** are signed by the function with the Edge Runtime's internal `SUPABASE_URL` (`http://kong:8000`); the
  page keeps only the signed Storage path and loads it from its own API origin.
- **Votes** carry no `cf-connecting-ip` locally (no Cloudflare in front of Kong), so every local vote counts in the
  one shared `unknown` bucket: a fourth vote on a poll answers `network_limit`, and the 31st in an hour across polls
  `rate_limited`, whoever casts them; `poll-public`'s log shows `ip: "none"` (and `captcha: "off"`, below). The
  integration suite sends
  the header itself to stand in for Cloudflare ([`testing.md`](testing.md#integration)).
- **No Turnstile check**: `TURNSTILE_SECRET_KEY` stays unset and there is no mock, since `siteverify`'s URL is fixed
  in `_shared/turnstile.ts`; the unit tests pin the check with a fake `fetch`.
- **CORS differs from the hosted gateway.** The local Kong's CORS plugin answers every preflight itself and adds
  `access-control-allow-origin: *` to every function's answer; the hosted gateway passes on `poll-public`'s own
  headers, which name only the page's origin. So a local browser check proves nothing about CORS: the
  function's own answer is read straight from the Edge Runtime by the integration suite (`edgeRuntimeCall`,
  [`testing.md`](testing.md#integration)). A wrong origin still gets the function's 403 through Kong.

## Cache cleanup

The migrations enable `pg_cron` and schedule `prune-expired-caches` daily at 04:00 UTC. The
lifetimes follow `_shared/resultCache.ts`'s `DEGRADED_TTL_MS` and For you's `FOR_YOU_TTL_MS`; change
the function in a new migration if either changes ([`database.md`](database.md)).

## Mocks

Every outside base URL in `[edge_runtime.secrets]` points at `http://host.docker.internal:<port>`,
where a mock on the host answers. `import-link` is the exception, by design: it fetches whatever
public https page it's given and refuses `host.docker.internal` (an internal name) and any private
address, so it has no mock; its integration suite uses public DNS and `example.com`
([`testing.md`](testing.md#integration)). Endpoints and hosted defaults are in
[`api.md`](api.md#outside-providers-and-their-local-mocks).

### Mock Claude

`integration/mockAnthropic.ts`: `startMockAnthropic(port = 54499)` serves `POST /v1/messages` on
`0.0.0.0`. `respondWith({ status, body })` (with an optional `delayMs`) or `respondWith({ hang: true })`
sets the reply for every following call; `respondWithSequence([...])` answers the next calls in order
first (a tool round, then the answer); `respondWhen(test, reply)` answers every call whose parsed body
passes `test` ahead of both (`isDetectionRequest` picks `detect-garments`' calls, whose schema asks for
`garments`); `calls()` counts the calls and `requests()` returns their parsed bodies; `close()` also drops
hung connections. Replies reuse the recorded fixtures in `supabase/functions/_shared/__tests__/fixtures/`.
`extraction.int.test.ts`, `outfits.int.test.ts`, `buyCheck.int.test.ts`, `detectGarments.int.test.ts` and
`stylist.int.test.ts` start it. With no mock running, extraction ends `failed`, and "Several from one
photo" falls back to boxes drawn by hand. For a manual check in the simulator:

```bash
node integration/mockAnthropic.ts --serve <fixture>   # answers every call with claude-<fixture>.json (ok, low-confidence, …)
node integration/mockAnthropic.ts --serve ok --detect detection   # and detect-garments' calls with claude-detection.json's three boxes
```

### Mock Jev and Open-Meteo

`integration/mockServices.ts`: `startMockServices(port = 54498)` serves `POST /v1/systemone` (Jev),
`GET /v1/forecast` and `GET /v1/search` (geocoding) on `0.0.0.0`; `TYPESAFE_API_KEY` is a
placeholder. `jev(next)`, `forecast(next)` and `geocode(next)` set each route's reply (`MockReply`);
`jev` also takes a function of the request body, and `jevAnswers(request, level)` builds a
well-formed answer to every question (each Score at `level` of its range, so the composite is
`round(100 · level)`; each Noul at 0.02; each Choice `none`). `calls(path)` counts calls. Until set,
Jev answers every Score at its best level, the forecast is `MILD_FORECAST` (a dry 19 °C day) and
geocoding finds Madrid. `MILD_FORECAST` has no daily dates, so `trip-plan` reads it as no forecast
(every day without weather); `dailyForecast(from, days, max?, min?)` builds the daily block it reads
(`trip.int.test.ts` sets it). With no mock running, `rate-outfit` falls back to Claude and the weather is
unknown. For a manual check:

```bash
node integration/mockServices.ts --serve [--level <0..1> | --weak <category>] [--temp <°C>]
```

`--level` sets every Jev answer (default 1). `--weak` scores outfits holding that category low and
names it the weakest piece, so the rating offers a swap (what `pnpm e2e` uses); it refuses
`--level`. `--temp` makes a clear, dry day around that temperature.

### Mock Apple

`APPLE_BASE_URL` points at port 54498 too, where `mockServices.ts` serves Apple's `POST /auth/token`
and `POST /auth/revoke` while `account.int.test.ts` and `appleWeb.int.test.ts` run. Its `/auth/token`
answers a code exchange with a refresh token and an id_token named after the code, and a `refresh_token`
grant (Android's web path) with an id_token for the same Apple user, but only for a token it handed out;
anything else gets Apple's `400 invalid_grant`. The local team, key, client id and Services ID
(`APPLE_SERVICES_ID`, distinct from the client id so the tests can tell which one signed a call) are made
up. No key is committed: `config.toml` reads `APPLE_PRIVATE_KEY = "env(LOCAL_APPLE_PRIVATE_KEY)"`,
and `scripts/db-start.ts` generates a P-256 key into gitignored `supabase/.temp/apple-test-key.pem`
when it's missing (kept across restarts, never registered with Apple) and passes it to
`supabase start`; `account.int.test.ts` reads the same file. A bare `pnpm exec supabase start`
leaves the key unset, so `apple-token` answers `skipped` and deletion skips the revoke, as on a
hosted project without the secrets. With no mock running, `apple-token` answers `exchange_failed`
and deletion logs `revoke_failed` and goes on.

### Mock Expo push

`EXPO_PUSH_URL` points at port 54498 too, where `mockServices.ts` serves `POST /--/api/v2/push/send`
(`EXPO_PUSH_PATH`): it records every message (`pushes()`) and answers an `ok` ticket per message
until `expoPush(next)` sets a reply computed from the messages (`null` restores the default), for
example `DeviceNotRegistered` tickets. `push.int.test.ts` starts it. With no mock running, the push
send fails, which `extract-attributes` logs as `push: 'failed'` and goes on.

### Logs

Function logs (one line per call) are in `docker logs supabase_edge_runtime_dressing-room-app`;
pg_net's view of each call is in `net._http_response` (a `timed_out` row is expected when Claude
hangs, since pg_net stops waiting after 5 s while the function carries on).
