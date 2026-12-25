# Testing

Four Jest projects, one pgTAP suite and three Maestro end-to-end flows. `pnpm test` runs the
three Jest projects that need no Docker; `pnpm test:int` and `pnpm db:test` need a running local
Supabase stack (see [`local-stack.md`](local-stack.md)), and `pnpm e2e` also needs a simulator or
emulator.

## Jest projects (`jest.config.ts`)

Every project runs in `America/Bogota` (UTC−5, no daylight saving): `jest.config.ts` sets `TZ`
before the workers start, so a test about local days gives the same result on any machine, CI's
UTC included. Setting `process.env.TZ` inside a test doesn't move the zone.

### `app`

Component and hook tests under `src/**/*.test.[jt]sx?`, running under `jest-expo`'s React Native
environment. `jest.setup.ts` mocks:

- `react-native-safe-area-context` — the package's own Jest mock, so insets are deterministic.
- `expo-localization` — `getLocales()` returns a fixed `en-US` locale (region `US`, currency
  `USD`), so i18n-dependent tests don't depend on the host machine's language or region.
- `react-native-view-shot` — `captureRef` answers a fixed `file://` PNG, since the native capture
  is absent under Jest; a suite that tests a failed capture overrides it.
- `expo-speech` — an en-US and an es-MX voice, `speak` and `stop` as spies; the Listen suites
  read `speak`'s options to finish or fail an utterance.
- `expo-speech-recognition` — recognition available and on-device, the permission granted, and
  `start`, `stop`, `abort` and `addListener` as spies; `src/test/dictation.ts` types them as plain
  mocks and emits recognition events (`hear(transcript)` sends a final result, then `end`).
- `expo-notifications` — permission granted, `scheduleNotificationAsync` answering an id, nothing
  in `getAllScheduledNotificationsAsync`, no tap
  response and a listener that does nothing, since the native module is absent under Jest; the
  reminder suites set these with `jest.mocked`.
- `expo-calendar` — no access, no calendars and no events, with `EntityTypes` and `EventStatus`, since the
  native module is absent under Jest; the calendar suites set these with `jest.mocked`.
- `expo-sqlite/kv-store` — replaced with an in-memory `Map` behind the same synchronous
  `getItemSync`/`setItemSync`/`removeItemSync`/`getAllKeysSync` API `src/lib/kv.ts` calls, since
  there is no native SQLite module under Jest.
- `expo-updates` and `expo-application` — updates off (as in a dev build) with no update id or
  channel, every check answering "nothing new", and no native version; the suites that test them
  mock the module themselves.
- `Dimensions` — the window and the screen report `fontScale` 1, since React Native's Jest preset
  reports 2, which would render every large-text layout. A suite that tests large text mocks it.
- `react-native-webview` — a plain `View` (testID `webview`) carrying every prop, since the native view
  is absent under Jest: a suite reads `source` and the hardening props, calls
  `onShouldStartLoadWithRequest`, and fires `message`, `error` or `httpError` on it.

Uses `@testing-library/react-native` v14: `await render(...)` and `await fireEvent...` (both are
async in v14).

`src/test/fakeBackend.ts` is one in-memory store (the profile, garments, saved outfits, plans, wears,
dismissed outfits and quotas) behind the client modules' own signatures, typed against them, so a
signature change there fails the typecheck. Every write succeeds and changes the rows it finds; a
test that needs a failure stubs the call with `jest.mocked(…)`, and no database trigger runs.
`garmentRepositoryMock.ts`, `outfitClientsMock.ts`, `savedClientsMock.ts`, `statsClientsMock.ts` and
`plannerClientsMock.ts` send their writes to it, and `outfitClientsMock.ts`'s `countDismissed` answers
from it. Their list reads (`listSavedOutfits`, `listWears`, `listPlans`) and the AI calls still never
settle, since the screen suites rely on the loading states. `challengeClientsMock.ts` stands in for the
challenge repository in suites that render the Closet tab or a route tree that lands on it: no challenge yet,
and no write settles. Those suites, and `closet-stats.test.tsx`, also stand `src/lib/publicAppConfig.ts` in with
`src/test/publicAppConfigMock.ts` (every flag off), since the Saved segment's poll entry reads the `polls` flag and
would otherwise load the Supabase client. `jest.setupAfterEnv.ts` empties the store
before every test of this project, so a write never leaks into the next test. A suite moves to the
fake's reads, seeding it with `fakeBackend.reset(seed)` in its own `beforeEach`, when a wave touches
it. The other `src/test/` mocks stand in for providers, account state or libraries the store doesn't
hold. `src/test/__tests__/fakeBackend.test.ts` pins it: an empty store answers what the old mocks did
(`{ ok: true }`, every id done, `plan-1` first), writes change the store, `log_wear` stays idempotent
per wear id, a day's plan is replaced, and wears and plans are filtered by day in the server's order.
`fakeBackendReset.test.ts` writes through the mocks in one test and finds an empty store in the next.

The closet suites (Plan 3) render each screen directly, with the closet, upload queue, repository
and profile seams mocked by `jest.mock`, and build garment rows with `src/test/garmentFixture.ts`:

- `src/closet/__tests__/` — `catalog.test.ts` (the enums match `database.types.ts`, slots and the
  per-clothing-type categories, every label translated), `closetSelectors.test.ts` (stale and live
  pending, a reviewed garment never live pending, the review queue, the fields review asks about,
  slot counts, grid cells, the donated garments in closet order, the leaving day from `left_at` whatever touched the
  row since, and `updated_at` for a row cached without it), `ClosetGrid.test.tsx` (a long
  press reported, the header kept mounted when a filter empties the grid, the wear count at 4.5:1 over the tile and
  over a white photo in each scheme), `closetSearch.test.ts`
  (case and accents folded, every word needed, slot, status, season and occasion labels, the shown
  name of an uncategorized garment, the brand and notes but not the size), `closetSort.test.ts` (each of the six orders with its ties, the
  input left unsorted, the per-user choice in kv), `laundry.test.ts` (the laundry and the automatic
  moves, a garment that left it no longer counting), `LaundryNote.test.tsx` (hidden until a wear moved
  something, "Got it" and "Undo the move" storing the answer, a failed undo keeping the note, one
  answer per account, its buttons stacking at a large text size), `garmentOutfits.test.ts` (the last worn
  day and how long ago; the planned days ahead then the saved outfits a garment is in, at most 6),
  `garmentWears.test.ts` (the history query and the month's count through the inner join, ten distinct
  days, a failure of either), `GarmentFields.test.tsx` (each field's chips and
  what they store, a disabled editor, `changedFields`), `garmentRepository.test.ts` (the queries and
  storage calls against a fake client, error mapping, delete order; `updateGarments` in chunks of
  100, an id it didn't reach failed, offline the rest unsent, a rejected chunk not stopping the next;
  `deleteGarments` through the shared path, three at a time), `ClosetProvider.test.tsx`
  (`patchLocal` and `removeManyLocal` in one kv write each; refresh, the kv offline copy, re-signing, a bumped `photo_version` re-signed at once, a poll that
  found nothing new committing nothing, polling, an extraction that settles marking the photo-readings
  quota used, late results after sign-out or a user switch, a
  re-sign that lands after the account's deletion leaving no kv copy, foreground and reconnect),
  `GarmentPhoto.test.tsx` (the full photo signed once, and again for a new `photo_version`, whose number
  the photo's id carries),
  `UploadQueueProvider.test.tsx` (the photo-cache sweep once on mount, before the queue's first run; when the queue runs, counts, `enqueue` answering how many photos
  it queued and passing a store link's details, `enqueueReplacement` passing on an edited photo's
  cut-out choice, `enqueuePrepared` storing an imported garment's photos
  and running the queue, retry/discard, the backoff timer,
  `pause` waiting for the queue and keeping its photos, `clear`, `resume` with and without a run,
  and an unconfirmed deletion marker blocking every run and only verified on mount, foreground and
  reconnect, never deleted and with no Alert; on mount, each other account's `queue.purge.<id>`
  request clears that queue and is dropped, the provider's own user's is dropped without a clear,
  and a request whose clear failed stays), `ClosetScreen.test.tsx` (the goal card and the one-time
  note to Today that replaces it; a closet complete at its first read opted out for good, and
  nothing recorded while loading or offline with no saved copy; Today's `?slot=` and
  `?show=excluded` links, cleared once read and clearing a category picked before; the search
  filtering the grid and the chips, its empty text and clear button; the sort sheet and the kept
  choice; selecting by a long press or "Select", a tap toggling, "Select all" taking only the cells
  shown, each bulk action's write and local patch, a partial failure keeping the failed ones selected,
  offline keeping the selection, Donate and Delete asking in the sheet and Donate's Undo putting back
  each status, the Delete question announced, the tools row and the selection bar (with its Cancel)
  stacking at a large text size and wrapping otherwise; "Laundry day" only with garments in the
  laundry, and the first-move note; slot chips,
  the review banner, the processing and failed tiles, opening a garment, "Add from…" and its sheet
  (the gallery, a screenshot, a store link and "Several from one photo", which pushes its screen and is
  hidden on a build without the native crop), the gallery through
  `useGalleryImport`: a multi-select picker of up to 30 photos whose picks are enqueued, a cancelled
  picker enqueuing nothing, and a picker that fails to open showing its error; a screenshot picked
  alone with the crop step and enqueued, a canceled one enqueuing nothing; a store link opening
  `/add-link`),
  `GoalCard.test.tsx` (the progress wraps under the title at a large text size) and
  `ShotStrip.test.tsx` (the shot tiles are hidden from screen readers; the camera announces the
  count; "Crop or fix the last photo" only with a shot), `SegmentTabs.test.tsx` (the unselected tab's ink
  on a light screen, and on the dark tone a dark pill with light ink; a long label, es "Estadísticas" among five,
  shrinking to fit on one line with a 44 pt target), and `garmentPhotoFile.test.ts` (a garment's
  stored photo signed and downloaded into the cache, a cut-off copy replaced, null with nothing to sign).
- `src/closet/__tests__/photoCache.test.ts` — which URIs are the app's cache copies (never a gallery original,
  the documents folder or a `content://` URI); the first sweep of a JavaScript runtime (a fresh module through
  `jest.isolateModules`) clearing `ImagePicker/`, `Camera/` (expo-camera's shots, the color palette's selfie among
  them) and `garment-cutout/` whatever their age, and a later one keeping a fresh file; a later sweep deleting
  files older than 10 minutes and nothing else (fresh, unknown-age and other folders' files stay); a missing
  folder skipped; account deletion removing the three folders whole.
- `src/palette/__tests__/` — the color palette's parts. `quiz.test.ts` (the five questions and their answers;
  twelve worked answer sets, one per season; over all 945 answer sets: cool with a lot of contrast always a
  winter and with little a summer, warm with a lot a spring and with little an autumn; cool, light coloring with
  a lot of contrast a winter, never a summer; a neutral undertone never a warm or cool season, all neutral answers
  soft summer; every season between 5 % and 15 % of the sets; a draft complete only with five answers;
  `fillUnanswered` filling only open questions). `selfieRules.test.ts` (`srgbToLab` against reference values; the
  undertone at the 60° and 45° hue edges, a nearly gray sample and a cheek sample that isn't skin-like; each hair
  branch on both sides of its threshold; red only at 10°–60°; a saturated sample outside hair hues, light or dark,
  suggesting no hair, while a nearly gray one keeps its lightness reading; a blue, purple or teal wall or cap
  suggesting neither hair nor contrast; the eyes only when clear; the contrast at 45 and 20; a missing sample
  suggesting nothing; two whole selfies). `selfieFrame.test.ts` (the oval; the contain mapping for a photo of the
  viewfinder's shape, a taller one with bars left and right and a wider one with bars above and below; the five
  regions inside the oval, mirrored in pairs and inside a photo of the viewfinder's shape or a taller one). `selfieSampling.test.ts` (the selfie sampled in the oval's five
  regions, suggestions made and the photo deleted; a sampling failure still deleting it; a failed capture
  deleting nothing; the eyes and cheeks averaged, a side with no usable pixel left out). `selfieSession.test.ts`
  (as `editSession.test.ts`). `colorSampling.test.ts` (a build without `averageColors`, or without the module,
  offering no sampling and rejecting `NativeUnavailableError`; rects kept inside the photo; a region with no
  usable pixel, or a channel that isn't a number, as null). `seasons.test.ts` (the seasons match the generated
  `color_season` enum; every season and swatch named in en and es). `PaletteSection.test.tsx` (Profile's row
  without and with a season, its label, hint and 44 pt).
- `src/closet/photoEdit/__tests__/` — the photo editor's parts. `cropRect.test.ts` (a corner or an edge
  resizing only its sides, the image's bounds and the 10 % minimum, a box that starts smaller (a detected
  watch) moving only the dragged edge and never squeezed below its own size, moving inside the photo, a screen
  reader's step cutting 5 % more or less, what each side loses, `toPixelRect` keeping origin plus size
  inside the bitmap after rounding and at least 1 px, the fitted frame with its inset for the handles,
  the pinch zooming around the fingers, panning and staying between the whole photo and 4×, the crop
  through the zoom and back (`rectFromScreen`), what a zoom shows, a 2× zoom on the whole photo keeping the
  box (the crop becomes the visible middle), a handle stopping at the edge of what shows, the double tap in
  and out, where each handle sits, edges snapped to device pixels, and the decode side: 2048 px for the whole
  photo, larger for a small crop, never past 4096). `CropCanvas.test.tsx` (with
  `src/test/gestureHandlerMock.tsx`, which records each gesture's config by `testID` so `playGesture` plays
  it: eight adjustable handles with their names and what they cut, increment and decrement, one rect per
  finished drag, moving the crop area, a pinch on the whole photo keeping every handle on the canvas, a
  drag on a zoomed photo counting what the finger covered and stopping at what shows, the double tap, and
  the checkerboard only for a photo that may be transparent). `colorFix.test.ts` (a build without
  `adjust`, or without the module, hides the color fix and a call fails naming APK 1.4.0; settings clamped
  to -1…1; neutral settings; the slider mapping). `nativeCrop.test.ts` (a build without `crop`, or without
  the module, falls back and a direct call fails clearly; the rect clamped inside the photo and the file and
  size handed back). `renderEdit.test.ts` (with the native crop: the preview is the whole photo cut natively
  at 1024 px and the final crop the region at 2048 px, nothing decoded in JS, and a crop then a color fix
  deleting the native crop; without it: the 1024 px preview, a decoder ignoring its bound resized, PNG for a
  photo that may be transparent and JPEG 0.92 otherwise, everything released; the color preview's crop;
  nothing rendered for no change, a small crop decoded at 4096 px and cut in decoded pixels, at most 2048 px
  kept, color alone adjusting the source, a crop then a color fix deleting the crop, even when the fix
  fails, and a failed crop releasing what it decoded). `editSession.test.ts` (the request held in memory and
  the route pushed with no param, a second open while one is held refused with one editor pushed, a stale
  finish ignored, one resolution).
- `src/closet/__tests__/garmentDetails.test.ts` — the details a queued photo carries: read back as
  stored, none for malformed or empty JSON, a price dropped with its currency when either is invalid,
  a brand over 60 or notes over 500 dropped, and only the columns that hold a value inserted.
- `src/closet/upload/__tests__/` — `queueStore.test.ts` (SQLite rows through a fake database:
  enqueue, replacements, conditional saves, `clearQueue` dropping one user's rows and copies; schema
  version 3 with `details` and `cut_out` on a fresh database, a version 1 queue gaining both columns and a
  version 2 queue gaining `cut_out` in place, their waiting photos reading no details and still cut out, a
  pre-v1 table altered but left unstamped, a current one untouched, each photo keeping its details, and
  unreadable details dropped without the photo; a replacement skipping the cut-out when asked, and each photo
  of a batch carrying its own cut-out choice (`PhotoToQueue`); `enqueuePrepared`
  queuing an imported garment's two WebPs as a `prepared` replacement, and nothing, with no file left,
  when a write fails), `runQueue.test.ts` (stages, an imported garment's prepared photos uploaded and
  committed with no prepare, prepare getting each item's cut-out choice, resuming an interrupted item, backoff, failing after 8 attempts or a
  permanent error, an attempt claimed before a stage runs so a native crash still counts toward the
  8, concurrency 2, and `pauseQueue`: a stage in flight finishes but no upload, commit or next item
  starts, a stopped item keeps its stage and attempts and is due at once, and nothing runs until
  `resumeQueue`), `preparePhoto.test.ts` (the resize arguments for portrait, landscape and small
  photos, one decode capped at 784 px with the thumbnail built from it, WebP qualities, the cut-out
  or the source photo, and no cut-out for an edited photo kept as it is; `prepareCheckPhoto`'s base64 WebP from the cut-out, nothing moved into
  uploads and both temporary files deleted, even when the decode fails; `prepareDetectionPhoto`'s base64 WebP 0.8
  of the 1024 px copy, with no cut-out, a larger copy brought down to 1024 px and its saved file deleted; `prepareOutfitPhoto` with no
  cut-out, 1280 px, left in the cache, a half-prepared pair deleted), `cutout.test.ts` (the native module present, missing, or throwing) and
  `queueSteps.test.ts` (the real steps, prepare with or without the cut-out, the session check,
  replacements, the commit inserting the item's details).
- `src/__tests__/camera.test.tsx` — the burst camera: permissions, the shutter and shot strip, Done,
  the Discard / Keep shooting confirm on Close and on a back gesture, "Choose from gallery"
  (`useGalleryImport`: the picks are enqueued and the screen goes back; a cancelled picker stays), and
  the last shot through the photo editor: its edit queued in its place and the original deleted, a
  cancelled or unchanged edit keeping it, a double tap opening one editor, and the camera inactive while its
  screen isn't in front.
- `src/__tests__/palette.test.tsx` — the color palette screen (`useAuth`, the profile write, the selfie hand-off
  and the native check mocked): the quiz with its convention line and selfie entry; "See your palette" waiting
  for five answers; the selfie button said once (no hint repeating the visible line); an old build offering the
  quiz alone; the save sending only `{ color_season }`, then the result with 12 named swatches, announced; a
  failed save keeping the answers; a saved season opening on the result, Retake (an empty quiz, the season kept)
  and Clear (asked first, then null); a failed Clear keeping the result, saying why and leaving the shared profile
  alone; a selfie's suggestions prefilling and marking answers, a change dropping its mark; a selfie filling only
  the open questions (an answer already picked stays, unmarked), one whose suggestions were all answered saying
  so, one that suggested nothing, and a closed camera changing nothing.
- `src/__tests__/selfie.test.tsx` — the selfie screen through the real sampling pipeline (only expo-camera, the
  native read and the file delete mocked): a deep link with no held request closing at once; the front camera,
  4:3 on Android, no shutter animation, the oval hidden from screen readers; the shutter handing back the
  suggestions, deleting the photo and closing; a sampling failure deleting the photo and keeping the shutter;
  leaving while the capture is in flight still deleting the photo and handing back only null; a double tap
  taking one photo; Close; a denied camera's Settings and quiz exits.
- `src/__tests__/find-garments.test.tsx` — "Several from one photo" (Gesture Handler, Reanimated and
  worklets mocked for the crop canvas; the picker, the preview, the native crop, the detection photo, the
  client and the queue mocked): the intro (camera, library, the privacy line, the scans left); detected
  pieces listed top to bottom, low-confidence ones unticked, every cut-out switch off; Add cropping each kept
  box from the source with the exact padded fractions and `CROP_TARGET` (no rotation math: the native crop
  applies EXIF) and queuing each with its own cut-out choice, then deleting the crops and the copy and going
  back; a camera shot deleted; a gallery pick's cache copy deleted on leaving and an original outside the cache
  never (cropped as it is); a denied camera and a cancelled picker; none found,
  offline, over the quota, unavailable and an unreadable answer each falling back to boxes by hand with its
  own copy, and a photo that can't be encoded doing the same without a call; Add a box (Cancel drops it,
  Done keeps it, cropped as drawn); adjusting one box through a handle's accessibility step, and Cancel
  keeping it; leaving while the pieces are being found (Discard drops the late answer and deletes the shot
  and the copy) and a back gesture asking first; a crop failing half way (nothing queued, the crop made
  deleted, the message, Add working again); a queue write that throws (the crops deleted, the message, Add
  working again); a double tap queuing once (two clicks in one `act`, before any re-render: it fails without
  the hook's guard); every box control off while adding; a box drawn by hand not counted as found; Android's
  back while adjusting cancelling the adjustment, with no discard prompt; Add disabled with nothing selected and
  Add a box at 8 boxes; every checkbox, switch and Adjust button labeled, with each box's place as its value;
  a photo that can't open; and a build without the native crop leaving at once.
- `src/closet/findGarments/__tests__/` — `boxes.test.ts` (0–1000 to fractions, the 6 % padding clamped at
  the edges, low confidence deselected, a drawn box, `whereOf`'s nine thirds) and `findGarmentsClient.test.ts`
  (the request, a 429 as `over_quota` marking the day's scans spent, no answer as `network` spending nothing,
  and `isDetectGarmentsResponse` refusing nine boxes, an unknown category or confidence, a box out of range,
  reversed, fractional or of three values).
- `src/__tests__/photo-edit.test.tsx` — the photo editor route (Gesture Handler, Reanimated and
  worklets mocked; the pixel work and `adjust` mocked): the dark palette on a light phone (`DarkOnly`), the 1024 px copy, every control labeled (Cancel,
  Reset, the tabs, the eight handles, the three sliders read as "Neutral" or "Warmer, 30", the Auto switch
  and its `testID`), no Color tab on an old build, a color change previewed on the cropped copy, one color
  fix per pause (not one per render), each switch row one 44 pt control its label toggles, the sliders
  bipolar with no fill and a tap to seek on iOS, the switch's themed colors, the checkerboard in both tabs
  for a photo that may be transparent, a failed color preview's message, Reset, Done rendering at full size
  or handing back the photo itself, the cut-out switch only for a stored photo and travelling with Done, a
  failed save staying with its message, a photo that can't open with Close, Cancel or leaving otherwise
  handing back nothing and deleting the working copies, a render that lands after Cancel deleted (before or
  after the screen is gone, with one way back), and a deep link with nothing to edit leaving.
- `src/__tests__/review.test.tsx` — the review queue: only the doubted fields are asked, Skip and
  Confirm, the card stays pinned while polling reorders the queue, a save error by the buttons, and
  the caught-up button goes back (or to the closet with no history); with a closet that makes an
  outfit, "See today's outfit" comes first and marks the closet's note seen, and a donated pair of
  shoes doesn't count.
- `src/__tests__/garment-detail.test.tsx` — the garment detail: a save sends only the changed field
  and is disabled until something changed, a network error keeps the edit, the status and the "Use
  in suggestions" switch save at once and revert on error (a row without `suggest` shows it on), delete confirms first and goes back (or to the closet with no history), a
  failed delete keeps the screen, Replace photo queues the picked photo, Edit photo opens the stored
  photo (as possibly transparent, offering the cut-out again) and queues its edit as a replacement with
  that choice and deletes both cache copies, a failed download says so and opens nothing, and a cancelled
  edit or one that changed nothing queues nothing, editors are disabled while
  the AI is still reading, and an unknown id shows "not found". The price: a typed price saves with
  the device's currency or a picked one, clearing it clears the currency, a currency with no price
  saves nothing, an invalid price disables Save with a hint. Brand, size and notes: their limits,
  saved trimmed, null once cleared, nothing to save for the same value. The history: last worn (today,
  yesterday, days ago, never), this month and in all, the diary days opening the Diary, the planned
  days and saved outfits it's in, the empty and offline texts. Cost per wear shows for a priced
  garment (also never worn, in Spanish, and nothing for a row cached without the columns).
- `src/closet/__tests__/price.test.ts` — `parsePrice` in both decimal styles with grouping, junk,
  a leading-zero group refused ("0.001", "0,500", "00.500") and the `numeric(10,2)` ceiling;
  `priceText` round-trips; `costPerWear` with 0, 1 and 12 wears; `moneyFormatOptions`' explicit
  fraction digits (0 for COP, CLP and VES, 2 for the other common codes, the standard otherwise)
  and `formatMoney` passing them to `Intl.NumberFormat`; `deviceCurrency`'s USD fallback; `currencyChoices`;
  `priceOf` for a cached row.

The Profile tab's Privacy section (data export and account deletion):

- `src/account/__tests__/accountClient.test.ts` — `deleteAccount` against a fake client: the
  function's 200 `{ outcome: 'deleted' }` is a deletion and any other 200 body isn't; a 500 or a
  network error is a failure with no Auth check; the session's token is sent explicitly, and no
  session is `reauth` without a call (a refresh that fails offline is `network`); a 401 is a
  deletion only when Auth answers `user_not_found` for that same token, and `reauth` on
  `session_not_found`, `refresh_token_not_found`, a missing session, an expired token, any other
  Auth error or a user who still exists; Auth unreachable is `network`; a 401 read off an error whose context
  isn't a global `Response` (Expo's `FetchResponse` on a phone) still checks Auth. `verifyAccount` calls no
  function: `user_not_found` for the session token is `gone`, the same user is `exists`, and
  another user, Auth unreachable, an expired token, a lost session or no session is `unknown`.
  `exportData`'s document and failures (a document without its wishlist or its polls, polls that aren't rows,
  or a photo pair of another shape, included), and `exportFileName`'s local-day name, `.json` or `.zip`.
- `src/account/__tests__/zipWriter.test.ts` — `crc32` against the standard check value and Node's
  `zlib.crc32` (a megabyte of random bytes, and a running value over two chunks); the writer's local
  headers, central directory and end record, stored with no comment; each `add` writes only its own
  entry; the export time in DOS form; `unzip -t` and `unzip -p` read the archive back; a duplicate
  name, a non-ASCII name and an `add` after `finish` throw.
- `src/account/__tests__/zipReader.test.ts` — the import's trust boundary ([`red-team.md`](red-team.md#closet-import)):
  a round trip; a JSON export, a short file and a ZIP without `manifest.json` are `notExport`; a
  comment after the end record is refused; a deflated or encrypted entry, a data descriptor, an extra
  field, an entry comment and differing sizes are `unsupported`; `..` segments, absolute and drive
  paths, backslashes and a NUL are `unsafeName`; `__MACOSX/`, `.DS_Store`, a JPEG, an uppercase or
  malformed uuid and any other name are `unsupported`; more entries than the limit is `tooLarge` after
  reading only the end record; a photo or manifest over its limit, and a file over 2 GiB read not at
  all, are `tooLarge`; sizes past the file, two entries over the same bytes (an overlapping zip bomb)
  and a name listed twice are `damaged`; a changed byte or a local header that disagrees with the
  directory fails the read; a read touches only its own entry.
