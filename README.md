# Dressing Room

**Demo**

A digital closet and AI outfit rater for iPhone and Android: photograph your clothes once, then get a daily outfit, a score for any outfit you build, and ideas for what's missing, in English or Spanish. Built with Expo and Supabase.

<table>
  <tr>
    <td><img src="docs/screenshots/today-en.png" width="200" alt="Today: the day's weather, occasion chips and a feeling-lucky outfit with Another and I'll wear it"></td>
    <td><img src="docs/screenshots/rate-en.png" width="200" alt="The rating: an 80% score ring labeled Looks good, the AI's confidence, two reasons and the outfit's three pieces"></td>
    <td><img src="docs/screenshots/stats-es.png" width="200" alt="Estadísticas in Spanish: KPI tiles, the most-worn bars and the closet's color mix"></td>
    <td><img src="docs/screenshots/for-you-es.png" width="200" alt="Para ti in Spanish: staple ideas with how many new outfits each opens and a Buscar en tiendas button"></td>
  </tr>
</table>

<details>
<summary>All screenshots, English and Spanish (iOS simulator, fictional closet)</summary>

| Screen | English | Spanish |
| --- | --- | --- |
| Today | ![Today in English](docs/screenshots/today-en.png) | ![Today in Spanish](docs/screenshots/today-es.png) |
| Closet | ![The closet grid in English](docs/screenshots/closet-en.png) | ![The closet grid in Spanish](docs/screenshots/closet-es.png) |
| Stats | ![Stats in English](docs/screenshots/stats-en.png) | ![Stats in Spanish](docs/screenshots/stats-es.png) |
| Diary | ![The diary calendar in English](docs/screenshots/diary-en.png) | ![The diary calendar in Spanish](docs/screenshots/diary-es.png) |
| Build | ![Build in English](docs/screenshots/build-en.png) | ![Build in Spanish](docs/screenshots/build-es.png) |
| Rating | ![The rating in English](docs/screenshots/rate-en.png) | ![The rating in Spanish](docs/screenshots/rate-es.png) |
| For you | ![For you in English](docs/screenshots/for-you-en.png) | ![For you in Spanish](docs/screenshots/for-you-es.png) |
| Profile | ![Profile in English](docs/screenshots/profile-en.png) | ![Profile in Spanish](docs/screenshots/profile-es.png) |

The screenshots come from the local stack with the mock Jev and Open-Meteo (every outfit scores 80, 14 °C and sunny) and two fictional `@example.com` accounts, one per language, whose closet is drawn shapes, not photos.

</details>

## What works now