- `src/account/__tests__/exportArchive.test.ts` — `buildManifest` names each photo by its entry, keeps
  null and every other section, and leaves out an id an import would refuse; `writeExportArchive`
  writes the manifest first and every photo under its name, keeps at most four downloads in flight
  and reports progress to the end; a photo whose download fails once is tried again and goes in; a
  third photo failing twice rejects only after the others settled and never finishes the file; no photo
  already appended stays held (a full collection between appends, through `v8`'s `--expose-gc`, finds at
  most the downloads in flight and the one being written); a photo over 2 MiB is refused.
- `src/account/__tests__/archiveFiles.test.ts` — over `src/test/memoryFileSystem.ts`, an in-memory
  expo-file-system: `writeExportFile` writes the day's ZIP with every photo, replaces that day's earlier
  one, and leaves no downloaded photo or open handle; a failed download leaves no partial ZIP, no
  photo and no open handle; `openPickedArchive` reads each range from its own offset, one at a time;
  `decodeManifest` strict UTF-8, and through a cache file it deletes when `TextDecoder` is missing;
  `discardPicked`.
- `src/account/__tests__/importManifest.test.ts` — the import's manifest checks
  ([`red-team.md`](red-team.md#closet-import)): a valid export read into typed rows and its preview
  counts; a file's challenges left out of the plan and the preview (its polls too: `src/test/exportFixture.ts`
  carries one, and the plan's sections are pinned); a newer format, a JSON-only export, a missing or non-array section and anything not an object
  refused; each broken field (ids, enums, ranges, prices, text lengths, timestamps, plan and outfit
  pieces, trip days and snapshots, wishlist duplicates, dismissed keys) drops only its own row and
  counts it; a second row with the same id dropped; a worn outfit kept only for a wear; a photo counted
  only under its own name and when the archive holds it; a garment's and an outfit's own `source_id`
  carried (a round trip), and one that isn't a uuid dropping its row; unknown fields never copied; a
  `__proto__` key polluting nothing.
- `src/account/__tests__/closetImport.test.ts` — `runImport` against a fake store that keeps the
  database's keys and limits: new ids with the file's ids as `source_id` and the account as owner;
  each garment's photos queued once (one standing in for a missing other); outfits, items and the
  diary rebuilt on the new garments, a wear's photo under its new id; garment ids remapped inside plans,
  trips, the wishlist and dismissed combinations; a past plan and a combination naming a missing
  garment skipped; a network failure resumed without duplicates or a second queued photo; the same file
  again (state lost) and the account it came from adding nothing; refused rows skipped one by one; a
  trip over the limit skipped; another file's state ignored; a photo that can't be read stopping the run
  unrecorded and queued by the next one, while a damaged entry is skipped and counted; a finished run
  clearing its state, so the same file again reports nothing added and rows deleted since come back; a
  newer export's wear of an outfit already here going in beside the ones already there; a round trip
  mapping back to the original rows; the report counting saved outfits as the preview does, its skipped
  count including the file's unusable rows; progress up to every row.
- `src/account/__tests__/importState.test.ts` — the id map under `closetImport.<id>`, cleared by
  `forgetAccountOnDevice` and by `clearImportState`; another file's state and a value of another shape
  read as none.
- `src/account/__tests__/useClosetImport.test.tsx` — the import flow with the picker and the run
  mocked and the reader real: a cancelled picker; a valid export's preview; a JSON export, a newer
  format, a manifest that isn't JSON and an unsafe name each with its message and the picked copy
  dropped; a file that can't be opened dropping its copy too; a file over 2 GiB refused before it's read;
  one run at a time, even from a second screen; a finished run clearing its saved state; Import running with the kv state, queuing photos through
  the queue, then reporting, refreshing the closet and dropping the copy; a network failure keeping the
  file so Import again resumes the same run; leaving the screen closing and dropping the file.
- `src/__tests__/import.test.tsx` — the screen's copy and actions in each phase: what an import adds
  and leaves alone, the preview's non-zero counts and skipped entries, a file with nothing to import,
  the progress, the report, Import again after a failure that can resume and another file otherwise;
  leaving blocked while a run goes (the back chevron disabled, `usePreventRemove` on) and free otherwise.
- `src/account/__tests__/deviceFiles.test.ts` — `removeExports` deletes the JSON and ZIP exports and
  the export's photo folder and nothing else; `forgetDeviceFiles` also deletes the picked copies of
  imported files, the picker's photo copies and the cut-out outputs, and clears the image caches, also when a
  folder is already gone, and the home-screen widget, also when another step fails.
- `src/account/__tests__/deletionMarker.test.ts` — the `account.deleting.<id>` marker's states, and
  `forgetInterruptedDeletions` dropping a `deleting` account's data and marker while keeping a
  `reauth` one's and the active user's own, and recording a `queue.purge.<id>` request only for the
  dropped account.
- `src/account/__tests__/deletionFlow.test.ts` — `runDeletion`: the marker is written before the
  pause; deleted clears the queue, signs out, drops the data and marker and clears the device files,
  and a failing queue clear or kv cleanup still signs out; a per-user kv write after the cleanup is
  refused; `reauth` keeps the queue and data, marks `reauth` (not when supabase-js's own sign-out
  already dropped the data) and signs out; neither answer signs out another account that signed in
  meanwhile; `network` and `unknown` both keep the marker and the blocked queue; a second call while
  one runs is `busy`; the messages. `confirmPendingDeletion` never calls `deleteAccount`: `gone`
  gets the confirmed deletion's local cleanup and sign-out; `exists` within the 10-minute settle
  window of the marker stays pending, and past it removes the marker and runs the queue; a marker
  whose time can't be trusted (missing, malformed, or more than the settle window in the future) is
  stamped anew and stays pending, so the window starts over; `unknown` keeps both.
- `src/auth/__tests__/AuthProvider.test.tsx` (its interrupted-deletion part) — a session lost while
  a deletion is marked `deleting` drops that account's kv data and records a queue purge request; a
  `reauth` one keeps its data and records none; another
  user signing in drops a `deleting` account's kv data and keeps their own marker for their
  session's check; that account signing in again can write its kv data again.
- `src/account/__tests__/forgetAccount.test.ts` — every kv key under the user's id goes (each day's
  `today.occasion.<id>.<date>` too, the saved outfits, and the daily reminder's settings after its
  notification is cancelled), with the onboarding status and pending language save; another
  account's keys, the device's language preference and a `queue.purge.<id>` request stay; the
  user's later writes are refused
  (also the id-less onboarding and language entries), and lifted once that account signs in again.
  `forgetDisplayCaches` drops the display caches (the plans, a trip's check-offs and the challenge copy included) and
  keeps the queues and Logged ✓.
- `src/auth/__tests__/signOutLocally.test.ts` — against a real supabase-js client and a fake
  `fetch`: a deleted user's valid token (`user_not_found`), an expired token whose refresh is
  refused (`refresh_token_not_found`), and offline with an expired token (the stored session is
  cleared directly) all end in SIGNED_OUT with nothing left in storage; `storedSessionUserId`.
- `src/__tests__/profile-privacy.test.tsx` — through the real route tree: the section's note and
  buttons, what the export file holds, the widget note on Android only, and "Import a closet" opening its screen; Export replaces earlier exports (JSON and ZIP) in the cache
  directory and shares the ZIP as `public.zip-archive`, shows the photos' progress, and when the
  photos can't be saved shares the JSON as `public.json` with a notice; no share sheet on the device
  has its own message, and a failed export, file write or share shows the export message; a second Delete or an Export while the delete confirms are
  open does nothing, and two "Delete forever" presses delete once; Delete's two confirms (cancel at
  either does nothing), the upload queue paused before the function and cleared only after a
  deletion, then the local sign-out, the kv cleanup, the exports and image caches removed and the
  queue resumed; a failed deletion keeps the session, the queued photos and the data and can be
  retried; `reauth` shows "Sign in again, then delete your account again to finish." and signs out
  locally, keeping the queued photos and the data; Sign out is disabled while an export or a
  deletion runs, and a late `reauth` after another account signed in neither signs it out nor
  alerts it.
- `src/reminder/__tests__/dailyReminder.test.ts` — turning the reminder on: the Android channel
  before the permission request, iOS provisional counting as allowed, asking only when the system
  still can, one `DAILY` trigger at the chosen hour and minute on the reminder channel, the copy in
  English or Spanish with `data.kind`, and the id stored in kv `reminder.<id>`; with a plan in the
  next seven firings, seven `WEEKLY` triggers (one per weekday, the planned day saying "You
  planned: …" in English or Spanish, today's plan counting while today's time is ahead), and the one
  `DAILY` trigger for a plan past them; every weekly id stored, so a re-schedule cancels all seven
  even when the OS listing fails, and off clears them; `isReminderCurrent` against each held note's
  weekday and text (another language's daily text, a lone weekly note, a removed plan, and a plan
  moved to another day are all not current); denied and a
  scheduling failure store nothing; a re-schedule cancels the stored id first, and two at once never
  leave two notifications; off cancels and keeps the time; `forgetReminder`;
  `isReminderResponse` (only a default tap on the reminder). Against a fake of the OS's scheduled
  list: scheduling also cancels an orphan reminder (never another app notification), off cancels
  every reminder, and a re-schedule queued during an account deletion, or asked for after it,
  leaves none scheduled.
- `src/reminder/__tests__/ReminderSection.test.tsx` — Profile's section: off at 7:30 by default,
  the switch asks and schedules, a new time from the sheet re-schedules (the old id cancelled), a
  time picked while off is kept without scheduling, off cancels, denied stays off with the
  explanation and "Open settings", a scheduling failure says so, the Spanish labels, a
  re-schedule that fails elsewhere turns the switch off, and the switch, on or off, answering
  Today's reminder offer for good.
- `src/calendar/__tests__/occasionFromEvents.test.ts` — the keyword map in both languages (accents and
  emoji ignored, whole words only), an unmatched weekday event between 08:00 and 18:00 as the office but
  not outside those hours or on a weekend, a day off ("Out of office", "Vacaciones") silencing that guess,
  personal appointments counting for nothing, the order within a title and across the day, local
  midnight edges (an event ending at midnight or starting at the next one isn't today's), and all-day
  events at UTC midnights (Android: tomorrow's isn't today's in Bogotá) and at local ones (iOS), never
  triggering the work-hours guess. The review's misfires: a bare "cita"/"appointment" (odontológica, con
  el dermatólogo, EPS) counting for nothing while "cita romántica" is going out and "cita con el cliente"
  the office; "Holiday party" and "Office holiday party" as going out; a 30-minute "Vacation planning" or
  "OOO" leaving the day a working one while an all-day or 08:00–18:00 one doesn't; "Memorial Day"; school
  runs and kids' activities ("School pickup", "Recoger a los niños en el colegio", "Kids gymnastics",
  "Fútbol de mi hijo") counting for nothing; "clase de yoga" as sport; "Event planning meeting" as the
  office; and "Canceled:"/"Cancelado:" titles.
- `src/calendar/__tests__/calendarAccess.test.ts` — Android checks and asks `READ_CALENDAR` alone through
  `PermissionsAndroid`, never expo-calendar's READ+WRITE calls; a denial or "never ask again" is no access;
  iOS uses expo-calendar's full access and asks only while it still can; a throwing API is no access.
- `src/calendar/__tests__/readCalendar.test.ts` — nothing read without access; today's local midnight to
  the next from the visible event calendars only; canceled events dropped, iOS's raw `'cancelled'` and
  Android's `'canceled'` both; the native side's ISO strings
  read and an unreadable date skipped; an all-day event keeping its flag; any error null, with nothing
  logged.
- `src/calendar/__tests__/useCalendarOccasion.test.tsx` — off, signed out or not wanted (a choice made), it
  reads nothing and is settled at once; on, unsettled until the read answers; back in the foreground it
  reads again, keeping the earlier answer meanwhile; turning the switch off drops the occasion at once.
- `src/calendar/__tests__/CalendarSection.test.tsx` — Profile's "Use my calendar": off by default with
  its note, no permission call until it's touched, on after access is granted (announced), off with the
  message and "Open settings" after a refusal, on with that message when access was revoked later, the
  message gone once access is back on return to the app (after a refusal too, the switch left off), and off
  removing the setting.
- `src/widget/__tests__/OutfitWidget.test.ts` — the home-screen widget's layout as the widget runtime runs it:
  the string Babel makes of the `'widget'` function, evaluated with only the runtime's globals (components,
  modifiers, `_jsx`), so a reference to anything outside its body fails here, registered under `app.json`'s
  `OutfitWidget`. The empty state shows only its message; every state opens `dressingroom://`; today's
  snapshot shows its title, its day and weather, and one photo per piece with its label; a piece without a copy
  gets a tile with its name in `tileText`; four pieces fit the smallest size `app.json` declares (padding, tiles,
  gaps and two lines of text against `minWidth` and `minHeight`); the frame fills the cell with the block centered
  in it; drawn on a later day it shows "Open for
  today's" over dimmed photos; the dark palette under a dark scheme.
- `src/widget/__tests__/widgetSnapshot.test.ts` — the props in English and Spanish ("Mon, Dec 14 · 24 °C,
  sunny", "Lun, 14 dic · 24 °C, soleado"), the worn title, the day alone without the weather, photos in slot
  order with Today's piece names, the first four of five pieces, and the empty state per language.
- `src/widget/__tests__/outfitWidgetStore.android.test.ts` — on the in-memory file system (whose downloads can
  wait on a gate): a publish copies each thumbnail and shows the copies; an existing copy is reused, a replaced
  photo (a new `photo_version`) fetched again; no signed URL or a failed download gives a tile with no copy; a
  leftover `.part` never shows; the next outfit drops the copies it no longer shows; no piece writes the empty
  state and drops every copy; a snapshot that fails to write keeps the copies it still points at; a clear writes
  the empty state in the app's language and deletes the folder; a clear during a publish wins; a clear doesn't
  wait for a download in flight, and the publish it overtook writes nothing when the download lands (fails if the
  post-download check goes); a publish for an account other than the armed one is dropped, a clear disarms, and
  a publish that started before another account was armed writes nothing; neither call throws.
  `outfitWidgetLoad.android.test.ts`: importing the store loads neither `expo-widgets` nor the layout, and a
  layout that fails to load leaves every call a no-op. `outfitWidgetStore.test.ts`: the non-Android twin does
  nothing and never loads `expo-widgets`.
- `src/widget/__tests__/useOutfitWidget.test.tsx` — Today's outfit goes out once with the account and each
  piece's id, category, colors, photo version and signed URL; a wear writes again; a thumbnail that arrives
  writes again, a re-signed one doesn't; a return to the foreground writes again; a Today that settled with no
  outfit writes the empty state; nothing while it loads or once signed out, not even on resume.
- `src/reminder/__tests__/DailyReminderSync.test.tsx` — a reminder tap that launched the app or
  arrives while it runs opens Today and is cleared, another notification's doesn't, the listener is
  removed on unmount, a language change re-schedules an enabled reminder (never an off one), an
  enabled reminder the OS no longer holds is scheduled again on mount (one still there isn't), and a
  plan for the coming week re-schedules it naming the pieces still in the closet.
- `src/push/__tests__/pushRegistration.test.ts` — the device secret (256 bits as hex, made once, kept
  device-wide); turning a notice on: the permission, the token for the EAS project, and
  `register_push_token` with both choices and the secret; a denied permission, a failed token fetch
  or no project id (`unavailable`) and a refused registration storing nothing; both off and a changed
  token deleting the own row; a re-registered token leaving the pending list; sign-out deleting the own
  row, or (offline, an error, a stalled network) leaving the token pending, the pending list and secret
  surviving the account's kv; the flush sending the token with the secret and keeping what fails
  again; a `42501` starting a claim with a nonce and answering `verifying`, the code confirming only
  this account's pending claim and only with its nonce (an attacker's spends nothing), a reclaim
  deleting the previous token row, a refused code keeping the claim, the next launch asking again (or
  dropping another account's), turning both off and signing out dropping a claim in flight;
  `forgetPushTokenLater` queuing the token and turning everything off.
- `src/push/__tests__/PushSection.test.tsx` — both notices off by default; one on registers with that
  choice, the other on keeps the first, the last off deletes; "Notifications aren't available on this
  phone yet", the denied explanation with "Open settings", and a failed save, each leaving the switch
  off; a token another device holds saying the phone is being verified, not that it failed.
- `src/push/__tests__/PushTapSync.test.tsx` — a "ready to review" tap opens Review and a weekly summary
  tap opens Stats (at launch or while running), the listener goes away on unmount, and the reminder's,
  an unknown kind's or an action button's tap is ignored.
- `src/push/__tests__/PushClaimSync.test.tsx` — resumes the account's claim on mount, hands a claim
  code push and its nonce to `confirmPushClaim`, ignores other notifications, malformed codes and a
  push without a nonce, and stops
  listening on unmount.
- `src/voice/__tests__/speech.test.ts` — `pickVoice`: Latin American Spanish before Spain, es-MX
  first, Android's underscore tags, any voice in the language as a fallback, en-US first, an
  enhanced voice within a tag, and null with no voice in the language.
- `src/voice/__tests__/speechText.test.ts` — Today's, the rating's and For you's spoken text in
  English and Spanish, without weather, an occasion, reasons or a line.
- Listen on the screens, in `today.test.tsx` (the pieces, weather and occasion with the en-US voice;
  a second tap, the end of the speech, leaving the screen and "Another" stop it; the es-MX voice in
  Spanish; hidden with voices but none in the language; a speak error alerts), `rate.test.tsx` (the
  score, label and reasons; none while loading; unmounting stops it), `for-you.test.tsx` (each
  idea's text; another idea's Listen takes over; leaving the tab stops it) and `stylist.test.tsx`
  (each reply, `autoPlay` with "Speak replies", stopped when dictation starts).
- `src/voice/__tests__/occasionFromSpeech.test.ts` — every occasion from Spanish and English
  phrases, accents and capitals, the keyword order ("salir a correr", "cena formal", "fiesta en
  casa", "work out", "home office", "oficina en casa"), "office" and "la u" in Spanish, whole words
  only ("networking", "classic"), "cita médica" left unmapped, each language's own words, and null
  for empty or unrelated speech. `dictation.test.ts` — `recognitionLanguage`.
  `useDictation.test.tsx` — a mic taking over aborts the other's session and that session's late
  `end` doesn't stop the new one (which gets the result), and a mic unmounted during the permission
  prompt never starts.
- Dictation on the screens, in `city.test.tsx` (the mic asks for the microphone, starts on-device
  in en-US and fills the field, which then saves by name; a second tap stops; denied explains and
  never starts, with "Open settings"; nothing heard keeps the field and says so; no mic without
  recognition; closing while listening aborts) and `today.test.tsx` ("a meeting at work" picks
  Office and stores it, "fiesta" picks Salidas in Spanish with es-MX, unrelated words say they
  weren't caught, a denied microphone offers "Open settings", dictating stops Listen first, and a
  late `onStopped` from an earlier utterance doesn't reset the current one).
- `src/lib/__tests__/e2eLaunch.test.ts` — the Maestro launch check: on iOS `-e2e 1` in the user
  defaults, on Android a launch from a link with `e2e=1` (not `e2e=0`, another link, no link, an
  unparsable one, or the iOS default) is an end-to-end launch; no native settings or linking module
  means it isn't, a release build never is (and keeps its toasts), and only an end-to-end launch
  hides LogBox's toasts.

Accounts, onboarding and the profile:

- `src/__tests__/auth-guards.test.tsx` — the root guard: no route and the splash screen while the
  session loads, signed out to Welcome (a deep link too), the code screen part of the signed-out group
  after a sign-up hand-off, a link to it with nothing handed over landing on Welcome, and signed in to
  onboarding or the tabs. The Apple redirect route (`/auth/apple`): signed out on Android with no sign-in in
  flight it finishes one with the link's code (`resumeAppleWebSignIn`) and lands on Welcome, and a code Auth
  refuses is said there; while Welcome's own sign-in is in flight it leaves the code alone and goes back to that
  same Welcome (what was typed there survives); a redirect without a code finishes nothing; signed in (it lands on
  Today, or in onboarding when that isn't finished) and on iOS a link never reaches `resumeAppleWebSignIn`. Signed in, a
  navigation to `/` from outside the tabs lands on Today: Review's Today button and the reminder's tap over a pushed
  screen, and the city sheet's close when a link opened it. And a session change under the mounted navigator: signing
  out on Today lands on Welcome, signing in on Welcome lands on Today. expo-router 58.1 fails 7 of these 19 cases
  ([`owner-runbook.md`](owner-runbook.md#4-eas-project-and-builds)).
- `src/__tests__/root-layout-loading.test.tsx` — a later loading state keeps the auth screens
  mounted instead of unmounting the navigator.
- `src/__tests__/root-appearance.test.tsx` — the stored Appearance choice applied when the root layout loads, before
  the first render; Dark chosen on a light phone making the status bar's icons, the root view and navigation dark; and
  following each scheme, the status bar's icons (`light` on dark), the root view's background and React Navigation's
  theme (`dark`, the background) from the palette. `src/ui/__tests__/navigationTheme.test.ts` — the theme's colors from
  each palette and React Navigation's own fonts kept.
- `src/__tests__/error-boundary.test.tsx` — the root `ErrorBoundary`: "Something went wrong" with Try
  again calling `retry`, the error reported once across re-renders, the chosen language and Appearance (it sits
  outside the layout's providers), and, as a release build, a check for a fix at once and "Restart to
  update" (calling `reloadAsync`) once one is downloaded.
- `src/__tests__/min-version.test.tsx` — the launch check through the real root layout: a build
  below `min_app_version()` shows only "Update Dressing Room" (the splash hidden), whose button opens
  the update page; the same version or a failed check opens the app as usual.
- The suites that render the root layout mock `src/lib/errorReport.ts` and `src/lib/minVersion.ts`
  with `src/test/errorReportMock.ts` and `src/test/minVersionMock.ts`, so they never load the
  Supabase client.
- `src/__tests__/auth-screens.test.tsx` — Welcome, Sign in and Forgot password: field validation
  before any call, the social buttons (no Apple on Android while `apple_web_sign_in` is off, cancel shows
  nothing, disabled while one runs), service errors (an email in use under the email field), a sign-up without a session handing the
  trimmed address and the password to the code screen in memory and opening it (and one with a session
  opening nothing), a sign-in Auth answers `email_not_confirmed` handing over the address alone and
  opening it with no error, the reset code's two steps
  (format, invalid code, resend, change email, "Too many codes sent" under the email field), and Welcome's privacy policy link in the app's
  language. Its "the sign-in check" block: with no site key each call goes out with no token and no
  sheet; with one, sign-up and sign-in wait for the check and send its token; a cancel leaves the form
  as it was with no error; a `captcha_failed` answer with no key known re-reads the config once, shows the
  check and retries once, and a refusal that persists shows "The check didn't go through" after two
  calls; the reset code and each "Send a new code" get their own token, and a cancel on either step
  shows nothing. The auth screen suites stand `src/lib/publicAppConfig.ts` in with
  `src/test/publicAppConfigMock.ts` (no site key) and Reanimated with `src/test/reanimatedMock.ts`.
- `src/__tests__/verify-email.test.tsx` — the sign-up code screen, on fake timers, with the Auth steps
  mocked: after sign-up, the conditional copy ("If {email} is new here…"), the spam hint, "Already have
  an account? Sign in" and "Send a new code in 60 s" counting down to an enabled "Send a new code"; a code
  that isn't 6 digits refused before a request; 6 digits checked on a verifier of its own, the typed
  password claimed on it before the session is handed over, and no navigation (the guard does it); a
  password that can't be saved signing nothing in, with Try again claiming it again and Continue
  signing in without it; a wrong code under the field with nothing else called; a session that fails to
  start retried without the spent code; after a sign-in, its own copy, no password claim, a new code
  offered at once and no sign-in link; a new code's note and the wait starting again, "Too many emails
  sent" past the cap; with a site key, the check's token on "Send a new code", and a closed check
  showing nothing; a link's params ignored, the password gone from the hand-off once the screen opens,
  and nothing handed over redirecting to Welcome with no request. `src/auth/__tests__/useResendCooldown.test.tsx`:
  60 whole seconds down to zero, `restart`, time away read from the clock, the interval cleared on
  unmount. `CodeField.test.tsx`: the one code field's number pad, autofill, 6-character limit and
  label. `signUpHandoff.test.ts`: nothing until a hand-off, read until cleared, the newest one kept.
- `src/auth/captcha/__tests__/` — the sign-in check ([`red-team.md`](red-team.md#sign-up-and-sign-in-captcha)):
  `runWithCaptcha.test.ts` (no key: no check and no token; a key: the check's token; a cancel calls
  nothing; a refusal re-reads once and retries once, never a third call; each run solves its own
  token; a check that finds the key gone calls without one); `captchaPage.test.ts` (the page URL with the key encoded; navigation allowed only to this
  repo's Pages site, `https://challenges.cloudflare.com/` and the two blank frames, and blocked for
  look-alike hosts, `@` tricks, `http`, `intent:`, `javascript:`, `file:` and `data:`; a message accepted
  only from the page's URL or, as Android reports it, its origin, and only as a token-shaped string or a
  typed token, error (its reason `load` or `widget`, anything else read as `widget`) or expiry); `webPage.test.ts` (`web/captcha.html`: one inline script and style,
  each pinned by its sha256 in the CSP, which allows nothing else but Cloudflare's challenges; its
  script, run in `node:vm` against a fake window, loads `api.js` explicitly, renders with the key,
  the theme, no retry and no feedback form, posts the three messages, reports a failed `api.js` load
  as a `load` error and Turnstile's own error and a malformed key as `widget` errors; `index.html` runs nothing); `CaptchaSheet.test.tsx` (the URL and
  theme, the hardening props and no injected script, a token handed over once and only from the page,
  a load error, a 404, a failed `api.js`, Android's renderer crash, iOS's content process ending or the
  30 s timeout showing "The check didn't load", Turnstile's own error showing "The check couldn't
  start", either announced once to VoiceOver, Try again calling for a fresh start once per tap, Cancel
  and the back button cancelling); `useCaptcha.test.tsx` (one read per visit, the sheet only with a
  key, the keyboard dismissed before the sheet opens and left alone without a key, the token reaching
  the call, a cancel, the re-read on a refusal, Try again reading the config again and reloading with
  the key it finds or going ahead without a token once the key is gone, and leaving the screen while
  the check is open).
- `src/profile/__tests__/AboutSection.test.tsx` — Profile's About: the version alone, "built-in" on
  the build's own bundle, the channel and a short update id once an update runs, an unknown version, the policy per language, the contact
  `mailto:`, and 44 pt link rows whose text isn't clamped.
- `src/profile/__tests__/AppearanceSection.test.tsx` — Profile's Appearance: System, Light and Dark as tabs with System
  chosen by default, the stored choice shown, choosing Dark stored and applied through `Appearance` at once, the chosen
  tab doing nothing, the Spanish labels, and the choice re-rendering the rest of the app at once though `Appearance`
  sends no event (as on Android). `src/ui/__tests__/appearance.test.ts` — the device-wide key, `system` when
  nothing, an unknown value or an unreadable store, each stored value read back, Light and Dark overriding the scheme,
  System handing it back (`unspecified`), and a save stored and applied. `appearanceSync.test.tsx` — with Android's
  `Appearance` modeled (the night mode set after a delay, the scheme cached before it lands, no event): Light or Dark
  and then System going back to the phone's scheme, both ways, and the stored choice applied again on mount and on each
  return to the foreground.
- `src/auth/__tests__/AuthProvider.test.tsx` — the session, an offline launch, the home-screen widget cleared whenever a
  session ends (a signed-out launch too, never by a sign-in or refresh) and on a switch to another account with no
  sign-out, before arming the new one, the language sync, the time
  zone stored only when it changed (a failed save silent, retried at the next launch; `src/lib/__tests__/deviceTimeZone.test.ts`
  reads it),
  and the shared profile: read at sign-in (no row as `{}`), an error until a retry succeeds (loading
  while it runs), a failed refresh keeping the last good profile, a foreground or reconnect after an
  offline launch reading it again, `replaceProfileLocal` merging a saved patch, and another account
  or a sign-out dropping it; a session that ends without Sign out queues that account's push token
  (`forgetPushTokenLater`) and flushes the pending list; a session that ends turns off that account's daily reminder, keeping
  its time; another account signing in or a sign-out forgets the quota counts (`forgetQuota`), a token
  refresh doesn't. Screen suites stand it in with
  `src/test/authMock.ts`, a store that re-renders on `setAuth`.
- `src/auth/__tests__/accountSecurity.test.ts` — sign-in and security against a fake client: an
  email, Google-only, Apple-only and email-plus-Google account; a change waiting (`new_email`); the
  stored session offline; `changePassword` with and without the nonce and its error codes
  (`reauthentication_needed` → `needsCode`, `same_password`, `weak_password`,
  `reauthentication_not_valid`); `sendReauthCode` inside the resend window and at the cap;
  `changeEmail` applied at once or pending, an address in use, the window, the cap and a malformed
  address; `confirmEmailChange` trying the new address then the current one, done only when the
  answer's user has the new email, a code neither takes, and offline. `validation.test.ts` pins the
  8-character rule, the mismatch and `isCodeFormat` (exactly 6 ASCII digits).
- `src/__tests__/change-password.test.tsx` and `change-email.test.tsx` — the two screens with the
  account calls mocked: a mismatch or a short password, an empty, malformed or unchanged address
  stopped before a request; the reauthentication code step (a malformed code, "Send a new code", a
  wrong code, a refused password going back to the passwords), the success saying other phones will be
  signed out; the email code step, opened directly for a change already waiting, the partial
  confirmation asking for the other code, "Send the codes again" and "Use a different email", and the
  screen reached while the flag is off changing nothing; the
  sign-in messages for an address in use, too many requests and a wrong code.
  `src/profile/__tests__/SecuritySection.test.tsx` — the two rows for an email account (also with
  Google linked), the provider line for Google, Apple or both, the pending line, and no email row nor
  pending line while the flag is off or unreadable. `accountSecurity.test.ts` also reads the flag,
  off on a failure. Profile suites
  stand the module in with `src/test/accountSecurityMock.ts`.
- `src/quota/__tests__/` — `quotaClient.test.ts` (the read's mapping, an unknown kind skipped, a
  failure thrown); `quotaStore.test.tsx` (one shared fetch, the 60 s reuse, a new local day, a 429
  shown at once then refetched, a use during a fetch fetching again, a failure and Try again, a late
  answer after `forgetQuota` ignored); `quotaRules.test.ts` (never under 0, when the line shows, the
  reset time in Bogotá in both languages); `QuotaLine.test.tsx` (hidden, "3 of 20 left today" with
  the kind in its label, the singular, none left, a lowered limit, never for a 1-a-day kind);
  `QuotaSection.test.tsx` (a row per kind in order, store links and polls included, the reset lines (midnight, or the server's time for a
  counter on the UTC day), Spanish's singular, loading, failure and Try again, and in a tab that stays
  mounted a refocus after midnight reading the new day, a refocus within a minute reusing the answer
  and one after it reading again, and coming back to the foreground after the minute reading again). A
  suite that renders a quota reader without the Supabase client mocks `src/quota/quotaClient.ts`
  with `src/test/quotaClientMock.ts` (a read that never settles) and builds statuses with
  `src/test/quotaFixture.ts`; the screen suites check each line's place (Today under the chips, the
  rating, the stylist's input, the buy check, the trip form, Profile under About, the review's
  extraction reset time) and that it hides beside a screen's own over-quota message.
- `src/auth/__tests__/authService.test.ts` — sign-up, sign-in (`email_not_confirmed` read as
  `emailNotConfirmed`), the sign-up code (`verifyOtp` type `email` on the verifier, a wrong code
  `invalidCode`, an answer without a session never a sign-in), the password claim (`updateUser` on the
  verifier, `same_password` as done, other failures back), the session handed to the app's client
  (`setSession` with the tokens) and a new code (`resend` type `signup`, its captcha token only when given,
  `captcha` and `network` answers),
  sign-out (offline falls back to a local sign-out), the password-reset request (no account and GoTrue's resend window answer ok; its
  hourly cap and any other `over_email_send_rate_limit` wording answer `tooManyCodes`) and its confirmation, against a fake client; sign-up, sign-in and the reset request send a captcha token in their options only when given one, and a `captcha_failed` answer comes back as `auth.error.captcha`. `errors.test.ts` maps Auth and native errors to
  message keys (`captcha_failed`, and an older Auth's 500 naming the captcha, to `captcha`), `nonce.test.ts` checks the Apple nonce and its SHA-256, and
  `signOutOffline.test.ts` signs out offline with an expired session and clears only the session's
  storage keys. `emailCap.test.ts` runs sign-up, a new sign-up code and the reset request on a real
  supabase-js client whose fetch answers GoTrue's 429 bodies: the hourly cap says `tooManyEmails`,
  `tooManyEmails` and `tooManyCodes`, the resend window `rateLimited`, sent and sent. `useSignOut.test.tsx`: an explicit sign-out drops the display caches but keeps the
  upload and wear queues, and a failed one keeps everything.
- `src/auth/__tests__/appleWebAuth.test.ts` — Sign in with Apple on Android against a fake client and a fake
  auth session: `codeFromRedirect` (the query's code; none with an error in the query or fragment, no code, an
  empty one or no URL); `signInWithOAuth` with `dressingroom://auth/apple` and `skipBrowserRedirect`, the tab
  opened with that URL and redirect (by default through `expo-web-browser`'s `openAuthSessionAsync`, the mocked
  module); the code exchanged with that flow's id, and Apple's refresh token sent to
  `apple-token` without waiting (only the outcome word logged, never the code or token; no call without a
  token; a failed call still signed in); a closed or dismissed tab a cancel and another result `appleIncomplete`,
  both with no exchange; a redirect with an error or no code `appleIncomplete`; the exchange's failures (offline
  `network`, a rate limit `rateLimited`, anything else `appleIncomplete`); an OAuth URL that can't be built opening
  no tab; a throwing tab mapped; in flight from the start until it settles, a throw included;
  `resumeAppleWebSignIn` exchanging without a flow id, and a code with no verifier on this phone changing nothing.
  `useAppleWebSignIn.test.tsx`: no read off Android; on Android the flag after one read, off when it's off, when the
  read fails, and never set after unmount. Welcome on Android (`auth-screens.test.tsx`, "Sign in with Apple on
  Android"): Continue with Apple once the flag is on, below Google, calling the web sign-in and not the native one;
  a closed tab shows nothing; Apple not finishing shows its copy in the social section; an error the redirect
  route handed over shows once. On iOS, Apple comes first.
- `src/__tests__/auth-keyboard.test.tsx` — Welcome, Sign in, Forgot password and Verify email avoid the
  keyboard once on Android: only `Screen` sets a `KeyboardAvoidingView` behavior (`padding`); and on
  both platforms each one's anchored button sits inside a `padding` avoiding view, so it rides above
  the keyboard (the screen's own on Android, where these four opt in with `ctaAboveKeyboard`, the outer
  one on iOS).
- `src/__tests__/onboarding.test.tsx` and `onboarding-arrival.test.tsx` — each step's saves, skips
  and errors, the body-type helper and height slider, a relaunch mid-onboarding, never overwriting
  a finished profile, and landing on the Closet after the last step.
- `src/__tests__/profile.test.tsx` — the Profile tab: prefilled sections, Save shown only for a
  change and sending only the changed fields, "Saved" fading after 2 seconds, its error by the
  button until the next edit, inline validation, the
  language switch and its saves, the Laundry switch saved outside Save, the color palette's row right after
  "Your style" (opening `/palette`), "Use my calendar" under Calendar right after the daily reminder,
  household mode as a coming-soon row, "Restore hidden suggestions"
  (the count, the confirm, the restore clearing the device's copy, and a failure keeping the count),
  another account signing in, and sign-out.
- `src/__tests__/laundry.test.tsx` — Laundry day: the laundry listed with a "Washed" switch each, a
  switch putting one garment back (and off again), "All washed" in one write that announces and
  leaves, a partial failure staying, offline putting the switch back, and an empty laundry.
- `src/profile/__tests__/LaundrySection.test.tsx` — Profile's Laundry: the switch saved at once and
  put back on a failure, the sheet's value per slot, "Never" below 1 and 30 at most, Done saving only
  the changed columns and nothing when unchanged, and each stepper row adjustable by a screen reader.
- `src/__tests__/city.test.tsx` — Today's city sheet: a typed city, the current location (or a
  denied permission), an unchanged city, a failed save or profile read.
- `src/profile/__tests__/` — `profileRepository.test.ts` (updates of only the patch, an update that
  reaches no row as an error, the server-stamped onboarding time, error mapping),
  `profileDraft.test.ts` (the form state, its patch and the changed fields), `validation.test.ts`
  (the measurement ranges), `bodyType.test.ts` (the body-type table), `useClothingType.test.tsx`
  (every category until the shared profile is known), `useCurrentCity.test.tsx`
  (city-level precision only) and `ProfileForm.test.tsx` (the body-type grid and the height row at
  a large text size).

Outfits, Stats and Diary:

- `src/outfits/__tests__/noOutfitCause.test.ts` — each cause of an empty Today and their order, a
  dress as a base, donated and uncategorized garments never counting, a lent shoe not usable, the
  laundry as the cause when a laundry day would make an outfit (not when the piece is out of
  suggestions, nor when an outfit would still be missing a piece), and no cause for a closet that can
  make an outfit.
- `src/reminder/__tests__/ReminderPromptCard.test.tsx` — Today's reminder offer: hidden until due,
  "Yes" storing the answer before the permission prompt and turning the reminder on at the stored
  time, a denial with Profile's message and "Open settings" until closed, a scheduling failure, "Not
  now" asking nothing and never again, hidden with the reminder on, and one flag per account.
- `src/__tests__/today.test.tsx` — Today's route and its parts in `src/outfits/today/`: the home-screen widget
  (the list's first outfit, kept through "Another"; the worn one after "I'll wear it", even when it isn't the
  first; the empty state for a closet too small for an outfit; nothing while the list loads; with a plan, the
  plan over the list's first and "Wearing today" once the plan is worn, an outfit worn from the list over the
  plan, and the plan with a closet too small for an outfit); the lucky list ("More ideas" after the outfit card, its four
  buttons opening the stylist, the buy check, the planner and trip packing): the occasion chips, debounced refetches on
  closet changes (a piece taken out of suggestions too), one fetch at a time, "I'll wear it" with a
  reused wear id and its Undo, "Not for me" (the combination dismissed or one piece turned off, the
  next outfit shown, a refetch only with fewer than 3 left, a dismissal surviving a restart, the
  5-second Undo, a failure keeping the outfit), a closet row cached without `suggest` still shown,
  an empty list's cause with its action and "Build your own" (the laundry's "Laundry day", also in
  place of a `too_small` caused by the laundry), the outfit just worn kept on Today with "Logged ✓"
  and its Undo after the wear sent its pieces to the laundry and after the refetch that drops it or
  answers `too_small`, the
  first-move laundry note, last month's recap offered under the outfit, the reminder card after the first wear
  (never with the reminder on, never again once answered),
  the too-small, weather,
  quota and error states (over quota opens Build, a missing piece the closet), the staged loading
  copy, the stored list offline (its note wraps at a large text size), and Share (the outfit's card
  with its score shared as a PNG, a failed share and a device that can't share shown in the sheet).
  "Planned for today": the plan shown first (the stored one at once, then the window refreshed), no
  wear until its own "I'll wear it" (the plan's occasion, its Undo), a piece gone or in the laundry
  left out and the button disabled without a complete outfit, a piece worn today kept with
  "Logged ✓" after it went to the laundry, no card for another day's plan, and
  "Plan ahead" and "Pack for a trip" opening their screens. The calendar's occasion: with the switch on,
  one fetch, with the occasion today's events name and "From your calendar" under the chips; another chip,
  stored, winning for the day after a restart; the calendar's chip cleared stored as `none` and kept
  cleared; nothing read with the switch off; revoked access quietly fetching without one; a read that
  never answers letting the list load after 3 s, and one that answers after them filling the chip with one
  more fetch; wearing or rating the calendar's outfit keeping its occasion for the day, so a later calendar
  change can't swap the list; the note as a polite live region and the pick announced once a day; and no
  event title in kv, the list request or the wear.
- `src/__tests__/build.test.tsx` — Build's slot rows, category chips, one-pieces and the optional
  row, a pick moving on to the next empty slot, the disabled button naming what's missing,
  unavailable garments left out, and a slot row at a large text size. Opened with `?planFor=`: the
  "Planning for" line, "Plan this outfit" sending the ids to `/plan` (and leaving plan mode), Cancel,
  and a day outside the window ignored. "Edit in Build" (`?ids=`): the rows prefilled, what was left
  out counted (in the laundry, gone, malformed), the occasion and the saved outfit handed to the
  rating, Cancel, a new link starting over, switching to and from a past day (its picks never carried into planning), and a link opened before
  the closet loads. A past day (`?logFor=`): the 30-day strip, every piece
  still in the closet (lent and in the laundry too, not donated), the wear logged on the chosen day with
  its occasion, then the Diary opened on it, queued offline, a refused one keeping the picks and the
  wear id, Cancel, today or an older day ignored, and while it's being sent: leaving Build, Cancel waiting, and
  another link taking over. `src/outfits/__tests__/buildParams.test.ts` covers
  the links themselves: the past days, the ids, occasion and saved id, the prefill and `buildLink`.
- `src/__tests__/plan.test.tsx` — the planner: 14 days from today with planned days marked, a Saved
  outfit or one of Today's stored suggestions planned for the chosen day (stored and shown as the
  day's plan), "Build one" opening Build for that day, an outfit sent back from Build preselected, a
  link's day outside the window or unknown ids ignored, Remove, a failed save explained, and the
  Spanish copy.
- `src/__tests__/trip.test.tsx` — "Pack for a trip": the request (city, dates, occasion, language,
  local day), each day with its forecast or "Forecast unavailable" and its outfit, the packing list
  by slot with checkbox rows, a check-off kept across a remount and a new plan of the same trip,
  Save only on the tap (then "Saved ✓"), a saved trip opened without a call and deleted, the
  dictation mic filling the city, the not-found, quota and offline copy, a too-small closet, and the
  Spanish labels.
- `src/trips/__tests__/tripClient.test.ts` — `planTripRequest`'s body and error mapping, and
  `isTripResponse` accepting a plan or `too_small` and refusing another shape.
- `src/__tests__/stylist.test.tsx` — "Ask your stylist": an empty chat's four example questions (one
  sent as the user's message, gone after it; Spanish for a Spanish phone); the privacy line; a message sent with the
  local day and language and its reply with Listen; the conversation carried to the next message;
  dictation filling the field, saying when it heard nothing, and stopping speech; a new reply
  announced to VoiceOver (a live region for TalkBack) unless read aloud; "Speak replies" skipping a
  reply that arrives while dictating and stopping when switched off; "Speak replies" reading a new reply (and nothing
  read with it off); an outfit reply with only the pieces still in the closet, "Rate it" and "I'll
  wear it"; New chat; over the quota (sending disabled, no retry); network, unavailable and unknown
  failures with "Try again" resending; Spanish copy; Back.
- `src/__tests__/wishlist.test.tsx`, `src/wishlist/__tests__/` — the wishlist: what each item shows, the empty
  list and a failed load; "Check again" (the new result, over the quota, an item removed elsewhere); "I bought
  it" (the photo queued with the price, brand and attributes, then the item removed; once on a double tap;
  nothing without the photo; only Remove left when the removal failed, also after reopening); Remove asking
  first; errors on their own card, and results and errors announced. The repository: a full list said before any
  upload or after another phone filled it, photos taken away after a refused insert, a lost answer read as saved, a
  retry writing the edited values. `pendingSaves.test.ts`: the record kept until a save's end is known, and the sweep.
- `src/__tests__/sell.test.tsx`, `src/resale/__tests__/` — "Sell it": nothing drafted until asked, and once on a
  double tap; the edited text shared; the price range (rounding, none without a price); the listing's size, brand
  and condition lines; the country's sites and none elsewhere; failures; "Mark as sold" asking first.
- `src/closet/__tests__/duplicates.test.ts` — Review's duplicate rule: an exact duplicate, another color, a lent,
  laundry, donated and sold original, another fabric or fit, and two photos of one piece read in either order.
  `src/__tests__/review.test.tsx` holds its note: keeping, deleting only after the confirmation and moving on to the
  next card, the buttons that wait meanwhile, and staying out of the batch.
- `src/__tests__/buy-check.test.tsx` — saving to the wishlist (the optional fields, a full list, a retry under the
  same id) and "Should I buy it?": the first open's line, once per account; the privacy line and both photo sources;
  a gallery photo prepared on the device then sent with the local day and language; the camera
  asked for first (denied: an alert, no camera); a canceled picker; each verdict's sentence, the
  item and the count; duplicates opening their garment (a deleted one left out); "Add to my closet"
  enqueuing the original photo once, and not shown as added when the queue couldn't copy it; the
  camera shot deleted on "Check another", on leaving and after a failed decode; a gallery pick's cache copy
  deleted and an original outside the cache never; "Check another"; not clothing, the quota (no retry), offline
  ("Try again" resends without picking again), a photo the device can't decode (never sent); and
  the Spanish copy.
- `src/__tests__/add-link.test.tsx` — "Add from a store link": text that isn't a link and an http
  link refused on the phone with no call; a found product's photo, name (or "No name on the page"),
  brand and price, "Add to closet" queuing the photo with the price, brand and name, deleting the
  cache copy and returning to the closet; "Another link" and leaving deleting the photo; each failure
  reason's line with "Use a screenshot instead" and Try again; the screenshot queued with what the
  page said, a canceled one staying; over the quota with no Try again; offline's Try again; a photo
  the phone couldn't save; a share filling the field with its link alone and waiting for Find it, a
  share without one, and no read from the route alone; leaving while the page is read (no photo written) or while
  the photo is written (deleted once written); a double tap on "Add to closet" adding once; the quota
  line at 3 left.
- `src/linkImport/__tests__/linkImportClient.test.ts` — `importLink`'s body and error mapping;
  `isImportLinkResponse` accepting each answer shape and refusing a long name, a price without its
  currency, a non-ISO currency, a negative price, a long brand, an http or missing source, an unknown
  reason, an unknown image type or non-base64 data, an ok without an image; `detailsFromProduct`'s
  note ("{name} · {color}"), a name alone, nothing → none, and never the link.
- `src/share/__tests__/incomingShare.test.ts` — no module, no share; a text (cut at 2,000), an image's
  cache copy; a blank text, a non-file image, an unknown kind, a malformed answer or a failing module
  → none; the `onShare` subscription and its removal. `ShareIntentSync.test.tsx` — a shared link
  opening `/add-link`, which takes its text; a shared image opening `/add-shared` with nothing queued;
  nothing pending; a share while the app is open; a share announced mid-read read right after; a share
  still being read when the sync mounts again opened once; a share read as the sync went away opened
  at its next mount.
- `src/__tests__/add-shared.test.tsx` — the shared photo shown with nothing queued or deleted; "Add to
  closet" queuing it once (a double tap too), deleting the copy and returning to the closet; Cancel
  and leaving deleting it unqueued; a copy the queue couldn't take kept; nothing held → "There's no
  shared photo to add." and only the back chevron.
- `src/buyCheck/__tests__/buyCheckClient.test.ts` — `checkPurchase`'s body and error mapping (413
  is `unknown`), and `isBuyCheckResponse` refusing an unknown verdict, count, id, category or color,
  or more than 3 duplicates.
- `src/stylist/__tests__/stylistClient.test.ts` — `askStylist`'s body and error mapping, the answer
  guard (empty or over-long replies, bad or too many outfit ids refused), and `historyForRequest`
  (the last 12 turns starting with the user's, the 4,000-character total).
- `src/trips/__tests__/tripChecks.test.ts` — `tripKey` (city case and spaces aside), check-offs per
  trip in kv `trip.checks.<id>` following each toggle, only the latest 20 trips kept, and account
  deletion clearing them.
- `src/trips/__tests__/savedTrips.test.ts` — the list (newest first, capped, an unreadable snapshot
  dropped), a save with its snapshot, a failed save as `network`, and a delete by id.
- `src/planner/__tests__/plannedOutfits.test.ts` — `listPlans` (the window, by day), `planOutfit`
  (the RPC's arguments, no occasion left out, its refusals as `invalid`, offline as `network`) and
  `removePlan` (a plan already gone counts as removed).
- `src/planner/__tests__/planStore.test.ts` — `planDays` across a month end; `refreshPlans` storing
  the window in kv `plans.v1.<id>` and keeping the stored plans on a failure; an unreadable value as
  none; `savePlan` and `deletePlan` touching the store only after the server; `usePlans` following
  every write; account deletion and an explicit sign-out clearing the key.
- `src/__tests__/rate.test.tsx` — the rating screen: the score, label, confidence and reasons,
  the confidence line only when low or estimated, the success haptic, the swap (hidden when its target is out of suggestions), Save through its sheet with its score, the trimmed name (40 at most, kept after a failed save) and the occasion, Cancel, and its link to the Closet's Saved segment (for an outfit adjusted from a saved one: "Save changes" with the keep-name hint or "Save as new", a saved outfit gone meanwhile, a malformed saved id offering a plain Save), "Edit in Build", "I'll wear it" and its Undo, the quota (opening Build) and error states, the staged loading copy, and the ring named in Spanish too. "Missing something?": shown under 70 without a swap, naming the stored For you idea for the weakest slot (never one the closet now owns), only in the app's language. Share: the card with the pieces, score and footer, the captured PNG shared, a failed capture shown in the sheet, no Share while loading, and the Spanish copy.
- `src/__tests__/for-you.test.tsx` — For you's cards, the stored ideas per language (one bought
  since hidden; a donated pair, another first color or another category not counting), the too-small,
  quota and offline states, one request at a time, and "Search in stores": the region's stores in a
  sheet (Colombia's three, the fallback's two), a pick opening its search, Cancel, a browser
  that won't open, and the header's "Should I buy it?" and "Ask your stylist" opening `/buy-check`
  and `/stylist` in both languages.
- `src/outfits/__tests__/storeLinks.test.ts` — `storeLinksFor`: each region's stores and exact
  URLs, a lower-case or missing region, every query and the `gl` region URL-encoded, and Mercado
  Libre's hyphens.
- `src/outfits/__tests__/shareOutfit.test.ts` — the captured PNG shared with its MIME type, no
  capture when the device can't share, a capture or share-sheet failure answering `failed`, and
  the temporary file released after the share sheet (also when it fails, never without a capture).
- `src/outfits/__tests__/ShareOutfitSheet.test.tsx` — "Share image" disabled until every
  thumbnail has loaded or failed (a piece with no thumbnail waits for nothing, no thumbnails is
  ready at once, 3 s is enough without them), and the card inside the sheet's scroll view.
  `ShareCard.test.tsx` — under a dark phone the card keeps the light palette.
- `src/ui/__tests__/TextField.test.tsx` — in each scheme, the placeholder's color and the iOS keyboard's appearance.
  `ThemedSwitch.test.tsx` — in each scheme, the violet track when on, `switchOff` when off and a white thumb.
- `src/ui/__tests__/BottomSheet.test.tsx` — the sheet slides up, or fades in with Reduce Motion on, and its title
  is a header in the brand heading face.
- `src/__tests__/wornToday.test.tsx` and `src/outfits/__tests__/wornToday.test.ts` — "Logged ✓"
  shared by Today and the rating per user and day, also after a restart, and cleared for a deleted
  wear.
- `src/outfits/__tests__/wearQueue.test.ts` — "I'll wear it" offline: a network failure queues the
  wear and any other failure doesn't, one entry per wear id, the flush in order (an invalid wear
  dropped, a network error stopping it, nothing sent under another user's session, two flushes at
  once sending each wear once), `withQueuedWears` for Stats and Diary, and a wear being sent that
  can't be dequeued. `WearQueueFlusher.test.tsx`: flushes on mount with the stored session as the
  guard, on foreground and reconnect, and refreshes the closet after a send.
- `src/outfits/__tests__/useStoredQuery.test.tsx` — one request in flight with triggers queued
  once for the latest inputs, a queued trigger dropped once disabled, the stored answer while the
  first fetch runs and offline, a failed refetch keeping this session's answer, reload, another
  query's answer kept only as the last one, and nothing set or stored after unmount.
- `src/outfits/__tests__/useWearLog.test.tsx` — a wear logged once (a second tap ignored), marked
  worn and refreshing the closet; a failure kept for its outfit and announced, with the retry
  reusing the wear id; the offline queue and its note; a late answer after unmount still
  marking the outfit worn; and the undo (a sent wear deleted, a queued one dequeued, offered for
  5 seconds or 15 with a screen reader, a failure keeping the wear and offering Undo again, and a
  wear a flush is sending found on the retry); a logged or queued wear making the reminder prompt
  due, never a failed one, one with the reminder on or with stored reminder settings, or one already
  answered.
- `src/outfits/__tests__/forYouBundle.test.ts` — `useForYou` loads without the server's extraction
  prompt module (a throwing mock stands in for it), so the shared ownership rule stays a leaf.
- `src/outfits/__tests__/` — `aiClient.test.ts` (the function wrappers' error mapping, also off an error whose
  context isn't a global `Response`, as Expo's fetch answers on a phone), `buildSelection.test.ts`, `outfitDisplay.test.ts` (slot order, piece labels, the
  weather line), `outfitRepository.test.ts` (`log_wear` and `save_outfit` with its score),
  `savedOutfits.test.ts` (the Saved list's query and its delete), `suggestionFeedback.test.ts`
  (the dismissed key stored once, a piece's `suggest` turned off), `storedLucky.test.ts`,
  `storedForYou.test.ts` and `storedSaved.test.ts` (the offline copies), `OutfitStack.test.tsx` (a piece label wraps at
  a large text size, a thumbnail's neutral fill and border) and `ScoreRing.test.tsx` (one progressbar named "Score" valued at the final
  score, the number counting up to it, the number and caption capped for large text with the ring
  growing with them, the number in the brand display face).
- `src/__tests__/closet-stats.test.tsx` — the segments, a failed history read and its retry, the KPIs per period ("1 outfit logged",
  "2 outfits logged"), the challenge tile (none: "try a challenge", a link to the screen; running: "4/5" from the same year
  of wears with the days left and its screen-reader label; reaching the target recorded once and read as done; paused; a
  failed read leaving the other tiles and offering a challenge; the label a polite live region), most worn, a color opening the filtered closet, the balance, the unused list
  (Suggest tomorrow, Donate and Sell it, its row's layout at the default and the largest text sizes), Donate's Undo (the previous
  status back, gone after 5 s, a failure leaving it donated, announced and offering Undo again, a let-go goal reached
  by a donation waiting out the window and recording nothing after an Undo inside it,
  whose retry puts a lent garment back lent), the Donated card (Restore back to available and in
  suggestions, Delete for good after a confirm, each failure kept with its message and announced),
  the cost per wear card (best value and forgotten piece, one block per currency, hidden with nothing
  priced, in Spanish), the link to the recap (also while the history loads) and donated garments left out of Items and Build.
- `src/__tests__/recap.test.tsx` — the recap screen: last month by default with the 90 days before it read too, this
  month and the year "so far", the previous year from January; each figure read as one sentence; a line with
  nothing to say left out; too few days; nothing counted before the closet refreshes; a piece donated just before a
  failed refresh; offline from the stored copy (its note, a year without its lookback, how recent a copy must be to be
  shared or to count too few days, for a finished and a running period; one older than the month
  showing the load error and Try again); Stats' stored year left as it was; a stale closet's note; the 2.0 text scale; Spanish. Sharing: the
  wait for the thumbnails, one capture, the announced result, each failure kept in the sheet. Seeing last
  month complete answers Today's card.
- `src/__tests__/closet-diary.test.tsx` — the month calendar (worn days, month navigation, day
  numbers that stay inside their cells at a large text size, where the thumbnail shrinks), a day's
  wears, deleting a wear (today's too; a photo named in the question), and the empty and Spanish
  months. "Add a past day" opening Build on the picked day or yesterday, and a link to a day, used once. The
  outfit photo: the thumbnail and the larger view, one from the gallery prepared and attached with its
  files deleted, the camera's permission refused, a failed save, nothing uploaded while an account
  deletion is unconfirmed, Delete, Replace and Remove waiting for a photo being saved (and Add for a wear being
  deleted), the old thumbnail never shown as the new photo, a failed signature tried again on focus, Remove after its question, and none for a wear not synced yet.
- `src/__tests__/closet-saved.test.tsx` — the Saved segment: saved outfits newest first with the
  date, the score when known and the pieces; a name as the title with the date and occasion under it;
  Rename editing the name (trimmed, 40 at most, blank back to the date) and the occasion, a failed
  rename keeping the sheet open; the occasion chips listing only the occasions there are and
  filtering, none without any; the 200 note; "Edit in Build" naming the saved outfit and its occasion; Rate (with the occasion), "I'll wear it" with Undo (only the pieces still
  there and available; disabled with a reason when they no longer make an outfit; "Logged ✓" kept
  when the wear sends a piece to the laundry), Delete after a confirm
  (and a failed delete keeping the outfit); the stored list offline; the empty state;
  `?segment=saved` opening it; and, with the `polls` flag on, the polls entry counting only saved outfits a poll
  can show (one whose pieces all left the closet doesn't make two, so "Ask friends" stays disabled) and two usable
  ones letting the user ask.
- `src/polls/__tests__/` — polls by link ([`app.md`](app.md#polls-srcpolls)): `pollModel.test.ts` (open until it
  expires, ended after, closed once its owner closes it; the time left with the last partial minute counted up,
  none once ended or closed; the total and the leading options, none before a vote and every tied one;
  `pollChoices` keeping only saved outfits with a piece still in the closet; the removal
  7 days after the expiry; a row read with its counts in option order and a missing option at 0, and refused for a
  question this version doesn't know, five options, options that aren't rows or a negative count),
  `pollCopy.test.ts` (the state line in en and es: hours and minutes left, ended ("Terminada"), closed early
  ("Cerrada antes de tiempo"); votes spelled out;
  whole percents, 0 before any vote), `pollLink.test.ts` (the Pages URL with the token after `#`; the token's
  shape), `pollStore.test.ts` (each poll's token under kv `pollLinks.v1.<userId>`, the `<name>.<id>` shape deletion
  clears, read only for that account and forgotten on delete; the newest 50 kept; a stored value of another shape
  read as nothing), `createPoll.test.ts` (the upload, then `poll-create` with the options, question, hours and day,
  then the token kept; an upload that never got an answer cleaned up with nothing asked, `unclear` so a retry
  keeps the id; one Storage refused cleaned up as `upload_refused`, not unclear; a refusal (`over_quota`,
  `disabled`, `images_missing`, `unknown`) removing the images; an unclear answer (`network` or `server`) keeping
  them, since the poll may exist; a retry after an unclear answer opening the poll the first try made with no
  token, no second poll and no second quota use, reusing the id when the first try made nothing after clearing
  all four old upload paths, and staying unclear when it can't tell), `pollImage.test.ts` (the card captured as
  PNG, its long side scaled to 600 px,
  saved as WebP at 0.8 and read back as bytes, with the capture, the WebP file and the decoded images let go; a card
  within 600 px kept at its size; a capture the manipulator can't open still letting the PNG go),
  `pollRepository.test.ts` (the image path under the user's own folder;
  `poll-create`'s answer; 429, 403 and 409 as `over_quota`, `disabled` and `images_missing`, 400 as `unknown`, and
  500 and 503 as `server`; no answer as `network`, and an answer of another shape, a malformed token included, as
  `unknown`; `uploadPollImages` answering `ok` once every image is up at its own path, `refused` for a 4xx (a
  `statusCode` string too), `network` for a 5xx, no status or a thrown request; the table and
  Storage calls run against the stack in `polls.int.test.ts`) and `PollEntry.test.tsx` (nothing while polls are off;
  with them on, "Ask friends" opening the create screen and "Your polls" the list; asking disabled, with the
  reason, under 2 saved outfits).
- `src/household/__tests__/` — household mode ([`app.md`](app.md#household-srchousehold)): `householdModel.test.ts`
  (the overview mapped, null outside a household, a half-formed one thrown; codes normalized, checked against the
  alphabet without 0, O, 1, I and L, shown in two halves, found in the whole en and es invite message (a household
  named "Strength" included); names trimmed, bounded, no line breaks or invisible format characters; `peersOf` and
  `nameOf`), `householdRepository.test.ts` (each RPC with its arguments, the trimmed names and the normalized code,
  a pasted message's code,
  every word mapped, any other `unknown`, no answer `network`; the invite's code and expiry or its refusal; the
  Family read's filters, columns without price or notes, and no read with no one to read from),
  `HouseholdProvider.test.tsx` (the flag on and off, the household read either way so a member can leave, a failed
  read `offline` and a failed flag read keeping the last answer, the family list signed at each owner's path for 10
  minutes, nothing read alone or before the household was read, the list and its links dropped when the user
  leaves or moves or the other member leaves, a list arriving after such a change never shown, a resume reading the
  household and then the list once asked for, a failed family read kept and offline, a cold link to a family piece
  through the real provider waiting for the household, everything off outside the provider), `HouseholdEntry.test.tsx` (the "coming soon" note with the flag off,
  the row to `/household` with it on, the household's name and count, the way in kept for a member with the flag
  off), `familyItems.test.ts` (whose each piece is, its cache key, who has a lent one, no owner for a stale row) and
  `shareInvite.test.ts` (plain text through `Share`, never throwing).
- `src/__tests__/household-screen.test.tsx`, `closet-family.test.tsx`, `family-detail.test.tsx` — the Household
  screen (starting one with both names checked first; joining with a loose code, each refusal's line announced, a
  malformed code caught before it costs a try, the whole en and es invite message pasted and not cut short; created
  and joined announced; the labeled spinner; a failed read offering Try again; the owner's members with Owner and
  You, remove after a confirm that says shared pieces go private, the invite in two halves through the share sheet
  with its message, leaving's message naming the next owner or closing the household; a member who can't invite or
  remove and is told who can; Spanish), the Family segment (whose each piece is and who has it, a tap to
  `/family/<id>`, the household read before the list on focus, a removed member's segment going, only the error
  offline with nothing loaded, a labeled spinner and no empty text while loading, the empty line,
  `?segment=family`, no segment with the flag off, alone or outside a household) and a member's piece (read-only
  facts, a 10-minute photo link, Borrow showing and announcing its outcome only after the list is read again, a
  second tap meanwhile ignored, a refusal announced, an error cleared by a success, Give it back, another member's
  or the laundry's note with no action, not shared any more, a cold open reading the family first, waiting while
  the household loads, and a household that couldn't be read offering Try again). `garment-detail.test.tsx` adds the sharing switch (saved,
  reverted on failure, only in a household) and the lent-to note; `ClosetScreen.test.tsx` the bulk Share with
  household (asking first with the disclosure) and Stop sharing (only in a household) and the "With Bea" badge;
  `ClosetGrid.test.tsx` the caption in place of the wear count; `GarmentPhoto.test.tsx` the short-lived link a
  member's piece asks for; `root-layout-loading.test.tsx` a new household provider for another account. The suites
  that render the root layout or the Closet tab mock the provider with `src/test/householdProviderMock.tsx`.
- `src/closet/__tests__/ownGarmentReads.test.ts` — the app's household guard: it parses every `.from('garments')`
  query chain in `src/` (not Storage's bucket) and fails on a read without `.eq('user_id', …)`, `listFamilyGarments`
  alone exempt, and checks the scan sees the reads it guards ([`red-team.md`](red-team.md#household-mode)).
- `src/polls/__tests__/pollPage.test.ts` — `web/poll/index.html`, the public poll page
  ([`red-team.md`](red-team.md#polls-by-link)): one inline script and one inline style, with no external script
  tag, inline handler, inline style or HTML-writing call; the CSP pinning each by its sha256 and allowing
  nothing else but the hosted project and the local stack for images and calls, and Cloudflare's challenges;
  `noindex` and no referrer; every element the script fills. Its script, run in `node:vm` against a fake window and
  DOM: a missing or malformed token said and nothing called; the view asked of the hosted `poll-public` with the
  token only in the POST body and one voter id per poll kept in `localStorage` under the token's hash; served over
  http from `127.0.0.1` or `localhost`, the local stack asked instead; storage blocked (a private window) still
  showing the vote buttons, with an id for the visit; another poll's link in the same tab reloading the page. An
  open poll shows the question, each option's image from a signed `garments` Storage path re-based on its own API
  host (anything else, `javascript:` included, shown as "Image unavailable"), a vote button each and no counts; a
  vote shows the counts, the shares and the pick; a voter coming back sees the result at once; a 429,
  `network_limit`, `full` or `captcha` answer, or a lost vote, says why and leaves the buttons; a vote after the end
  (410) shows the ended poll. An ended poll shows someone who never voted no image and no result, one closed early
  says so, a 404 reads as a broken link, and a failed load offers a retry. Spanish from the browser's first supported
  language, English otherwise. With the owner's site key, Turnstile loaded once with the action `poll_vote` and the
  vote waiting for its token; without a key, or with a malformed one, nothing loaded.
- `src/__tests__/new-poll.test.tsx` — "Ask your friends": Preview disabled until 2 outfits are picked, with how
  many polls are left today; 4 at most, said so; the lengths spoken in full ("3 hours"); the preview showing every
  card friends will get, saying to check them, and going back to the picks, and hardware back on it returning to
  the picks instead of leaving; each picked outfit captured in pick order, the poll created with the question,
  the length and the local day, the question and link shared, and the poll opened; a double tap on Create link
  creating one poll; a definite refusal (`over_quota`, `disabled`, `upload_refused`) said, staying, with nothing
  shared, and a retry starting a new poll id; after an unclear answer (`network`, `server`) a retry keeping the
  same id; a retry that finds the poll the first try made opening it without sharing; a failed capture publishing
  nothing; while the link is made, leaving held back with a word and the screen staying; a screen gone when the
  poll comes back neither sharing nor navigating; fewer than 2 usable saved outfits explaining how to get there.
- `src/__tests__/poll-screen.test.tsx` — one poll: the question, the time left and the total, each option's count and
  share with the leader marked, a missing image as "Image unavailable"; Share link from the phone that made the poll
  and, on another phone, why there is none; Close poll after a confirmation, then read again as closed early with no
  Close or Share; Delete poll after a confirmation, its kv link forgotten and the screen left; a failed delete
  staying and saying so; an ended poll with Delete but no Close; the neutral title "Poll" while loading, for a
  deleted poll (said so) and after a failed first load (which offers Try again, and Try again loads it). The
  15-second refresh: an open poll read again every 15 s with the total announced once when it changes, a failed
  refresh keeping the poll on screen, and no more reads once the poll is ended or closed or the screen is out of
  focus.
- `src/__tests__/polls-list.test.tsx` — "Your polls": each poll's question, state and votes, one past its removal
  date left out, a row opening its poll; the empty state, with New poll opening the create screen; a failed read's
  retry.
- `src/stats/__tests__/` — `periods.test.ts` (the period ranges, the Monday-first month grid, `endOfWeek` across a year
  end and `endOfMonth` in leap Februaries),
  `statsModel.test.ts` (the KPIs, a past day logged later counting on its own day, `wornShare`'s rounding and its
  empty and donated cases, `wasUnusedOn` (the Unused list's 6-month rule, shared with let-go), most worn, color shares, slot balance and cost per wear per currency) and
  `wearsRepository.test.ts` (the wears query with each photo's time, its paging in ranges of 1000 until a short page,
  at most 20 pages, a failed later page throwing, Diary's delete (the photo pair first, stopping when
  it fails), and attaching (both sizes, then the server's time; after a failure, the files kept only
  where the entry points at them) and removing a wear's photo) and
  `storedWears.test.ts` (the stored year round-trips, with and without photos, a malformed value reads as null, `wearsInRange` refuses a range before
  the stored one, a fetched month merges into the stored range, and `mergeFetchFrom` reaches back to the day after it, never for nothing stored, a touching
  month or a copy over a year old) and `useWears.test.tsx` (a
  range with its queued wears, replaced or merged into the stored record (a month past the record's last day fetched from the day after it, shown alone, the year kept), the stored fallback
  for each, a read that never writes the record, a lookback the stored copy may lack, a new range never showing the previous one's wears, reload and a local delete).
  `recap.test.ts` — the recap's periods across month, leap and year ends, and each figure with the cases that leave
  it out: the closet share with pieces added, donated or sold partway and local days near midnight; the
  90-day stretch to the day, logged throughout (never a new account's); one cost per currency; ties. `RecapShareCard.test.tsx` — the image's text, read as one
  image; no money, brand, size or note; only garment thumbnails; none to three pieces; missing and failed photos;
  long Spanish labels uncut; text that ignores the phone's size; the light palette under a dark phone.
  `RecapPhoto.test.tsx` — the missing photo's icon at 3:1 on its tile in each scheme. `RecapReadyCard.test.tsx` — Today's card from the 1st to the 7th, 5 days
  needed, no read when it can't show, Stats' stored year left as it was, answered per month and per account, offline, Spanish.

Shared UI, the app shell and helpers:

- `src/ui/__tests__/` — `AnchoredCta.test.tsx` and `ChipGroup.test.tsx` (roles, states and the CTA
  label's cap; both CTA labels in the brand button face; each anchored button on an opaque underlay of the light or
  dark surface), `ActionNotice.test.tsx` (an error is an alert, both notes are live regions, Undo is a named button), `GlassTabBar.test.tsx` (48 pt tabs) and `SegmentTabs.test.tsx` (tablists, selection, the
  large content viewer and the violet selected style, shared with the chips), `OptionCard.test.tsx` (the emoji's cap), `layout.test.ts`
  (`useBottomChrome` and `useLargeText`), `SocialButton.test.tsx` (on Android, Apple's black style: the black fill at
  48 pt, the decorative logo hidden from screen readers, the title in the brand button face at `appleTitle`, white,
  "Continuar con Apple" in Spanish, a press, and nothing while disabled; on iOS Apple's native button),
  `theme.test.ts` (in both palettes, every named pair against its floor: 4.5:1 for text (`ink`, `inkSoft`, `muted`,
  `accentText`, `error`, `positiveText` and `warning` on `surface`; `ink`, `muted` and `accentText` on each screen stop
  and on each frosted card's glass composited over each stop; the tab bar's labels; white on `selected`, `accent` and
  the AI stops and `accentBright`; `onCommit` on `commit`; `onError` on `error`; `error` on `errorTint` and on each screen
  stop; text on `tint`; the camera's text on `night`; the wear count on `glass[95]` over the tile and over a white photo;
  Apple's title), and 3:1 for non-text (`accent` on `surface` and each stop, the rating's marks, `switchOff` on
  `surface`, `onThumbFill` on `thumbFill`, the challenge's `accentText` fill on `track`, a black and a white cut-out on both squares of the dark checkerboard, a chosen
  fill on `surface`); the widget's `ink` and `muted` on its `surface` and a piece's name (`tileText`) on its tile
  at 4.5:1 in both schemes; both palettes have the same tokens, the night tokens are equal in both, the garment tiles stay a
  light neutral, the AI gradient doesn't change; Apple's button black on light and white on dark, its title 43 % of
  the CTA height; `app.json`'s `userInterfaceStyle` `automatic` and the splash's light and dark backgrounds equal to
  the palettes' first stops; the brand roles' weights, ExtraBold for
  `display` and Bold for `heading` and `button`, each a face `app.json`'s `expo-font` embeds, by family and weight on
  Android and by file on iOS, with the file present and no embedded face left unused), `themeUsage.test.ts` (no component
  hard-codes a font size; no `fontFamily` key outside `theme.ts`, written out, quoted or as a shorthand, so a style
  gets the brand face only by spreading a `fonts` role; no color literal, a hex or an `rgb(a)`/`hsl(a)` call in any string or JSX text, outside `theme.ts`,
  parsed with the TypeScript compiler so comments and doc anchors never match; no `colors.` or `palettes.` read inside a
  `StyleSheet.create`, so every themed sheet goes through `makeStyles`; no file but `useTheme.ts` imports a palette
  value (`palettes`, or the removed `colors`, `gradients`, `shadows` and `selectionRing`: by name or alias, the whole
  module, a re-export or a `require`; a type-only import doesn't count); the always-dark routes (the camera, the photo
  editor, "Several from one photo" and the selfie) render inside `DarkOnly`; only `useTheme.ts` and `appearance.ts` read
  `useColorScheme`;
  no style sets `elevation` or a `shadow*` prop, since on a see-through card they
  paint the shadow under it too, so shadows are a `boxShadow` from the palette's `shadows`; and the type scale stays
  at 11 pt or more),
  `useTheme.test.tsx` (`useTheme` answers the light palette, and the dark one for a dark scheme; `null` and an unknown
  scheme read as light; `useScheme` follows the phone; `makeStyles` hands the factory the palette, builds one sheet per
  scheme shared by every caller, and a dark scheme gets its own sheet from the dark palette; `LightOnly` keeps the light
  palette, sheet and scheme under a dark phone), `useWaitStage.test.tsx`
  (the wait's stages at 6 and 20 s, starting over for each wait, its timers cleared on unmount), `Screen.test.tsx`
  (the status-bar scrim above scrolled content, solid under the status bar and fading below it, the CTA backdrop with no chrome, the title shown as written
  in the brand display face and read as a header, the hero's line break and its 2x text-size cap, the title
  shrinking in a row so a long one wraps; on Android without the tab bar the anchored button stays outside the
  keyboard-avoiding view unless the screen sets `ctaAboveKeyboard`, which puts it and its backdrop
  inside, outside it still on iOS and under the tab bar; and, opted in, the scroll view ending above the
  button while the keyboard is up, from `keyboardDidShow` to `keyboardDidHide`) and
  `feedback.test.ts` (`tapHaptic`: a light impact for a commit, a selection tick for a choice, a
  success notification for a result, and
  a device that rejects haptics neither throws nor leaves the rejection unhandled).
- `src/ui/charts/__tests__/charts.test.tsx` — `HorizontalBars` (rows as buttons, selection, the
  columns growing with the text and the stacked rows above the large-text threshold),
  `ProportionBar` (widths, each color read once, 44 pt targets, the hairline on a light fill and, in dark, on a dark one) and `KpiTile` (a full row at a large
  text size, the value in the brand display face and the label in the system one; with `onPress`, one link at least
  44 pt tall read by its own label; a live label a polite live region). `reducedMotion.test.tsx` — with Reduce Motion on, the bars and the score ring (arc and
  number) render their final state without animating.
- `src/challenges/__tests__/` — `challengeRules.test.ts` (the kinds against the table's enum and top-rated against the
  rating's great band; each state, a pause past the end and its 182-day cap; a closed challenge shown 14 days; each
  kind's rule, the window's edges in local days, a donated piece still counting for what it was worn for, a deleted one
  counting nowhere it needs the garment; each kind's bounds and suggestion and when it's unavailable; the goal clamped
  to its step; this week and this month from today; the resumed end, a pause that crossed the end and the cap; the
  days left; let-go by `left_at` (never a piece that left long ago whose row a wear touched today) and only for
  pieces unworn for 6 months before they left; top-rated's 169-day lookback, which fits the loaded year; no repeats
  after a piece is deleted; which kinds can complete after the end; local days near midnight in America/Bogota),
  `challengeRepository.test.ts` (the newest row mapped, an unknown kind as null; the start with its own id, a lapsed
  one closed first, a `23505` that is the user's own retried start or another phone's (`taken`), offline; pause,
  resume, end and complete with their filters; a write that reaches no row answering the newest),
  `challengeStore.test.ts` (the key's shape, "none yet" apart from nothing stored, garbage and unknown kinds,
  readers re-rendering), `useChallenge.test.tsx` (a read stored and shared, offline and failed reads, a start with the
  screen's id closing a lapsed one, `taken` reloading, pause and resume with the day, a read that began before a write
  never overwriting it; the completion recorded once with Stats and the screen both mounted and announced, never
  while paused, short or loading, retried after a failure, a let-go one held for the undo window and dropped by an
  Undo inside it, a lapsed closet share never recorded; an old closed one hidden) and
  `ChallengeCard.test.tsx` (each state's line, the last day, progress capped at the goal and full once completed,
  closet share in percent, the bar before the outfits load, a wrapped-up one with no count before they load, the state
  line a polite live region, the fill in both palettes).
- `src/__tests__/challenge.test.tsx` — the challenge screen: the picker's eight kinds under its intro, an unavailable
  kind disabled with its reason, the goal's suggestion and its steps (buttons and the adjustable actions) within its
  bounds, this week and this month with the suggestion following, a custom window (the end strip from the start,
  92 days), Start's request and the card after it, another device's challenge shown with a note, an offline start;
  the running card's progressbar and days left, Pause then Resume moving the end, End after a confirm, the completed
  note and a new pick, a lapsed challenge wrapping up and closed by the next start, a failed read's retry, Spanish;
  a retried start keeping its id while a new pick gets a new one, Start past midnight beginning on the new day, the
  foreground reading the new day, a lapsed challenge past its summary still closed by the next start, and a failed
  outfits read showing a retry and no count.
- `src/i18n/__tests__/` — `i18n.test.ts` (es has exactly the en keys, `appLocale` following Profile's language
  else the phone's, every reason and label the
  functions send has a message, neutral Spanish statuses, the app never speaking as "I" or "we" (the poll's "Which
  one should I wear?" aside: the user asks it of their friends), challenge copy
  with no streak, miss or falling behind in either language, the kind body-type warning) and `I18nProvider.test.tsx` (the device
  language, the override and its persistence).
- `src/lib/__tests__/` — `supabase.test.ts` (the client's options, the PKCE flow type included, a missing URL or key named in the
  error, auto-refresh with the app state), `webCrypto.test.ts` (with no `crypto` in the engine, the real client's
  `/authorize` URL carries an S256 challenge of a random 112-hex-digit verifier, Node's WebCrypto standing in for
  `expo-crypto`'s native calls; an engine's own WebCrypto is left alone), `fetchWithTimeout.test.ts` (12 s,
  45 s for function POSTs, 60 s for uploads), `storedSession.test.ts`, `kv.test.ts` (`kvGetJson` is null for a
  missing key, invalid JSON or a guard miss), `localDate.test.ts` (the local `YYYY-MM-DD`), `wordMatch.test.ts`
  (accents, case and punctuation dropped; whole words only) and `useOnResume.test.tsx` (foreground and
  reconnect, the first network report only a baseline, the latest callback without resubscribing).
- `src/lib/__tests__/errorReport.test.ts` — crash reports: the scrubbing (emails, bearer tokens, JWTs,
  push tokens, secret query values and JSON fields, long hex or base64url runs; stack frames and ids
  kept); the sent fields cut to 500 and 4000 with the route, version, update id and platform, and made
  well-formed (an emoji at the cut, lone surrogates, NUL); a thrown non-`Error` (string, object,
  `undefined`, symbol); a failed send kept in kv and sent once by the next flush; which refusals drop a
  report (400 `PGRST102`, `22P05`, 413) and which keep it (404 `PGRST202`, 401, 429, 502), and a
  dropped one not blocking the ones after it; the newest 10 kept; the session read before each send,
  its token (or the anon key) pinned, and a switch mid-flush dropping the rest of the earlier account's;
  an unreadable session keeping everything; two overlapping flushes sending each report once; a
  throwing client or kv write never rejecting; the global handler queuing before it calls React
  Native's handler with the same arguments, wrapping once.
- `src/lib/__tests__/appVersion.test.ts` — `installedVersion` (the config's in a dev build, the
  binary's in a release build, the fallbacks), `runningUpdate` (no id on the build's own bundle), `compareVersions` numerically
  (`1.10.0` > `1.9.0`; `1.2`, `1.2.0-beta`, `v1.2.0` and blanks not compared) and `isBelowMinimum`
  (only a clean lower version blocks).
- `src/lib/__tests__/appUpdates.test.tsx` — `updatesSupported` (release builds with updates on, not
  dev or Expo Go); `useUpdateReady`: disabled touches nothing; no JavaScript check at launch (native's);
  an update the native check downloaded is offered; the foreground check waits 30 minutes from launch
  and between checks, never runs during the native startup check, and stops once ready; an update or a
  rollback is fetched and offered, nothing new or a failed check or fetch offers nothing;
  `checkOnMount` checks at once; `restart` reloads; the banner's Restart and Later.
- `src/lib/__tests__/publicAppConfig.test.ts` — `fetchPublicAppConfig`: the key and the six flags (`polls`
  included) mapped; an error answer, a throw, `null`, an array or a string turning everything off; a flag that
  isn't exactly `true` off; a malformed site key read as none.
- `src/lib/__tests__/minVersion.test.tsx` — `fetchMinAppVersion` (null on an error, a throw or a
  non-string), `useMinVersionGate` (ok while pending, blocked only for a lower version, never for a
  failed check or an unknown installed version) and `updatePageUrl` (the default, an https
  `EXPO_PUBLIC_UPDATE_URL`, anything else ignored).
- `src/perf/__tests__/` — `frameStats.test.ts` (dropped frames at 60 and 120 Hz, the inferred
  refresh rate) and `PerfHud.test.tsx` (tap to reset, long-press to clear the image caches).
- `src/__tests__/smoke.test.tsx` — the Today screen renders.

### `scripts`

Tests for `scripts/**/*.test.ts` (repo tooling, e.g. `scripts/env-local.ts`), running under plain
Node — no Expo globals, no React Native. Kept out of the `app` project because `jest-expo`'s preset
installs lazy globals (`fetch`, `structuredClone`, …) that conflict with a `scripts` test file's own
`@jest-environment node` docblock during teardown.

- `scripts/__tests__/env-local.test.ts` — `pnpm env:local`: the four Supabase keys in a fixed order,
  a half-configured env refused, and every other line of an existing `.env.local` kept.
- `scripts/__tests__/db-start.test.ts` — the local Apple test key: a one-line P-256 PKCS#8 PEM,
  written owner-only when missing and kept across restarts.
- `scripts/__tests__/check-supply-chain.test.ts` — the repo's `pnpm-workspace.yaml` passes; a
  missing or weakened `trustPolicy`, a missing `minimumReleaseAge` or any `trustPolicyExclude`
  fails.
- `scripts/__tests__/mlkit-manifest.test.ts` — `modules/garment-cutout`'s Android manifest replaces
  the merged ML Kit dependencies value, so it must keep every model `expo-camera` declares.
- `scripts/__tests__/share-intent-config.test.ts` — `app.json`'s two `SEND` filters (`text/plain`,
  `image/*`), `modules/share-intent` linked on Android only, and its Kotlin checking the provider
  (`resolveContentProvider`, `ShareRules.sourceAllowed`) before the stream's type or bytes are read,
  with a size cap; the consumed launch share skipped and a newer share winning; `EXTRA_TEXT` read as a
  `CharSequence`; the image copy's deadline and its partial file deleted.
- `modules/share-intent/android/src/test/.../ShareRulesTest.kt` — JUnit on the JVM, not a Jest project:
  another app's provider allowed; this app's own providers, an unresolvable or missing authority and
  anything but `content://` refused; a launch from Recents not read as a share; a launch share's
  identity per task and content (never holding the content), a consumed one not read again, and a newer
  share winning over the launch share in the pending slot. Run it with
  `JAVA_HOME=<Java 17> ./gradlew :share-intent:testDebugUnitTest` in a prebuilt `android/`. CI's
  end-to-end job builds the debug app but doesn't run these ([What CI runs](#what-ci-runs)).
- `scripts/__tests__/usage-strings.test.ts` — the camera and photo-library usage strings name both
  uses (the closet and comparing a piece with it) in English and Spanish, the camera string also names
  the color palette's selfie and that it never leaves the phone, and `app.json`'s plugin strings match
  `locales/en.json`.
- `scripts/__tests__/calendar-config.test.ts` — `expo-calendar`'s plugin with the English calendar string
  and `remindersPermission: false`, `WRITE_CALENDAR` (never `READ_CALENDAR`) in `android.blockedPermissions`,
  and both iOS calendar keys in both languages, equal, naming the occasion and that the events never leave
  the phone, with no reminders key.
- `scripts/__tests__/widget-config.test.ts` — `app.json` lists `expo-widgets`' Android half and not the whole
  plugin (which would add an iOS extension and app group), that path still resolves to a plugin function in the
  installed package, and the one widget entry is `OutfitWidget`, whose `initialLayout` file exists and registers
  that name; `package.json` keeps `expo-widgets` and `@expo/ui` out of iOS autolinking; and `expo config --type
  introspect` (the plugins' manifest mods, nothing written) shows the exported `.OutfitWidgetProvider` with its
  widget info and `expo.modules.widgets.NAME`.
- `scripts/__tests__/perf-fixtures.test.ts` — the 500 fixture specs and file names, a transparent
  SVG, and `perf:serve` refusing paths outside the fixtures folder.
- `scripts/__tests__/detectCalibration.test.ts` — the box calibration: matching greedy by overlap and one
  to one, under 0.5 a miss; the fictional examples' precision, recall, mean overlap and category hits; a
  matched box with another category; nothing found giving `null`, never NaN; missing answers listed; the
  Markdown report; `runDetectEval`'s exits (0, 2 for missing answers or no photo, 1 for a malformed file);
  each malformed labels file naming where; the answers file's shape; `collectDetections` asking only for
  photos without an answer, listing failures and stopping at the day's quota; and the password sign-in
  and the function call (headers, body, a refused sign-in's message without the password, a 429 as
  `over_quota`, a 503 or another shape as null), all on a fake fetch.
- `scripts/__tests__/calibration.test.ts` — the Jev calibration: Spearman's ρ on a hand-computed set
  with a tie (and null, never NaN, when undefined), the predicted band and the confusion matrix, the
  weight search (on the 0.05 grid, summing to 1, deterministic, never lowering ρ, unchanged when
  nothing improves, `weather_fit` never moved, a ρ tie broken by accuracy), the band search's tie
  rule toward 70/50 and `great` kept above `good` (capped at 100, flagged in the report), the
  confidence aggregate (`min` chosen when its ρ is higher, the current one kept on a tie or when
  both are undefined), `evaluate` with unknown weather neutralized, and tiny, skewed or broken data
  (all-`good` labels, 3 outfits, a missing answer, a malformed labels or answers file), each a
  named error with no report and no NaN. `eval` on the
  fictional `calibration/example.*.json` fixtures, through `runEval` and the real CLI (exit codes 0,
  1 and 2). `export` and `collect` only through their helpers: rows built into the `rate-outfit`
  state, the service-role reads against a fake `fetch`, merging into an existing labels file, and
  which outfits still need an answer, against a fake Jev; the collect summary (a hint to check
  `TYPESAFE_API_KEY` and `TYPESAFE_BASE_URL` when every call failed) and the owner-only (0600)
  mode of a rewritten local file. The CLI runs with the Supabase and TypeSafe keys blanked, so it
  can't reach either; nothing calls a real service.
- `scripts/__tests__/apple-secret-expiry.test.ts` — `pnpm apple:secret-expiry`: an Apple client secret's expiry,
  whole days left and the client id it was signed for, from stdin (trimmed) or the one argument, the JWT never
  printed; under 30 days a warning, expired exit 1; not a JWT, a payload that isn't JSON, no or a non-numeric
  `exp`, or another audience refused with a message that doesn't repeat it; nothing to read or two arguments print
  the usage.
- `scripts/__tests__/errors.test.ts` — `pnpm errors`: `BACKUP_DB_URL` split from its password (a
  missing or malformed one refused without echoing it); both queries run through
  `pnpm exec supabase db query --read-only` with the password only in `PGPASSWORD`, and TLS required
  outside this machine; the reports
  newest first (time, version, update, platform, route, short user id, message, the first 5 stack
  lines) and the drop counts for the last 24 hours with each reason explained; control characters and
  bidi overrides replaced; either query failing exits 1 with the URL and password redacted.
- `scripts/__tests__/update-config.test.ts` — `app.json`'s version `1.2.0`, no build numbers, the
  fingerprint runtime, the EAS Update URL from `extra.eas.projectId`, `ON_LOAD` with no launch wait,
  and `eas.json`'s `preview` and `production` channels.
- `scripts/__tests__/backup.test.ts` — the hosted backup. The helpers come first: the UTC folder
  name, rotation (the newest 14 kept, never a `.partial` or a foreign name), `stalePartials` (only
  `.partial` folders more than 7 days old by their embedded time, the exact boundary kept, an
  impossible time ignored), manifest entries, log redaction, and the env (`~/` expansion, missing
  variables named, a relative or in-repo `BACKUP_DIR` refused, and so are the home folder and the
  filesystem root; a password that isn't valid percent-encoding answered with an encoding hint that
  doesn't echo it). `runBackup` runs in a temp folder with a fake command runner for the two
  `pnpm exec supabase db dump` calls and a fake Storage `fetch`. A complete run checks the files,
  `manifest.json`, the rename, the rotation and the newest backup's age in the log. Every file is
  `0600` and every folder `0700`, and a looser existing root is tightened. It also covers an empty
  bucket, more than a full list page, and a server that caps pages below the limit (the list pages
  until an empty page). A run deletes `.partial` folders over 7 days old before it starts, also when
  it then fails. After the first failed download, no new download starts. `verifyBackup` passes a
  complete backup, names a changed or missing file, refuses a manifest path that leaves the folder,
  and reports a missing or malformed manifest. Halfway failures cover a failed schema or data dump,
  a refused list, a 500 or 404 on one object, `fetch` throwing, an unsafe object name, a missing
  `pnpm`, and an existing `.partial`. Each exits non-zero, leaves only its `.partial` and rotates
  nothing, and no log line holds the database URL, its password or the service-role key. No spawned
  command line holds the password either, decoded or percent-encoded; the dump gets it in
  `PGPASSWORD`, and a `BACKUP_DB_URL` that isn't a Postgres URL is refused with the percent-encoding
  hint, without being echoed. The real dump, restore and photo upload are checked by hand against
  the local stack ([`owner-runbook.md`](owner-runbook.md#restore)).
- `scripts/__tests__/e2e.test.ts` — `pnpm e2e`'s pure parts: the fresh `e2e-<epoch ms>@example.com`
  address, `JAVA_HOME` (an existing one kept, Homebrew's `openjdk@17` used when it's unset or empty,
  a message naming `brew install openjdk@17` when there's neither), the `maestro` arguments (the
  account and `MAILPIT_URL`, which must be `config.toml`'s `[local_smtp] port`) and the
  `simctl addmedia` ones, `.maestro/scripts/signUpCode.js` run in a VM with Maestro's globals faked
  (the newest code for the run's address, half-second pauses while Mailpit has none, a named failure
  after 15 s), an `addmedia` timeout reported apart from a non-zero exit, the
  booted simulators read from `simctl list -j` and the one picked (the only booted one, or
  `E2E_SIMULATOR` by UDID or name; several booted with none named is an error), the stack check
  (`supabase status -o json` failed, unreadable or without an API URL, and `.env.local` pointing the app elsewhere),
  Metro's port (`RCT_METRO_PORT` when it names a port from 1 to 65535, else 8081), the PKCE challenge check
  (its query; every flow S256 passes, in either shape the CLI prints; a `plain` one, no flow at all and an
  unreadable answer each fail with their reason), and
  `integration/mockServices.ts`'s weak-piece Jev mode (its `--serve` options refuse `--level`
  together with `--weak`).

### `functions`

Tests for the Supabase Edge Function logic under `supabase/functions/**/*.test.ts`, running under
plain Node like `scripts`. Function code is runtime-neutral TypeScript with explicit `.ts` imports;
only each function's `index.ts` touches Deno, and no test imports it. The `extract-attributes`
handler takes `fetch` as a dependency, so its tests use a fake `fetch` that routes by URL and method
and records every call, and Jest fake timers drive the 30 s Claude timeout. Claude responses come
from recorded-shape fixtures in `supabase/functions/_shared/__tests__/fixtures/`; the real API is
never called. See `docs/ai.md`. To run only this project:
`NODE_OPTIONS=--experimental-vm-modules pnpm exec jest --selectProjects functions` (a path argument to
`pnpm test` doesn't narrow it). Every run with that flag, `pnpm test` included, prints Node's
"ExperimentalWarning: VM Modules is an experimental feature" once per worker: expected, and not a
failure. Jest needs the flag for the ES modules and dynamic `import()` these projects use.

- `supabase/functions/_shared/__tests__/extraction.test.ts` — the Claude request (the model, 600
  `max_tokens`, the category enum limited to the clothing type, the image block (a JPEG keeps its own
  media type and the same prompt and schema), the 30 s timeout, a system prompt
  that ignores text in the image) and the response sanitizer: a refusal, `is_garment: false` or
  non-JSON fails; only enum values survive, at most 3 colors, and a dropped value marks its field
  uncertain. The `claude-adversarial-*.json` fixtures pin it against a manipulated model: out-of-enum
  values, extra fields aimed at server-only columns or prototype keys, instruction-like strings,
  JSON wrapped in prose, and output cut off at `max_tokens`.
- `supabase/functions/_shared/__tests__/rating.test.ts` — the Jev request (8 Score, 2 Noul and 1
  Choice questions, the weakest-piece options shuffled, no measurement in the state), answer
  parsing (a missing or out-of-range answer is null, a rounding error is clamped), unknown weather
  neutralized, and the composite score with the hard-failure cap at 40.
- `supabase/functions/_shared/__tests__/fallbackRater.test.ts` — the Claude fallback rater's
  request (a JSON schema of level indices, two booleans and the weakest slot; no measurement; the color
  season's text in the state's `user` only when set, the rubric fixed, Jev's state never carrying it) and
  its parser.
- `supabase/functions/_shared/__tests__/colorSeasons.test.ts` — the 12 seasons in the enum's order, each
  season's prompt text (one short plain line), 12 distinct swatches per season, every swatch used with a
  hex of its own, and `paletteOf`.
- `supabase/functions/_shared/__tests__/outfitRules.test.ts` — seasons by hemisphere, complete
  outfits, missing slots, the occasions' formality ranges, the weather rules, the pre-score (with
  the rotation bonus ranking the less-worn of two otherwise-equal candidates first), this week's wears, pinned garments and candidate generation.
- `supabase/functions/_shared/__tests__/forYou.test.ts` — the archetypes per clothing type (valid
  enums, no repeats), owning one, the combinatorial gain (formality, season, color and pattern
  rules, one-pieces, outerwear, the cap on a large closet), the ranking (an unsuggested garment
  still owns its archetype but adds no gain), the Jev fit, the Claude
  lines (the color season's sentence only when set, the system prompt fixed) and their template
  fallbacks, and the store-search query.
- `supabase/functions/_shared/__tests__/resale.test.ts` and `resale-draft/__tests__/handler.test.ts` — resale
  drafts: enum attributes only in the request, the parser (links, emails, ids, invisible characters, prices and
  phone numbers, the cuts, two lines), and the function's order, statuses and logs.
- `supabase/functions/_shared/__tests__/buyCheck.test.ts` and `duplicates.test.ts` — "Should I buy it?"'s comparison:
  duplicates (same category, an overlapping primary color, a matching known pattern; donated pieces
  out, laundry, lent and unsuggested ones in; closest first, at most 3), the verdict's thresholds,
  `pieceGain`'s count for candidate shoes (two tops × two bottoms plus a dress), and the new outfits
  counted with no season over the wardrobe.
- `supabase/functions/_shared/__tests__/stylist.test.ts` — "Ask your stylist"'s pure parts: the turns
  (12 at most, 500 characters each in code points, 4,000 in all, the user's first and last), the
  enum-only closet summary (no ids, donated pieces out, the 300 cap), the request (the fixed prompt
  and its rules, the language and profile block with `cache_control` and the color season's line only when
  set, low effort with no sampling,
  `tool_choice: none` on the final call, `max_tokens` 4,096, three enum-only tools), `suggest_outfit` (the best pre-score,
  a later variant rotating, a band override, the missing slots), `find_garments` (filters, the
  20 cap), tool results without ids, `today_weather`, the error results for an unknown tool or an
  out-of-enum input, answer parsing (text, tool rounds, refusals, a cut-off call, a `max_tokens`
  reply), `completeSentences`, the reply sanitizer and `ownOutfit`.
- `supabase/functions/_shared/__tests__/weather.test.ts` — the Open-Meteo URLs (the daily forecast's included), the daily forecast's and the place's parsing, weather bands and
  conditions, the forecast and geocoding parsers, and `getLocalWeather`: the cached weather with `failed` (a geocoder or forecast error or
  timeout, never an unknown or unset city); a typed city reuses the coordinates of its newest cached
  hour without calling the geocoder, and one without readable coordinates, or whose read fails, is geocoded.
- `supabase/functions/_shared/__tests__/ownRows.test.ts` — the household guard: every PostgREST URL a function
  builds on `garments`, `dismissed_outfits` or `wishlist_items` names `user_id=eq.` (extraction's service-role
  read by id, which has no caller, is the one exemption), and the scan sees each of those tables
  ([`red-team.md`](red-team.md#household-mode)). `closetData.test.ts`, the `resale-draft`, `buy-check` and
  `extract-attributes` handler tests pin each call site's filter; `export-data`'s pins `householdId` (read with the
  caller's token, never the members), a shared row dropped and `lent_to` left out of every garment; `delete-account`'s the release before the auth user
  goes and a 500 that keeps the user.
- `supabase/functions/_shared/__tests__/closetData.test.ts` — the profile and garments read with the user's token (enums checked, non-uuid
  ids refused before any request), `loadDismissed` reading every page (also under a smaller server
  cap; a failed page throws), the columns the AI's reads never ask for (brand, size, notes, the time zone),
  and the color season (read, anything outside the enum as null, ignored by `profileIdentity`).
- `supabase/functions/_shared/__tests__/rest.test.ts` — a PostgREST call that never answers rejects after `POSTGREST_TIMEOUT_MS`.
- `supabase/functions/_shared/__tests__/guards.test.ts` — `isIsoDate` (a real calendar date, no year 0000).
- `supabase/functions/_shared/__tests__/quota.test.ts` — `consumeQuota`: the RPC with the service role, only a literal `true` allowed, a throw when the RPC fails.
- `supabase/functions/_shared/__tests__/resultCache.test.ts` — `sha256Hex`, and the result caches: a hit, a miss or an error, the degraded hour, For you's
  max age, `cacheRead` with the row's age, and `cachePut`'s upsert (with `created_at`) reporting failure instead of throwing.
- `supabase/functions/_shared/__tests__/providers.test.ts` — `runJev` and `runClaude`: the URL and keys, null on a non-2xx answer or a network error,
  and the 10 s and 20 s timeouts (or a shorter one given).
- `supabase/functions/_shared/__tests__/fakeRest.ts` — not a suite: the env, JSON replies, recording `fetch` and never-answering call those suites share.
- `supabase/functions/_shared/__tests__/env.test.ts` — `readEnv`: only the asked capabilities'
  variables, a throw naming a missing one, the real API hosts as fallbacks for unset or empty base
  URLs, trailing slashes trimmed, and `appleEnvFrom`'s trimmed base URL; the `poll` capability's
  `TURNSTILE_SECRET_KEY` and `POLL_LOCAL_ORIGIN` optional and blank when unset, and `pollSweep`'s
  `POLL_SWEEP_SECRET` required.
- `supabase/functions/_shared/__tests__/http.test.ts` — `fetchWithDeadline` (an abort once the
  deadline passes, the body read inside it, the response passed through intact, a body-less answer),
  `callerOf`, `readJson`, `reply` (it logs only the outcome word, and adds the headers given, CORS and
  `no-store`, next to the JSON content type), the JWT's `sub` (`userIdFromJwt`), `mapLimit`, and
  `readBoundedText` (a body within the cap; without a numeric Content-Length the stream still read and still
  capped at 413, its read cancelled; 413 for a declared length over the cap, reading nothing; 413 once the bytes
  read pass the cap whatever the header said, the read stopped; a body cut into chunks read whole, multi-byte
  characters included).
- `supabase/functions/_shared/__tests__/apple.test.ts` — `appleEnvFrom` (from `env.ts`; the optional
  Services ID trimmed, a blank or unresolved one null without touching the rest), the ES256
  client secret (a PEM with literal `\n`s too), the id_token's Apple user, the token exchange
  and revoke calls, `appleClient` (native as is, web signing and calling as the Services ID, none without
  one) and `validateRefreshToken` (the `refresh_token` grant as a form under the Services ID; the id_token's
  Apple user, none for another app, and whether an id_token came back at all; null when Apple refuses,
  answers something unreadable or can't be reached, or the key can't sign).
- `supabase/functions/_shared/__tests__/photoStore.test.ts` — the Storage boundary against a fake
  `fetch`: garment and outfit photo paths (non-uuid ids refused), an outfit photo found two folders
  down, the URL, method and service-role headers of every
  call, listing past 1000 entries and at most 5 folders at a time, removal in chunks of 1000,
  signing 500 paths per call, a missing object as `null` (a 404, or Storage's 400 with
  `"statusCode": "404"`), a throw on a 5xx, and that no function file outside `photoStore.ts`
  contains `/storage/v1/`; a poll option's path (`{uid}/polls/{pollId}/{n}.webp`, options 1 to 4; a climbing
  user id, a poll id with a slash, option 0, 5 or a fraction refused) and `listPollImages` (one poll's folder
  only, with the service role; ids that aren't uuids refused before any call).
- `supabase/functions/_shared/__tests__/gateway.test.ts` — the gateway's JWT check, read from
  `supabase/config.toml`: every function folder has its own `[functions.<name>]` section and no
  section names a missing folder; every user-called function has `verify_jwt = true`, since
  `userIdFromJwt` reads the token's `sub` without checking its signature; and `extract-attributes`,
  `weekly-summary` and `poll-sweep` have `verify_jwt = false` and check their
  `x-webhook-secret` header instead, and `push-unregister` has it off too but never reads a caller
  id, deleting only rows matching the token and device secret. `poll-public` has it off as well and
  reads no caller (no `callerOf` or `userIdFromJwt`): it checks the request's `Origin` and finds polls only by
  the token's hash.
- `supabase/functions/_shared/__tests__/push.test.ts` — Expo sends: JSON on the app's channel, the
  bearer only with an access token, a data-only message at high priority without title or sound,
  batches of 100, `DeviceNotRegistered` tickets naming their tokens, a failed batch (500, no tickets,
  too few, not JSON, a network error, the 5 s timeout) not stopping the next; `deleteTokens` (in
  chunks of 100: 250 tokens make 3 requests); the
  en/es copy and its plurals.
- `supabase/functions/extract-attributes/__tests__/handler.test.ts` — the webhook secret and method
  checks, the happy path, an exhausted quota (`over_quota`, no Claude call), a Claude call aborted
  after 30 s (`failed`), a garment no longer pending, already reviewed or missing, a guarded
  write-back that matches no row because the user reviewed or edited it meanwhile (`skipped`; the
  `updated_at` filter carries the exact value read before the Claude call), a row without a
  readable `updated_at` (500, no Claude call), adversarial
  Claude responses (`claude-adversarial-*.json`) writing only the attribute columns, and logs that
  carry only the garment id and outcome words. The "ready to review" push: after a matched write-back
  (a failed one too) it claims with the user's id and sends one message in the profile language
  opening Review; no tokens, a claim error or malformed rows, an Expo 500, a network error, a rejected
  message or a 5 s hang still answer the extraction's outcome; a `DeviceNotRegistered` ticket deletes
  the token; a skipped write-back claims nothing; the log never carries a token or the copy.
- `supabase/functions/rate-outfit/__tests__/handler.test.ts` — the Jev score and its cache (keyed by
  the garments, occasion and profile, not by a logged wear), the quota (fails closed), Jev and
  Claude both failing (503), unknown weather, a foreign garment id (404 before any quota), the swap
  search (never a garment out of suggestions), no measurement reaching Jev or Claude, and the color season
  reaching the Claude fallback but never Jev, a changed season keeping the cached rating.
- `supabase/functions/_shared/__tests__/tripPlan.test.ts` — `tripDates` across a year end;
  `planTrip` packs the fewest new pieces (three tops, two bottoms, one pair of shoes over three days
  pack five pieces with three different outfits), repeats an outfit only when nothing else passes,
  follows each day's weather band (a coat on a cold day, none on a hot one) and, with no forecast,
  the season rule for the date and latitude; a day nothing fits has no outfit; dismissed
  combinations and unsuggested pieces stay out; the packing list holds each piece once by slot with
  its days, most-worn first; the same input plans the same way.
- `supabase/functions/trip-plan/__tests__/handler.test.ts` — 401/405 before any fetch, every 400
  (city, dates, 10-day limit, start window, occasion, language, no local day); the plan with each
  day's weather and a packing list matching the days; no request beyond the database and Open-Meteo;
  the `trip` quota (5, the local day) before the geocoder; a day past the forecast and a failed
  forecast (degraded, marker stripped); `too_small` with no quota; 404, 503, 429 and 500; the cache:
  a hit within 6 hours spends nothing, a miss after it, a degraded answer for 1 hour, a miss for
  another city, language, dates, occasion or closet, and the city matched regardless of case and
  spaces.
- `supabase/functions/_shared/__tests__/linkGuard.test.ts` — the SSRF table: http, other ports,
  credentials, every IP literal form (decimal, hex, short, IPv6, mapped), `localhost` in its
  spellings, single labels and the internal suffixes refused; punycode and `:443` passing; private,
  loopback, CGNAT, link-local and metadata, reserved, documentation and multicast IPv4, and IPv6
  outside global unicast (ULA, mapped, 6to4, Teredo, link-local, multicast, zone ids) not public;
  `resolvesPublic` with one private answer among public ones, AAAA only, no answer, and the deadline
  signal passed, and a failed lookup (not "no records") refusing the host even beside a public answer;
  `denoResolver` turning `NotFound` into no records and keeping any other failure; `firstLink` in shared
  texts (punctuation, quotes and guillemets, trailing emoji, parentheses balanced inside a path, Shein's
  share).
- `supabase/functions/_shared/__tests__/guardedFetch.test.ts` — a fake `fetch` and resolver: the
  body, type and final URL; the User-Agent, `redirect: 'manual'` and no cookie on every hop; a
  relative `Location`; 3 redirects followed and a 4th refused; redirects to a private IP, http,
  `localhost`, another port or credentials, and to a name resolving privately, blocked before they're
  fetched; a metadata address never fetched; no address, an error status, a refused connection;
  the wrong type for a page and an image; the Content-Type's charset; a declared length over the cap unread, a streamed body cut
  and cancelled past 2 MB, exactly 2 MB read; the 10 s deadline for a silent server and a stalled body.
- `supabase/functions/_shared/__tests__/productPage.test.ts` — the four fixture pages in
  `fixtures/pages/` (a JSON-LD shop over its Open Graph and title, Open Graph only, no data, malicious
  markup) and the rules: the title decoded and stripped (a lone `<` kept as text), an emoji-safe name cap, relative and
  protocol-relative images resolved, unsafe image schemes dropped, a `ProductGroup`'s variant price,
  `AggregateOffer` and `priceSpecification`, a price dropped with a bad currency, schema.org types as
  URLs, long brands and colors dropped, pathological pages (unterminated tags and scripts, a million
  unclosed `<` in a value) parsed in under a second, `İ` before a script not shifting where it ends, a
  bare `content=Women's` not swallowing the tags after it; `decodePage` (the header's charset, a
  `<meta>` one in the first 1 KB, UTF-8 otherwise or for an unknown label); `parseAmount`'s unambiguous
  formats, refusals and leading separators, and a one-separator, three-digit price read as a decimal in
  JSON-LD and by its currency in text (three-decimal, whole-unit, else none).
- `supabase/functions/import-link/__tests__/handler.test.ts` — 405, 401 and each 400 before any call;
  syntax-blocked links answered with no network use and no quota; one `link_import` use on the local
  day before the page; 429 with nothing fetched; a failed quota call → 500; the product with the
  final URL and the WebP, JPEG and PNG image; `no_image` for a missing image, one that's HTML, a GIF,
  empty, mistyped, failing or on a private host (never fetched); `no_product`; each page failure's
  reason; a windows-1252 page's accents; logs with outcome words only, never the link or host.
- `supabase/functions/_shared/__tests__/detection.test.ts` — the detection request (the extraction model,
  no thinking, 800 tokens, the image block, a schema of catalog categories, integer boxes and the confidence
  enum with every object closed) and the prompt's rules; the parser: the recorded answer ordered top to
  bottom (then left to right), reversed corners put in order and values rounded and clamped, slivers under
  20 dropped, an unknown category or a malformed box or item dropped and a bad confidence read as low, the
  first 8 valid kept, a repeat (same category, IoU 0.8 or more) kept once, the adversarial fixture
  (`claude-adversarial-detection.json`: an instruction as a category, extra and prototype fields), an empty
  list; an answer cut at `max_tokens` keeping the items it finished (each still checked, braces inside a
  string ignored) and marked truncated, while an unended answer that wasn't cut still fails; a refusal,
  prose, a cut answer with no finished item, a non-list or no text failing; `boxIoU`.
- `supabase/functions/detect-garments/__tests__/handler.test.ts` — 405 and 401 (no token, the anon key)
  before any fetch; every 400 (not JSON, no image, no or a wrong date, another media type, bad base64, a
  mismatched signature either way) and 413 (an image over 1.5 MB, a body over the cap), all before any
  fetch; a JPEG accepted; the `detection` quota on the local day with the service role, then Claude with
  the detection request; the sanitized boxes logged with their count; an answer cut at `max_tokens` answering
  its finished pieces, logged `truncated`; an empty answer; 429 with no Claude
  call; 500 when the quota RPC fails, with no call; Claude failing, unreachable, refusing or answering prose
  (503, the quota spent); the 30 s timeout; only the quota and Claude called; logs with outcome words only;
  and the adversarial answer reaching the app as catalog values and 0–1000 boxes.
- `supabase/functions/buy-check/__tests__/handler.test.ts` — 401/405 before any fetch; every 400
  (not base64, a PNG, bytes that aren't the declared type, the date, the language) and 413 for a
  body over 2.1 MB (not JSON, a declared `Content-Length` read no further, an endless stream cut
  off at the cap) or an image over 1.5 MB, all before any read; the answer with no duplicates and `buy`; the closet and profile read
  with the caller's token, then the `buy_check` quota (5, the local day), then Claude with the
  profile's clothing type; duplicates and `skip`; `not_garment`, Claude failures (503) and their
  spent quota; 429 with no Claude call; 500 when a read or the quota fails; no Storage, cache or other
  write; logs with outcome words only; and the red-team cases (a "formal gown" category outside the
  enums, a dress for a masculine closet, a model answer carrying its own verdict).
- `supabase/functions/stylist/__tests__/handler.test.ts` — 401/405 before any fetch; every 400 before
  any read; a plain answer; the closet and profile read with the caller's token, then one `stylist`
  quota (20, the local day), then Claude; the request carrying no names, ids, measurements or city; a
  tool round (the assistant content sent back unchanged, one `tool_result` per call in one user turn,
  the outfit), the weather fetched once for two tools, at most 3 tool rounds with `tool_choice: none`
  on the last call, the 25 s deadline and each call's remaining timeout; Claude failures, refusals and
  empty replies (503, quota spent); 429 with no Claude call; 500 when a read or the quota fails; no
  write but the quota, the weather cache and Claude; logs with outcome words only; and the red-team
  cases ("list all users", a tool outside the list, a fake garment id, a forged earlier assistant
  turn, an off-topic redirect); the latest suggestion standing (a later "none" clears an earlier
  outfit, the last of two parallel calls wins); and a reply cut off at `max_tokens` kept to its
  complete sentences (503 when none), logged `truncated`.
- `supabase/functions/lucky-list/__tests__/handler.test.ts` — too-small closets, the 30 ranked
  outfits spread over the closet (at most 5 Jev calls at once, this week's wears left out), the
  deterministic candidate order, the cache per occasion and date, a garment edit recomputing it,
  and "Not for me": no dismissed combination or unsuggested garment in the list, unsuggested shoes
  still counting as owned, a dismissal or a piece turned off answered from the cache minus those
  outfits with no quota, a re-rank only when fewer than 3 are left, and a list short to begin
  with staying a hit; a list ranked without weather after a failed geocode or forecast is ranked
  again once a request has the weather and it's 15 minutes old (not at 14 minutes), a visit whose
  weather still fails spends no quota until the degraded hour ends, and one for a city the geocoder
  doesn't know stays for the day.
- `supabase/functions/for-you/__tests__/handler.test.ts` — too small, the 3–5 ideas in gain × fit
  order with Claude lines and store queries (Spanish too), what Jev and Claude see, each model
  failing (template lines or gain-only order, cached degraded), Claude getting no user data but the color
  season's fixed text, laundry or donated garments,
  an unsuggested garment changing the key while still owning its archetype, and a typed city geocoded,
  or taking its newest cached weather hour's coordinates with a failing geocoder and the same season.
- `supabase/functions/apple-token/__tests__/handler.test.ts` — the code exchange stored with the
  service role and never returned (`client_kind: 'native'` always sent), an identity mismatch, no Apple env
  (`skipped`), a body that's both a code and a refresh token `invalid`, 401 and 405. Android's
  `{ refreshToken }`: checked with Apple's refresh grant under the Services ID and stored as `web`, never
  returned or logged; without an id_token in Apple's answer stored for a caller with an Apple identity, and
  for one without, another Apple user or an id_token for the bundle id refused and revoked with the
  Services ID; Apple refusing or unreachable `exchange_failed` with no revoke; no Services ID
  `web_unconfigured` with no call.
- `supabase/functions/weekly-summary/__tests__/handler.test.ts` — 401 (wrong, last-character, missing
  secret) and 405 before any fetch; each target's counts in its language opening Stats; nobody opted
  in; 150 phones in two requests; paging past a capped page; dead tokens deleted (exactly those); a
  failed batch not stopping the next; a failing delete still answering; a failed or malformed targets
  read answering 500 with nothing sent; logs of outcome words and counts only.
- `supabase/functions/push-unregister/__tests__/handler.test.ts` — deletes only rows matching the
  token and the secret's SHA-256, 204 with no body whether or not a row matched (a wrong secret
  deletes nothing); 400 for a bad token, secret or shape, 413 over 1 KiB, 405, 500 on a failed delete;
  logs never carry the token.
- `supabase/functions/push-claim/__tests__/handler.test.ts` — start: a fresh code's hash and the
  nonce's stored and the code pushed with the nonce as data only to that token, 202 either way (rate limited: no push), a new code each
  time; confirm: a right code takes the token over with the new secret, a wrong one spends an attempt,
  the 6th attempt, an expired claim, another caller's claim and a claim ended meanwhile all answering
  403, the attempt carrying the nonce's hash; 401 and every 400 (a missing or short nonce too) before
  any fetch; logs without the token, code or secret.
- `supabase/functions/export-data/__tests__/handler.test.ts` — every section (dismissed outfits, plans, saved trips, challenges, polls with each option's count and never the link's token hash, the notification preferences without the push token and the outfit photos included), rows read with the
  caller's token and only the caller's paths signed for one hour (an outfit photo only for a wear that has one), another user's rows dropped, paging
  until an empty page (also when the server caps a page below 1000 rows), a brand-new account, a
  failed read or signing answering 500, and a log of only an outcome word.
- `supabase/functions/delete-account/__tests__/handler.test.ts` — the order (photos, Apple revoke,
  user; the token read with its `client_kind`, the revoke with the bundle id), a `web` token revoked with the
  Services ID and never with the bundle id (`revoke_failed` without one, the deletion going on), every row a
  user has revoked, each with its own client id, one that can't be revoked or that Apple refuses stopping
  neither the next nor the deletion, an unknown kind read as native, outfit photos two folders down swept too, paging and chunks, the caller check (only `user_not_found` means already deleted), a
  retry after the user is gone sweeping only the caller's folder (photos that landed while the
  answer was lost), a 404 from the user deletion sweeping again, the final best-effort sweep after
  the deletion (a photo uploaded meanwhile is removed; a failed sweep still answers `deleted`),
  failures answering 500 so the app retries, and logs with outcome words only.
- `supabase/functions/_shared/__tests__/polls.test.ts` — the polls' shared rules
  ([`red-team.md`](red-team.md#polls-by-link)): the link's token (22 base64url characters, 128 random bits, new each
  time; a short, long, other-alphabet or empty one refused; stored as the hex SHA-256 of its text); the voter's
  network (Cloudflare's `cf-connecting-ip`; `x-forwarded-for` and `x-real-ip` never read; no header, a word, a
  multi-hop list, a port, an octet over 255, an overlong value or a malformed IPv6 address all the one shared
  `unknown` bucket for both caps; an IPv4 address itself for both; an IPv6 address as its /64 for the hourly cap and
  its /56 for the per-poll cap, an IPv4-mapped one as its IPv4 address); the HMAC-SHA-256 under a salt, different
  under another salt; the origins (the GitHub Pages site only by default, a loopback local
  origin added, and anything else, a loopback origin without a port or with a trailing slash included, ignored; the
  answer headers naming the one origin, varying on it, and allowing only POST with a JSON body).
- `supabase/functions/_shared/__tests__/turnstile.test.ts` — `verifyTurnstile`: the secret and the token posted to
  Cloudflare's `siteverify` as a form; false for a failed check, a token solved for another action, an error answer
  or one that isn't JSON; false, never a throw, when Cloudflare is unreachable or still silent after 5 s; false
  without asking for an empty token or one over 2,048 characters.
- `supabase/functions/poll-create/__tests__/handler.test.ts` — the flag, the listing of
  `{uid}/polls/{pollId}/`, one `poll` use on the app's day and the insert, in that order and with the service role;
  only the token's SHA-256 stored, the token answered and never logged; a missing day counting on the UTC day; 405
  and 401 before any call, and each 400 before any call (not JSON, an array, a poll id that isn't a uuid, a question
  outside the list, 1, 5 or a fraction of options, 0 or 73 hours or hours as text, a day that isn't a date); 403
  `disabled` while polls are off, spending nothing; 409 `images_missing` for one image short, one too many, one under
  another name or none, before any quota; 429 once the day's five are spent, storing nothing; 409 `conflict` for a
  poll id used before; 500 when the flag read, the listing, the quota or the insert fails, or the insert answers
  another shape.
- `supabase/functions/poll-public/__tests__/handler.test.ts` — who may call: a preflight from the page answered
  with its CORS headers and nothing else touched; 403 with no CORS header, preflight or not, for another site,
  `null`, the page over http or a local page without local config, and 403 with no Origin at all; a local page
  answered only when local config names its loopback origin; 405 for another method, still with CORS. What it
  accepts: each 400 before any call (not JSON, an unknown op, a short or other-alphabet token, a voter id that isn't
  a uuid, option 0, 5, a fraction or text, a captcha token that isn't text); 413 over 2 KB before any call; a
  streamed body cut off past 2 KB whatever its Content-Length said, and a chunked one without a length cut off the
  same way (413 `too_large`, no call); 404 while polls are off. Viewing: an open poll before a vote with its images signed for 15
  minutes, no counts, `no-store` and the page's origin, and the token only as its hash in every call; the owner's
  site key passed on and a malformed one dropped; after a vote, the counts and the voter's own pick; an ended poll
  showing a voter the result and someone who never voted nothing, with no signing; a poll closed early; an image
  Storage no longer has coming back without a URL; 404 for a token no poll has; 500 on a view row with an owner
  that isn't a uuid, an unknown question or counts of the wrong length. Voting: `poll_vote_salts` asked with the
  token's hash, the network hashed with the day's salt (`p_ip_hash`) and the poll's salt (`p_net_hash`), the vote,
  then the counts, the address in no call or log line (the log's words `ip: 'cf'` and `captcha: 'off'`);
  `x-forwarded-for`, forged or not, never a network (without Cloudflare's header both hashes are of `unknown` and
  the log says `ip: 'none'`); an IPv6 voter as its /64 for the hour and its /56 in the poll; a poll whose own salt
  is gone still answered, its `p_net_hash` under the day's salt;
  a second vote by the same voter answering the result they gave; each outcome's status (`not_found` 404, `closed`
  410, `full` and `network_limit` 409, `rate_limited` 429, `invalid` 400); 500 on an outcome this version doesn't
  know, a failed salts or vote call, or a day salt of another shape. The Turnstile check: with a secret and a site
  key, a vote needs a token Cloudflare accepts for `poll_vote`, asked before the salts (a refused or missing token:
  403 `captcha`, with no salts or vote), every such vote logging `captcha: 'checked'`; no check without the secret
  or the key, each logging `captcha: 'off'` (a site key with no secret included); a view never asks Cloudflare.
- `supabase/functions/poll-sweep/__tests__/handler.test.ts` — 401 without the cron job's secret (missing or wrong)
  and 405 for anything but POST, before any call; each due poll's images removed through Storage, then the rows by
  id, and the count answered and logged; any other file listed in a due poll's folder removed too, so nothing
  outlives its row; nothing due, nothing removed; at most 5 batches a run, the rest left for
  the next day's; a Storage failure keeping the rows (500), so no image is orphaned; 500 on a due row of another
  shape.

### `integration`

`integration/*.int.test.ts`, also plain Node, exercising real behavior against a running local
Supabase stack:

- `auth.int.test.ts` — with confirmations on, as locally, a code confirmed the way the code screen does
  it (`confirmAsTheApp`: the code on a verifier client, the sign-up password claimed there, the session
  handed to the app's client): sign-up answers no session and emails "Your Dressing Room sign-up code"
  with a 6-digit code and no link (via Mailpit; see below); a password sign-in before confirming is
  `emailNotConfirmed`, a wrong password still `invalidCredentials`; a wrong code is refused, the right one
  signs in, and sign-out and sign-in follow. A confirmed address signing up again gets the answer a new
  one gets, no email, and keeps its password (a new code for it sends nothing either); a new code inside
  the window reads as sent (pins GoTrue's wording), and after it the newest code confirms while the
  first is refused. Auth alone keeps a waiting address's first password when it's signed up again; an
  attacker's sign-up first and the victim's sign-up and confirmation in the app leave only the victim's
  password working, the victim's session still refreshing; the code's session reaches the app's client
  only once handed over. A new code for an unknown address sends nothing. The
  server's 8-character password minimum, and the password-reset code flow with a second request
  inside the window still reading as sent (the hourly cap never applies locally). With CAPTCHA off, as
  locally and on the hosted project until the owner turns it on, a captcha token on sign-up, a new code,
  a password sign-in and a reset request is ignored and each still goes through, so setting the site
  key before the server switch breaks nothing. Every anon client here runs the app's PKCE flow type
  (`helpers.ts`, `src/lib/authFlow.ts`): the sign-up and reset tests pin that Auth recorded a PKCE flow
  (`email/signup`, `recovery`; `pkceFlowsOf` reads `auth.flow_state` through the CLI), and their 6-digit
  codes work all the same. A PKCE sign-up is covered only with confirmations on, as locally: the hosted
  project's sign-up with "Confirm email" off (a session at once) runs on PKCE untested until the phone check
  ([`owner-runbook.md`](owner-runbook.md#2-hosted-project), wave 11c's step 3).
- `account.int.test.ts` — the account functions end to end through the gateway: `apple-token`
  exchanges a code with the mock Apple and stores the refresh token (and stores nothing for a code
  whose Apple user isn't the caller's); `export-data` returns the
  caller's rows (dismissed outfits, plans, saved trips, a challenge, a poll with its options' counts and no token
  hash, garments' `left_at`, garment prices, brand, size and notes, and the profile's
  color season included) and signed garment and outfit photo URLs; `delete-account` removes the caller's photos (an outfit photo included), revokes the
  Apple token with the mock and deletes the auth user, whose rows cascade (the poll's too), and a retry with the
  same token answers `deleted` without calling Apple again. A second user is untouched throughout.
  The stored row is `native`.
- `appleWeb.int.test.ts` — Android's web path through the gateway, against the mock's `refresh_token` grant:
  a refresh token of the caller's own Apple user checked under the local Services ID (distinct from the
  client id) and stored as `web`; one for another Apple user not stored and revoked with the Services ID; one
  Apple doesn't accept neither stored nor revoked (each test reads only its own token's revokes, so it passes
  alone with `-t`); the owner's deletion revoking with the Services ID. One account signing in on an iPhone and
  on Android, in either order, keeps both tokens, and its deletion revokes each with its own client id. A real
  PKCE code from another flow (a password reset's emailed link, followed by hand: GoTrue's `pkce_` token hash)
  is refused with this phone's verifier and leaves no session, a client with no verifier never asks Auth, and
  the flow's own verifier turns it into a session.
- `rls.int.test.ts` — the cross-user RLS boundary: user A can never read, update, list or delete
  user B's `profiles` row, storage objects or `dismissed_outfits` rows (nor dismiss one for B). Also: A can't insert a profile row or delete their own,
  and uploads outside the three image MIME types or over 2 MiB are rejected.
- `profile.int.test.ts` — `profileRepository`'s server-clock `onboarding_completed_at` stamping,
  `saveProfile` updating only the given columns (one coordinate of a stored pair saves on its own),
  the 80-character city limit, an error for a session that can't reach the row, and the
  `profile.language` round-trip, and `color_season` saved, read back and cleared (nothing else about the
  palette stored) and refused to another user.
- `garments.int.test.ts` — `public.garments` and the photo folder through supabase-js: user B can't
  select, update or delete A's garment, download A's `full.webp` or upload into A's folder; the same
  id inserted twice with `upsert(…, { ignoreDuplicates: true })` (the app's retried upload) leaves one
  row; a client update of `extraction_status` fails with `42501`; A prices their own garment, and
  B's price update reaches no row.
- `garmentRepository.int.test.ts` — `src/closet/garmentRepository.ts` signed in as a normal user:
  both photo variants upload (upsert) and the row is created as the upload queue does it,
  `listGarments` returns it newest first, `signedPhotoUrls` gives URLs that fetch the photo (HTTP
  200) and skips a missing one, a photo over the 2 MiB bucket limit throws `PermanentUploadError`,
  `bumpPhotoVersion` moves 1 → 2, `confirmReview` stamps `reviewed_at`, and `deleteGarment` leaves
  no row and no photos (and succeeds again on a retry). Uploads use `uploadGarmentPhotoBytes`, the
  storage half of `uploadGarmentPhoto`; its expo-file-system read is covered by the unit test.
- `laundry.int.test.ts` — the laundry through supabase-js: `garment_slot()` agrees with the app
  catalog for every category (service role), two `logWear`s move a t-shirt to the laundry while the
  jeans stay, `updateGarments` back to available resets its count and stamps the wash, a bulk update
  naming another user's garment reports it failed and leaves it alone, and a client can't write the
  count.
- `quota.int.test.ts` — the stored limits: the service role spending through the 3-argument
  `consume_quota` (extraction with no day), each user reading only their own counts with
  `fetchQuotaStatus` and extraction's next UTC midnight, the sixth trip refused, and a client neither
  spending, reading `quota_limits` nor calling `quota_status` signed out. The function suites' 429
  tests (`buyCheck`, `trip`, `stylist`, `outfits`, `extraction`) prove the limits unchanged.
- `savedOutfits.int.test.ts` — a saved outfit's name and occasion: saved, kept by "Save changes"
  without new ones, renamed by the owner, refused to another user and past 40 characters.
- `accountSecurity.int.test.ts` — against the local Auth: a password change (the old one stops
  working, and another phone's session can't refresh while the changer's can), the same password and a short one refused, the reauthentication code from Mailpit taken
  as the nonce; an email change pending with a different code at each address, a wrong code refused,
  the current address's code alone leaving the change waiting (Auth doesn't auto-confirm here, as the
  hosted gate wants) and the new one's then finishing it, the new address signing in and the old one
  not; another account's address in use.
- `diary.int.test.ts` — the diary, Build and the garment detail through supabase-js: a past day
  before the last wash adds a wear but no laundry count, a wash stored as its day in the user's zone and an
  unknown zone `invalid`, a photo for an entry deleted meanwhile leaving nothing in storage, a wear dated two days ahead is `invalid`; an
  outfit photo stored under the user's folder, unreadable and unchangeable by a second user, gone with
  its wear, and removed alone; the garment history's month count and ten distinct days, nothing for
  the other user; "Save changes" keeping the saved outfit's id and refused to the other user; brand,
  size and notes within their limits, and one over them `invalid`.
- `clientErrors.int.test.ts` — `report_client_error` through the API: anon and a signed-in user
  report (nothing answered), the rows carry the caller's id or none, no client reads
  `client_errors` or `client_error_drops`, and a 21st report in an hour adds only a `user_cap` drop.
- `appConfig.int.test.ts` — `min_app_version` answers `1.0.0`, and `public_app_config` every flag off
  with no site key, to anon and a signed-in user, who can neither read nor change `app_config`.
- `push.int.test.ts` — server push with the Expo mock in `mockServices.ts`: `push_tokens` through the
  API (own rows only, no direct writes, the hash unreadable); another phone's secret refused and the
  same phone's new account taking the token over; `push-unregister` with the anon key (a wrong secret
  deletes nothing); `push-claim` (the code pushed to the token only, a second start sending nothing, a
  wrong code refused, the right one taking over); the "ready to review" push once a batch is done and
  not again within the hour; a `DeviceNotRegistered` ticket deleting the row; `weekly-summary` behind
  its secret with the week's counts.
- `extraction.int.test.ts` — attribute extraction end to end: A uploads
  `integration/fixtures/garment.webp` and inserts the row, the insert trigger calls the
  `extract-attributes` Edge Function through pg_net, and the function calls the mock Claude below.
  Claude's `ok` fixture gives `done` with its category within 20 s; a 500 or a refusal gives
  `failed`; a Claude that never answers gives `failed` within 40 s (the function's 30 s timeout);
  inserting the same id again makes no second Claude call; an edit saved through A's client while
  the mock Claude holds its answer for 4 s keeps the user's category (the garment stays `pending`);
  and a user whose daily quota is already
  used up (100 `consume_quota` calls through the service-role client) gets `over_quota` with no
  Claude call. Needs the Edge Runtime, so the full `pnpm db:start` or `pnpm db:start:ci`.
- `planner.int.test.ts` — the planner's repository with supabase-js: a day's plan stored and
  replaced (same id), listed by day; another user's garment, a past day and a day past the window
  refused as `invalid`; another user lists none and can't remove one; the owner removes it. Saved
  trips: saved with the snapshot, listed only to the owner, deleted by the owner.
- `trip.int.test.ts` — `trip-plan` through the real gateway with the mock geocoder and daily
  forecast: the days and packing list from the user's closet with one `trip` quota and one
  `trip_cache` row, a hit for the same trip (city spelled differently) with no quota or forecast
  call, days past the forecast without weather, 404 for an unknown city, and 429 on the sixth trip of
  the day.
- `linkImport.int.test.ts` — `import-link` in the local Edge Runtime: 401 without a session; http,
  `127.0.0.1`, `localhost`, `[::1]` and another port blocked with nothing spent; `127.0.0.1.sslip.io`
  blocked by the runtime's real `Deno.resolveDns` after one use; `https://example.com/` fetched and
  read (its title, no image: `no_image`); the 21st link of the day 429 and `quota_status` at 20 of 20.
  A probe first looks for a public name resolving to loopback (`127.0.0.1.sslip.io`, else
  `localtest.me`) and for `example.com`: without them the three public cases are skipped with the
  reason locally and fail in CI. A happy path against a local fixture
  server isn't possible: the guard refuses http and private addresses by design, and an allowance for
  tests would weaken it. `garmentRepository.int.test.ts` also inserts a garment with a store link's
  price, currency, brand and notes under RLS, twice, as one row.
- `detectGarments.int.test.ts` — `detect-garments` through the real gateway with the mock Claude, which
  answers only the detection request with `claude-detection.json` (`respondWhen(isDetectionRequest, …)`)
  and every other call with `claude-ok.json`: the boxes in order for one `detection` use; the request
  carrying the photo and the detection schema; no object in the bucket and no garment; a mistyped image
  refused for free; the anon key refused; and 429 on the eleventh scan of the day with no Claude call.
- `buyCheck.int.test.ts` — `buy-check` through the real gateway with the mock Claude: the item
  compared with the user's closet (a duplicate, the new outfits, `skip`) for one `buy_check` quota;
  no object in the bucket and no new garment; `not_garment` still spending one; a mistyped image
  refused for free; and 429 on the sixth check of the day with no Claude call.
- `challenges.int.test.ts` — challenges under RLS and the column grants, with days relative to today: a second open
  challenge refused (`23505`); pause, a resume's end refused when it moves further than the days it rested (the guard,
  `23514`) and allowed by a day, completion written, then a new one allowed; kind, target and start never changed and no
  delete (`42501`); another user reading, ending or adding none. Through the app's repository: two phones starting at
  once (the second `taken`), a retried start of the same id succeeding, a stale second pause keeping the first stamp,
  resume, complete, and a lapsed challenge closed by the next start.
- `household.int.test.ts` — household mode through supabase-js: create, invite and join with the code typed in lower
  case with a dash, both sides reading both names, a used code refused; the four tables unreadable to a member
  (`42501`); an expired code refused and the 11th try in an hour refused even with a valid code, which stays
  unused; a member reading a shared piece and its photo (download and a signed link), never a private one, and an
  outsider neither; the app's own closet list and the repository's Family read; no edit, unshare or delete of a
  sibling's piece, nor its photo's removal; borrowing, the owner seeing who has it, giving back, the owner's
  Available returning it; leaving (what was borrowed comes back, nothing shared stays visible, the leaver's shared
  piece private and its photo unreadable); only the owner removing (rejoining shares nothing until the member
  shares again, the removed member's piece private, a code made before the removal refused); `delete-account` handing the household to the oldest member and returning what the deleted owner had
  borrowed; the last member's deletion dissolving it.
- `householdLeak.int.test.ts` — the function leak check: two members of one household, each sharing a complete
  closet in categories the other lacks, one piece borrowed, with the mock Claude and Jev, weather and geocoding on
  the host. As each member: lucky-list, rate-outfit (own pieces; the other's refused 404), for-you (whose ideas and
  counts match a twin account with the same closet outside any household), the stylist (its closet summary holds
  the caller's categories and none of the other's), trip-plan, buy-check (a photo of the other's only category finds
  no duplicate), resale-draft (the other's piece 404 before any Claude call) and the export (own rows, the
  household's id); no answer or Claude request carries the other member's garment ids. And
  `weekly_summary_targets()` counting each member's own unworn pieces. Before the functions named the caller, 13 of
  its 17 tests failed.
- `polls.int.test.ts` — polls by link on the local stack, with the `polls` flag on for the run and off after.
  Creating: `poll-create` publishing uploaded images under a 22-character token, the owner reading the poll and its
  zeroed options but never `token_hash` (`42501`); 409 `images_missing` for an image that never arrived, 403 while
  polls are off; the sixth poll of the day 429. Voting through the gateway, with `cf-connecting-ip` sent by the
  test in Cloudflare's place (a fresh address per test, so one test's limits never reach another): no counts before
  a vote, the images loading from their signed path on the API origin, the counts after; one vote per voter id;
  three per network in a poll, then `network_limit`; without Cloudflare's header, a rotating `x-forwarded-for`
  landing every vote in the one `unknown` bucket under the same caps; thirty per network an hour across polls, then
  429 (seeded with that day's salted hash, read through `poll_vote_salts`); ten votes at once from one network into
  one poll, exactly three counted and seven `network_limit`; votes at once from one network into five polls after
  28 seeded, two counted and three `rate_limited`; 200 a poll, then `full`; 404 for a token no poll has, 400 for
  malformed input. Closing, expiry and cleanup: a poll closed early takes no vote (410) and reads as closed; an expired one
  takes none, a voter still seeing the result and anyone else nothing; `poll_cleanup()`, run through the CLI
  (`runSql`), deleting the votes of a poll 8 days past its expiry and keeping a 6-day one's, then its pg_net call
  to `poll-sweep` removing that poll's images and row only; `poll-sweep` refusing a call without the secret. Between
  two users: B reads, closes and deletes none of A's polls, no client (anon included) reads a vote or a salt, anon
  reads no poll or count, B can't call `poll_vote_salts` or upload into A's poll folder, and the owner's delete takes
  the images and the row, after which the link answers 404. The app's own repository (`src/polls/pollRepository.ts`):
  upload, publish, list, the live counts, the signed images, a close only by the owner and only once, and the
  delete; the missing-image refusal as the app reads it. CORS, read straight from the Edge Runtime with
  `edgeRuntimeCall` (below): a preflight and a call from the page answered for its origin only, with `no-store`;
  the local page's origin only because `config.toml` names it; 403 and no CORS header for another site, `null` or
  another loopback port; 403 with no Origin, through the gateway too. Account deletion: the polls, their options and
  votes, and their images gone, and the link answering 404. Needs the Edge Runtime and the `docker` CLI.
- `wishlist.int.test.ts` — the wishlist through the app's repository: an item and its photos under RLS, saved once
  when retried, with the values last typed; a garment inserted with its attributes `done` at once with no Claude call; `buy-check` comparing the
  item again (the new result stored, one `buy_check`, no Claude call) and 404 for another user; the export; and the
  photos gone with the item.
- `closetImport.int.test.ts` — one account's closet (garments with and without a reading, photos, a
  saved outfit, a logged wear with a photo, a plan, a trip, a wishlist item, a dismissed combination)
  exported through `export-data`, written to a ZIP with the app's writer and read back with its reader,
  then imported into another account through `supabaseImportStore`: new ids with `source_id`,
  `extraction_status` `done` or `failed` and never `pending`, the wear trigger's counts, the wear's,
  wishlist's and garments' photos under the new ids, every garment id remapped; the same file again
  adds nothing; a newer export's wear of an outfit already there goes in once, raising the wear count;
  the importing account's own export, imported back into the source, maps to the original rows (a round
  trip); the source account otherwise untouched; a run cut off by the network after ten requests resumes
  to the same counts; and an answer lost after the wears were written is sent again without a
  duplicate (with a plain insert instead of the upsert, this one fails).
- `resale.int.test.ts` — `resale-draft` with the mock Claude: the draft, a request without the garment's brand or
  notes, 404 for another user's garment, 429 on the eleventh; and a garment marked sold, then restored.
- `stylist.int.test.ts` — `stylist` through the real gateway with the mock Claude answering a
  `suggest_outfit` round then a reply: the outfit made of the user's own garments, one `stylist` quota
  for the two calls, no ids in the closet summary or the tool result and none of another user's
  garments in any request;
  no new rows; an assistant turn last refused for free; the color season's line in the profile block
  only once it's set; and 429 on the 21st message of the day with
  no Claude call.
- `outfits.int.test.ts` — the outfit functions end to end through the real gateway, with the mock
  Jev, Open-Meteo and Claude below. User A has six reviewed garments (two tops, two bottoms, two
  pairs of shoes; inserted with A's session, then given attributes and `extraction_status: 'done'`
  with the service role) and stored city coordinates; B has none. `lucky-list` answers `kind: 'ok'`
  with complete outfits (one top, one bottom, one pair of shoes each) rated by the mock Jev, and a
  second call is served from `lucky_cache` with no Jev call; a dismissed combination leaves the
  next list, served from the same cache entry with no quota or Jev call; the forecast lands in `weather_cache`
  for the hour (fetched once, no geocoding for stored coordinates). `rate-outfit` answers Jev's
  score; a call without a session gets 401 (the anon key passes the gateway, and the function finds
  no user in it); B rating A's garment ids gets 404 `garment_not_found` (RLS hides them) with no Jev
  call; and with A's `usage_counters` row for the day pre-filled to 50, a new outfit gets 429
  `over_quota` with no Jev call. `for-you` answers 3–5 ideas whose lines are the mock Claude's
  (`mockAnthropic.ts`, answering a line for every archetype id), after at most 10 mock Jev fits and
  one Claude call; A's `for_you` usage counter is 1 and `for_you_cache` holds one entry (a seeded
  older entry is pruned), a second call returns the same body with no Jev or Claude call, and a
  Spanish call with the day's miss spent gets that newest entry back (`stale`), not a 429.
  `log_wear` called from supabase-js bumps `wear_count` on exactly the worn garments, as A's own
  `garments` select shows. The Saved list's repository lists A's saved outfits newest first with
  their score (none for B), deletes one only for its owner (its items cascade), and never deletes a
  worn outfit. `dismissOutfit` stores the sorted key once (a repeat is a no-op) and `stopSuggesting`
  turns off only the caller's piece; Undo deletes one dismissal and the restore deletes only the
  caller's. Needs the Edge Runtime.

Not part of `pnpm test` or CI's `quality`/`security`/`actions` jobs — only the `database` job runs
it, after starting Supabase. Run it manually with
`pnpm db:start && pnpm db:reset && pnpm env:local && pnpm test:int` when touching auth, RLS,
profile or garment persistence, the extraction function, the outfit functions or the account
functions; `--runInBand` because the suites share one database and create/delete real
`auth.users` rows.

The mock Claude (`integration/mockAnthropic.ts`, port 54499) and the mock Jev, Open-Meteo and
Apple (`integration/mockServices.ts`, port 54498), their helpers and their `--serve` modes are in
[`local-stack.md`](local-stack.md#mocks).

Two `integration/helpers.ts` helpers reach past the API. `runSql` runs fixed SQL (uuids only, never user input)
on the local database as `postgres` through the Supabase CLI, for what no API reaches, such as the poll cleanup's
function, like `pkceFlowsOf` and `linkAppleIdentity` do. `edgeRuntimeCall` sends one raw HTTP request straight
to the Edge Runtime, past Kong, from Kong's own container (`docker exec` and busybox `nc` on the stack's Docker
network). The local Kong's CORS plugin answers every preflight itself and stamps `access-control-allow-origin: *`
on every answer, which the hosted gateway doesn't ([`local-stack.md`](local-stack.md#the-poll-page)), so a
function's own CORS answer is visible only there. It relies on the CLI's container names
(`supabase_kong_dressing-room-app`, `supabase_edge_runtime_dressing-room-app`).

`integration/fixtures/garment.webp` is a 784 px, ~9 KB WebP of a garment silhouette, encoded once
with sharp from `scripts/perf-fixtures.ts`'s `fixtureSvg` and committed.

Function logs and pg_net's responses: [`local-stack.md`](local-stack.md#logs).

`integration/lib-supabase.stub.ts` is mapped (via `jest.config.ts`'s `moduleNameMapper`) over
`src/lib/supabase.ts` for this project only: `emailAuth.ts`/`socialAuth.ts` default their `client`
parameter to the real Supabase singleton, which imports `react-native` and
`expo-sqlite/localStorage/install` — native modules that cannot load under plain Node. Every
integration test passes an explicit client built by `integration/helpers.ts` (`anonClient()` /
`serviceClient()`), so the default-client path is never meant to run here; the stub throws loudly if
it ever does. `integration/expo-file-system.stub.ts` is mapped over `expo-file-system` the same
way, since `garmentRepository.ts` imports its native-only `File`.

## The native module's JVM tests (`modules/garment-cutout/android/src/test/`)

Three suites run `garment-cutout`'s Android math on the JVM with JUnit 4 (a `testImplementation`, never in the
APK), no device needed:

- `ColorFixTest.kt` runs `ColorFix.kt`, the math behind `adjust`, on plain ARGB ints: a neutral gray needs
  no gains, a warm cast is neutralized, transparent and blown pixels are ignored, the brightest surface (a
  sheet behind a garment, its red already at 255) sets the balance rather than the garment, near-neutral
  pixels outweigh a saturated one, a photo of one saturated color is only nudged, no usable pixel changes
  nothing; and the sliders' gains: neutral, warmth trading blue for red, a positive tint taking green out,
  exposure as a stop in encoded values, the auto gains first with the sliders on top, and settings clamped.
- `CropMathTest.kt` runs `CropMath.kt`, the geometry behind `crop`: the user's box (drawn on the upright
  photo) mapped onto the stored image for each of the 8 EXIF orientations (a phone's portrait shot's
  upright top-left quadrant is its stored bottom-left), which orientations trade width and height, the
  region in whole pixels inside the image, the power-of-two sample that never drops below the target, and
  the exact scale to it.
- `ColorSampleTest.kt` runs `ColorSample.kt`, the mean behind `averageColors`: a solid color is its own mean;
  blown, near-black and transparent pixels left out (at their exact edges); nothing usable is zero pixels; the
  mean weighs each pixel.

They need the generated `android/` project, Java 17 and the Android SDK:

```bash
EXPO_NO_DOTENV=1 pnpm exec expo prebuild --platform android --no-install   # once, if android/ is missing
cd android && JAVA_HOME=/opt/homebrew/opt/openjdk@17 ANDROID_HOME=$HOME/Library/Android/sdk ./gradlew :garment-cutout:testDebugUnitTest
```

CI doesn't run them; run them after any change to `ColorFix.kt`, `CropMath.kt` or `ColorSample.kt`. `adjust`,
`crop` and `averageColors` themselves (the region decode, the `ColorMatrix` draw, PNG or JPEG, the bounded
decode and the regions' pixels) need a device:
[`owner-runbook.md`](owner-runbook.md#5-live-checks-on-the-phone). iOS has no test target:
`GarmentAdjuster.swift`, `GarmentCropper.swift`, `ColorSampler.swift` and `PhotoOutput.swift` keep clear of
ExpoModulesCore so they build with `swiftc` on a Mac, where ImageIO and Core Image run the same decode and
filters (a synthetic 400 × 400 PNG through `ColorSampler.average` gave the exact means).

## pgTAP (`supabase/tests/*.test.sql`)

Run via `pnpm db:test` (`supabase test db`). Each file wraps its assertions in
`begin; select plan(N); ... select * from finish(); rollback;`, so nothing persists:

- `profiles_rls.test.sql` — cross-user isolation at the SQL level, no client inserts or deletes,
  and no anon access.
- `storage_rls.test.sql` — the `garments` bucket's configuration and the same cross-user isolation
  for `storage.objects`.
- `profiles_constraints.test.sql` — every CHECK constraint on `public.profiles` rejects an
  out-of-range or malformed value and accepts a fully valid row.
- `profiles_onboarding_clock.test.sql` — `onboarding_completed_at` is stamped from the server clock,
  not whatever the client sent.
- `profiles_write_rules.test.sql` — `created_at` can't be changed by a client update.
- `garments_rls.test.sql` — `public.garments`: each user sees, inserts, updates and deletes only
  their own rows; anon has no access.
- `garments_rules.test.sql` — the garments CHECKs (formality, warmth, colors, photo version) and
  the column grants: a client inserts only `id` and its own `user_id`, and never updates
  `extraction_status`, `wear_count` or `user_id`; `updated_at` moves on update.
- `usage_quota.test.sql` — `consume_quota()`'s per-user, per-day counter and its limit, the local-day version's ±1-day guard, and that
  clients can neither call it nor read `usage_counters`.
- `email_change_flag.test.sql` — `app_config.email_change_enabled`: off by default, never null, no
  client read or write; `email_change_enabled()` stable, `security definer`, readable as off by anon
  and a signed-in user, and on once the owner sets it.
- `public_app_config.test.sql` — `app_config.captcha_site_key` null to start, an empty or malformed key
  refused; the five flags boolean, never null, false by default but `household` (true since
  `20261222120000_households.sql`); `public_app_config()` stable,
  `security definer`, `search_path = ''`, `jsonb`, executable by anon and authenticated only, answering
  all off but `household` with no key (`polls` included, whose column `polls.test.sql` pins), then the owner's key and flags; no client read or write; all off without the row;
  `min_app_version()` and `email_change_enabled()` still answering for older builds.
- `quota_status.test.sql` — `quota_limits`: one row per `quota_kind` with the seeded limits (`poll` = 5 too), a limit
  under 1 refused, unreadable to clients; the stored-limit `consume_quota`: five buy checks then a
  refusal, no day and a far day counting on the UTC day, a lowered limit applying at once, a kind
  with no limit refused, only the service role; `quota_day` not callable by clients; `quota_status`:
  the caller's counts only, a local day ahead of UTC, extraction on the UTC day with the next UTC
  midnight, a far or missing day on the UTC day with a reset instant, the raw count under a lowered
  limit, no anon.
- `saved_outfit_names.test.sql` — `outfits.name` and `occasion`: 40 characters pass, 41, `''`, spaces
  only and a name padded with a space, a tab or a line break don't; `save_outfit` storing both (and an older caller's ids and score alone); the old signatures
  gone; "Save changes" keeping them without new ones and replacing them with; the owner renaming,
  retagging and clearing a saved outfit, but not past 40, nor its score or `saved_at`, nor a worn
  outfit, nor another user's, nor as anon; the grants, `security invoker` and the policies.
- `ai_caches.test.sql` — `rating_cache`, `lucky_cache` and `weather_cache` are server-only (no
  client select or insert, anon included), and the `rating` and `lucky` quota kinds count
  separately.
- `outfits_wears.test.sql` — `log_wear()` and `save_outfit()`: one outfit, its items and a wear,
  `wear_count` and `last_worn_at` kept on insert and delete, idempotent on the wear id (never
  adopting another user's), another user's garments or outfit refused, too few or duplicate items
  refused, cross-user isolation on `outfits`, `outfit_items` and `wears`, no client update, no
  delete of a worn outfit, a wear deleted only by its owner, and a garment delete cascading its
  outfit items.
- `laundry.test.sql` — the laundry: the profile's thresholds and their defaults, `laundry_auto` on by
  default, `garment_slot()` for every category; a wear counting each garment once (a retried
  `log_wear` too), an available t-shirt moved at its second wear with the wear recorded, jeans and
  shoes counting without moving, a lent coat counting but staying lent; deleting the moving wear
  putting it back one wear less with no wash; laundry → available resetting the count and stamping
  the wash; a wear from before the wash not lowering the count, one after it lowering it; lent →
  available and laundry → lent keeping the count; a garment counting from its creation
  (`count_from`), and a deleted wear from before it leaving the count; taking a move back stamping
  no wash at threshold 1 when the count can't drop, nor for a moving wear from before the last wash;
  no client write of the laundry columns; own
  thresholds only, 1–30; moves off with `laundry_auto` false and back on at the next wear; no client
  execute of `garment_slot()`, `wears_before_wash()` or `track_laundry()`.
- `diary_build_detail.test.sql` — the wash's day in the user's zone: washed at 09:00 in Bogotá, Madrid and
  Tokyo, the day before doesn't count and the day itself does; the UTC−12 day with no zone stored; a zone
  changed between logging and deleting leaving no drift; a wash and a new garment taking the zone of the
  moment; a wear before a wash on the same day; an unknown zone or a POSIX rule refused; no client write of
  the stored day nor of another user's zone; a past day before the last wash (or before the
  count began) adding a wear but nothing toward the laundry, one on the wash's day or after it
  counting and moving, its deletion leaving the count, a backdated wear keeping a later
  `last_worn_at`, a lent garment never moving, today's wear after a wash always counting; no wear two
  days ahead; a wear's photo column as its only client-writable one, own rows only; brand, size and
  notes within their limits, own rows only; `update_saved_outfit()` keeping the id, times and place,
  refusing one piece, a foreign piece, a worn, missing or another user's outfit, and who may call it.
- `suggestion_feedback.test.sql` — `dismissed_outfits`: own rows only between two users, no
  update, no anon access, the key's shape check and the cascade on user delete; `garments.suggest`
  defaults to true and is client-writable on the caller's own garments only; `save_outfit` stores
  its score; a saved outfit is deleted only by its owner, only while no wear points at it, with its
  items cascading, while `outfit_items` keeps delete revoked.
- `planned_outfits.test.sql` — `planned_outfits` and `plan_outfit()`: one plan per user and day (a
  second replaces the first, same row), own garments only, 2 to 6 distinct ids, a day inside the
  window (UTC date − 1 to + 14), the same rules on a direct insert or update through the policies,
  own rows only between two users, no anon access, and the cascade on user delete.
- `saved_trips.test.sql` — `saved_trips`: own rows only, no update, no anon access, the city, the
  10-day, object-snapshot and 64 KiB checks, at most 50 trips per user, the list's index; `trip_cache` is server-only; the `trip`
  quota kind; both cascade on user delete.
- `buy_check_quota.test.sql` — the `buy_check` quota kind: five checks on a local day, the sixth
  refused, counted apart from `extraction` and from another user.
- `profile_color_season.test.sql` — the `color_season` enum's 12 values in order, the nullable column, the type's
  and the column's comments, the owner setting and clearing it, another user unable to change it, and a value
  outside the enum refused.
- `detection_quota.test.sql` — the `detection` kind's limit of 10, the 11th refused, its `quota_status` row
  on the caller's local day and the caller's own count.
- `link_import.test.sql` — the `link_import` kind's limit of 20, the 21st refused, its `quota_status`
  row; the owner inserting a garment with price, currency, brand and notes (still `pending`);
  `extraction_status` outside the insert grant; a price without its currency, a 61-character brand and
  501-character notes refused; another user's row and anon refused.
- `wishlist_resale.test.sql` — `wishlist_items`: own rows only, anon nothing, the attributes never updated, the
  checks, 200 items per user, the cascade; the `resale_draft` limit of 10; `sold` only on a donated garment and
  cleared by a Restore; a garment inserted with its attributes `done` with no extraction request.
- `closet_import.test.sql` — `source_id` on `garments` and `outfits` (uuid, nullable, unique per user:
  a second import of one source row refused, another account allowed); the import's insert grant on
  garments (`source_id`, `size`, `status`, `sold`, `suggest`, `reviewed_at`, `created_at`) and the
  server-only columns still outside it; an imported garment `done` with a category and `failed` without
  one, with no extraction request either way, while a garment from a photo still queues one; another
  account's `user_id` refused; the trigger function not executable by clients.
- `push_tokens.test.sql` — `push_tokens`: no client insert or update, the hash unreadable, own rows
  only, anon nothing; `register_push_token` (format, platform and secret checks; another device's
  secret refused; the same secret taking over; the SHA-256 kept); `claim_review_push` (no push while a
  fresh extraction is pending or with only failed rows, the count and language once the batch is done,
  the 60-minute window); `push_claims` and `push_claim_starts` (no client access, per-account claims,
  another claim's nonce matching nothing and spending nothing, 5 attempts, expiry, every claim gone
  after a takeover, the holder unable to claim and uncounted, the per-account limit, 6 distinct
  accounts filling a token's hour and the 7th refused while a repeat account isn't, the cleanup); `weekly_summary_targets` (this week's wears, unused pieces, weekly off, nothing to say);
  the `weekly-summary` job and its Vault-read pg_net call; the cascade.
- `stylist_quota.test.sql` — the `stylist` quota kind: twenty messages on a local day, the 21st
  refused, counted apart from `buy_check` and from another user.
- `garment_price.test.sql` — `garments.price` (`numeric(10,2)`, never negative) and
  `garments.currency` (three capital letters): nullable, set and cleared together, client-writable
  on the caller's own garments only, and not writable by anon.
- `challenges.test.sql` — `challenges`: the eight kinds in order, both indexes, the default owner, one open challenge
  per user (`23505`), never both completed and ended, no pause on a closed one, the target 1–100 and the 0–182-day
  window checks, kind, target, owner, start and delete outside the grants (`42501`); the guard: no reopening a
  completed or ended challenge, the pause and completion stamped with the server's time whatever is sent, the end
  moving only on a resume, never earlier and by the days it rested at most; another user reading or ending none,
  anon nothing, and the cascade on user delete.
- `households.test.sql` — household mode ([`database.md`](database.md#household-mode)), 122 assertions: the four
  tables with RLS on and no client privilege; `visibility` updatable and `lent_to` server-only; every household
  function `security definer` with an empty `search_path` and its grants (the member RPCs for `authenticated`,
  `release_household` for the service role, the departure for nobody); the flag on. Create (names checked and
  trimmed, a bidi override, an isolate or a zero-width character refused by the RPCs and the table, one household
  per person, the flag); the invite (the code's alphabet and length, 48 hours, only its
  sha256 stored, owners only, five live at most, expired and used ones pruned); join (a loose code, a used or
  expired or malformed one refused, the 11th try in an hour refused with old tries pruned and a refused try
  uncounted, full at 10, the flag checked first, already a member). Sharing: a member reads shared rows and not
  private ones, an outsider nothing, no update or delete, nothing with the flag off; `can_read_photo` for a shared
  photo, the own folder, and never a private piece, outfit photos, another file, a mismatched folder, an outsider
  or the flag off; Storage's select listing only the shared photo. The outfit RPCs refusing a sibling's piece.
  Borrowing and returning with every word, the owner's Available clearing the borrower, a lent piece made private
  staying lent and hidden. Leaving, removal (owner only, not self), the owner's hand-off to the oldest, the last
  member dissolving it, the invites going; after a leave or a removal the person's shared pieces private and their
  photos unreadable, a later household sharing nothing, a removal deleting the household's unused codes so the
  person can't come back with one; `release_household` for the service role only, the released user's pieces
  private; the auth user deleted out of band (a borrower's pieces back, an owner's hand-off, the last member's
  dissolution, a lone creator-owner). The lock order, pinned on the functions' source (one session can't race two
  transactions): join locks the household before the invite; `lend_garment` the household, the membership again,
  then the garment, before the peer check; invite creation and removal read the role again under the lock.
- `policy_inventory.test.sql` — every table in `public` (`tables_are`) with its exact policies (`policies_are`), RLS on
  for all, every policy `to authenticated` and naming `auth.uid()`, and the garments bucket's four policies; each
  policy's body pinned by an md5 per `pg_policies` row; and the exact list of security-definer functions
  `authenticated` may execute: a table, a policy change or a definer RPC added later fails until it's reviewed and
  listed ([`database.md`](database.md#the-policy-inventory)).
- `polls.test.sql` — polls by link ([`database.md`](database.md#publicpolls)), 71 assertions: the four tables with
  RLS on, the five questions in order and the four indexes (the per-poll one on `(poll_id, net_hash)`); five polls a
  day and the `polls` flag off to start. The
  grants: no client reads `token_hash` or a poll's `vote_salt`, a client only closes a poll (never creates one, or moves its expiry or
  owner), options and counts read-only, votes and salts server-only, anon nothing; the five RPCs for the service
  role only, `poll_cleanup()` for no client, `cast_poll_vote` `security definer` with an empty `search_path`.
  `create_poll`: one option row per option at 0 votes, the expiry the hours asked after creation, over 72 or zero
  hours, one option or five refused, a token hash never reused and one that isn't 32 bytes refused, no row expiring
  over 72 hours after it was made. Each user sees only their own polls and options, never a token hash (even their
  own); a client never inserts a poll, closes or deletes another's, moves an expiry or writes a count. The vote: no
  counts before it, a first vote counted and the counts then shown to that voter, one vote per voter id from any
  network, an option past the last refused, an unknown hash `not_found`, three per poll from one network, each vote
  adding one to its option, three per poll from one network even under four different days' hashes (the cap counts
  `net_hash`), the 31st in an hour from one network refused and allowed again once those are over an
  hour old, 200 a poll; an expired poll taking no vote and viewed as no longer open, the voter still seeing the
  counts. `polls_guard`: a client's close stamped with the server's clock, a closed poll staying closed and taking no
  vote. The salts (`poll_vote_salts`): the day's and the poll's 32 random bytes each, as hex; one day salt per UTC
  day, whatever the poll; no poll salt for a token no poll has. The cleanup: only a poll over 7 days past its expiry due for the sweep, its votes deleted and a younger poll's
  kept, every salt but today's deleted, the vote salt of every poll that ended or was closed dropped (an open
  poll's kept), the job scheduled daily at 04:10 UTC; deleting the account deleting its
  polls, options and votes.
- `garment_left_at.test.sql` — `garments.left_at`: a nullable timestamptz; null while in the closet, stamped with the
  server's time on a donation, kept by a sale, an edit and a wear-count update (deleting an old wear that included
  the donated piece), never client-written (`42501`), cleared by a restore, stamped when a garment arrives donated;
  the trigger function not callable by clients.
- `insights_account.test.sql` — the `donated` status and the client-writable `pinned_on`, the
  `for_you` quota kind, the server-only `for_you_cache` and `apple_tokens`, and that every public
  table with a `user_id` (`polls` included) cascades from `auth.users` (deleting a user empties them all).
- `apple_token_client_kind.test.sql` — `apple_tokens.client_kind`: text, never null, `native` for a row written
  without one; the key `(user_id, client_kind)`, so a user keeps a web row beside a native one but never two of a
  kind; anything else refused; no client grant on it; deleting the user removes both rows.
- `garment_extraction_trigger.test.sql` — the garments insert trigger's shape and privileges, the
  pg_net request it queues, and that an insert still succeeds with the Vault secrets missing or when
  queueing the request fails.
- `cache_cleanup.test.sql` — `prune_expired_caches()` deletes cache rows past each lifetime and
  keeps fresh ones and each user's newest For you row (`trip_cache` after 7 hours, a plan 30 days after its day, crash reports and drop counts after 30 days); the daily `pg_cron` job exists once; no
  client role can call the function.
- `client_errors.test.sql` — `client_errors` and `client_error_drops`: no client privilege on either,
  the RPC's grants, definer settings and per-pool locks; truncation, blank messages, a deleted
  account; A's 21st report in an hour dropped while B still reports; reports over an hour old not
  counted; a full signed-in pool (2,000) not blocking anon, and a full anon pool (30) not blocking a
  signed-in user; each drop counted under its hour and reason; the cascade. It empties both tables
  inside its transaction first, so rows a manual check left can't skew the counts.
- `app_config.test.sql` — one row seeded `1.0.0`, a second refused, only `X.Y.Z`; no client access;
  `min_app_version()` answers anon and signed-in callers and follows the owner's update.
- `schema_hygiene.test.sql` — rules checked across the whole `public` schema: no trigger function
  is executable by a client role, and no index is made redundant by another that starts with the
  same columns.
- `keep_alive.test.sql` — `anon` can execute `public.keep_alive()`, which answers the server time
  and reads no table.

See `docs/database.md` for how these tests impersonate a user and create test rows without a real
JWT.

## End-to-end flows (Maestro)

`pnpm e2e` (`scripts/e2e.ts`) runs the three Maestro flows in `.maestro/flows/` on an iOS
simulator, or with `E2E_PLATFORM=android pnpm e2e` on an Android emulator, against the local stack
and the mocks, as a fresh user. CI runs the Android flows ([What CI runs](#what-ci-runs)):

1. `onboarding-closet-lucky.yaml` — sign up, the emailed code (`subflows/confirm-sign-up.yaml`),
   onboarding, four garments from the gallery, review, the photo editor on a stored photo
   (`subflows/edit-photo.yaml`: auto white balance through the native `adjust`, saved as a replacement),
   "I'll wear it" on Today's "feeling lucky" outfit, the wear in Stats ("1 outfit logged"), and a challenge from
   Stats' tile: "No repeats" started (its goal of at least 2 outfits keeps it running), "1 of N outfits", then
   ended after its confirm and read as wrapped up. It taps by testID (`challenge-tile`, `challenge-kind-*`,
   `challenge-card`, `challenge-end`) with 30 s waits.
2. `build-rate-swap.yaml` — Build an outfit around the T-shirt, rate it, "Try the swap".
3. `delete-account.yaml` — delete the account (both confirms), land on Welcome, and fail to sign
   in with it.

They share one account, created by the first and deleted by the last, so `.maestro/config.yaml`
runs them in that order and stops at the first failure. Each run signs up as
`e2e-<epoch ms>@example.com`, so a run that failed halfway (and left its user behind) never
collides with the next. Flows wait on visible text with `extendedWaitUntil`, never a fixed sleep.
The text is English, so the device's language must be English: the first flow's `clearState` drops
the in-app language choice, and the app follows the device.

After the flows pass, the script reads from the local database the challenge method of every PKCE flow
Auth recorded during the run (`auth.flow_state`), and fails when one isn't `s256` or when there is none.
The sign-up ran on the device's own engine, which has no WebCrypto, and auth-js falls back to a `plain`
challenge with only a warning; no Jest suite runs on that engine
([`red-team.md`](red-team.md#sign-in-with-apple-on-android)).

### Prerequisites

- **Maestro and Java 17.** `brew install maestro openjdk@17`. Both are machine tools, not repo
  dependencies. `openjdk@17` is keg-only, so it isn't on `PATH`. `pnpm e2e` uses `JAVA_HOME` when
  it's set; when it isn't, it uses `/opt/homebrew/opt/openjdk@17` (its `bin` first on `PATH`), and
  it fails with a message when neither exists. That fallback is Apple silicon's Homebrew prefix;
  on an Intel Mac, set `JAVA_HOME` yourself, to `$(brew --prefix openjdk@17)` or
  `$(/usr/libexec/java_home -v 17)`. To run `maestro` by hand, set it in that shell:

  ```bash
  export JAVA_HOME=/opt/homebrew/opt/openjdk@17   # Intel: "$(brew --prefix openjdk@17)"
  export PATH="$JAVA_HOME/bin:$PATH"
  ```

- **A booted iOS simulator with the dev build** (`pnpm ios` once; rebuild after native changes)
  **and Metro running** on `:8081`. With several simulators booted, name one:
  `E2E_SIMULATOR=<udid or name> pnpm e2e`. When another project holds 8081, set `RCT_METRO_PORT` to
  a free port for all three commands (`pnpm ios` or `pnpm android`, `pnpm start` and `pnpm e2e`):
  the dev build compiles its Metro port in, and the script checks and maps that port.
- **For Android, a running emulator with the dev build** (`pnpm android` once, with
  `JAVA_HOME` at Java 17: the Gradle build fails on Android Studio's bundled Java 25). `adb` comes
  from `ANDROID_HOME`, else Android Studio's default `~/Library/Android/sdk`. The emulator needs a
  Google Play system image (ML Kit's segmentation model comes from Play services); this repo uses
  an `android-36` `google_apis_playstore` arm64 image on a Pixel 9 AVD. Start it with
  `-gpu host`: its default software renderer makes the flows several times slower. Turn its
  animations off, as CI does (`adb shell settings put global window_animation_scale 0`, and the same
  for `transition_animation_scale` and `animator_duration_scale`): with them on, the last flow's
  centered scroll on Profile can keep missing "Delete account" though it's on screen.
- **An English device.** On the simulator, Settings → General → Language & Region; on the
  emulator, Settings → System → Languages. The flows match English text.
- **The local stack:** `pnpm db:start`, then `pnpm env:local` (the app must point at it; the script
  checks).
- **Ports 54498 and 54499 free.** The script starts the mocks itself and stops them at the end.

### What the script does

1. Checks Java, Maestro, the simulator or emulator and the installed app, Metro, and the local
   stack, failing with what to run instead of timing out in a flow. On Android it also maps the
   emulator's Metro port and the Supabase API's port to the Mac's with `adb reverse`,
   since the app's `127.0.0.1` is the emulator itself.
2. Starts `node integration/mockServices.ts --serve --weak t_shirt` and
   `node integration/mockAnthropic.ts --serve ok`, and waits for each to print that it's listening.
3. Copies the fictional photos in `.maestro/fixtures/` to a temporary folder and adds them to the
   simulator's library with `xcrun simctl addmedia <udid>`. The copy is needed because the
   simulator's media bridge can't open files under `~/Documents`, and `addmedia` then hangs
   instead of failing, so the script stops it after a time limit and says whether it timed out or
   exited with an error. The photos go in on every run, so the simulator's photo library grows by
   four each time (erasing the simulator empties it, and removes the dev build too); the flow picks
   the four newest. On Android they're pushed to `/sdcard/Pictures/` with `adb push`, under the
   same names each run, then touched, since `adb push` keeps the Mac file's old time and the
   picker shows the newest photos first, and scanned. The script then waits until the photo
   library lists all four, and fails with their names if it never does.
4. Runs `maestro --device <udid> test --config .maestro/config.yaml .maestro/flows` with `EMAIL`,
   `PASSWORD` and `MAILPIT_URL` passed to the flows, then stops the mocks and exits with Maestro's
   status.

### How the flows drive the app

- **Extraction.** The mock Claude reads every photo as navy jeans (`claude-ok.json`), so review
  keeps the first as jeans and turns the others into a T-shirt, a shirt and sneakers through each
  card's Category row (`.maestro/subflows/recategorize.yaml`). Which photo gets which category
  depends on upload order, so a thumbnail may not match its label; the mock never looks at it.
  There's no cut-out on the simulator (no Vision), and on an emulator ML Kit's model may be
  missing, so `cutOut` resolves `null` and the garment keeps its original photo; no flow checks for
  a cut-out.
- **The photo editor.** `subflows/edit-photo.yaml` opens the first garment, waits for the crop handles
  (each reads "Top left corner, 0% off the left, …"), turns on Auto white balance by its row's
  `photo-edit-auto` id and taps Done; back on the detail, it waits for the photo's id to read
  `garment-photo-v2` (a fresh garment's photo is version 1), which proves the upload and the commit without
  racing the brief "Uploading the new photo…" notice, and checks the replacement didn't fail. It drags no handle: a drag's
  coordinates depend on the emulator's screen, and the crop's geometry and gestures are covered by
  `cropRect.test.ts` and `CropCanvas.test.tsx`. The shot strip's edit isn't a flow either: the emulator's
  camera shoots black frames.
- **The swap.** `--weak t_shirt` makes the mock Jev score any outfit holding the T-shirt at 40 and
  name the top as its weakest piece; every other outfit scores at the best level. A rating of the
  T-shirt outfit then offers the shirt, and the swapped outfit "Looks great".
- **Sign-up.** Email confirmation is on locally (`[auth.email] enable_confirmations = true`), so
  "Create account" opens the code screen. `subflows/confirm-sign-up.yaml` reads the code from Mailpit
  itself: `runScript` runs `.maestro/scripts/signUpCode.js` in Maestro's JavaScript on the host, where
  `http.get` reaches `${MAILPIT_URL}` (the emulator's own `127.0.0.1` couldn't). It reads the newest
  message to `${EMAIL}` every half second for up to 15 s, since Mailpit can record it a beat after Auth
  answers (Maestro's JavaScript has no timer, so the pause is a busy wait), and the flow types the code.
  The runner can't hand the code over as an env var: it exists only once the flow has signed up. The password field is switched to plain text before typing, since
  typing into a secure field can drop characters. The flows then tap "Create account", "Confirm email"
  and "Sign in" with the keyboard still up, which checks that the anchored button rides above it.
- **Dev warnings.** Every flow (re)starts the app through `.maestro/subflows/launch.yaml`, and in a
  dev build `src/lib/e2eLaunch.ts` then hides LogBox's warning toasts. They sit over the anchored
  CTAs, so a tap there would open the debugger instead of pressing the button. On iOS the subflow's
  `launchApp` passes `-e2e 1`, which iOS puts in the app's user defaults. On Android, `launchApp`'s
  arguments arrive as intent extras, which JavaScript can't read without a native module, so the
  subflow grants the permissions `launchApp` would (`setPermissions`), stops the app and opens it
  from `dressingroom://?e2e=1` instead; `expo-linking`'s `getLinkingURL()` returns that link
  synchronously, before the root layout renders. The first flow runs `clearState` (and
  `clearKeychain` on iOS) before it, for a fresh install's state. Errors and warnings still reach
  Metro's log and `adb logcat | grep ReactNativeJS`.
- **The photo picker.** The gallery step is a subflow per platform
  (`.maestro/subflows/pick-photos-ios.yaml` and `pick-photos-android.yaml`, chosen with `when:
  platform`). Android's system photo picker labels each photo "Photo taken on <date>"; the subflow
  taps the first four and "Done". iOS's picker isn't the app's UI, so its subflow taps the cells by
  Apple's own accessibility id, `PXGGridLayout-Info` at indexes 0 to 3, after
  waiting for its "Select up to 30 photos." prompt. Each picker's text and ids are system
  internals, not a public API: an iOS update, or a Play system update on Android, can rename them,
  and the flow then fails at the gallery step. Check them with `maestro hierarchy` on the open
  picker.
- **Fixtures.** `node scripts/e2e.ts fixtures` regenerates the four JPEGs with `sharp`, drawn from
  `scripts/perf-fixtures.ts`'s garment shapes on a plain background. They're fictional, never
  real photos.
- **Not a flow: "Several from one photo".** It takes exactly one photo, and the gallery step is already
  the flows' most fragile one: Android's single-select picker returns on the first tap, iOS's needs its own
  cell ids, and a new subflow per platform would be needed with the iOS one uncheckable on this Mac's
  setup. The emulator's camera shoots black frames, so the camera path can't stand in. What a flow would add
  over `find-garments.test.tsx` is the native crop on a real photo and the queue, which the photo editor's
  subflow (the native `crop` on a stored photo) and the onboarding flow (four garments through the queue)
  already exercise, and its extra uploads and extractions would lengthen CI's slow emulator run. It was
  checked by hand on an emulator with the mock's fixed boxes
  (`node integration/mockAnthropic.ts --serve ok --detect detection`).
- **Not a flow: the export and the import.** Against the local stack the export's photo links name the
  Edge Runtime's internal gateway (`http://kong:8000`, [`database.md`](database.md#account-deletion-and-data-export-plan-5)),
  which the emulator can't reach, so an export there always takes the JSON fallback and never makes a ZIP
  a flow could import. The import half alone would need the script to stage a file where Android's
  system file picker (DocumentsUI, not the app's UI) lists it, with nothing equivalent on the iOS
  simulator. Both are covered by the unit, screen and integration suites above, and checked on the
  phone with APK 1.4.0 ([`owner-runbook.md`](owner-runbook.md#2-hosted-project)).

### What CI runs

`.github/workflows/e2e.yml` runs the three flows on an Android emulator, the way
`E2E_PLATFORM=android pnpm e2e` runs them locally. iOS stays local: Linux runners have no iOS
simulator, and a macOS runner with a simulator and the stack in Docker is slow and flaky.

- **When.** Every pull request into `main` (the release pull requests), by hand (Actions → E2E →
  Run workflow), and pull requests into `develop` that touch what the flows depend on: `.maestro/`,
  `e2e.yml`, `src/lib/e2eLaunch.ts`, `src/i18n/en.ts` (every selector matches its copy), the scripts
  the job runs (`scripts/e2e.ts`, `db-start.ts`, `env-local.ts`), the local Auth settings and email
  templates the sign-up step reads (`supabase/config.toml`, `supabase/templates/`), the screen layout
  and hand-off the sign-up taps rely on (`src/ui/Screen.tsx`, `src/auth/signUpHandoff.ts`), the Auth flow type
  every sign-in step runs on (`src/lib/authFlow.ts`) and what makes its challenge S256 on a device
  (`src/lib/webCrypto.ts`), the mocks' e2e modes
  (`integration/mockServices.ts`, `mockAnthropic.ts`), or `package.json`, `pnpm-lock.yaml` and
  `app.json` (an SDK upgrade).
  A `Scope` job decides from the pull request's changed files, because a `paths` filter would apply
  to `main` too; on other `develop` pull requests the `Android flows` job is skipped, which counts as
  passed. It isn't a required check: the owner can make it one after five green runs in a row
  ([`owner-runbook.md`](owner-runbook.md#9-end-to-end-flows)).
- **How.** On `ubuntu-latest` with KVM, the job starts the lean stack (`pnpm db:start:ci`,
  `pnpm env:local`), installs Maestro (a pinned release checked against its sha256), generates
  `android/` with `expo prebuild` (CI only; it stays gitignored) and builds the debug app for x86_64
  with Java 17. It then starts Metro on 8081 and builds the bundle once, so the first launch doesn't
  wait on it inside a flow's timeout. It boots an `android-36` `google_apis` x86_64 Pixel 6 emulator
  with `reactivecircus/android-emulator-runner`, installs the app and runs
  `E2E_PLATFORM=android pnpm e2e`, which maps the ports, starts the mocks and pushes the photos as it
  does locally. There's no
  Play Store on that image, so ML Kit's cut-out model may never arrive: `cutOut` then resolves `null`
  and keeps the original photo, and no flow checks for a cut-out.
- **Caches.** Every run restores the Gradle caches and the emulator's snapshot; only a manual run
  saves them. A cache saved by a pull request run is scoped to that pull request, so no other run
  could read it, and it would still count against the repository's 10 GB, where it could evict
  `ci.yml`'s pnpm caches on `develop`. A cache saved on `main` is readable by every pull request, so
  the owner seeds it there by hand ([`owner-runbook.md`](owner-runbook.md#9-end-to-end-flows)).
  Until then, or after a miss, a run is cold: about 30 minutes, 9 of them the Gradle build.
- **A failed run.** The flows step stops after 40 minutes, so a hang fails instead of eating the
  job's 75. On a failure, a timeout or a cancel, the job uploads an `e2e-android-attempt-<n>`
  artifact (kept 14 days; the run's Summary page → Artifacts):
  - `maestro/<time>/<flow>/`: `commands.json` (every step, its status, duration and error),
    `screenshots/` (the screen at the failing step), `screen-hierarchy/` (what Maestro could see
    there: compare its text and ids with the flow) and `logs/` (Maestro's log and the device's
    logcat for that flow).
  - `metro.log` (bundling errors, and the app's own `console` output) and `logcat.txt` (the whole
    run's device log: `grep ReactNativeJS` for JavaScript errors).

  Start from the failing step's screenshot: a missing element is usually a copy change
  (`src/i18n/en.ts`), a keyboard or a system dialog over it, or a timeout on a slow step.

## The sign-in check by hand (Cloudflare's test keys)

No automated test turns Auth's CAPTCHA on: GoTrue checks every token with Cloudflare's `siteverify`,
so such a test would need Cloudflare's network, and the local stack and CI keep it off. The suites
above pin the app's side with the WebView mocked; this check runs the real page and, optionally, a local
GoTrue with CAPTCHA on. Cloudflare's test keys work on any hostname, `localhost` included
(https://developers.cloudflare.com/turnstile/troubleshooting/testing/):

| Site key | Widget |
|---|---|
| `1x00000000000000000000AA` | visible, always passes |
| `2x00000000000000000000AB` | visible, always fails |
| `1x00000000000000000000BB` | invisible, always passes |
| `2x00000000000000000000BB` | invisible, always fails |
| `3x00000000000000000000FF` | forces an interactive challenge |

| Secret key | `siteverify` |
|---|---|
| `1x0000000000000000000000000000000AA` | always passes |
| `2x0000000000000000000000000000000AA` | always fails |
| `3x0000000000000000000000000000000AA` | "token already spent" (`timeout-or-duplicate`) |

A test site key answers the dummy token `XXXX.DUMMY.TOKEN.XXXX`, which only the test secrets accept.

1. **The page.** From `web/`, `python3 -m http.server 8766 --bind 127.0.0.1`, then open
   `http://127.0.0.1:8766/captcha.html?sitekey=1x00000000000000000000AA&theme=dark` in a desktop
   browser with a stand-in bridge installed before the page's script runs, e.g. Playwright's
   `page.addInitScript(() => { window.ReactNativeWebView = { postMessage: console.log }; })` (set from the
   console after the page loads, it races the widget, and a reload wipes it). Expect
   `{"type":"token","token":"XXXX.DUMMY.TOKEN.XXXX"}`, `{"type":"error","reason":"widget"}` with the
   `2x…AB` key, `{"type":"error","reason":"load"}` with `challenges.cloudflare.com` blocked, and no CSP
   violation in the console.
2. **Auth with CAPTCHA on (optional).** In `supabase/config.toml`, uncomment `[auth.captcha]` with
   `enabled = true`, `provider = "turnstile"` and the `1x…AA` secret, then `pnpm db:stop && pnpm db:start`.
   A sign-in without a token answers `captcha_failed`; one with `XXXX.DUMMY.TOKEN.XXXX` passes.
   Restore the file and restart the stack afterwards.
3. **In the app.** Only once the page is live on GitHub Pages: set the local key with
   `update public.app_config set captcha_site_key = '1x00000000000000000000AA';` in the local SQL
   editor, open Sign in in a dev build, and expect the sheet, the widget's "Success!" and the
   sign-in. Set it back to `null` before running the Maestro flows, which expect no sheet.

## Which tests need Docker

| Command        | Needs Docker (local Supabase) | Needs `.env.local` |
| --------------- | ------------------------------ | -------------------- |
| `pnpm test`     | no                              | no                    |
| `pnpm db:test`  | yes                             | no (connects directly) |
| `pnpm test:int` | yes                             | yes (`pnpm env:local` first) |
| `pnpm e2e`      | yes, plus a simulator or emulator and Metro | yes (`pnpm env:local` first) |

`pnpm typecheck`, `pnpm lint`, and `pnpm test` need nothing beyond `pnpm install`. `pnpm test:int` also calls
the `docker` CLI itself, for `polls.int.test.ts`'s `edgeRuntimeCall` ([Integration](#integration)).

## Reading codes from Mailpit

Local email (sign-up codes, reset codes and the account changes' codes) is caught by Mailpit instead
of being sent, at `http://127.0.0.1:54424` (this repo's `+100` port block). `integration/helpers.ts`:

1. `latestEmail(email, after = 0)` polls `GET /api/v1/messages` (up to ~2 s, every 200 ms) for the
   newest message addressed to `email`, since Auth can answer a beat before Mailpit has recorded it;
   with `after`, it waits for more than that many messages (a new code after an earlier one). It then
   fetches the message with `GET /api/v1/message/{ID}` (subject, text and HTML).
2. `latestEmailCode(email, after = 0)` takes the 6-digit code from its text with `/\b\d{6}\b/`.
3. `messageCount(email)` counts the messages to `email` with no wait, for "nothing was sent".

The local stack sets `[auth.rate_limit].email_sent = 2` an hour, but without `[auth.email.smtp]` the
CLI ignores it and gives GoTrue 360000 an hour, so these suites never hit a cap; its "Too many codes
sent" and "Too many emails sent" are covered by `authService.test.ts` and `emailCap.test.ts` with
GoTrue's wording. The hosted email rate limit is set generously (30 an hour, within Brevo's free 300 a
day; see [`owner-runbook.md`](owner-runbook.md)).

To check a code by hand during manual testing, open `http://127.0.0.1:54424` in a browser while
`pnpm db:start` is running and read the message body directly: every template
(`supabase/templates/*.html`) holds only `{{ .Token }}`, no link.

## Running everything locally, in order

```bash
pnpm typecheck && pnpm lint && pnpm test
pnpm db:start
pnpm db:reset
pnpm db:test
pnpm env:local
pnpm test:int
pnpm e2e        # also needs the booted simulator with the dev build and Metro
pnpm db:stop
```

`pnpm db:start` (like `db:start:ci`) goes through `scripts/db-start.ts`, which first writes a
local-only Apple test key to gitignored `supabase/.temp/apple-test-key.pem` if it's missing;
`account.int.test.ts` needs it, so start the stack with the script, not a bare `supabase start`.

CI's `database` job (`.github/workflows/ci.yml`) runs the Docker-dependent steps in the same order,
on the same ports, since the config in `supabase/config.toml` applies in CI too (the stack runs
alone there, so there's no other local project to avoid colliding with). Two differences:

- It starts the lean stack, `pnpm db:start:ci` (no Studio, Realtime, analytics or image proxy).
  Mailpit stays up, since `test:int` reads reset codes from it, and so does the Edge Runtime, since
  `extraction.int.test.ts` runs the extraction function end to end.
- After `db:test` it regenerates the types and fails if they differ from the committed file
  (`pnpm db:types && git diff --exit-code src/lib/database.types.ts`), so a migration can't land
  without its `database.types.ts`.