- Expo Router app (SDK 58) with strict TypeScript, lint, and tests.
- Five tabs (Today, Closet, Build, For you, Profile) behind a custom floating glass tab bar: liquid glass on iOS 26+, a blurred frosted capsule on older iOS, and a frosted fill on Android.
- English and Spanish UI, picked from the device language (anything else falls back to English), with an in-app override.
- Accounts: email/password sign-up and sign-in, Sign in with Google and Sign in with Apple (iOS natively; on Android through Apple's page in a browser tab, built and off until the owner's Apple account exists), and a 6-digit password-reset code sent by email. A new email account confirms its address with a 6-digit code (on locally; off on the hosted project until the owner turns "Confirm email" on), on a screen that never claims a code was sent to an address that already has an account, with "Send a new code" once a minute. A Cloudflare Turnstile check (a sheet before the password sign-in, the sign-up, each new sign-up code and each reset code) is built and off until the owner sets its site key; Google and Apple never show it. Signed in, an email account changes its password (typed twice; a 6-digit code first when the project asks to confirm it's you) or, once the owner has turned it on after checking the hosted Auth settings, its email (a 6-digit code to the new address, and to the current one when the account requires both) from Profile's "Sign-in and security"; a Google or Apple account is told those are managed there.
- A three-step onboarding flow (clothing type, body measurements, style and occasions) with a skip action on all but the first step, backed by a Postgres profile row protected by row-level security.
- An editable Profile tab (clothing, body, style sections) sharing its form with onboarding, plus the language override, sign-out and a Privacy section: body data is visible only to you and the AI only gets ranges; "Export my data" shares a ZIP of your profile, garments, outfits, wears, plans, saved trips, wishlist, challenges, polls and notification choices, with every photo as a file (the JSON alone, with one-hour photo links, if a photo can't be saved); "Import a closet" rebuilds a closet from that ZIP in the signed-in account, under new ids, with no AI use, and picks up where it stopped if it's cut off; "Delete account" (two confirms) removes your photos, revokes Sign in with Apple (once the owner sets the Apple key) and deletes your account and every row, then clears this phone's copy of your data (its saved data, data exports and cached photos) and signs you out. If the answer is lost, uploads stay paused and the app checks at the next launch whether the account is gone; it never deletes without your tap.
- A Closet tab with a virtualized three-column grid (FlashList + expo-image), a "Your first outfit" goal card (top, bottom and shoes, or a dress and shoes); the burst camera can undo its last photo, the upload tile says when it is waiting for the internet, and Review confirms every garment the AI was sure of in one tap and slot filter chips.
- Find and act on many: search the closet by what the app shows (category, color, material, pattern, season, occasion, status) or your own brand and notes, in any case, with or without accents, sort it six ways (newest, oldest, most worn, longest unworn, by color, by category; remembered per account), and select several garments with a long press or "Select" to mark them in the laundry, available or lent, take them out of or back into suggestions, donate them (with Undo) or delete them.
- Laundry: every wear counts toward a garment's wash; once a piece reaches its type's wears before washing (tops and dresses 2, bottoms 4, outerwear 8, shoes and accessories never; change them in Profile, or turn the automatic move off), it goes to the laundry on its own, and the first time a note explains it with an Undo. "Laundry day" in the closet (and on Today when the laundry is why there's no outfit) puts what's clean back in one tap or one by one; Today keeps showing the outfit you just wore until the app restarts or the occasion changes.
- Stats (Closet tab): week, month or 6 months of how much of your closet you wear, outfits logged, the average outfit score and your challenge's progress; what you wear most, your colors (tap one to filter the closet), the closet balance with how many more outfits one piece would open, and what you haven't worn in 6 months, with "Suggest tomorrow" (in tomorrow's suggestions) and "Donate" (with Undo); donated pieces are listed apart, to restore or delete for good. A recap of the last month, the current one or the year shows what you wore most, how much of your closet you wore and a piece you rediscovered, and shares it as an image without prices.
- Challenges (from APK 1.4.0, through Stats' fourth tile), in place of a streak: one goal at a time over this week, this month or days you pick, from eight kinds (outfit days, forgotten pieces, no repeats, every pair of shoes, favorites again, let go, color mix, a share of the closet), with a goal stepper, pause and resume (the rested days move the end), and a calm completion or wrap-up. Missing a day costs nothing and nothing nags: progress is computed on the phone from the same wears Stats reads, and only the choice is stored.
- Diary (Closet tab): a month calendar with each worn day's outfit; tap a day for its pieces, occasion and score, or delete a wear. "Add a past day" logs an outfit for any of the last 30 days, and each entry can take one outfit photo (camera or gallery), opened larger, replaced or removed; deleting the entry deletes it.
- Saved (Closet tab): the outfits you saved from a rating, newest first, with an optional name (set when saving or with Rename), the date, the occasion and the score; filter them by occasion, rate one again, wear it (with Undo) or delete it. Readable offline; the newest 200 are listed.
- "Which one do I wear?" (Saved, from APK 1.4.0; built and off until the owner publishes the page): pick 2 to 4 saved outfits, one of five fixed questions and 3, 24 or 72 hours, check every card friends will get on a preview, and share a link. Friends open it in any browser and vote anonymously, with no account and no app; they see the outfits as cards of each piece's photo as you saved it (cut out, or with the background it kept, which can show you; never a diary photo or a selfie) and the counts only after voting. The app shows the votes as they come in, and you can close the poll early or delete it; 7 days after it ends, its votes and images are deleted. The link's token is stored only as a hash, so it can be shared again only from the phone that made it, and a voter's IP address is never stored (5 polls a day, no AI).
- Adding clothes: a burst camera (one garment per shot, no forms) and a gallery multi-select. Each photo goes through a queue kept on the phone: on-device background removal (iOS Vision, Android ML Kit), a resized WebP and thumbnail, then an upload to private storage. The queue resumes after the app is closed or offline, without losing or duplicating a photo. A photo editor crops the camera's last shot before it's added, or a garment's stored photo later ("Edit photo"), with corner and edge handles, pinch to zoom and screen-reader steps, and from APK 1.4.0 fixes its light: warmth, tint, exposure and auto white balance, in our own native module.
- Several from one photo ("Add from…" in the closet, from APK 1.4.0): one mirror selfie, outfit photo or flat lay, from the camera or the library, becomes several garments. Claude proposes a box per piece (10 photos a day); you untick, adjust or draw boxes (by hand when it's offline, over the limit or finds nothing), and each kept piece is cropped on the phone and queued like any photo, keeping its background unless you turn the cut-out on. The photo itself is never stored. `pnpm calibrate detect-collect|detect-eval` scores the boxes against hand-labeled photos.
- More ways to add ("Add from…" in the closet): a store link, whose page the server reads without AI (the product photo, price, currency, brand and name, filled in on the new garment; 20 links a day, every page and its photo fetched through an SSRF guard, nothing stored), a screenshot picked and cropped in one step, and on Android sharing a link or an image from a browser, a store's app or the gallery to Dressing Room (a shared photo is shown first and added only on a tap; a shared link waits for "Find it"). Each one goes through the same queue and AI reading as a photo; a link that can't be read says why and offers a screenshot instead.
- AI attributes: inserting a garment triggers an Edge Function that asks Claude for its category, colors, pattern, material, formality, seasons, warmth, fit and occasions (100 reads per user per day). Locally a mock Claude answers; nothing calls the real API until the owner sets the hosted keys.
- A review queue ("1 of 3") that asks only what the AI doubted, as quick choices, and shows the rest confirmed. Once the closet makes an outfit, the end of the queue (and a one-time note in the closet) points to Today.
- Garment detail: edit any attribute, its brand, size and your notes, set it as available, in the laundry or lent out, turn "Use in suggestions" off or on, replace its photo, or delete it (its photos are removed from storage too). Its history shows when it was last worn, how often this month and in all, its latest diary days and the planned and saved outfits it's in, each a tap away.
- Today: the day's weather for your city, an optional occasion, and a "feeling lucky" outfit from your closet (ranked by the Jev rating model, skipping what you wore this week and favoring pieces you wear least) with "Another", "I'll wear it", which logs the wear and bumps each piece's wear count, and "Not for me", which stops suggesting that combination or one of its pieces. A closet missing a top, bottom or shoes is told what to add instead, and a day with no outfit says why (no shoes, everything in the laundry, pieces out of suggestions) with a button to fix it and "Build your own". Under the outfit, "More ideas" opens Ask your stylist, Should I buy it?, Plan ahead and Pack for a trip.
- Plan ahead: pick a day in the next two weeks and plan its outfit from Saved, Today's suggestions or Build (one per day). Today shows "Planned for today" first, with its own "I'll wear it" (a plan is not a wear until you tap it), and on a planned day the daily reminder says "You planned: …". Plans stay readable offline.
- Pack for a trip: a destination city (typed or dictated), the dates (up to 10 days) and an occasion give one outfit per day from your closet, matched to the destination's daily forecast (past the 16-day forecast, the season), reusing pieces so you pack less, and a packing list by slot to check off. No AI model is called, so it costs nothing (5 trips a day). Save a trip to reopen it later.
- Build: pick an outfit piece by piece (top and bottom or a one-piece, shoes, and optional outerwear and an accessory) from the garments that are available, filtered by category, then ask "How does it look?". "Edit in Build" opens Today's outfit, a saved one, a planned day's or a rated one there to adjust it; a saved outfit can then be saved over or as a new one.
- Rating: a 0–100 score that counts up with a label, a note when the AI isn't sure, short reasons, and for a weak outfit a one-tap swap of its weakest piece; save the outfit or log it as worn. Jev rates it, with Claude as a fallback marked "estimated". Locally mock Jev and Open-Meteo services answer; nothing calls the real APIs until the owner sets the hosted keys.
- Price and sharing: an optional price per garment (in the device's currency or a picked one) shows its cost per wear in the garment detail, and Stats' "Cost per wear" card names the best value and the priciest piece never worn, per currency; "Share" on a rating or Today's outfit shares a clean image of the look with its score.
- Color palette (Profile, from APK 1.4.0): five questions (the veins on your wrist, gold or silver, your natural hair and eye color, how much they contrast) give one of 12 seasonal palettes, such as "warm autumn", with its 12 named colors; retake or clear it any time. An optional front-camera selfie with an oval guide prefills the answers: the phone reads the hair, eye and cheek colors itself and deletes the photo as soon as it's read, and you check every answer. Only the season is saved, and the stylist, For you's lines and the rating's fallback take it into account. The app says plainly that seasonal color analysis is a style convention, not science.
- Daily reminder: Profile's switch and time (7:30 by default) schedule a local notification every day, "Your outfit for today is ready" (or "You planned: …" on a planned day), that opens Today when tapped; no server or push setup, and it follows the phone's time zone. Turning it off, signing out or deleting the account cancels it. After your first logged wear, Today asks once whether you want it.
- Notifications from the app (Profile, both off by default): "Garments ready to review" tells you once a batch of uploads has been processed ("3 garments are ready to review", at most once an hour) and opens Review; "Weekly summary" tells you on Sundays how many outfits you logged that week and how many pieces are waiting to be worn, and opens Stats. Both come from the server through Expo's push service, in your profile's language. Turning both off, signing out (even offline: the phone retries) or deleting the account removes the phone's push token, and only the phone itself can register or remove its token. Delivery needs the owner's Firebase setup on Android and APNs on iOS (pending); until then the switch says notifications aren't available on this phone yet.
- Listen: Today's outfit, the rating (score, label and reasons), each For you idea and each stylist reply can be read aloud in the app's language with the phone's own voices (a Latin American Spanish voice when there is one); a second tap or leaving the screen stops it, and the button hides when the phone has no voice for the language.
- Dictate: a mic on the city field and on the stylist's message fills it, and Today's "Say the occasion" mic picks the occasion from what you say ("trabajo", "fiesta", "gym"…) in English or Spanish; the microphone is used only while you tap, and on an iPhone the words are recognized on the phone.
- Occasion from your calendar (Profile, "Use my calendar", from APK 1.4.0): Today's occasion is filled in from today's events ("standup" or a weekday meeting is Office, "boda" an event, "gym" sport), read on the phone with English and Spanish keywords. Only the occasion leaves the phone, as if you'd tapped it, and your own pick always wins for the day. Calendar access is asked only when you turn it on, and Android gets read access only.
- For you: 3–5 staples your closet is missing, ranked by how many new outfits each opens with what you own and how well it suits your body and style, each with a short line and a "Search in stores" button that lists the stores for your country (Falabella, Mercado Libre, Google Shopping) and opens the one you pick. The last ideas stay readable offline, minus any you've bought since. A low rating with no swap links here ("Missing something?").
- Should I buy it?: from For you or Today, photograph a piece in the store or pick a screenshot. Claude reads what it is, and the app says whether you already own something very similar (with thumbnails that open it), how many new outfits it would open with your closet, and a verdict worked out from those two numbers, not by the model. "Add to my closet" sends the same photo through the upload queue. The photo goes to Anthropic for analysis and is stored only if you save the piece (5 checks a day). The first time, one line says what the check tells you.
- Wishlist: save a check with an optional price, brand and note, check it again against today's closet, and tap "I bought it" to turn it into a garment already filled in (up to 200 pieces).
- Sell it: from a piece unused for 6 months or any garment, Claude drafts a listing from its attributes (never its photo, brand or price). You edit it, share it to WhatsApp or any app, open GoTrendier, Mercado Libre or Vinted depending on your country, and mark the piece as sold. The app suggests 30 to 50% of what you paid (10 drafts a day).
- Household mode (Profile, from APK 1.4.0): start a household or join one with an 8-character code the owner shares over WhatsApp (single use, 48 hours); choose the pieces to share from their page or several at once from the closet; see everyone's shared pieces in the Closet tab's Family segment, each labelled with whose it is, and borrow one, so its owner sees who has it. Your outfits, suggestions, quotas, challenges and polls stay yours, and a borrowed piece never enters your suggestions; leaving takes your shared pieces out of view, and the owner can remove a member.
- Duplicate note: Review says when a new upload looks like a piece you already have, and you keep it or delete it.
- Ask your stylist: from For you or Today, chat by text or voice (an empty chat offers four example questions to tap) with Claude about your real closet ("what goes with my navy jeans?", "something for a dinner"). It answers in your language in a few sentences, can pick an outfit from your clothes with the app's rules (shown with "Rate it" and "I'll wear it"), look pieces up and check today's weather, and sticks to clothes. Each reply has Listen, and "Speak replies" reads new ones aloud. The chat lives only on the screen; the messages and a summary of your closet go to Anthropic and aren't stored (20 messages a day).
- AI uses left: each AI entry point says "3 of 10 left today" once few are left (or none, with when they reset), and Profile lists every daily limit; the limits live on the server, in one table both the functions and the app read.
- UX polish: "I'll wear it" can be undone for 5 seconds; leaving unsaved garment edits asks first; long AI waits say "Still thinking…"; over quota, missing-piece and Stats errors offer a way out; Build moves to the next empty slot and says what's missing; Profile shows Save only for a change; one type scale (11 pt minimum), color tokens and one violet selected style; 48 pt tabs.
- Accessibility: tab labels, charts and the score ring read with meaningful labels in VoiceOver and TalkBack; content text follows the system text size with no cap, while fixed chrome, such as the tab bar, anchored buttons, the score ring and calendar cells, stops between 1.2× and 1.5×; and with Reduce Motion on, the bars and the score ring show their final state without animating.
- Jev calibration: `pnpm calibrate export|collect|eval` turns hand-labeled saved outfits into an agreement report (Spearman's ρ, band accuracy, a confusion matrix) with suggested weights, bands and confidence aggregate. Real labels stay in gitignored files.
- Nightly hosted backup: `pnpm backup` dumps the database and downloads every photo with a sha256 manifest to the owner's Mac, keeping the newest 14, with a tested restore.
- Crash reports without a third-party service: a screen that throws shows a calm "Something went wrong" with Try again, and that error and any other uncaught JavaScript error go to the app's own Supabase project, scrubbed of emails and tokens, queued on the phone when offline, rate-limited per account (signed-out callers share their own pool), and deleted after 30 days. `pnpm errors` prints the newest 50 and how many the limits dropped.
- Updates without a new APK: JavaScript-only fixes ship with EAS Update to the build's channel (`preview` or `production`); the app checks at every launch and back in the foreground, downloads in the background and offers a Restart banner (and "Restart to update" on the error screen), and never waits for it at launch. A fingerprint runtime keeps an update off builds with different native code.
- A minimum supported version: when the server raises it, an older build shows "Update Dressing Room" with a link to the latest build instead of failing; a check that can't run never blocks.
- Home-screen widget (Android, from APK 1.4.0): today's outfit on the home screen, with up to four of its photos, the date and the weather, and one tap opens Today. The app updates it when Today loads (the outfit you wear, else today's plan, else the first suggestion), after "I'll wear it", and whenever it comes back to the foreground or the network comes back; a widget left from an earlier day shows that date and "Open for today's". Signing out or deleting the account empties it.
- Dark mode (from APK 1.4.0): the app follows the phone's appearance, and Profile's Appearance offers System, Light or Dark, applied at once. The dark palette keeps the frosted glass cards over a deep violet screen, with hairlines for shadows and garment photos on light tiles; the shared outfit and recap images stay light.
- About (Profile): the app version and the running update, the privacy policy in your language and the contact address; Welcome links the policy too.
- Release config: `eas.json` profiles for internal preview and store builds, each reading the app's public `EXPO_PUBLIC_*` values from its EAS environment and listening to its own update channel, and EAS Submit to TestFlight and the Play internal track.
- Fixture mode for performance testing: with `EXPO_PUBLIC_PERF_FIXTURES_URL` set, the Closet grid shows 500 generated thumbnails served from your computer, a disabled upload CTA, and a frame-stats HUD (frames, dropped frames, p95 and median frame time, inferred refresh rate). Tap the HUD to reset it; long-press it to also clear the image caches for a cold pass.

## Architecture

![System context: the Expo app talks only to the Supabase project through its API gateway; the Edge Functions reach Postgres and Storage with the user's token or the service role and call Anthropic, TypeSafe, Open-Meteo, Apple and Expo's push service and fetch the public store pages users paste or share, a garment insert starts the extraction function and cron jobs the weekly summary and the daily poll sweep, Auth mails through Brevo and checks the sign-in check's token with Cloudflare Turnstile, whose page the app loads from GitHub Pages, friends open a poll's link on the GitHub Pages poll page, which calls poll-public through the gateway with no account, GitHub Actions calls the keep-alive daily, and the owner's Mac backs up the database and photos](docs/diagrams/system-context.svg)

The app talks only to one Supabase project, with the user's session: Auth, Postgres with row-level security on every table, a private photo bucket, and nineteen Edge Functions. A poll's link opens a static page on GitHub Pages, which calls one of them with the link's token and no account. Background removal, resizing and a resumable upload queue run on the phone, and so do Stats and Diary. Only the Edge Functions call the outside services: Claude labels each garment photo, finds the pieces in an outfit photo and answers the stylist chat (with tools that read only the caller's closet), TypeSafe's Jev rates outfits from bucketed, enum-only data (never photos or measurements), Open-Meteo gives the weather, Expo's push service delivers the opt-in notifications, and `import-link` fetches the public store page a user pastes or shares (and its photo) through an SSRF guard. Code owns the workflow; per-user daily quotas and caches come before any paid call, and each model failure has a fallback.

How it works, how it fails, and why it's built this way: [`docs/architecture.md`](docs/architecture.md), with the upload pipeline, the rating sequence and the data model. Open [`docs/diagrams/system-context.html`](docs/diagrams/system-context.html) from a local clone for the interactive diagram.

| Document | Covers |
| --- | --- |
| [`docs/architecture.md`](docs/architecture.md) | Components, request lifecycles, data model, failures, security, scaling and costs, design decisions |
| [`docs/api.md`](docs/api.md) | Every endpoint: request, response, statuses, auth, timeouts, quotas and the outside providers |
| [`docs/ai.md`](docs/ai.md) | Every prompt, schema, Jev question and weight, the calibration workflow, quotas and costs |
| [`docs/database.md`](docs/database.md) | Tables, enums, RLS and grants, storage rules, account deletion and export |
| [`docs/owner-runbook.md`](docs/owner-runbook.md) | The owner's steps with their status, the release config, hosted backups and the tested restore |
| [`docs/red-team.md`](docs/red-team.md) | Prompt injection, the output sanitizers, quota abuse and cross-user access, each with the test that pins it |
| [`docs/testing.md`](docs/testing.md) | Every test suite, the end-to-end flows and what CI runs |
| [`docs/performance-gate.md`](docs/performance-gate.md) | The on-device scroll-performance go/no-go protocol (status: pending) |
| [`docs/privacy-policy.md`](docs/privacy-policy.md) | What the app collects and who processes it ([español](docs/privacy-policy.es.md)) |

## Quick start

You need Node 24, pnpm 11, Xcode with an iOS simulator, and OrbStack or Docker for the local Supabase stack.

```bash
pnpm install
pnpm db:start     # Postgres, Auth, Storage, Studio, Mailpit and the Edge Runtime in Docker (first run pulls images)
pnpm db:reset     # the migrations and the local seed
pnpm env:local    # writes .env.local with the app's Supabase URL and anon key
pnpm expo run:ios # builds the debug app with expo run and opens it in the simulator (keeps Metro running)
```

Local sign-up and password-reset codes are caught by Mailpit at `http://127.0.0.1:54424` instead of being emailed. `pnpm db:stop` stops the stack when you're done.

Nothing local calls a real AI or weather API. To see the AI features in the simulator, keep the mocks running in other terminals:

```bash
node integration/mockServices.ts --serve --level 0.8 --temp 14   # mock Jev and Open-Meteo: every outfit scores 80, 14 °C
node integration/mockAnthropic.ts --serve ok                      # mock Claude: every photo gets the `ok` fixture's attributes
```

Without them, a new garment goes to review with empty fields, a rating falls back and then fails, and the weather is unknown. See [`docs/local-stack.md`](docs/local-stack.md) for the stack's ports, secrets and mocks, and [`AGENTS.md`](./AGENTS.md)'s "Commands" for the full list.

Closet grid with performance fixtures (iOS simulator):

```bash
pnpm perf:generate   # once: writes 500 thumbnails to .perf-fixtures/
pnpm perf:serve      # serves them on port 8787 and prints the LAN URLs
EXPO_PUBLIC_PERF_FIXTURES_URL=http://127.0.0.1:8787 pnpm expo run:ios
```

On a physical iPhone, use the LAN URL `perf:serve` prints for the Wi-Fi the phone is on, and allow Local Network access when iOS asks.

## Tests

```bash
pnpm typecheck && pnpm lint && pnpm test   # strict TypeScript, ESLint, and the app, scripts and functions Jest projects
pnpm db:test                               # pgTAP: RLS, grants, constraints, triggers, quotas and the deletion cascade
pnpm test:int                              # integration against the local stack: auth, RLS across users, uploads, extraction, the outfit, trip, buy-check, detect-garments, stylist, poll and account functions, crash reports and the minimum version
pnpm e2e                                   # Maestro flows on the iOS simulator (E2E_PLATFORM=android: the emulator): sign-up to Stats, build → rate → swap, account deletion
```

`pnpm test` needs no Docker. `db:test` and `test:int` need the local stack (`pnpm db:start && pnpm db:reset && pnpm env:local`). `pnpm e2e` also needs the dev build on a booted simulator or emulator, Metro, Maestro and Java 17 (`brew install maestro openjdk@17`); it starts the mocks and signs up a fresh `@example.com` user itself. AI calls are tested against recorded-shape fixtures and mocks, never the real APIs.

CI runs the quality gate (supply-chain settings, typecheck, lint, unit tests, expo-doctor), a security job (gitleaks, `pnpm audit`), workflow linting (actionlint, zizmor), and a database job (pgTAP, a generated-types drift check and the integration tests). An E2E workflow runs the Maestro flows on an Android emulator for release pull requests, pull requests into `develop` that touch the flows or what they depend on, and by hand; it isn't a required check yet. A separate CodeQL workflow (pull requests, `main`, `develop` and weekly) analyzes the code; the repo is public, so it runs (it would skip itself if the repo went private). [`docs/testing.md`](docs/testing.md) lists every suite.

## Owner setup

Everything above runs offline. The steps that need the owner's accounts (the hosted project, its
secrets, sign-in providers, EAS builds, live checks, calibration, backups and the store releases)
are in [`docs/owner-runbook.md`](docs/owner-runbook.md), each with its status.

## Costs

Sized for a family of about 4 on Supabase's free tier. From [`docs/ai.md`](docs/ai.md)'s "Quota and cost":

| Item | Cost |
| --- | --- |
| Garment extraction (Claude Haiku 5.5) | about $0.0003 per garment; about $0.18 for a first load of 600 garments |
| Ratings and lucky lists (Jev) | about $0.65 a month for 4 users in typical use; about $6 at worst, with every daily quota used up |
| For you | at most one cache miss per user a day, about $0.0005 each: at most about $0.06 a month for 4 users |
| Should I buy it? (Claude Haiku 5.5) | about $0.0003 per check; at most about $0.18 a month for 4 users with every daily check used |
| Resale drafts (Claude Haiku 5.5) | about $0.0001 per draft; at most about $0.30 a month for 4 users with every daily draft used |
| Ask your stylist (Claude Haiku 5.5) | about $0.0013 per typical message (about $0.0134 at worst); five a day is about $0.78 a month for 4 users, and every daily message at the worst case about $32 |
| Weather (Open-Meteo) | free, no key; trip packing uses it and no model |
| Sign-in check (Cloudflare Turnstile, GitHub Pages) | free tiers, once the owner turns it on |
| Polls by link (GitHub Pages, Supabase) | no model; free tiers, 5 polls per user a day |
| Supabase | free tier |

Per-user daily quotas (100 extractions, 50 ratings, 10 lucky lists, 1 For you, 5 trips, 5 buy checks, 10 resale drafts, 20 stylist messages) bound the spend; typical use fits the $1-a-month target, and the spend caps the owner sets with the providers hold it.

## License

[MIT](LICENSE). The brand font, Plus Jakarta Sans (titles, big numbers and main buttons), is by the Plus Jakarta Sans Project Authors under the [SIL Open Font License 1.1](https://openfontlicense.org), bundled from [`@expo-google-fonts/plus-jakarta-sans`](https://github.com/expo/google-fonts/tree/main/font-packages/plus-jakarta-sans).
