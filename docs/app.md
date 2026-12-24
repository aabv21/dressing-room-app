# The app: modules under `src/`

What each client module does and how the pieces fit. The endpoints they call are in
[`api.md`](api.md); the tests for each are in [`testing.md`](testing.md).

## Routes (`src/app/`)

Expo Router routes: every file is a screen, and `_layout.tsx` files define navigators. Non-route
code (components, hooks, utils) stays outside `src/app/`.

- `(auth)/`: Welcome, Sign in, Forgot password and Verify email (`verify-email`, the sign-up code, opened
  only by a sign-up or sign-in on this phone; [below](#the-sign-up-code)), each with
  [the sign-in check](#the-sign-in-check-srcauthcaptcha).
  `(onboarding)/`: the clothing, body and style steps.
- `auth/apple.tsx`: the deep link Android hands the router after Auth's Apple redirect
  (`dressingroom://auth/apple?code=…`), outside every guard; [below](#sign-in-with-apple-on-android).
- `(tabs)/`: the five tabs. `index.tsx` is Today (it composes [`src/outfits/today/`](#outfits-srcoutfits)), `closet.tsx` the Closet, `build.tsx` Build,
  `for-you.tsx` For you and `profile.tsx` the Profile.
- The root Stack in `_layout.tsx` registers, inside the signed-in guard and without the tab bar:
  `camera`, `photo-edit` ([the photo editor](#the-photo-editor-srcclosetphotoedit), a full-screen modal like
  the camera, opened only through `openPhotoEditor`), `find-garments` (["Several from one
  photo"](#several-from-one-photo-srcclosetfindgarments), a full-screen modal pushed from the closet's "Add from…"), `review`, `garment/[id]`, `rate` (pushed from Today and Build as
  `/rate?ids=<comma-separated garment ids>[&occasion=<occasion>][&saved=<saved outfit id>]`), `city` (Today's city, a modal
  sheet), `plan` (the planner, pushed from Today as `/plan`, and from Build as
  `/plan?day=<YYYY-MM-DD>&ids=<garment ids>`), `trip` ("Pack for a trip", pushed from Today),
  `buy-check` ("Should I buy it?", pushed from For you's header and Today's "More ideas"), `wishlist` (pushed
  from that check), `sell/[id]` ("Sell it", pushed from Stats' unused pieces and the garment detail) and `stylist` ("Ask your stylist",
  pushed from the same two), `laundry` (Laundry day, pushed from the closet's banner and from
  Today's laundry cause), `recap` ([the recap](#the-recap), pushed from Stats and Today's card), `challenge` (["Your challenge"](#challenges-srcchallenges), pushed from Stats' challenge tile), `change-password` and `change-email` (pushed from Profile's
  [Sign-in and security](#sign-in-and-security-srcauth)), `palette` (["Your color palette"](#the-color-palette-srcpalette), pushed from
  Profile) and `selfie` (its optional selfie, a full-screen modal opened only through `openSelfie`), `import` ("Import a closet", pushed from Profile's Privacy section;
  [below](#account-privacy-srcaccount)), and `add-link` ("Add from a store link",
  pushed from the closet's "Add from…" and by the share sheet, which hands it the shared text in memory;
  [below](#add-from-a-store-link-srclinkimport)), and `add-shared` (a photo shared from another app,
  shown before it's added; [below](#the-share-sheet-srcshare)), and `polls`, `new-poll` and `poll/[id]` (["Your
  polls", a new poll and one poll](#polls-srcpolls), pushed from the Closet tab's Saved segment), and `household`
  and `family/[id]` ([the household and a member's shared piece](#household-srchousehold), pushed from Profile and
  from the Closet tab's Family segment).
- The root `_layout.tsx` also exports the `ErrorBoundary` expo-router wraps it in ([Crash
  reports](#crash-reports-srcliberrorreportts)), mounts the update banner and checks the minimum version
  at launch ([Updates](#updates-and-the-minimum-version)).
- Leaving never drops work silently: the camera with unsent shots and the garment detail with
  unsaved edits ask first through `usePreventRemove` (Discard / Keep editing), and Android's back on
  Forgot password's code step returns to the email step. `review`, `rate` and the garment detail
  share the `BackChevron` beside their title.

## Shared UI (`src/ui/`)

Components not tied to one route: `Screen` (the scrolling screen with its anchored CTA and keyboard
handling. `ctaAboveKeyboard`, set by Welcome, Sign in, Verify email and Forgot password's first step only:
on Android, without the tab bar, the CTA stays inside the keyboard-avoiding view, so it rides above the
keyboard as the iOS auth screens' own avoiding view lifts it, and while the keyboard is up the scroll view
ends above the CTA, so the field Android scrolls to stays visible. Every other screen keeps its CTA where it
was, under the Android keyboard, since a long form's lower fields would end behind a riding CTA; `ScreenTitle` shows the title as written, in the brand display face, and shrinks beside a back chevron or an
accessory so a long title wraps), `AnchoredCta`, `ChipGroup`, `GlassTabBar`, `OptionCard`, `TextField`, `layout.ts`
(`useBottomChrome`, `useLargeText`), `BottomSheet` (React Native's `Modal` sliding up, or fading in with Reduce Motion on, with a title over a `scrim`, at most 90% of the screen tall; a tap outside or the back button closes it; on iOS it rises above the keyboard for a sheet with a field; For you's stores, the share sheet, Rate's save sheet and Saved's Rename use it), `SheetChoice` (a sheet's full-width 48 pt choice), `MiniButton` (a row's small action with a 44 pt target: Stats' pieces and the wishlist), `LinkText` (a 44 pt text link, or with `role="button"` a text action), `ActionNotice` and `UndoNotice` (an action's error, queued note or Undo button above the
anchored buttons), `a11y.ts` (iOS screen-reader announcements; Android hears the live regions) and
`theme.ts`: `palettes.light` and `palettes.dark`, the two color palettes with the same tokens (no color literal
lives anywhere else in `src/`; `OTHER_SWATCH` is Stats' "other" colors swatch, a data color like the garment palette's
hex in `supabase/functions/_shared/catalog.ts`; `widgetPalettes` is both schemes' few tokens for the
[home-screen widget](#home-screen-widget-srcwidget), which picks one when it's drawn), the
`fontSizes` type scale (11 pt at the smallest, 15 pt body) and the `fonts` roles. The roles are the
brand face, Plus Jakarta Sans, embedded by `expo-font` ([`native-config.md`](native-config.md#fonts)): `display`
(ExtraBold 800) for screen titles and big numbers (the score ring, the KPI tiles, the recap and the share cards),
`heading` (Bold 700) for card, sheet and section titles, and `button` (Bold 700) for the anchored CTAs and the filled
pill buttons. A style spreads its role (`...fonts.heading`) next to its own size and color; everything else, body text,
captions, wear counts, chips, segments, the tab bar, fields, list rows and links, keeps the system font. No
`fontFamily` lives outside `theme.ts`. A palette holds every token that changes with the scheme: the colors, the
screen and AI gradients (`gradients`), the shadows (`shadows`, `boxShadow` strings) and the selected card's halo
(`selectionRing`). The dark one ([`architecture.md`](architecture.md#design-decisions-and-their-trade-offs)) keeps the light one's structure:
the frosted cards are a dark violet at the same alphas over a near-black-to-violet screen, each shadow becomes a 1 pt
light hairline (a spread-only `boxShadow`, so nothing moves), the commit button turns light with dark text
(`commit`/`onCommit`), the accent brightens just enough for white text on it and for 3:1 against a card, and the AI
gradient stays the same. The closet tile and the outfit thumbnails' fill (`photoTile`, `thumbFill`) stay light
neutrals in both, so a black cut-out or a white backdrop stays readable, and the dark checkerboard is a pair of
mid-greys (`checkerBase`, `checker`) that keep a black and a white cut-out at 3:1 or more. `useTheme.ts` is the only
reader of `palettes`: `useScheme()` is the scheme (the nearest `SchemeOverride` above, else React Native's
`useColorScheme`; `null` reads as light), `useTheme()` its palette, and `makeStyles((c) => StyleSheet.create(…))` a
hook that builds a stylesheet once per scheme and shares it with every caller. `LightOnly` pins its subtree to the
light palette (the outfit and recap share images are pictures, the same whatever the phone shows), and `DarkOnly` to
the dark one: the camera, the photo editor, "Several from one photo" and the selfie render inside it, so they and their
shared controls (buttons, segments, the checkerboard, the quota line) look the same in either scheme.
`themeUsage.test.ts` fails on any other file that imports a palette, so every color read follows a scheme change, on
an always-dark route that doesn't render `DarkOnly`, and on a `useColorScheme` read outside `useTheme.ts` and
`appearance.ts`, which would miss Profile's choice. `theme.test.ts` checks the named pairs the screens draw against
4.5:1 for text and 3:1 for icons, spinners, tracks and chosen fills, in both palettes. `appearance.ts` holds Profile's Appearance choice:
the device-wide kv key `appearance-preference` (`system`, `light` or `dark`; anything else, or an unreadable store,
reads as `system`), like `locale-preference` kept through sign-out and account deletion, since it applies before
anyone signs in and says nothing about the account. `AppearanceProvider`, at the root and in the root `ErrorBoundary`,
holds it and pins every screen below to the scheme it resolves to (the phone's for System), so a change re-renders every
mounted screen at once, without a restart: React Native's `Appearance.setColorScheme` applies an override on Android
without telling `useColorScheme`'s listeners, so it can't do that alone. It's still called, at module load before the
first render and by the provider, for what React doesn't draw: native dialogs and pickers, and on iOS the keyboard
(Android's keyboard follows the system). The provider applies the choice again and reads `useColorScheme` again at 0,
300, 1000, 2500 and 5000 ms after mounting and after each change, and on each return to the foreground: on Android
`setColorScheme('unspecified')` caches the scheme the native side reports before its night-mode change lands (so the
old override would stick after going back to System), and Android resets the night mode when it recreates the
activity. The root's status bar takes `light` or `dark` icons from the app's own scheme for the same reason.
`ThemedSwitch` is React Native's `Switch` in the palette (a violet track when on, a `switchOff` track at 3:1 on the
card when off, a white thumb), since Android draws its own teal thumb otherwise. `Screen`'s status-bar scrim is solid
under the status bar and fades out in the content's top padding, so scrolled text never shows behind the clock. The
closet cell's wear count sits on `glass[95]`, which keeps `muted` at 4.5:1 over the tile or a white photo. `AnchoredCta` puts each button on an opaque underlay of the screen's last stop (`night`
on a dark surface), so content scrolled under a disabled or glass button doesn't show through where the fade isn't
solid yet. On Android the tab bar's fill is `tabBarFill`, nearly opaque in dark, where light text under a dark glass
would read through. `ProportionBar` edges the fills close to the card: a light one on light, a dark one on dark.
`ErrorScreen` (the
root `ErrorBoundary`'s "Something went wrong" with Try again), `UpdateBanner` ("An update is ready."
with Restart and Later) and `UpdateRequired` (the blocking "Update Dressing Room") belong to the root
layout. `useWaitStage` times an
AI wait, so Today, the rating and For you say "Still thinking…" at 6 s and "Almost there…" at 20 s. A chosen chip or segment
is filled with the `selected` violet, which Build's active slot row takes as its border. `feedback.ts` holds `tapHaptic` (a light impact
for commit actions, a selection tick for choices, silent on a device without haptics) and the
pressed styles (`pressedStyle` on iOS, `useAndroidRipple()` in the scheme's `ripple` on Android). `charts/` holds the Stats charts: `KpiTile`, `HorizontalBars` (most worn; bars grow
with reanimated unless reduced motion is on, rows tappable) and `ProportionBar` (the colors, real
garment hexes, each segment and legend entry tappable).

## Translations (`src/i18n/`)

`en.ts` is the source of truth and `es.ts` the only other table (neutral Latin American Spanish).
The app speaks to the user in the second person, never as "I" or "we"; only button labels in the
user's own voice ("I'll wear it", "Export my data") say "I" or "my".
`I18nProvider` follows the device language, with an in-app override.

## The closet (`src/closet/`)

- **`ClosetProvider`** (`useCloset`): the user's own garments (`listGarments(userId)` names `user_id`, since RLS
  also shows a household member's shared pieces), signed thumbnail URLs, an offline copy in kv
  `closet.v1.<userId>`, and `usePendingPolling`, a 5 s refresh while an extraction is pending. It
  also refreshes on foreground and reconnect.
- **`UploadQueueProvider`** (`useUploadQueue`): enqueue, counts, retry/discard, and
  `pause`/`clear`/`resume` for account deletion. It runs the queue on mount, enqueue, foreground,
  reconnect and at the next backoff, never while the user's account deletion is unconfirmed
  (`account.deleting.<userId>`); then, on mount, foreground and reconnect it only verifies the
  deletion with `confirmPendingDeletion`, never deleting without a tap. On mount it also clears
  every other account's queue that has a `queue.purge.<id>` request (`upload/queuePurge.ts`).
- **"Add from…"** (`AddSourceSheet.tsx`): the closet's secondary button, beside Take photos, opens a
  sheet with "Photos from your gallery" (up to 30, `useGalleryImport`'s `pickFromGallery`), "A
  screenshot" (`pickScreenshot`: one photo through `expo-image-picker`'s `allowsEditing` crop, free on
  Android and square on iOS, enqueued like any pick), "A store link" (pushes `/add-link`) and "Several from
  one photo" (pushes `/find-garments`; hidden on a build without `garment-cutout`'s native `crop`). A picker
  opens over the sheet, which closes once photos are chosen (or not), as in the Diary.
- Both providers wrap the signed-in navigator in `src/app/_layout.tsx`, keyed by user. Both drop
  late results once their user is gone, and the queue steps refuse to upload or commit an item under
  another account's session (a retryable `SessionMismatchError`).
- **`closetSelectors.ts`**: the pure derivations: active vs donated garments, stale pending, the
  review queue, the fields review asks about, slot and category counts, and the grid cells with the
  slot, category and color filters (a category chip row appears when the slot holds more than one
  category).
- **The Closet tab's segments** (`SegmentTabs.tsx`; a label shrinks to fit its segment, down to 70%, so es
  "Estadísticas" among five segments or a large font never cuts off, and each segment keeps a 44 pt target): Items (the grid, with `GoalCard`'s first-outfit
  goal), Stats (`StatsSegment.tsx`: period chips, KPI tiles (the fourth is the challenge's, [below](#challenges-srcchallenges)), most worn, colors, balance, cost per wear,
  the unused-for-6-months list with Suggest tomorrow and Donate, computed by `src/stats/`, and the
  Donated card) and Diary
  (`DiarySegment.tsx`: a Monday-first month calendar with each worn day's thumbnail; a tapped day's
  wears with their pieces, occasion and score, an outfit photo each and Delete; "Add a past day") and
  Saved (`SavedSegment.tsx`: [`PollEntry`](#polls-srcpolls) first while polls are on, then the saved
  outfits newest first, each titled with its name, else "Saved {date}" (a named one shows the date and
  its occasion under the name), and its score; occasion chips filter the list, offering only the
  occasions saved outfits have (none while none has one; a retag that empties the chosen one lets it
  go); a pencil button ("Rename {name}") opens `SavedNameSheet.tsx`, the name (40 characters, trimmed,
  blank clears it) and the occasion, saved with `renameSavedOutfit` and shown at once in the list and
  its stored copy; Edit in Build, Rate (`/rate?ids=…&occasion=…`) and "I'll wear it" carry the saved
  occasion, and "I'll wear it" goes
  through `useWearLog` with its Undo, logging only the pieces still there and available, and
  disabled with "Some pieces aren't available" when those no longer make a complete outfit; Delete
  asks first; offline, the stored list with a note; when the read returns its 200 (`SAVED_LIMIT`),
  "Showing your newest 200 saved outfits.": paging would make the occasion filter and the stored copy
  partial).
  `/closet?segment=saved` opens Saved (the rating's "See it in Saved"), and `/closet?segment=diary&day=<YYYY-MM-DD>`
  opens the Diary on that day's month (a past day just logged, a garment's history); each clears its param.
  Today's ways out of an empty list open Items the same way: `/closet?slot=<slot>` on that slot's
  chip, and `/closet?show=excluded` on the garments out of suggestions under an "Out of suggestions"
  chip that clears it; either clears the other filters and the category chip, every time it's opened.
- **The first-outfit note** (`firstOutfitNote.ts`): when the goal card goes because the closet now
  makes an outfit, a one-time note in its place links to Today ("Your first outfit is ready. See it
  on Today."), with a dismiss. kv `firstOutfitNote.<userId>` is written at the account's first
  closet read that answered (`status === 'ready'`; an offline closet with no saved copy shows nothing
  yet but isn't empty): `pending` when that closet can't make an outfit, `done` when it already can
  (an existing user's, opted out for good). The note shows once a `pending` closet makes an outfit,
  and tapping it, dismissing it or Review's "See today's outfit" stores `done`.
  Review's caught-up state offers "See today's outfit" first whenever the closet makes an outfit
  (`firstOutfitProgress`), with "Back to closet" second.
- **The Diary's past day and outfit photo.** "Add a past day" opens Build to log one
  ([Build's links](#outfits-srcoutfits)) on the picked day when it's one of the last 30, else
  yesterday. `useWearPhotos.ts` signs the shown wears' thumbnails (again
  with every answer of the wears, so one that failed comes back on focus; each is shown only for the photo it
  was signed for), picks a photo with expo-image-picker's camera (after asking for its permission) or gallery,
  prepares it with `prepareOutfitPhoto` (the upload pipeline without the cut-out, 1280 px) and
  attaches it (`attachWearPhoto`: both sizes, then `photo_updated_at`), and removes it
  (`removeWearPhoto`: the files, then the column). When an attach fails, the files go unless the entry on
  the server points at a photo, so none outlives an entry deleted on another phone. While a wear's photo is
  being saved it can't be deleted, nor its photo replaced or removed. Nothing is queued: offline the save says so, and
  the picked copy and the prepared files are deleted either way. Like the upload queue, it uploads
  nothing while an account deletion on this phone is unconfirmed. `WearPhotoSheet.tsx` is one sheet
  with three steps: where the photo comes from, the photo larger with Replace and Remove, and
  Remove's question. A wear still in the offline queue says a photo can be added once it syncs;
  deleting a wear with a photo says the photo goes too.
- **`dayLabels.ts`**: the closet's calendar-day labels ("Wednesday 28", "November 7", "Monday,
  December 7", "Saved November 20"), shared by the Diary, Saved, Stats and the garment history.
- **Search and sort** (`closetSearch.ts`, `closetSort.ts`, `ClosetToolbar.tsx`): Items' search
  field keeps a garment when every word of the query is in one of the labels the closet shows for it,
  in the app's language (its category, or "New garment" without one, its slot, colors, pattern,
  material, formality, seasons, warmth, fit, occasions and status; `GarmentFields`' own
  `displayValue`), or in its brand or notes (not its size, which would match half the closet),
  ignoring case and accents (`foldText`: NFD without marks). It applies before the
  slot and category chips, which count what it leaves; no match says so. The sort pill opens a sheet
  of six orders: newest (the default), oldest, most worn (ties: worn more recently), longest unworn
  (by the last wear, or the day it was added when never worn, oldest first; ties: fewer wears), by
  color (the first color in palette order) and by category (catalog order); colorless and
  uncategorized garments go last and every other tie is newest first. The choice is kept per user in
  kv `closetSort.<userId>`. `ClosetGrid` keeps one FlashList (its empty text is `ListEmptyComponent`),
  so a search that empties the grid never remounts the header and the field keeps its focus.
- **Selecting and bulk actions** (`useBulkActions.ts`, `BulkActionsSheet.tsx`, `bulkOutcome.ts`): a
  long press on a cell, or the header's "Select" (the way in for a screen reader), starts selecting;
  a tap then toggles (`accessibilityState.selected`), the header shows "N selected" with "Select all"
  (the cells shown) and Cancel, and the anchored button becomes "Actions". The sheet offers in the
  laundry, available, lent out, out of or back in suggestions, Share with household and Stop sharing (only in a
  household: `visibility`), Donate and Delete; the last two ask in
  the sheet itself (an alert raised while a modal closes can be lost on iOS), and the changed title is
  announced. Above the large-text scale the tools row, the selection bar and the laundry note's
  buttons stack; below it they wrap. Statuses and
  suggestions are one `updateGarments` write ([`api.md`](api.md#tables-the-app-reads-and-writes)),
  patched into the closet's copy at once (`patchLocal`) and followed by a refresh; Delete is
  `deleteGarments` (the shared delete path) and `removeManyLocal`. Donate offers Undo for the app's
  undo window, putting back each garment's own status. Like the single status change, nothing is
  queued offline: the network message shows and the selection stays; a partial failure says "1 of 2
  couldn't be saved" and keeps the failed ones selected. Only cells still shown count.
- **The laundry** (`laundry.ts`, `src/app/laundry.tsx`, `LaundryNote.tsx`, `laundryNoteFlag.ts`): a
  wear sends a garment to the laundry on the server once it reaches its slot's threshold
  ([`database.md`](database.md#laundry)). While anything is in the laundry, Items shows "Laundry day ·
  N in the laundry", which opens Laundry day: the garments in the laundry (and the ones washed since
  arriving, so a switch can be turned back off), each with a "Washed" switch (an `updateGarments` of
  one, back to `available` or `laundry`), and "All washed", which puts the rest back in one write,
  announces it and leaves. Back to available resets a garment's count on the server. The first
  automatic move explains itself once, on Today under the outfit and in Items: "Worn enough to wash:
  … went to the laundry. You can change this in Profile.", with "Undo the move" (sets the moved
  garments available) and "Got it"; either stores kv `laundryNote.<userId> = done`. It shows to every
  account, existing ones included, since nobody chose the automatic move (on by default).
- **Donations** (Stats): Donate confirms, sets `status = 'donated'` and offers Undo for the app's
  undo window (`useUndoWindowMs`: 5 s, 15 s with a screen reader), which puts back the status the
  garment had (a lent one comes back lent); a failed undo says so (announced too) and offers Undo
  again with the same status. The Donated card lists the donated garments in closet
  order with Restore (`status = 'available'`, back in the grid and in suggestions unless its
  `suggest` is off) and Delete for good (the garment detail's confirmation, then `deleteGarment`:
  photos first, then the row); each failure is shown in the card and announced. The card lives in Stats, where donating starts, because every other
  closet view leaves donated garments out on purpose (`isActive`).
- **Sold pieces** (Stats): each unused row also has "Sell it" ([Resale](#resale-srcresale)); a row's buttons sit
  under its label at every text size and wrap, since three beside it leave the name no width on a 360 pt phone. A sold piece is a
  donated one with `sold` set (`isSold`): the Donated card tags it "Sold" and reads "Donated and sold" when
  it holds one; Restore works the same and clears the flag.
- **`duplicates.ts`** (Review): `duplicateOf(garment, garments)` runs `buy-check`'s rule
  (`_shared/duplicates.ts`) on a garment whose attributes are read, with `strict`: the material and the fit must
  match too when both pieces have them, or every second plain black T-shirt would be flagged. It compares with the
  pieces that aren't donated or sold (lent and laundry ones count) and were added before it, or were confirmed
  before it was read (its `updated_at`). So of two photos of one shirt exactly one gets the note, whichever is
  read first. Review then shows "Looks like your Shirt · Navy" with "It's a different piece" (hides the note while
  Review is open) and "Delete this one" (the usual confirmation, then only the new upload goes). Nothing is
  blocked or deleted by itself, and a likely duplicate stays out of "Confirm the N the AI was sure of", which
  would confirm it before its note was seen. While the piece is being deleted nothing on the card can be confirmed
  or skipped, and its note waits while the card is being confirmed.
- **`GarmentFields.tsx`**: the per-field chip editors (`FieldEditor`, which can be disabled), the
  read-only `ConfirmedRow` and `changedFields` (the save patch: only the fields that differ), used by
  the review queue (`src/app/review.tsx`) and the garment detail (`src/app/garment/[id].tsx`).
- **`GarmentPhoto.tsx`**: the full photo over a checkerboard (`Checkerboard.tsx`, which the photo editor
  shares), signed on demand and again whenever `photo_version` changes; its id carries the version
  (`garment-photo-v2`), which the end-to-end flow waits for. **`leaveToCloset.ts`**: the shared back action (back, or the closet when a
  deep link left no history). **`useNow`**: the clock for render-time derivations such as a pending
  garment turning stale after 10 minutes.
- **Capture:** `src/app/camera.tsx` is the burst camera, with `ShotStrip` showing the latest shots,
  an undo on the newest and "Crop or fix the last photo", which opens [the photo
  editor](#the-photo-editor-srcclosetphotoedit) on it before it's queued (one editor however fast the taps);
  the edited copy takes its place in the strip (if it's still the last shot) and the original, never queued,
  is deleted. The camera runs only while its screen is in front (`active` follows `useIsFocused`), so it stops
  under the editor. `useGalleryImport`
  picks up to 30 photos and hands them to the queue (the camera and the Closet share it).
- **`price.ts`**: the optional price. `parsePrice` reads either decimal style ("12,50" and "12.50"
  are 12.5; one separator followed by exactly three digits groups thousands, so "250.000" is
  250000, but a first group starting with 0 is refused, so "0.500" and "00,500" never read as 500)
  up to `numeric(10,2)`'s ceiling; `priceOf` pairs the price with its currency (null for an
  unpriced row or one cached before the columns existed); `deviceCurrency` is expo-localization's
  `getLocales()[0].currencyCode` (USD when missing); `currencyChoices` is the picker's list
  (`COMMON_CURRENCIES`: USD, COP, MXN, EUR, VES, ARS, CLP, PEN, BRL, with the device's or the stored
  code first when it's another); `costPerWear` is `price / max(wear_count, 1)`; and `formatMoney`
  uses `Intl.NumberFormat` in the app locale and the garment's own currency, with the fraction
  digits set by `moneyFormatOptions` rather than the device's ICU data (which disagree on COP and
  CLP): 0 for COP, CLP and VES (VES keeps céntimos on paper, but prices aren't quoted in them), 2
  for USD, MXN, EUR, ARS, PEN and BRL, and the currency's own standard for any other code. Amounts in different
  currencies are never summed or compared. The garment detail's Price field and currency chips join
  its Save (an invalid price disables it with a hint; clearing the price clears the currency), and
  the detail shows "Cost per wear: $2.50 after 12 wears" for a priced garment.
- **The garment detail's photo.** "Replace photo" queues a picked photo as a replacement. "Edit photo", a
  pill on the photo's corner, downloads the stored full photo (`garmentPhotoFile.ts`, which the wishlist's
  download shares) and opens [the photo editor](#the-photo-editor-srcclosetphotoedit) on it as possibly
  transparent, with "Remove the background again" (off by default: the stored photo is usually a cut-out
  already). The edit goes back through `enqueueReplacement` with that choice; a cancelled edit, or one that
  changed nothing with the switch off, queues nothing, and both cache copies are deleted once queued. Both
  buttons say "Uploading the new photo…" until `photo_version` moves; Edit photo waits while a replacement
  uploads, and a download that fails says so.
- **The garment detail's own words and history.** Brand (60), Size (20) and Notes (500 characters,
  several lines) join its Save, trimmed, null once cleared. `GarmentHistory.tsx` below them shows the
  last worn day ("3 days ago · December 7", `garmentOutfits.ts`' `lastWornParts` from
  `last_worn_at`), the wears this month and in all, the last 10 diary days (`garmentWears.ts`'
  `garmentWearSummary`: one read for the days, one count for the month, [`api.md`](api.md#garment-wear-history);
  each opens the Diary on that day) and up to 6 outfits it's in: the planned days still ahead
  (each opens the planner) and then the saved outfits (each opens Saved).
- **`garmentRepository.ts`**: the garment data layer: list, signed photo URLs, photo uploads,
  insert, edits, review confirmation, and delete (photos before the row).

### The photo editor (`src/closet/photoEdit/`)

Crop and color for one photo, at capture and from a garment's detail; the route is `src/app/photo-edit.tsx`.

- **`editSession.ts`:** `openPhotoEditor({ source: { uri, alpha }, offerCutOut })` holds the request in
  memory, pushes `/photo-edit` and resolves `{ uri, cutOut }` on Done, or `null` on Cancel, Android's back
  or any other way out. Never a route param, so a deep link can't point the editor at a file; one with
  nothing to edit leaves at once. One editor at a time: an open while a request is held (a double tap)
  opens nothing and answers `null`. `alpha` says the photo may be
  transparent (a cut-out), so every save is a PNG; a camera shot is a JPEG.
- **`CropCanvas.tsx`:** image in, rect out, for any screen that crops; ["Several from one
  photo"](#several-from-one-photo-srcclosetfindgarments) adjusts one box at a time with it. The photo is fitted in the canvas, inset by half a handle so the handles on its edges stay
  whole, with the crop's eight handles (44 pt each) and its area over a scrim (its edges snapped to device
  pixels, so the panes meet without a seam), on the checkerboard when the photo may be transparent;
  a handle drag resizes, a drag inside moves, a pinch zooms up to 4× around the fingers (moving them pans),
  and a double tap zooms 2× around the tap or back out (the one-finger way). A zoom or pan keeps the crop's
  box where it is on screen and crops what's under it, and a drag stops at the edge of what shows, so no
  handle ever leaves the canvas. The gestures run on the UI thread (Gesture Handler 3's
  `usePanGesture`/`usePinchGesture`/`useTapGesture` and Reanimated shared values) and commit one rect each
  when they end. Every handle is an adjustable control: its label
  names it ("Top left corner"), its value says how much it cuts ("10% off the left, 20% off the top"), and
  increment or decrement cuts 5 % more or less on its sides. A rect from outside (Reset) animates there, or
  jumps with Reduce Motion on. `cropRect.ts` holds the geometry, all worklets: a rect in fractions of the
  photo (at least 10 % of what shows a side, or its own size for a box that starts smaller, so a detected watch doesn't jump on its first drag), the zoom and what it shows, a box mapped back from the screen,
  and `toPixelRect`, which keeps origin plus size inside the bitmap (Android's crop checks them apart).
- **`renderEdit.ts`:** the editor works on a copy at most 1024 px (`makePreview`), and the Color tab on that
  copy cut to the crop (`cropPreview`). Done renders once: the crop at most 2048 px (the cut-out's own cap),
  then the color fix on that crop, which is deleted once fixed; color alone fixes the source. No change
  answers `null` and the caller keeps its photo. The copy and the crop come from `garment-cutout`'s native
  `crop` (`nativeCrop.ts`), which decodes only the region, so memory follows the crop, not the photo
  ([its README](../modules/garment-cutout/README.md)). A build without it falls back to expo-image-manipulator:
  the source decoded just large enough for the crop to keep 2048 px and never past 4096 (`cropDecodeSide`),
  cropped, capped at 2048 px, saved as a JPEG at 0.92 or, when it may be transparent, a PNG.
- **`colorFix.ts`:** the only caller of `garment-cutout`'s `adjust` (warmth, tint and exposure from -1 to 1,
  and auto white balance; [its README](../modules/garment-cutout/README.md)). `canFixColor()` is false on
  a build from before APK 1.4.0, whose module has no `adjust`: the editor then shows the crop only, and a
  call would reject `NativeUnavailableError`.
- **`PhotoEditor.tsx`:** Cancel, the title and Reset (back to the whole photo and neutral color), the
  Crop and Color tabs (`SegmentTabs`' dark tone), Warmth, Tint and Exposure sliders (-100 to 100, each read
  as "Warmer, 30" or "Neutral"; bipolar, so neither end is filled, and a tap seeks on iOS), the "Auto white
  balance" switch, and, when offered, "Remove the background again". Each switch row (`SwitchRow.tsx`,
  shared with "Several from one photo") is one 44 pt control (role switch, its label and hint; a tap
  anywhere on it toggles), with the switch themed (white thumb, bright violet or dark track, the same in both schemes). The color preview sits on the checkerboard when the photo may be transparent, so a
  dark cut-out shows on the dark screen (the editor renders inside `DarkOnly`, so it's the mid-grey dark checkerboard in
  either scheme). It's recolored 150 ms after the settings rest; a result for older
  settings is dropped, and a failure says so under the photo. Done says "Saving…", and a failed save
  stays with its message. Every working copy is deleted when the editor closes, even one that arrives
  after; leaving while Done renders deletes the render, and the route goes back only once.

### Several from one photo (`src/closet/findGarments/`)

One mirror selfie, outfit photo or flat lay becomes several garments; the route is `src/app/find-garments.tsx`,
on the photo tools' dark screen. Claude proposes the boxes ([`ai.md`](ai.md#finding-the-pieces-in-one-photo)),
the user confirms them, and each crop goes through [the upload queue](#the-upload-queue-srcclosetupload).

- **`useFindGarments.ts`:** the flow. "Take a photo" (the system camera, after the camera permission) or
  "From gallery" (one from the library), then the photo editor's 1024 px copy (`makePreview`, the native
  `crop` of the whole upright photo), re-encoded as a WebP 0.8 (`prepareDetectionPhoto`) and sent to
  `detect-garments` with the local day. Its boxes arrive padded 6 % (`boxes.ts`), top to bottom, a
  low-confidence one deselected and each keeping its background. With no boxes the user draws them, with copy
  for each case: none found, offline (`network`), over the day's 10 scans (`over_quota`), or anything else
  (the call failed, an answer this version can't read, a copy that couldn't be encoded). "Add N to closet"
  crops each kept box from the source photo with the native `crop` (at most 2048 px, `CROP_TARGET`) and
  queues the crops with each one's cut-out choice; a crop or a queue write that fails deletes the crops made,
  queues nothing and says so, a double tap runs once, and every box control is off while it runs. "Found N
  pieces" counts only what Claude found, not the boxes drawn after. Leaving at any step drops a late answer and
  deletes the copy and the picked photo when it's the picker's copy in the cache (a shot or a gallery pick,
  [below](#photo-copies-in-the-cache)), never a gallery original; leaving with a photo held asks first
  (Discard / Keep editing, `usePreventRemove`), and Android's back while adjusting cancels the adjustment
  instead. A build without the native `crop` leaves at once: nothing on this screen decodes the whole photo
  in JavaScript.
- **`boxes.ts`:** a box in 0–1000 as fractions of the photo, the 6 % padding (each side by 6 % of the box's
  own width or height, clamped), a drawn box (the middle quarter, then adjusted), at most 8 boxes in all
  (`MAX_BOXES`, the function's own cap), and `whereOf`, the third of the photo a box's centre is in.
- **`FoundBoxes.tsx`:** `BoxOverlay` draws the copy contained in the stage with a numbered outline per box,
  solid when kept and dashed when not; it's drawing only. `BoxRow` is the controls, for touch and screen
  readers alike: a checkbox "Add 2. Jeans" whose value says where the box is ("Middle", or "Left, maybe not a
  piece" for a low-confidence one), "Adjust the box of 2. Jeans", which opens `CropCanvas` on that box alone
  (Done keeps the change; the header's X or Android's back cancels it), and a "Remove background" `SwitchRow` labeled with
  the piece, off by default: on a worn piece the cut-out finds the person. The reason is said once above the
  rows and kept as each switch's hint. "Add a box" opens the crop on a new box, added only on Done. No
  animation of its own; `CropCanvas` jumps instead of animating with Reduce Motion on.
- **`findGarmentsClient.ts`:** `detectGarments` through `aiClient.ts`'s `invoke` (so a use is noted for the
  quota line), and `isDetectGarmentsResponse`, which refuses more than 8 boxes, an unknown category, a box
  outside 0–1000 or with its corners reversed, and an unknown confidence. The intro shows the `detection`
  quota line.

### Photo copies in the cache

`src/closet/photoCache.ts` owns what the photo screens leave in the cache directory: expo-image-picker's copies
(`ImagePicker/`, a camera shot or a gallery pick), expo-camera's shots (`Camera/`: the burst camera's, until
they're queued into `uploads/`, and the color palette's selfie, deleted as soon as it's sampled) and
`garment-cutout`'s outputs (`garment-cutout/`, the editor's working copies, "Several from one photo"'s 1024 px
copy and crops, the queue's cut-outs). `isCacheCopy(uri)` says
whether a picked file is such a copy, the app's to delete ("Several from one photo" and "Should I buy it?" delete
it when they're done; a picker that hands back a gallery original is never deleted). A screen killed mid-way
leaves its copies behind, so `UploadQueueProvider` sweeps the three folders on mount, before the queue's first step.
The first sweep of a JavaScript runtime (a launch, or an update's restart) deletes everything in them, whatever its
age: only signed-in screens and the queue write there, and they all start after the provider mounts, so anything
already there belongs to a process that's gone (a selfie from a killed app included). Later sweeps in the same
runtime (another account signing in) delete only files older than 10 minutes (`SWEEP_AFTER_MS`), since a screen or
queue step of this runtime may hold a fresh one; a file whose age can't be read stays. Every queued photo is
already copied into `uploads/`. Account deletion removes the three folders whole (`forgetDeviceFiles`).

### The upload queue (`src/closet/upload/`)

- `queueStore.ts`: SQLite persistence, schema version 3 in `PRAGMA user_version`, with CHECKs on the
  stage and flags. New garments and photo replacements, and an imported garment's photos
  (`enqueuePrepared`: both WebPs written to `uploads/` and queued `prepared` with `replace`, so the queue
  skips the cut-out and its commit only bumps `photo_version`, or removes the photos of a garment deleted
  meanwhile); a burst is stamped one millisecond apart so
  it uploads in order; a photo that can't be copied is reported while the rest still queue;
  `clearQueue` drops one user's rows and copies. Version 2 added `details` (JSON, null for a camera
  or gallery photo): the price, currency, brand and notes a store link found, which the commit
  inserts with the garment, or a bought wishlist item's price, currency, brand and attributes, which also
  spare it the extraction (`garmentDetails.ts` checks them against the columns' rules, so a value
  this version can't read loses the details, never the photo). Version 3 added `cut_out` (1 by default):
  `enqueueReplacement`'s `{ cutOut: false }` keeps an edited photo's own background, and prepare then
  skips the cut-out. A queue from an older build gains each missing column in place, its waiting photos
  reading no details and still cut out. `enqueuePhotos` takes each photo as a URI (cut out) or
  `{ uri, cutOut }` (`PhotoToQueue`), so "Several from one photo" queues each crop with its own choice.
- `queuePurge.ts`: the kv requests `queue.purge.<id>` to clear a forgotten account's queue. Unlike
  the account's other per-user keys, a request outlives `forgetAccountOnDevice` until the provider
  has carried it out.
- `runQueue.ts`: the stages, backoff, concurrency 2 and 8 attempts. `pauseQueue` lets a stage in
  flight finish and starts nothing more for that user until `resumeQueue`; a stopped item keeps its
  attempts and is due at once.
- `cutout.ts`: the only caller of `modules/garment-cutout` ([its README](../modules/garment-cutout/README.md)).
- `preparePhoto.ts`: the cut-out (unless the item says not to), one decode capped at 784 px saved as WebP
  0.8, and a 256 px WebP 0.7 thumbnail built from that image. `prepareCheckPhoto` makes the same 784 px WebP for "Should I
  buy it?" and answers it as base64, deleting the saved file and the cut-out; `prepareDetectionPhoto` answers
  "Several from one photo"'s 1024 px copy as a WebP 0.8 in base64, with no cut-out. `prepareWishlistPhoto` makes an
  upload's pair when that check is saved, left in the cache for the caller to delete once sent.
- `queueSteps.ts`: the real prepare, upload and commit steps (the commit's `insertGarment` carries the
  item's `details`); `permanentUploadError.ts`: a rejected upload that retrying can't fix.

## Auth (`src/auth/`)

- `authService.ts`: a barrel over `emailAuth.ts`, `socialAuth.ts` and `appleWebAuth.ts`. Both default their `client`
  parameter to `src/lib/supabase.ts`'s singleton; the `integration` Jest project maps that import to
  a stub (`integration/lib-supabase.stub.ts`).
- `AuthProvider` (`useAuth`): the session, the signed-in email, the profile read once per sign-in
  and shared by every screen (`profile`, `profileStatus`, `refreshProfile`, and
  `replaceProfileLocal` for a patch a screen just saved; a failed re-read keeps the last good one,
  and a failed launch read is retried on foreground and reconnect),
  the device language reconciled with `profile.language` once per sign-in, the phone's time zone
  (`src/lib/deviceTimeZone.ts`) stored in `profile.timezone` once per sign-in or launch when it changed (a failed
  save is silent and waits for the next launch; it decides the day a wash falls on, [`database.md`](database.md#laundry)), an offline launch kept signed in from the stored session,
  and, when a session ends or another user signs in, `forgetInterruptedDeletions` for any account
  whose deletion was under way (which also records its `queue.purge.<id>` request).
- `deviceState.ts`: per-account facts for offline launches: the last known onboarding status and a
  language choice still waiting to be saved; `forgetAccount` drops both.
- `useSignOut`: sign-out with a visible failure message; offline it falls back to a local sign-out;
  a successful one drops the display caches (`forgetDisplayCaches`), keeping the upload and wear
  queues and Logged ✓.
- `emailAuth.ts`'s `requestPasswordReset` answers ok for an unknown email and inside the address's
  resend window (GoTrue's "you can only request this after N seconds"), and
  `auth.error.tooManyCodes` ("Too many codes sent. Try again in a while.") for any other
  `over_email_send_rate_limit`, such as the project's hourly email cap, when no code goes out.
  `signUpWithEmail` reads the same cap as `auth.error.tooManyEmails` ("Too many emails sent. Try
  again in a while.") and the window as `rateLimited`; `resendSignUpCode` reads the cap the same way
  and the window as sent.
- `CodeField.tsx`: the one 6-digit field (number pad, filled from the message) for the sign-up code, the
  reset, an email change and a password change's reauthentication; `validation.ts`'s `isCodeFormat`
  refuses anything but 6 ASCII digits before a request.
- `emailAuth.ts`'s `signOutLocally` is the sign-out after an account deletion: local scope, never
  failing, clearing the stored session directly when supabase-js can't finish;
  `storedSessionUserId` (no request) lets the deletion check it is still that user's session.
- `socialAuth.ts`: Sign in with Apple on iOS (with a nonce, then the fire-and-forget `apple-token` call)
  and Google (no nonce; see [`red-team.md`](red-team.md#parked)). The two Google client ids are
  read as literal `process.env.EXPO_PUBLIC_*` members and `GoogleSignin.configure` runs lazily on
  first use; without them Google sign-in answers `auth.error.unknown`.
- `appleToken.ts`: `sendToAppleToken`, the fire-and-forget `apple-token` call both Apple sign-ins make
  (`{ code }` from iOS, `{ refreshToken }` from Android): never awaited, never failing the sign-in, and
  only the outcome word logged in dev, never the code or token.
- `appleWebAuth.ts`, `appleWebHandoff.ts` and `useAppleWebSignIn.ts`: Sign in with Apple on Android,
  [below](#sign-in-with-apple-on-android).

### Sign in with Apple on Android

Android has no native Apple sign-in, so Welcome offers it only through Supabase's web flow, and only while
`public_app_config()` says `apple_web_sign_in` (off until the owner's steps,
[`owner-runbook.md`](owner-runbook.md#sign-in-with-apple-on-android)). iOS keeps Apple's native button and
`socialAuth.ts`.

- `useAppleWebSignIn()`: one `public_app_config()` read per Welcome visit on Android, none elsewhere; false
  until it answers and when it fails. Welcome shows the Apple button on iOS, first, or on Android while it's
  true, below Google: it appears only once the read answers, and above Google it would push Google down under a
  finger already on its way.
- `SocialButton` on Android draws Apple's black style to Apple's custom-button rules: black or white only
  (`appleFill`, `onAppleFill`), the title "Continue with Apple" ("Continuar con Apple") in `fonts.button` at 43 %
  of the 48 pt height (`fontSizes.appleTitle`), and the logo (`AppleLogo.tsx`, decorative, a CC0 trace until the
  owner swaps in Apple's artwork). On iOS it's Apple's native button.
- `signInWithAppleWeb()`: `signInWithOAuth({ provider: 'apple', options: { redirectTo: 'dressingroom://auth/apple',
  skipBrowserRedirect: true } })` builds Auth's `/authorize` URL with an S256 PKCE challenge (the client's flow type,
  `src/lib/authFlow.ts`), then `expo-web-browser`'s `openAuthSessionAsync` opens it in a Custom Tab. On the redirect
  it reads `code` (`codeFromRedirect`; an `error` in the query or fragment means none), exchanges it with
  `exchangeCodeForSession(code, { flowId })` (that flow's verifier), and hands a non-empty
  `session.provider_refresh_token` to `apple-token` without waiting. A closed tab is `auth.error.cancelled`, which
  Welcome shows nothing for, as with the native sheets; an error in the redirect, no code, another tab result, or an
  exchange failure with no copy of its own is `auth.error.appleIncomplete` ("Apple didn't finish signing you in. Try
  again, or use another way to sign in."); offline and rate limits keep theirs. Apple sends the name only once, and
  the app doesn't ask for it.
- The route `auth/apple.tsx`: Android hands the same redirect to the router. While a sign-in is in flight
  (`appleWebSignInInFlight()`, read once at mount), the route goes back to the waiting Welcome, whose promise owns
  the code and shows the outcome. Otherwise, only on Android and only signed out (`useAuth().status`), Android
  restarted the app while the tab was open: the route shows a spinner, finishes the sign-in with
  `resumeAppleWebSignIn(code)` (no flow id survives, so auth-js uses the newest stored verifier), then redirects to
  `/`, where the guard picks the group. A refusal (a stale or crafted code: PKCE binds a code to the verifier of
  the flow that started it) goes to the next Welcome through `appleWebHandoff.ts`, in memory and read once, which
  shows it in the social section. Signed in, on iOS, or with no code, the link goes straight to `/` and never
  reaches Auth or the stored verifier.

### The sign-up code

With "Confirm email" on (locally always; on the hosted project once the owner turns it on,
[`owner-runbook.md`](owner-runbook.md#2-hosted-project)), `signUp` answers no session and Auth emails a
6-digit code (`supabase/templates/confirmation.html`). With it off, sign-up signs in at once and nothing
below happens.

- `signUpHandoff.ts`: how Welcome and Sign in tell the code screen which address it's for, in memory
  only: never a route param, which any link could set, and never storage, since it holds the password.
  The screen reads it into its state as it opens and clears it there. A link to `verify-email`, a cold
  open or a remount (Android recreating the activity) finds nothing and goes to Welcome, so nobody can
  be led to type an attacker's code for an attacker's address and end up in that account.
- Welcome: `signUpWithEmail` answering `needsConfirmation` hands over the trimmed address and the password
  just typed, then pushes `/verify-email`. Back returns to the filled form.
- Sign in: Auth answers `email_not_confirmed` (only after the right password) for an account that never
  confirmed; `signInWithEmail` reads it as `auth.error.emailNotConfirmed`, and the screen hands over the
  address (no password: the one typed is already the account's) and pushes the same route instead of
  showing an error.
- `src/app/(auth)/verify-email.tsx`: the `CodeField` and "Confirm email". `verifySignUpCode` checks the
  code (`verifyOtp`, type `email`) on `newSignUpVerifier()`, a detached client whose session nothing else
  sees. After a sign-up, `claimSignUpPassword` then makes the typed password the account's
  (`updateUser`; the same password again counts as done): Auth keeps the first password of an address
  signed up twice before its code, so someone who signed the address up first would otherwise know the
  password. Only then does `startSession` hand the session to the app's client (`setSession`), a normal
  sign-in to `AuthProvider`, and the guard opens onboarding as after a sign-up with confirmations off; the
  screen never navigates itself. If the password can't be saved, nothing signs in yet: "Your email is
  confirmed, but your password couldn't be saved. Try again, or continue and set a new one in Profile."
  with Try again and Continue (signs in without it). A session that fails to start says why, and Try
  again starts it without the spent code. A code that isn't 6 digits, a wrong or expired one, and every
  send error show under the field.
- What it says: after sign-up, "If {email} is new here, a 6-digit code is on its way.", never that one
  was sent, since an address already confirmed gets the same answer from Auth and no email
  ([`api.md`](api.md#auth-calls-the-app-makes)); "Already have an account? Sign in" goes to Sign in.
  After a sign-in, "{email} isn't confirmed yet.", with no sign-in link. Both say "Can't find it? Check
  your spam folder.", since the hosted sender is a `@gmail.com` address
  ([`owner-runbook.md`](owner-runbook.md#3-secrets-keys-and-spend-caps)).
- "Send a new code": `resendSignUpCode` (`resend` with type `signup`) through the sign-in check, then "If
  this address still needs confirming, a new code is on its way." It waits out Auth's per-address window
  first: `useResendCooldown.ts` counts 60 s ("Send a new code in 42 s") from the sign-up, and after each
  new code, from the clock rather than a timer, since timers can pause while the user is in the mail app.
  After a sign-in it's offered at once. Past the hourly cap: "Too many emails sent. Try again in a while."
- A second sign-up for an address still waiting sends a new code too; Auth keeps the first password, and
  the code screen replaces it with the one typed last, as above.

### The sign-in check (`src/auth/captcha/`)

A Cloudflare Turnstile check before every password sign-in, sign-up, new sign-up code and reset code,
shown only while `app_config.captcha_site_key` is set; with it null (the default, and locally) the
screens behave exactly as before and send no token. Why Turnstile and how the owner turns it on:
[`architecture.md`](architecture.md#design-decisions-and-their-trade-offs),
[`owner-runbook.md`](owner-runbook.md#2-hosted-project); the trust boundary:
[`red-team.md`](red-team.md#sign-up-and-sign-in-captcha).

- `useCaptcha()`: what Welcome, Sign in, Forgot password and Verify email use. It reads the config once per visit,
  and its `run(call)` wraps one covered call, handing it a fresh token (or `undefined` with no key);
  `sheet` is rendered anywhere in the screen. It dismisses the keyboard before the sheet opens: the
  screens' anchored buttons leave it up, and on iOS a modal opened over it sits behind it. A closed
  check answers `auth.error.cancelled`, which the screens show nothing for, as with a cancelled Apple
  or Google sheet; the form keeps what was typed. The sheet's Try again reads the config again (once
  per tap) and opens the check with the key it finds, so a rotated or deleted key, or a hostname the
  widget doesn't list, recovers without leaving the screen; with no key any more, the call goes ahead
  without a token.
- `runWithCaptcha.ts`: the rule. A key: the check, then the call with its token. Auth answering
  `captcha_failed` (`auth.error.captcha`; the screen read no key, or the owner set one meanwhile): one
  new read of the config, the check, and one retry. Never more than two calls, and a refusal that
  persists shows "The check didn't go through. Try again." where the screen shows its other errors.
  Tokens are single-use, so each call, Forgot password's "Send a new code" included, solves its own.
- `CaptchaSheet.tsx`: the app's `BottomSheet` ("One quick check", "This keeps bots out of Dressing
  Room.") around a `react-native-webview` that loads `web/captcha.html` from GitHub Pages with the
  site key and the phone's color scheme. A load error (offline), an HTTP error (the page not published
  yet), the page failing to fetch Turnstile, the WebView's renderer or content process ending
  (Android's `onRenderProcessGone`, iOS's `onContentProcessDidTerminate`), or no token within 30 s
  (`CAPTCHA_TIMEOUT_MS`) shows "The check didn't load. Check your internet and try again."; an error
  from Turnstile itself (a key or hostname problem) shows "The check couldn't start. Try again in a
  moment." Either comes with Try again (above) and is announced to VoiceOver. Cancel, the back button
  and a tap outside close it.
- `captchaPage.ts`: the page's URL, where the WebView may go and which messages count as the page's.
- The covered calls are `signUpWithEmail`, `signInWithEmail`, `requestPasswordReset` and
  `resendSignUpCode` (`emailAuth.ts`, each taking an optional `captchaToken` after `client`). Entering a
  code (`verifyOtp`) isn't covered. Change password asks for no current password, only, when Auth wants
  it, an emailed code (`reauthenticate`), which Auth's check doesn't cover, and the app makes no
  anonymous sign-in or magic link.
- One implementation, no provider interface: switching to hCaptcha would change `web/captcha.html`
  (and the hosted Auth setting), not the app.

### Sign-in and security (`src/auth/`)

Profile's "Sign-in and security" (`src/profile/SecuritySection.tsx`, under Account) reads
`accountSecurity.ts`'s `loadSecurityState` on each visit (`getUser`, else the stored session's user
offline): an account with an `email` identity gets "Change password", and "Change email" only while
the server's flag says so (`fetchEmailChangeEnabled`, `email_change_enabled()`; a failed read counts as
off, and while it's off nothing about email changes shows, not even "coming soon"; see
[`architecture.md`](architecture.md#design-decisions-and-their-trade-offs)); a Google- or Apple-only
one gets "You sign in with Google. Your password and email are managed there." (Apple, or both,
alike). A change waiting for its code shows "Waiting for you to confirm {email}." and the email row
becomes "Confirm your new email".

- `src/app/change-password.tsx`: the new password twice (`validation.ts`'s `newPasswordProblem`: 8
  characters, `MIN_PASSWORD_LENGTH`, shared with sign-up and the reset, then the match), then
  `changePassword`. When Auth answers `reauthentication_needed` (hosted "Secure password change" on
  and a session over 24 h old), `sendReauthCode` emails a 6-digit code and the screen asks for it
  ("Send a new code" too), sending it as the nonce; a weak or unchanged password refused after that
  step goes back to the passwords with the reason. "Your password is changed. Other phones signed in
  to this account will be signed out." with Done (Auth revokes their refresh tokens).
- `src/app/change-email.tsx`: reached while the flag is off (a link), it says "Changing your email
  isn't available." with Done and changes nothing. Otherwise it opens on the code when a change is
  already waiting, else the current email, "A code goes to your new address, and to your current one
  if your account requires both.", and the new address (empty, malformed or the same one stop before a
  request). `changeEmail`, then the code: `confirmEmailChange` tries it against the new address, then
  the current one; done once Auth answers with the new email ("Your email is now {email}."), else
  "One confirmed. Now enter the code sent to the other address." "Send the codes again" and "Use a
  different email" stay under the field. An address in use, too many requests and a wrong code use the
  sign-in messages. `AuthProvider` picks up the new email from the session the last code returns.

## The profile (`src/profile/`)

`profileRepository.ts` (`getProfile`; `saveProfile`, an update of only the changed columns, never an
upsert; `completeOnboarding`, stamped by the server clock), `validation.ts` (the same ranges as the
database CHECKs), `bodyType.ts`, `useCurrentCity` (expo-location, when-in-use only),
`useClothingType` (the shared profile's clothing type for garment editors, `everything` until
known), `OnboardingProvider` (re-reads the profile itself before any onboarding step renders, so a
failed launch read can't overwrite a finished profile with defaults), and the shared form: `profileDraft.ts` (the
state, its mapping to columns and the changed-fields diff) plus `ProfileForm.tsx` (`ClothingSection`,
`BodySection`, `StyleSection`), used by onboarding and the Profile tab. The tab shows "Save changes"
only while there's a change (or a save, its error, or "Saved" for 2 seconds), with a failed save in
the button's notice slot until the next edit, holds the color palette's row right after "Your style"
([below](#the-color-palette-srcpalette)), Laundry (`LaundrySection.tsx`: the switch
"Move worn clothes to the laundry automatically", saved at once and put back if the save fails, and
"Wears before washing", a sheet with a − and + stepper per slot from "Never" to 30 whose Done saves
only the changed `wash_after_<slot>` columns; each stepper row is one adjustable element for a screen
reader; the defaults come from the profile row), the daily
reminder's section
([below](#the-daily-reminder-srcreminder)), "Use my calendar" ([below](#the-calendar-srccalendar)), then Language and Appearance (`AppearanceSection.tsx`: System, Light or Dark
in a segmented control, saved and applied at once through `src/ui/appearance.ts`, [Shared UI](#shared-ui-srcui)), and lists
household mode as "Coming soon", a row with no action.
Account is followed by [Sign-in and security](#sign-in-and-security-srcauth), Privacy and the hidden
suggestions. `AboutSection.tsx` comes next: the version (`installedVersion()`), the channel with "built-in"
on the build's own bundle or the first 8 characters of the update id once an update is running, the privacy policy in the app's language
(`https://aabv21.github.io/dressing-room-privacy/` or `…/es`) and `mailto:hello.aabv21@gmail.com`;
each row is a 44 pt link whose text wraps at large sizes. Welcome links the same policy under the
sign-in options. "Daily uses" ([Quota](#quota-srcquota)) closes the tab.

## The color palette (`src/palette/`)

A seasonal palette ("warm autumn" and its 12 colors) from five questions, optionally prefilled by a selfie
read on the phone. Only the season is saved (`profiles.color_season`); the answers, the samples and the
photo never are. The stylist, For you's lines and the rating's Claude fallback read it
([`ai.md`](ai.md#the-color-season)). The copy says seasonal color analysis is a style convention, not
science.

- **Entry:** Profile's "Color palette" row (`PaletteSection.tsx`), right after "Your style": the season and
  four of its colors, or "Find your palette". One 44 pt button, labeled "Color palette, Warm autumn" (or "not
  set"), that pushes `/palette`.
- **`src/app/palette.tsx`:** without a season, the quiz; with one, the result (its name, a line about it, the
  12 swatches in `SwatchGrid.tsx`, each a color chip with its name under it, so none is told by color alone,
  then the convention line) and "Retake the quiz" / "Clear" (asked first). The quiz is five single-choice
  chip groups, each named by its question: the veins on the wrist (green or olive, blue or purple, a mix),
  the metal that flatters (gold, silver, both), the natural hair color (seven, including "No hair, or skip
  it"), the eyes (five) and the contrast between hair, skin and eyes (little, somewhat, a lot). "See your
  palette" waits for all five, then saves `{ color_season }` through `saveProfile` and shows the result,
  announced; a failed save keeps the answers and shows `profile.error.*` in the button's notice. Retake keeps
  the saved season until a new one is saved. No animation of its own.
- **The season rule (`quiz.ts`, `seasonFor`):** three scores. Hue = 2·veins + 2·jewelry + hair + eyes (green and
  gold +1, blue and silver −1; platinum or ash hair −1, golden blond and red hair +1; blue or gray eyes −1, green
  and hazel +1), −6…6. Depth = 2·hair + eyes (platinum, ash and golden blond −1, dark brown and black +1; blue or
  gray eyes −1, dark brown +1), −3…3. Contrast: little −1, some 0, a lot +1.
  - **The family, the usual way:** contrast first, depth at medium contrast. Warm (hue > 0): spring with a lot of
    contrast, autumn with little; at some contrast, spring when light (depth < 0), else autumn. Cool (hue < 0):
    winter with a lot, summer with little; at some, winter when deep (depth > 0), else summer. Neutral (hue 0)
    takes its quadrant from both: a lot of contrast is winter unless light (then spring), little is summer unless
    deep (then autumn), and some contrast is winter when deep, spring when light, summer otherwise.
  - **The season within the family:** each family's three seasons stand for a trait (spring: bright, light, warm;
    summer: soft, light, cool; autumn: soft, deep, warm; winter: bright, deep, cool), scored on one scale: warm or
    cool 3·|hue|, light −4·depth, deep 4·depth, bright 6·contrast, soft −6·contrast. The strongest wins (ties:
    bright or soft, then light or deep, then warm or cool). A neutral undertone is never a warm or cool season.
  - **The spread:** of the 945 answer sets, warm autumn gets 137, warm spring 86, cool summer 85, light spring 80,
    soft summer 80, deep winter 74, bright winter 73, soft autumn 71, bright spring 70, light summer 64, deep
    autumn 63 and cool winter 62: each between 5 % and 15 %, which `quiz.test.ts` checks. All neutral answers are
    soft summer.
- **The selfie (`src/app/selfie.tsx`):** only when the build has the native `averageColors`
  (`colorSampling.ts`'s `canSampleColors()`; older builds get the quiz alone). "Start from a selfie" calls
  `openSelfie()` (`selfieSession.ts`, an in-memory hand-off like the photo editor's: a deep link to `/selfie`
  closes at once). The screen asks for the camera (denied: "Open settings" or "Answer the quiz yourself"),
  shows the front camera in a 3:4 viewfinder (`ratio="4:3"` on Android; iOS fills by cropping) with the oval
  guide (`OvalGuide.tsx`, decorative and hidden from screen readers), the hint (daylight, no glasses, head in
  the oval) and the privacy line. The shutter (no shutter animation) runs `captureSuggestions`
  (`selfieSampling.ts`): take the photo at JPEG 0.7, sample five regions, turn them into suggested answers,
  and delete the file in a `finally`, so a failed sampling, a Close or a back while it runs, and an unmount
  all still delete it. A double tap takes one photo. The suggestions fill only the questions still open
  (`fillUnanswered`: an answer the person already picked stays), each marked "Suggested from your selfie" until
  the person changes it; a selfie that suggested nothing says so, and one whose suggestions were all answered
  already says the answers stay.
- **Where it samples (`selfieFrame.ts`):** the oval is `{ x 0.2, y 0.17, width 0.6, height 0.62 }` of the
  viewfinder; inside it, the hair (`{0.36, 0.04, 0.28, 0.08}` of the oval), both eyes (`{0.26 and 0.60, 0.44,
  0.14, 0.06}`) and both cheeks (`{0.22 and 0.62, 0.60, 0.16, 0.10}`), mirror-symmetric so the front camera's
  mirroring changes nothing. `toPhotoRect` maps them onto the photo as the preview shows it: the whole photo,
  scaled to fit and centered (contain). On Android `ratio="4:3"` makes expo-camera's preview letterbox
  (`FIT_CENTER`), and with a 4:3 capture in the 3:4 viewfinder there's no bar at all; on iOS expo-camera crops
  the photo to the preview's shape, so the mapping is the identity. A rect over a bar maps outside the photo and
  the sampling clamps it. The two eyes and the two cheeks are averaged (a side with no usable pixel is left out).
- **The suggestion rules (`selfieRules.ts`):** each sample goes to CIE Lab (sRGB, D65). A saturated sample at a
  hue that skin (0°–100°, chroma 6 or more) or hair (10°–100°, chroma 20 or more) never has is a wall, a cap or
  a scarf in the oval, and is dropped: a blue cap suggests no hair and no contrast. Undertone from the
  cheeks' hue angle: 60° or more → green veins and gold, 45° or less → blue and silver, between (or a nearly
  gray sample, chroma under 6) → a mix and both. Hair by lightness: under 14 black, under 30 dark brown, then
  red when chroma ≥ 25, hue 10°–60° and L < 65, else under 52 brown, else golden blond when b ≥ 18 or platinum
  or ash. Eyes only when clear: b ≤ 4 with L ≥ 30 → blue or gray; else L at least 35 below the cheeks → dark
  brown; else no suggestion (the region mixes the iris, the white, lashes and skin). Contrast from hair and
  cheek lightness: 45 or more apart → a lot, 20 or less → little, else somewhat. A missing sample suggests
  nothing that needs it. Light skews every sample, which is why the answers, not the selfie, decide.

## Quota (`src/quota/`)

How many uses of each daily limit are left today (the AI ones, store links and polls), from `quota_status`
([`api.md`](api.md#rpcs)); the limits live on the server ([`database.md`](database.md#publicusage_counters)).

- `quotaClient.ts`: `fetchQuotaStatus(day)`, the caller's count, limit and reset instant per kind (a
  kind this version doesn't know is skipped; `QuotaKind` is the whole `quota_kind` enum, `poll` included).
- `quotaStore.ts`: one in-memory entry for the phone's local day, fetched in the background by any
  mounted reader and reused for 60 s (`QUOTA_TTL_MS`); a screen never waits on it. `noteQuotaUse`
  (from `aiClient.ts`'s `invoke`) marks it stale after each AI answer and, on a 429, shows that kind
  spent at once; it refetches when something is mounted, and once more if a use lands during a
  fetch. `ClosetProvider` notes an extraction that settled the same way (the upload queue spends
  photo readings without `invoke`), and the poll create screen a `poll` use after any answer but `network`
  (a request that never reached the server spent nothing). Each reader checks whether a read is due on mount, on every focus
  (the tabs stay mounted) and back in the foreground: a new local day, a use since, or an answer over
  a minute old reads again. `forgetQuota` (from `AuthProvider` on sign-out or another account) drops
  it and ignores a late answer. `useQuota(kind)` and `useQuotaStatus()` read it.
- `quotaRules.ts`: the kinds in Profile's order, `quotaLeft` (never under 0, for a limit the owner
  lowered under the day's count), `showQuotaLine` and `formatResetTime` (the phone's time zone).
- `QuotaLine.tsx`: an entry point's "3 of 10 left today", only for a kind with more than 3 a day
  (`LOW_QUOTA`) and 3 or fewer left, or with `always`, however many are left; "None left today. Resets at
  midnight." at 0 (or "Resets at {time}"
  when the server counted on the UTC day because the phone's date was over a day off); its label names the
  kind ("Stylist messages: …"). Under Today's occasion chips, under the rating, under For you's intro,
  above the stylist's input, on the buy check's start and result, on "Several from one photo"'s start, in the
  trip form, and, with `always`, under the poll create screen's intro ("4 of 5 left today"); a screen
  hides it while it shows its own over-quota message. Extraction has none: the upload queue spends
  it, not a tap.
- `QuotaSection.tsx`: Profile's "Daily uses" ("Usos diarios"): outfit suggestions, AI ratings, stylist messages,
  purchase checks, trip plans, For you ideas, photo readings, photo scans, store links, resale listings and polls,
  each kind the server answered for, with "{left} of {limit} left" ("Queda 1 de 5"
  in Spanish), then "They reset at midnight." (or "They reset at {time}." when the server counted on
  the UTC day) and the photo readings' own reset time (the next UTC midnight); "Checking
  today's uses…" while loading, "Couldn't load today's uses." with Try again on failure.

Every over-quota message ends "They reset at midnight." with no count (the limit lives on the server),
and the review screen's extraction note says the time from `resets_at`.

## Supabase client and storage (`src/lib/`)

- `supabase.ts`: SQLite-backed session storage, the request timeouts from `fetchWithTimeout.ts`
  (12 s, 45 s for functions, 60 s for uploads) and `readStoredSession`. It throws on a missing URL or
  anon key. `fetchWithTimeout.ts` also sends every GET with `Cache-Control: no-cache, no-store`, so Android's HTTP
  cache never answers one ([why](architecture.md#what-happens-when-something-fails)). Its flow type is
  `authFlow.ts`'s `AUTH_FLOW_TYPE`, PKCE, for
  [Sign in with Apple on Android](#sign-in-with-apple-on-android): the email flows send a code challenge too, and
  their 6-digit codes work all the same (`authFlow.ts` has no React Native import, so the integration suites' clients
  use it). Before the client exists, `webCrypto.ts` gives the engine `crypto.getRandomValues` and
  `crypto.subtle.digest` from `expo-crypto`: React Native has no WebCrypto, and auth-js would otherwise send a PKCE
  verifier as its own `plain` challenge ([why](red-team.md#sign-in-with-apple-on-android)). Only those two calls:
  auth-js's `getClaims`, which the app doesn't use, would need more.
- `database.types.ts`: generated by `pnpm db:types`.
- `requestResult.ts`: `runRequest` maps a write's outcome to `network` / `invalid` / `unknown`.
- `localDate.ts`: the device's calendar day, sent with each function call and used for the days
  Stats, Diary and Today show.
- `kv.ts`: the only `expo-sqlite/kv-store` caller; `kvGetJson` reads a stored JSON value through a
  type guard (null when absent, unreadable or of another shape). `kvKeys` lists every key for the deletion
  cleanup; once an account's data is dropped, `kvSet` refuses keys with its id as a segment until
  that account signs in again.
- `wordMatch.ts`: `normalizeWords` (lower case, no accents, letters and digits only, padded) and
  `hasPhrase` (whole words only), shared by dictation's and the calendar's keyword maps.
- `useOnResume.ts`: runs a callback on returning to the foreground and when the network comes back;
  the closet, the upload queue and the wear queue catch up through it.
- `e2eLaunch.ts`: `quietDevToastsForE2e` hides LogBox's toasts in a dev build Maestro launched: with
  `-e2e 1` on iOS, or from the `dressingroom://?e2e=1` link on Android.
- `publicAppConfig.ts`: `fetchPublicAppConfig` reads `public_app_config()`
  ([`database.md`](database.md#publicapp_config)): the captcha site key and the six feature flags.
  Like `min_app_version()` and `email_change_enabled()`, it isn't cached: whoever needs it reads it
  (the sign-in screens once per visit, the Saved segment's poll entry once per mount, `usePollsEnabled`). A failed read, a malformed answer, a flag that isn't exactly
  `true` and a site key of the wrong shape all read as off.
- `errorReport.ts`, `appVersion.ts`, `appUpdates.ts`, `minVersion.ts`: crash reports, the build's
  version, over-the-air updates and the minimum-version check (the two sections below). `links.ts`:
  the privacy policy per language, the contact address and the update page.

## Outfits (`src/outfits/`)

- `aiClient.ts`: `rateOutfit`, `fetchLuckyList` and `fetchForYou` with their `AiError` mapping
  ([`api.md`](api.md#how-the-app-maps-errors)). Its `invoke` (every AI function call) tells the quota
  cache about each answer ([Quota](#quota-srcquota)); a call that never reached the server tells it
  nothing.
- `outfitRepository.ts`: `logWear` (the idempotent `log_wear` RPC with a client wear id reused on
  retry), `saveOutfit` (with the score the rating showed, the name and the occasion) and `updateSavedOutfit` (`update_saved_outfit`,
  "Save changes"; a null name or occasion keeps the saved one). Rate's Save always opens its sheet:
  "Name (optional)" (40 characters) and Save, or, for an outfit adjusted from a saved one, "Save
  changes" / "Save as new" with "Leave it empty to keep its current name."; the rating's occasion is
  saved with it. A typed name stays after a failed save and clears after a saved one.
- `savedOutfits.ts`, `savedList.ts`, `storedSaved.ts` and `useSavedOutfits.ts`: the Saved list: `listSavedOutfits`
  (at most 200, newest first, with `name` and `occasion`), `renameSavedOutfit` (only `name` and
  `occasion`, only a saved outfit) and `deleteSavedOutfit` (only a saved outfit no wear points at);
  `savedList.ts`'s request-free rules (`SAVED_LIMIT`, `SAVED_NAME_MAX`, `outfitName`, `savedOccasions`,
  `filterSaved`); the last good list in kv `outfits.saved.v1.<userId>` (a copy stored before names
  reads them as null); and the hook that fetches it on focus, falls back to the stored copy, and
  `removeLocal`/`replaceLocal` after a delete or a rename.
- `outfitDisplay.ts`: the pieces' display order, `pieceLabel` ("Blusa · Negro") and Today's weather
  line.
- `today/`: Today's parts, which `src/app/(tabs)/index.tsx` composes around its state: `WeatherLine` (with
  `useProfileCity`), `CardHeader`, `LoadingCard`, `OfflineNote`, `Message`, `NotForMePanel` and `MoreIdeas`;
  `todayCopy.ts`'s `errorAction` (an error's way out) and `noOutfitCopy` (an empty list's sentence and action);
  and `todayStyles.ts`, the card, muted text and "Not for me" link styles the route shares with them.
- `buildSelection.ts`: Build's selection: one garment per slot, a one-piece and top/bottom exclude
  each other, one bag, hat or accessory, so a built outfit has at most five pieces against
  `rate-outfit`'s six; `canRate`, `selectionIds` and `retainSelection`. On the Build tab a pick in a
  required row moves on to the next empty one below it, and the disabled button names what's missing
  ("Pick shoes to rate"). Opened from the planner as `/build?planFor=<day>` (a day inside the
  planner's window; anything else rates as usual), Build says "Planning for Tue, Nov 24" with a
  Cancel, and its button becomes "Plan this outfit", which clears the param and pushes
  `/plan?day=&ids=`.
- `buildParams.ts`: Build's other links, checked before they touch the picks. **"Edit in Build"**
  (`buildLink`) on Today's card, a saved outfit, Planned for today, a planned day and the rating opens
  `/build?ids=…[&occasion=…][&saved=<saved outfit id>]&link=<stamp>`: each garment is placed in its
  slot (`prefillSelection`), an id that's malformed, gone or not available is left out with "1 piece
  isn't available, so it was left out.", the banner reads "Adjusting an outfit" or "Editing a saved
  outfit" with a Cancel, and the occasion shows as chips; the stamp makes a second tap on the same
  outfit start over. Rating it passes the occasion on, and with `saved` the rating's Save opens a
  sheet: "Save changes" to the saved outfit (a saved outfit gone meanwhile says to save it as new
  instead) or "Save as new". For you has no such link: its ideas are pieces to buy, not outfits.
  **A past day** (`/build?logFor=<day>`, from the Diary): the 30 days before today
  (`pastDays`, yesterday first; any other day is ignored) as a strip, every categorized garment still
  in the closet whatever its status (a donated one has left it), the occasion chips, and "Log this
  outfit", which logs the wear on that day through `log_wear` or the offline queue, keeps one wear id
  until it succeeds, and then opens the Diary on that day if the user is still on Build. Only one mode at a time: a past day, else
  an outfit to adjust, else a day to plan.
- `useStoredQuery.ts`: a function answer fetched one request at a time for the latest inputs and
  shown over its stored copy until this session has one (`offline` when the fetch couldn't
  connect); Today's list and For you are built on it.
- `useLuckyList.ts` and `storedLucky.ts`: Today's list with debounced closet-driven refetches, the
  last good list per occasion for the day in kv `today.lucky.<userId>`, and `useTodayOccasion`. Its day
  (`useLocalDay`) is re-read on returning to the foreground and at local midnight, so Today left open
  overnight moves to the new day.
  Today's occasion is the user's own choice, kept for the day in kv `today.occasion.<userId>.<date>` (a
  tap or dictation; `none` for chips cleared while the calendar is on, so its occasion doesn't come back
  that day; cleared with the calendar off, the key goes; the calendar's own occasion once the user wears,
  rates or edits its outfit), else [the calendar's](#the-calendar-srccalendar).
  Until the calendar's first read answers (3 s at most), the list neither shows its stored copy nor
  fetches, so it's fetched once, with that occasion, rather than without one first (a second `lucky`
  quota use and an outfit that flips).
  The list hides at once an outfit with a piece that's unavailable or out of suggestions
  (`isSuggestable`: only an explicit `suggest = false`, so a closet row cached by an older build
  without the field counts as on) or that was dismissed; `skip` and `dismiss` show the next one.
  A dismissal refetches only when fewer than 3 outfits are left; a piece turned off changes the
  closet fingerprint, so the list refetches 3 s later, and `lucky-list` answers from its cache
  minus those outfits.
  An outfit worn today stays listed though the wear sent its pieces to the laundry, and though the
  server's next list (drawn from available pieces only, fetched 3 s after the status change) leaves
  it out or answers `too_small`; such an outfit goes first, so Today keeps showing it with "Logged ✓"
  and its Undo. It's kept in memory only, so it stays until the app restarts or the occasion
  changes.
- `storedDismissed.ts`: the dismissed combinations on the device, in kv `outfits.dismissed.<userId>`
  (the latest 500), read through `useDismissed`, so a stored or older list never shows one again,
  also after a restart. Profile's restore clears it.
- `suggestionFeedback.ts`: Today's "Not for me". `dismissOutfit` stores the outfit's sorted ids in
  `dismissed_outfits` (a repeat is a no-op) and `stopSuggesting` sets a garment's `suggest` to
  false. For 5 seconds after either, Today offers Undo (`undismissOutfit`, `resumeSuggesting`) in
  the CTA notice slot. The garment detail's "Use in suggestions" switch turns a piece back on
  through `updateGarment`, and Profile's "Restore hidden suggestions" (`countDismissed`,
  `restoreDismissed`, after a confirm with the count) deletes every dismissed combination.
  `outfitIdentity.ts` is the shared outfit key.
- `useForYou.ts` and `storedForYou.ts`: For you's ideas in the app's language, fetched on focus one
  request at a time, with the last good answer per language in kv `forYou.ideas.<userId>`. An idea
  the closet now owns is hidden with the function's own rule (`unownedIdeas`, through `ownsArchetype`: a garment that isn't
  donated, of the same category and first color), so a stored answer shown offline or after the
  day's quota never offers what was just bought; the rating's "Missing something? Try: …" reads the
  stored answer through the same filter.
- `noOutfitCause.ts`: why Today's list is empty, from the closet with lucky-list's slot rules
  (`isCompleteOutfit`), donated and uncategorized garments never counting. The first that applies:
  no shoes (Today offers "Add a garment", the camera); no shoe available and in suggestions ("See
  your shoes"), unless a laundry day would make an outfit from the pieces in suggestions: then "What
  you'd wear today is in the laundry." with "Laundry day", also in place of `too_small`'s message when
  the server answered that (it counts available pieces only); no top-and-bottom pair and no dress at
  all ("Add a garment"); the pair or the dress
  lent, or in the laundry with lent pieces too ("See your tops", "See your bottoms" or "See your
  dresses"); what's
  available out of suggestions ("See pieces out of suggestions"). "Build your own" is the second button. With
  none of these the closet could make an outfit, so the day's rules or "Not for me" emptied the
  list: the usual message stays, with "Build your own" alone.
- `storeLinks.ts` also answers "Sell it"'s resale sites for the same region (`sellLinksFor`): CO and MX
  GoTrendier and Mercado Libre; AR, CL, PE, UY and EC Mercado Libre; BR Mercado Livre; ES, PT, FR, IT, DE
  and US Vinted; anywhere else none. Fixed public selling pages (GoTrendier's home: it has none), no tags.
- `storeLinks.ts` and `StoreSheet.tsx`: For you's "Search in stores" opens a sheet of the stores
  for the device's region (expo-localization's `regionCode`). `storeLinksFor(region, query,
  language)` is pure: CO Falabella, Mercado Libre and Google Shopping; MX and AR Mercado Libre and
  Google Shopping; CL Falabella, Mercado Libre and Google Shopping; PE Falabella and Mercado Libre;
  BR Mercado Livre; anywhere else (or no region) Google Shopping and Google, in the app language.
  Each URL is a fixed host with the idea's `searchQuery` URL-encoded (Mercado Libre's listing URLs
  join the words with hyphens), so nothing in the query changes where a link goes. There are no
  affiliate tags; `storeUrl` holds the one `NOTE:` where a tag would be appended. A store the
  browser refuses to open says so (`forYou.openFailed`).
- `wearQueue.ts`: "I'll wear it" offline. `logWearOrQueue` logs the wear or, on a network failure,
  queues it in kv `wear.queue.<userId>` and reports it logged; `flushWearQueue` sends the queue in
  order, one flush per user, only under that user's stored session, drops a wear the server refuses
  as `invalid` and stops at any other failure; `withQueuedWears` adds unsent wears to Stats and
  Diary. `WearQueueFlusher.tsx` flushes on mount, foreground and reconnect.
- `undoWindow.ts`: the app's one undo window (`useUndoWindowMs`: 5 s, 15 s with a screen reader), with no other
  app import, so the challenge hook can hold a let-go completion for it; `useWearLog.ts` re-exports it.
- `useWearLog.ts`: "I'll wear it" for Today and the rating screen: one wear at a time, one wear id
  per outfit until it succeeds, logged or queued, marked worn, announced, and the failed or queued
  note kept with the outfit it was for. A logged wear is announced with "Undo available", and for 5
  seconds after (15 with a screen reader on) `undo` takes it back: out of the queue if it's still
  there, else `deleteWear` (the trigger lowers the counts), then `unmarkWornToday` and a closet
  refresh. A failed undo, including one whose wear a flush is still sending (no row to delete yet),
  says "Couldn't undo" and offers Undo again for a new window. A logged or queued wear also makes the
  reminder prompt due ([the daily reminder](#the-daily-reminder-srcreminder)).
- `wornToday.ts`: `useWornToday`, the outfits logged today in kv `outfit.worn.<userId>`, shared by
  Today and the rating screen; Diary's Delete and the undo call `unmarkWornToday`. Its `wornPieces`
  (also on `WearLog`) are the pieces of today's worn outfits: `wearableToday` counts them wearable
  though a wear sent them to the laundry, so Planned for today and a saved outfit keep "Logged ✓".
- `ShareCard.tsx`, `ShareOutfitSheet.tsx`, `ShareImageSheet.tsx` and `shareOutfit.ts`: "Share" on the rating result (the
  header's share icon) and on Today's card opens a sheet with the card the outfit is shared as: the
  pieces' thumbnails (each as saved: cut out, or with the background it kept) stacked as a look on a light
  background, the score when known, and a
  small "Dressing Room" footer. `ShareImageSheet` is the sheet for any card shared as an image ([the recap](#the-recap)
  uses it too). The card scrolls inside it, and the capture targets the view around the card,
  not the scroll viewport, so a tall look is captured whole. "Share image" is enabled once
  every thumbnail has loaded or failed (or after `IMAGE_WAIT_MS`, 3 s), so a capture never shares an
  empty card; the wait starts over each time the sheet opens. It calls `shareOutfitImage`, which checks
  `Sharing.isAvailableAsync()`, captures the card with `react-native-view-shot`'s `captureRef`
  (`format: 'png'`, `result: 'tmpfile'`) and opens `Sharing.shareAsync(uri, { mimeType: 'image/png',
  UTI: 'public.png' })`, then `releaseCapture(uri)` deletes the temporary PNG; it never throws, so a capture or share-sheet failure (or no sharing on the
  device) stays in the sheet as an announced message. The captured view has `collapsable={false}` so
  Android keeps it for the capture. `react-native-view-shot` is a native module (added with
  `pnpm expo install`; a new build is needed). Its `react-native` export is the raw `.tsx` source,
  which fails this repo's strict compiler flags, so `tsconfig.json`'s `paths` points the package at
  its compiled `lib/index`: TypeScript reads `lib/index.d.ts`, and Metro (which honors the same
  `paths`) bundles `lib/index.js`. Drop that entry once the package's source passes the flags.
- `OutfitStack.tsx`, `ScoreRing.tsx` (the number and arc count up to the score, or show it at once
  with Reduce Motion; the rating screen adds a success haptic as the result arrives), and `types.ts`
  (the functions' response types, re-exported from their `handler.ts`).

## The planner (`src/planner/`)

One outfit per day, from today to 13 days ahead. A plan is never a wear: only Today's "I'll wear it"
on it logs one. Server side: `planned_outfits` and `plan_outfit`
([`database.md`](database.md#planning-an-outfit)).

- `plannedOutfits.ts`: `listPlans(from, to)` (by day; throws on failure), `planOutfit` (the RPC,
  answering the stored plan; its own refusals are `invalid`) and `removePlan` (a plan already gone
  counts as removed).
- `planCache.ts`: the plans on the device in kv `plans.v1.<userId>`, read through `usePlans` (a
  `useSyncExternalStore` over the stored text, so every reader follows a write), `planFor`,
  `planDays(today)` (the 14 days) and `formatPlanDay` ("Tue, Nov 24" / "mar, 24 nov"). It loads
  no Supabase client, so the reminder and Build can read it anywhere.
- `planStore.ts`: `refreshPlans` (the window from the server into the cache; a failure keeps the
  cache), `savePlan` and `deletePlan` (the server first, then the cache, so a failed write never
  shows as planned).
- `PlanDayStrip.tsx`: the 14 days as day chips (a radio group), a dot under each planned day.
- `PlannedTodayCard.tsx`: Today's "Planned for today", above the occasion chips: the plan's pieces
  still in the closet and available (`wearablePieces`), "Some pieces aren't available" when they no
  longer make a complete outfit, and its own 48 pt "I'll wear it" through Today's `useWearLog` (the
  plan's occasion, no score), with its error, queued note and Undo inside the card, so Today's
  anchored button stays the lucky outfit's. Today refreshes the plans on focus and, under the lucky
  card, shows "More ideas": a caption heading and four wrapped pill links, "Ask your stylist",
  "Should I buy it?", "Plan ahead" and "Pack for a trip". Below the card, so the day's outfit stays
  first and keeps its place (the row replaced the two plan links in the same spot); each pill is a
  44 pt button and wraps whole at large text.
- `src/app/plan.tsx`: the day strip, the chosen day's plan (with Remove) or "Nothing planned for
  …", then "Choose an outfit": "Build one" (`/build?planFor=`), and Saved (the Saved list) or
  Suggestions (`storedLuckyOutfits`: every outfit stored for today across occasions, with its
  list's occasion) as cards with "Use this outfit". Only outfits whose pieces are still in the
  closet and complete are offered; a link's ids are checked the same way. The anchored "Plan for
  Tue, Nov 24" saves; a failed save stays in its notice. Offline, the cached plans with a note.
- Account privacy: `forgetAccountOnDevice` clears `plans.v1.<id>` with the other per-user keys, and
  an explicit sign-out drops it as a display cache.

## Trips (`src/trips/`)

"Pack for a trip" plans a trip's outfits with `trip-plan` ([`api.md`](api.md#trip-plan),
[`ai.md`](ai.md#trip-packing)), which calls no model. Nothing is stored for the user until Save.

- `tripResponse.ts`: `isTripResponse`, the shape check for the function's answer and for a saved
  trip's snapshot (pure, so `savedTrips.ts` loads no kv).
- `tripClient.ts`: `planTripRequest({ city, start, end, occasion, language, date })` through
  `aiClient.ts`'s shared `invoke`, so a 404 (`city_not_found`) is `not_found`, 429 `over_quota`, 503
  `unavailable`.
- `savedTrips.ts`: `listSavedTrips` (the newest 50, dropping a snapshot this version can't read),
  `saveTrip` (the trip and its snapshot) and `deleteSavedTrip`.
- `tripChecks.ts`: the packing list's check-offs in kv `trip.checks.<userId>`, one entry per trip
  keyed by `tripKey` (the city lowercased with its spaces collapsed, the dates and the occasion, so
  planning the same trip again or opening it from Saved keeps them), the latest 20 trips kept;
  `useTripChecks` follows every toggle. Account deletion clears the key, and an explicit sign-out
  drops it with the display caches, so the next person on a shared phone doesn't see it.
- `src/app/trip.tsx`: the city field with the dictation mic (the transcript replaces the field), a
  60-day start strip (`PlanDayStrip`), 1–10 days, an optional occasion, and "Plan my packing" with
  the app language and the local day. The answer shows each day (its date, the weather line or
  "Forecast unavailable", its outfit or "Nothing in your closet fits…") and the packing list by slot
  ("Tops · 2"), each piece a checkbox row "Jeans · Blue, worn 2 days". "Save trip" writes
  `saved_trips` (then "Saved ✓"), "New trip" goes back to the form, which lists the saved trips
  (open shows the snapshot without a call; Delete). Errors: an unknown city, the 5-a-day quota,
  the geocoder down, offline; a closet without a required slot says what to add.

## Should I buy it? (`src/buyCheck/`)

A photo of a piece the user is thinking of buying, compared with their closet by `buy-check`
([`api.md`](api.md#buy-check), [`ai.md`](ai.md#should-i-buy-it)). Nothing is kept, not the photo and not the
answer, unless the user saves it to the [wishlist](#wishlist-srcwishlist).

- `buyCheckClient.ts`: `checkPurchase({ image, date, language })` sends the base64 WebP with
  `mediaType: 'image/webp'` through `aiClient.ts`'s shared `invoke`, so 429 is `over_quota` and 503
  `unavailable`; `isBuyCheckResponse` checks the answer (catalog category and colors, at most 3
  duplicate ids, a whole non-negative count, a known verdict). `recheckWishlistItem({ id, date, language })`
  checks a saved item again by its id.
- `useBuyCheck.ts`: the flow. "Take a photo" asks for the camera, then opens `expo-image-picker`'s
  camera for one shot (not the burst camera, which feeds the upload queue); "From gallery" picks one
  photo. `prepareCheckPhoto` resizes it on the device, then `checkPurchase` sends it with the local
  day and the app's language. "Try again" resends the prepared photo without picking again (another
  of the day's checks); "Add to my closet" hands the original photo to the upload queue once, like a
  gallery import, and shows "Added" only when `enqueue` reports it queued (a failed copy is
  alerted); "Check another" forgets both. The picker's copy (a shot or a gallery pick) lives in the app's
  cache, so it's deleted on "Check another", on leaving the screen and after a failed decode (the queue has
  its own copy once added); a gallery original handed back as it is never is
  ([`photoCache.ts`](#photo-copies-in-the-cache)).
- `buyCheckIntro.ts`: `useBuyCheckIntro`, the one-time "It tells you whether a piece adds new outfits
  or repeats one you already have." above the intro on an account's first open (kv
  `buyCheckIntro.<userId>`, marked seen on that open, shown for that whole visit).
- `src/app/buy-check.tsx`: the intro and the privacy line ("The app keeps the photo only
  if you save it to your wishlist; Anthropic handles it under its own retention rules.") and "See your wishlist", then the result card: the verdict as a sentence ("This would open
  12 new outfits", "You already have something very similar", "Think it over before buying"), what
  the item looks like, the new-outfit count, and "Similar in your closet" with each duplicate's
  thumbnail opening its garment (a duplicate deleted since is left out). A photo that isn't clothing,
  the 5-a-day quota (no retry), offline, the AI unavailable and a photo the device can't decode each
  have their own line.
- "Save to wishlist" under a result opens `SaveWishlistSheet` and calls `useBuyCheck`'s `save`.
- For you's header carries the "Should I buy it?" button, in every state of the ideas.

## Wishlist (`src/wishlist/`)

Checked pieces the user saved, on their own screen (`src/app/wishlist.tsx`), opened from "Should I buy it?":
every item comes from a check and its main action is another one, while the closet's segments hold owned
pieces and Profile holds settings. Table: [`database.md`](database.md#publicwishlist_items).

- `SaveWishlistSheet.tsx`: an optional price and currency, brand and note (200 characters).
- `wishlistRepository.ts`: `saveWishlistItem` counts first (a full list of 200 is said before any upload),
  uploads the two photos, then inserts the row. The id stays the same across retries of one check. When the insert
  fails or finds the row already there, it looks the row up: with the same price, brand and note it's saved (only
  the answer was lost); with older ones it's updated, so "Saved" always means what the user typed last; with no row
  the photos are removed, and a refusal is counted again to tell a list another phone filled from a bad value.
  `removeWishlistItem` takes the photos first, then the row.
- `pendingSaves.ts`: kv `wishlistPending.<userId>`, the ids whose save has no known end. An id is recorded before
  its photos are uploaded and cleared once the row is there or the photos are gone; offline, or with the app killed,
  it stays. The next wishlist visit or successful save looks each one up (`sweepPendingSaves`) and removes photos
  with no row; a failed lookup keeps the record. Saves and sweeps run one at a time, so a sweep never takes away
  photos still being saved.
- `useWishlist.ts`: the list (newest first, thumbnails signed for an hour) and one action at a time. An error shows on
  its item's card. What's about a piece with no card left (added to the closet, or removed on another phone) is
  pinned under the list. **Check again** shows the new result. **I bought it** downloads the full
  photo (`wishlistPhoto.ts`), hands it to the upload queue with the item's price, brand and attributes
  (`boughtDetails.ts`; the note stays behind, it's about the decision), then removes the item; with no photo to sign
  it checks whether the item is still there, and drops it when it isn't. **Remove** asks
  first.
- `boughtItems.ts`: kv `wishlistBought.<userId>`, the items already in the queue whose removal failed. They offer
  only Remove, also after reopening the app, so a piece is never added twice.

## Resale (`src/resale/`)

"Sell it" (`src/app/sell/[id].tsx`): a listing Claude drafts and the user edits and posts.

- `resaleClient.ts`: `draftListing({ garmentId, date, language })`, only on "Write the listing" (each call spends
  one of the day's 10). `useResaleDraft.ts` keeps the draft on the screen; nothing stores it.
- `listingText.ts`: the title (with the brand in front when both fit 60 characters), Claude's two lines, the
  size and brand when the garment has them, and "Condition: [describe it]" for the user to fill in.
- `resalePrice.ts`: 30 to 50% of the stored price in its own currency, each end rounded to two significant
  figures. Shown beside the text, not in it; without a price, or with 0, the screen says there's none to suggest.
- "Share or copy" opens the system share sheet (React Native's `Share`) with the edited text: it holds WhatsApp
  and Copy, so no clipboard module is needed. Below, the country's resale sites (`sellLinksFor`) open in the
  browser; where none is known, sharing is all there is.
- "Mark as sold" asks, then writes `{ status: 'donated', sold: true }` ([`database.md`](database.md#a-sold-garment)).

## Add from a store link (`src/linkImport/`)

A product page's photo, price, brand and name, read by `import-link` ([`api.md`](api.md#import-link))
and added through the same upload queue as any photo, so the cut-out and Claude's attribute reading
run exactly as for a picked photo.

- `linkImportClient.ts`: `importLink({ url, date })` through `aiClient.ts`'s shared `invoke` (429 is
  `over_quota`, and the answer notes a `link_import` use); `isImportLinkResponse` checks every field
  against the server's caps (name 120, brand 60, color 40, a price only with its ISO currency, an https
  source, a JPEG, PNG or WebP image of at most 5 MB as base64, a known failure reason).
- `useLinkImport.ts`: the flow. The first `http(s)://` link in the field or the shared text
  (`firstLink`, trailing punctuation dropped) is checked on the phone with the server's own
  `checkLink`, so text that isn't a link ("Paste a link that starts with https://.") and an http,
  IP, odd-port or internal link ("That link can't be opened…") spend no use and no round trip. The
  answer's image is written to the cache (`linkPhoto.ts`) and deleted on "Another link", on leaving,
  or once the queue has its copy.
- `productDetails.ts`: what the new garment is prefilled with: the price with its currency, the brand,
  and the product's name (plus " · {color}") in `notes`, since garments have no name column. The link
  itself is never kept.
- `src/app/add-link.tsx`: the intro, the "Product link" field, the privacy line ("Dressing Room's
  server reads the page and doesn't keep it.") and the `link_import` quota line; then the photo, name
  (or "No name on the page"), brand and price, with "Add to closet" (back to the closet, the photo
  uploading) and "Another link". Every failure (blocked, unreachable, timeout, not a page, too large,
  no product, no image, offline, over today's 20, a photo the phone couldn't save) has its own line
  and "Use a screenshot instead", which opens the cropping picker and queues the screenshot with
  whatever the page did say ("Your screenshot keeps the price and brand found."). Try again resends
  the link, except over the quota; after a bad link the secondary button is Find it again.
- Opened by the share sheet (the text held by `src/share/heldShare.ts`, never a route param), it fills
  the field with the shared link and waits for "Find it": another app never spends a use or starts a
  fetch. A share with no link says "That share has no link in it." at once, with no request. A late
  answer for a screen that's gone, or for a link replaced since, is dropped and its photo never kept,
  and a second tap on "Add to closet" adds nothing more.

## The share sheet (`src/share/`)

Android only: sharing a link or an image from another app (a browser, a store's app, the gallery) to
Dressing Room opens the add flow. iOS has no share extension yet ([`native-config.md`](native-config.md#share-sheet)).

- `incomingShare.ts`: `takeIncomingShare()` asks `modules/share-intent` for the pending share once and
  checks it (a non-blank text cut to 2,000 characters, or an image as a `file://` copy in the cache);
  `addShareListener` follows the module's `onShare` for a share that reaches the running app. Without
  the module (iOS, Expo Go, an older APK) there is never a share.
- `heldShare.ts`: the taken share, held in memory until its screen takes it once (`takeHeldText`,
  `takeHeldImage`); a newer share replaces it, deleting a replaced image's copy. Never a route param, so
  a deep link to either screen starts nothing.
- `ShareIntentSync.tsx`: mounted inside the upload queue while signed in and onboarded. It reads the
  module once across mounts (a remount mid-read gets the same share), reads again when a share is
  announced mid-read, holds it, and pushes `/add-link` for a text or `/add-shared` for an image. A share made while signed out waits, in the module or held,
  until then.
- `src/app/add-shared.tsx`: the shared photo's preview with "Add to closet" (queued like a gallery
  pick, its copy deleted, back to the closet) and Cancel; leaving without adding deletes the copy, and
  a copy the queue couldn't take (already alerted) stays for another try. Opened with nothing held, it
  says "There's no shared photo to add." Nothing shared ever uploads without that tap, and a shared
  link waits for "Find it", then for "Add to closet".

## Ask your stylist (`src/stylist/`)

A chat with Claude about the user's own closet, typed or dictated, through `stylist`
([`api.md`](api.md#stylist), [`ai.md`](ai.md#ask-your-stylist)). The conversation lives in memory
only: leaving the screen or "New chat" forgets it, and the server keeps nothing either.

- `stylistClient.ts`: `askStylist({ messages, date, language })` through `aiClient.ts`'s shared
  `invoke` (429 `over_quota`, 503 `unavailable`); `isStylistResponse` checks the answer (a reply of
  1–500 characters, an outfit of 1–6 uuids or none); `historyForRequest` sends the newest turns that
  fit the function's limits (12 turns, 4,000 characters) and starts with the user's.
- `useStylist.ts`: the messages, one send at a time (a ref locks a double tap); a failure keeps the
  user's message and "Try again" resends the same history; "New chat" clears it and drops a late
  answer for the old conversation. Over the quota stays over after "New chat".
- `src/app/stylist.tsx`: the intro, the privacy line ("Your messages and a summary of your closet go
  to Anthropic to answer them. The app and its server don't store them; Anthropic applies its own
  retention rules."), a "Speak replies" switch, the chat (empty, "Try asking" with four example
  questions as buttons, localized, which send that question as the user's message), and an input bar with the field (500
  characters), a mic ("Dictate a message", whose transcript fills or extends the field; a problem
  such as nothing heard shows above it) and Send.
  Each reply has a Listen button; with "Speak replies" on, a reply that arrives then reads itself
  once (`ListenButton`'s `autoPlay`), except one that arrives while dictation is listening (skipped,
  not read later); starting dictation or turning the switch off stops it. Each new reply is
  announced to VoiceOver (`announceForAccessibility`) unless it's being read aloud, and its text is a
  polite live region for TalkBack. A reply carrying an outfit
  shows its pieces still in the closet as an `OutfitStack`, with "Rate it" (`/rate?ids=…`) and
  "I'll wear it" (`useWearLog`, on the local day). Over the quota the field and Send are disabled
  with "You've used today's 20 messages. Come back tomorrow."; offline, unavailable and unknown
  failures have their own line and "Try again".
- For you's header carries the "Ask your stylist" button next to "Should I buy it?".

## The daily reminder (`src/reminder/`)

A local notification at a time the user picks, inviting them to open Today. No server, no push
token (the server's notices are [Notifications from the app](#notifications-from-the-app-srcpush)):
the phone schedules it and shows it at its own wall clock, so it follows the local time zone when the
user travels.

- `reminderStore.ts`: the settings on this device, per account, in kv `reminder.<userId>`:
  `{ enabled, hour, minute, notificationId, language }`, off at 07:30 by default. The key's
  `<name>.<id>` shape lets account deletion clear and refuse it. `writeReminder` notifies
  `useReminderSettings`, so Profile's switch follows a background write (a failed re-schedule
  turns it off there too).
- `dailyReminder.ts`: `turnOnReminder` creates the Android `daily-reminder` channel (Android 13
  shows no permission prompt without one), asks for notification permission only when the system
  still can (iOS provisional counts as allowed), then schedules one notification with a `DAILY`
  trigger (`hour`, `minute`, the channel), "Your outfit for today is ready" / "Tu outfit de hoy
  está listo" in the app language, and `data: { kind: 'dailyReminder', url: '/' }`; it answers
  `on`, `denied` or `failed`. Before scheduling, `scheduleReminder` (a new time or language)
  cancels the stored id and every scheduled notification whose `data.kind` is `dailyReminder`
  (`getAllScheduledNotificationsAsync`), so one the kv lost track of can't keep firing; it schedules
  nothing for an account whose kv is refused (a deletion). Every change runs after the previous one,
  so two quick changes never leave two notifications; a failure part way sweeps what it scheduled. `turnOffReminder` cancels the same way and
  keeps the time; `forgetReminder` reads the id synchronously and cancels in that same queue, for
  the deletion, so a re-schedule already waiting can't outlive it. `isReminderCurrent` asks the
  OS whether it still holds the notes the settings and plans call for (a backup restore or an OS
  purge can drop them).
  `presentRemindersInForeground` (the root layout's module scope) shows a reminder that arrives
  with the app open, silently.
- `ReminderSection.tsx`: Profile's "Daily reminder" card: the switch, the time (Intl's `7:30 AM` /
  `7:30 a. m.`) opening a sheet of hour and 5-minute chips with Done, and on a denial the reason with
  an "Open settings" link (`src/ui/OpenSettingsLink.tsx`, `Linking.openSettings`). A time picked
  while off is only stored.
- `reminderPrompt.ts` and `ReminderPromptCard.tsx`: Today's one-time "Want a daily reminder?".
  The first logged or queued wear stores kv `reminderPrompt.<userId> = due`, only when neither that
  key nor the reminder's own settings (`reminder.<userId>`) exist: stored settings mean Profile's
  switch or time was used, so the choice was already seen. Profile's switch, on or off, also stores
  `asked`. Today shows the card while it's `due` and the reminder still off.
  "Yes" and "Not now" store `asked` at the tap, before the permission prompt, so a kill during it
  never asks again. "Yes" is Profile's `turnOnReminder` at the stored time (07:30 unless changed);
  a denial or a failure shows Profile's message, with "Open settings" for a denial, until closed.
- `DailyReminderSync.tsx`, mounted in the signed-in, onboarded tree: a tap on the reminder (the
  launch tap from `getLastNotificationResponse`, or one while the app runs) navigates to Today and
  clears the response; it hands `setReminderPlans` each planned day's pieces still in the closet,
  as text in the app language, and re-schedules an enabled reminder when the app language changed,
  or when the OS no longer holds what the plans call for (`isReminderCurrent`, checked again when
  the plans' text changes and on returning to the foreground; an iOS backup restore or an OS purge
  keeps the kv's "on").
- Planned days: with no plan in the next seven firings (from today while today's time is ahead,
  else from tomorrow) the reminder is the one `DAILY` notification above. With one, it is seven
  `WEEKLY` notifications, one per weekday at the same time, each tagged `dailyReminder` with its
  `weekday` in `data` (null on the daily one). The kv keeps every id (`notificationId` and
  `otherIds`), so a cancel reaches them all even when the OS listing fails, and `isReminderCurrent`
  compares each held note's weekday and text with the wanted ones, so a plan moved to another day
  is re-scheduled: the planned days say "You planned:
  Blouse · White, Jeans · Blue." / "Planeaste: …", the rest the usual text. A weekly note keeps its
  plan text a week later only if the app never opens in between (the `NOTE:` in `dailyReminder.ts`).
- Turning off on the way out: `AuthProvider` turns the reminder off for the account whose session
  ended (any `SIGNED_OUT`, so the next person on the phone never gets it), keeping the time;
  `forgetAccountOnDevice` refuses the account's kv, then queues `forgetReminder` before removing
  the keys.

## The calendar (`src/calendar/`)

Opt-in from Profile's "Use my calendar": Today's occasion is filled in from today's events, read on the
phone. Only the derived occasion leaves the phone, in the requests a tapped chip would send (`lucky-list`,
the wear, the rating); event titles, times and calendar names are never stored, logged or reported. The
native side (the plugin, the strings, the blocked write permission): [`native-config.md`](native-config.md#calendar).

- `occasionFromEvents.ts`: `occasionFromEvents(events, day)`, pure. An event counts for the local day it
  overlaps; an all-day one by its own date, read in UTC when it starts at a UTC midnight (Android stores
  them so) and in local time otherwise (iOS), so in Bogotá tomorrow's all-day wedding, which starts at
  19:00 today, isn't today's. Each title is matched against both languages' keywords (a calendar's titles
  don't follow the app's language) with `wordMatch.ts`:
  - a title that says the event was canceled ("Canceled: …", "Cancelado: …") counts for nothing;
  - so do a personal appointment ("doctor", "dentist", "cita médica", "dermatólogo", "EPS", "terapia",
    "examen de sangre") and someone else's plans ("kids", "school pickup", "niños", "hijo", "recoger"):
    "Kids soccer" is the child's sport, not the user's;
  - day-off words ("vacation", "holiday", "day off", "OOO", "out of office", "vacaciones", "festivo",
    "día libre") are taken out of the title before the rules, so "Holiday party" is a party and "Out of
    office" never the office;
  - then specific phrases ("office party", "fiesta de la oficina": going out), then the first match in the
    order sport, event, office, university, going out, home, as dictation reads them ("salir a correr" is
    sport, "clase de yoga" sport, "fiesta en casa" going out, "work from home" the office). There's no bare
    "event" or "cita" (an "event planning meeting" is work, and a "cita" is any appointment in Latin
    America: "cita romántica" is going out), no "school" or "colegio" (a school run isn't university), and
    no "memorial" (Memorial Day);
  - a title left with only day-off words marks the day off when it's all-day or covers at least half of
    08:00–18:00, which turns the work-hours guess off; a 30-minute "Vacation planning" doesn't;
  - a timed event that matches nothing (and isn't a bare "cita" or "appointment"), on a weekday between
    08:00 and 18:00, means the office.

  The day's occasion is the first found in the order event, office, university, going out, sport, home:
  the most demanding thing to dress for wins, and home is the weakest signal. No events or no match is null.
- `calendarAccess.ts`: `hasCalendarAccess()` (never prompts) and `askCalendarAccess()` (asks only while the
  system still can). Android checks and asks `READ_CALENDAR` alone through React Native's
  `PermissionsAndroid`, since expo-calendar's own permission calls pair it with the blocked
  `WRITE_CALENDAR` and so never report granted; iOS uses expo-calendar's full access. Any error is no access.
- `readCalendar.ts`: `calendarOccasion(day)`: without access it reads nothing; otherwise the event
  calendars (`getCalendars(EntityTypes.EVENT)`, Android's hidden ones left out) and their events from
  local midnight to the next (`listEvents`), canceled ones dropped (iOS reports `cancelled`, Android
  `canceled`), through `occasionFromEvents`. Any
  error is null and goes nowhere: no log and no crash report, since an error's text could carry a title.
- `calendarSetting.ts`: the switch, per account on this device in kv `calendarOccasion.<userId>` (`on`,
  or no key), read through `useCalendarSetting`, which every reader follows. Its `<name>.<id>` shape lets
  account deletion clear it; sign-out keeps it, like the reminder's time.
- `useCalendarOccasion.ts`: with the switch on (and no choice made for the day), reads on mount, on a new
  account or day and back in the foreground (an event added, access granted in Settings), keeping the
  earlier answer meanwhile. `settled` turns true at the first answer or after 3 s
  (`CALENDAR_READ_TIMEOUT_MS`); a later answer still lands, and Today then fetches for it.
- `CalendarSection.tsx`: Profile's card after the daily reminder: the switch, with a note that the
  events are read on the phone and never leave it, and that the user's own pick always wins. Turning it
  on asks for access then; a refusal keeps it off and says "Calendar access is off for Dressing Room.
  Turn it on in Settings to fill in the occasion." with "Open settings"; back from Settings with access
  allowed, the message goes and the switch waits, off, for the user. On but with access revoked later
  (checked on mount and back in the foreground), it stays on with the same message, and Today quietly
  goes manual.
- On Today, a chip the calendar filled has "From your calendar. Tap another to change it." under the
  chip row, a polite live region; on iOS the pick is announced ("Office, from your calendar") once per
  account and day. A tap, dictation or clearing the chip is the user's choice for the rest of the day, and
  so is the calendar's occasion once the user wears, rates or edits the outfit shown under it, so a later
  calendar read can't swap the list (and the outfit just worn) from under them
  ([Outfits](#outfits-srcoutfits)).

## Home-screen widget (`src/widget/`)

Android only: a 4×2 home-screen widget with today's outfit, built on `expo-widgets` (Glance) and laid out with
`@expo/ui`'s Jetpack Compose components. The app pushes what it shows: Android has no widget timeline and never
asks the app for an update. The native side: [`native-config.md`](native-config.md#home-screen-widget).

- `OutfitWidget.android.tsx`: the layout, a `'widget'` function that Babel turns into a string and the widget's
  own Hermes runtime evaluates, so it may use nothing declared outside its body: colors, font sizes, copy and
  photos all come in its props. It shows the title, a line with the short day and the weather, and a row of up
  to four 48 dp tiles, 6 dp apart, with 10 dp of padding: 230×108 dp, inside the 250×110 dp minimum a launcher on
  Android 11 or earlier may grant (`SizeMode.Exact` clips whatever doesn't fit). In a larger cell (a Pixel 9's 4×2
  is about 360×223 dp) the block sits centered: `expo-widgets`' converter maps no `weight` or `aspectRatio`, so the
  tiles can't grow into the space, only the frame fills it. Each tile has its copy on
  `thumbFill`, or, for a piece without one, the piece's name, so TalkBack reads every piece. Drawn on a later
  local day than its snapshot (Android redraws it without the app: a reboot, a launcher restart), the line reads
  "Mon, Dec 14 · Open for today's" and the photos dim. The empty state is one line, "Open Dressing Room" /
  "Abrir Dressing Room", or the app's name alone before the app first writes. A tap anywhere opens
  `dressingroom://`, Today, through `@expo/ui`'s `openURL` modifier. Right after a force stop (Settings → Force
  stop) the first tap only restarts the app's process, inside Glance, and the second opens Today.
- Its colors are `theme.ts`'s `widgetPalettes`, both schemes, picked by the phone's scheme each time it's drawn.
  Android doesn't redraw a widget when the theme changes, so it keeps the old scheme until the app's next write
  (the next return to the foreground) or the next redraw.
- `widgetProps.ts`: the props' type, `WIDGET_URL` and the initial props. The build-time layout registry bundles
  it with the layout, so it imports only the theme.
- `widgetSnapshot.ts`: `outfitSnapshot` and `emptySnapshot` build the props in the app language: "Today's
  outfit" / "Tu outfit de hoy", "Wearing today" / "Hoy te pones" once worn, the day in `Intl`'s short form
  ("Mon, Dec 14" / "Lun, 14 dic") and the weather as Today writes it ("24 °C, sunny"); the first four pieces in
  slot order, each named as Today names it, for a screen reader.
- `outfitWidgetStore.android.ts` loads the widget's native side (the layout module and `expo-widgets`) on first
  use, with a `require` inside a try, never at import: the root layout imports the store, so a native module that
  fails to load (a dev client built before the widget, a broken build) leaves the store doing nothing instead of
  stopping the launch.
  - `armOutfitWidget(userId)`, at each sign-in, names the account whose outfit may show; a publish for any other
    account is dropped, before it starts and again before it writes.
  - `publishOutfitWidget` copies each shown piece's thumbnail to
    `<widgetsDirectory>/outfit/<garment id>-<photo_version>.webp` (an existing copy is kept, so a write on each
    foreground downloads nothing new; a download lands as `.part` and is renamed when whole), calls
    `updateSnapshot`, and only if that worked deletes the copies the widget no longer shows (the stored props
    still point at the old ones otherwise). A piece with no signed URL, or whose download fails, gets its name
    instead; the next write, on a foreground or a reconnect, tries again. No piece at all writes the empty state.
  - `clearOutfitWidget` disarms, writes the empty state in `appLocale()`'s language at once, without waiting for
    a download in flight, and queues the folder's deletion. It bumps a counter, so a publish still downloading
    writes nothing when its downloads land, and the queued deletion removes what it copied.
  - Calls run one after another, and none throws. The `outfitWidgetStore.ts` twin, which every other platform
    loads, does nothing and never loads `expo-widgets`.
- `useOutfitWidget.ts`, called by Today while signed in: publishes the outfit worn from today's list
  (`useWearLog`'s `isLogged`), else the day's last wear when the list doesn't hold it (`lastWorn`: another
  occasion's list, a wear from the rating), else today's plan (worn once its own "I'll wear it" is logged), else
  the list's first; again when that outfit, its worn state, a piece's photo version, a thumbnail's arrival, the weather, the
  day or the app language changes (a re-signed URL changes nothing); and on every return to the foreground and
  every reconnect (`useOnResume`). "Another" doesn't change it. A list that settled with no outfit (`ready` with
  every outfit hidden, or `too_small`) and no plan writes the empty state, which also drops the copies of pieces
  deleted, washed or sold since; while the list loads or fails, the last snapshot stays and goes stale.
- Clearing: `AuthProvider` clears it whenever a session ends (Sign out, a session ended elsewhere, a deletion's
  local sign-out, a signed-out launch) and when another account signs in with no sign-out between, then arms
  the new account; `forgetDeviceFiles` clears it again after a confirmed deletion. Not `forgetAccountOnDevice`,
  which also drops other, inactive accounts' data while someone else is signed in.
- Privacy: on Android, Profile's Privacy card says the widget shows outfit photos on the home screen and that
  signing out clears it. The widget picker's description says so too, in English only: the plugin writes one
  string.

## Notifications from the app (`src/push/`)

Two notices the server sends through Expo's push service, both off until turned on in Profile:
"Garments ready to review" / "Prendas listas para revisar" (once a batch of uploads is done, at most
once an hour) and "Weekly summary" / "Resumen semanal" (Sundays: the outfits logged that week and the
pieces unused for 6 months). What the server does: [`api.md`](api.md#extract-attributes),
[`api.md`](api.md#weekly-summary).

- `pushStore.ts`: this phone's choices per account in kv `push.<userId>`
  (`{ token, reviewReady, weekly }`, the `<name>.<id>` shape, so account deletion clears it), read by
  `usePushSettings`; and three device-wide keys outside that shape, which survive sign-out and account
  deletion: `push.deviceSecret` (`deviceSecret()`: 256 bits from `expo-crypto`'s `getRandomBytes`,
  made on first use), `push.pendingUnregister` (tokens a sign-out couldn't delete) and
  `push.pendingClaim` (a token reclaim this phone started: the account, token, platform, choices and
  the claim's nonce).
- `pushRegistration.ts`: `setPushPreferences(userId, { reviewReady, weekly }, language)`. Turning a
  notice on creates the Android `app-notices` channel, asks permission like the reminder
  (`askReminderPermission`), fetches `getExpoPushTokenAsync({ projectId })` with `app.json`'s
  `extra.eas.projectId`, and calls `rpc/register_push_token` with the token, the platform, both
  choices and the device secret; it answers `saved`, `denied`, `unavailable` (no project id, or the
  token fetch failed: FCM or APNs isn't set up for the build), `verifying` (a claim is proving this
  phone receives the token; "Verifying this phone. It turns on in a minute.") or `failed`. A saved token leaves the pending list, and a changed
  token's old row is deleted. Both off deletes the phone's own row through RLS.
  A `42501` refusal (another account holds the token under another secret) starts a claim: the
  pending claim, with a fresh 128-bit nonce, goes to `push.pendingClaim` and `push-claim` `start` asks
  the server to push a code and that nonce to the token. `confirmPushClaim(code, nonce, userId)`
  confirms only this account's pending claim and only a code carrying its nonce (another account's
  claim on the token pushes codes here too, which must not spend this claim's attempts), with the
  device secret; on success it saves the choices as a registration would and deletes the phone's
  previous token row; a refused code keeps the claim. Turning both off and signing out drop a claim in
  flight, so it can't turn the notices back on later. `resumePushClaim(userId)` asks for a new code at the next launch or sign-in, and drops another
  account's claim. There's no UI for it beyond the switch turning on once it succeeds.
  `forgetPushToken` (sign-out, before the session ends) deletes the own row the same way, within
  5 s (`FORGET_TIMEOUT_MS`); when that fails, the token joins `push.pendingUnregister`.
  `flushPendingUnregister` (at launch and after each sign-in, from `AuthProvider`) sends each pending
  token with the device secret to `push-unregister`, which deletes only rows this phone registered,
  and keeps each that fails again.
- `PushSection.tsx`: Profile's "Notifications from the app" / "Avisos de la app" card: two switches
  with a line each, showing the requested state while the prompt and the save run; on `denied` the
  reason and "Open settings", on `unavailable` "Notifications aren't available on this phone yet.",
  on `failed` a retry message. Nothing crashes on a phone without push set up.
- `PushClaimSync.tsx`, mounted next to `DailyReminderSync` with the user id: resumes the account's
  pending claim, and hands a received `{ type: 'push-claim', code }` data push to `confirmPushClaim`
  (`addNotificationReceivedListener`, so only while the app runs; the `NOTE:` there).
- `PushTapSync.tsx`, mounted next to `DailyReminderSync`: a tap on a notice (the launch tap or one
  while the app runs) opens Review for `reviewReady` and Stats (`/closet?segment=stats`) for
  `weeklySummary`, chosen from the notice's `kind`, never its `data.url`, and clears the response.
- On the way out: `useSignOut` awaits `forgetPushToken` before signing out; a session that ends any
  other way (a global sign-out from another phone, a revoked session) has no session left to delete
  with, so `AuthProvider` calls `forgetPushTokenLater` (the token joins the pending list, the
  account's notices turn off here, its claim goes) and flushes the list; account deletion needs
  nothing more, since the rows cascade with the user and `forgetAccountOnDevice` clears
  `push.<userId>`.

## Voice (`src/voice/`)

"Listen" reads the screen aloud with `expo-speech`, the phone's own text-to-speech, and dictation
fills the city, Today's occasion and the stylist's message ([Ask your stylist](#ask-your-stylist-srcstylist)).

- `speechText.ts`: what is read, as short sentences (a label's " · " becomes a pause):
  `todaySpeech` (Today's pieces in display order, the weather line when there is weather, and
  "Occasion: …" when one is picked), `ratingSpeech` ("Score 82 out of 100: Looks good." and each
  reason the screen shows) and `ideaSpeech` (For you's idea name and its line).
- `speech.ts`: `pickVoice(voices, locale)` picks the installed voice for the app language: for
  Spanish es-MX, es-US, then es-419 (the neutral Latin American copy), then any Spanish voice; for
  English en-US, then any English voice; an enhanced voice wins within a tag, and Android's
  `es_MX` tags match too. `useSpeaker(text, { autoPlay })` keeps one utterance app-wide (a module-level owner
  and per-utterance token read through `useSyncExternalStore`, so a late `onStopped` from an earlier
  utterance can't reset the button of the one playing now): another button's Listen stops the
  current one, a second tap stops it, and leaving the screen (`useIsFocused`), unmounting or new
  text (Today's "Another") stops it too. `stopSpeaking` stops whatever is reading; dictation calls it
  before it starts, so the recognizer never transcribes the app's own voice. It is `hidden` when the phone lists voices but none in the app language; an empty
  list (an engine still starting) keeps the button, and a speak error then alerts "This phone has no
  voice for this language."
- `ListenButton.tsx`: the round Listen / Stop button (Volume2 / Square), on Today's card header,
  the rating's header (once a result is shown), each For you card and each stylist reply. With
  `autoPlay`, it reads its text once by itself as soon as the voices are known and the screen is
  focused (the stylist's "Speak replies"), unless a mic is listening then (`dictation.ts` keeps
  `speech.ts`'s `setMicListening` current), in which case it skips that reply.

Dictation uses the community module `expo-speech-recognition` (the phone's own recognizer):

- `dictation.ts`: `recognitionLanguage(locale, deviceTags)` is the device's own regional variant of
  the app language (`es-CO`), else `es-MX` or `en-US`. `useDictation(onHeard)` hides its mic when
  `isRecognitionAvailable()` is false; a tap asks for the microphone (and, on iOS, speech
  recognition) only then, and starts one session with no interim results, not continuous, and
  `requiresOnDeviceRecognition` on iOS when `supportsOnDeviceRecognition()` (Android's on-device mode
  needs a downloaded language pack, so it uses the phone's default recognizer). The final
  transcript goes to `onHeard`; nothing heard (`no-speech`, `speech-timeout`, or an `end` without a
  result) is `noMatch`, `not-allowed` is `denied`, other errors `failed`. One recognizer serves the
  app and the city modal sits over Today, so a module-level session names the mic that owns it,
  behind one set of native listeners kept while any mic is mounted. A mic taking over aborts the
  other's session, and so does unmounting while listening; an aborted session's own `end` still
  arrives later, so those are counted and events are ignored until they're through. A second tap
  calls `stop` (the final result still arrives). A mic unmounted while the permission prompt was
  open never starts.
- `occasionFromSpeech.ts`: `occasionFromSpeech(text, language)` lowercases, strips accents and
  punctuation (`src/lib/wordMatch.ts`), and looks for whole-word keywords of that language only ("trabajo", "oficina",
  "reunión", "office", "home office" → office; "la u" → university; "fiesta", "salir" → going out;
  "work", "meeting" → office; "party", "going out" → going out; and so on), checked in the order
  sport, event, office, university, going out, home, so "salir a correr" is sport, "cena formal" an
  event, "fiesta en casa" going out and "home office" or "oficina en casa" the office. A medical
  appointment ("cita médica", "doctor appointment") is removed before matching, so it isn't a date.
  No keyword is null.
- `MicButton.tsx`: the round mic (Mic / Square while listening). The city modal's field has one
  ("Dictate the city") beside "Use my location": the transcript replaces the field like typing
  (coordinates dropped) and a problem shows under it, with "Open settings" when the microphone was
  denied (Today's note has it too). Today's chip row starts with "Say the
  occasion": a match picks the chip (stored like a tap) and is announced; no match says "Didn't
  catch that. Try "work", "party" or "gym"." and leaves the chips as they were.

## Stats and Diary (`src/stats/`)

All computed on the device. `periods.ts` (local `YYYY-MM-DD` day math anchored in UTC, the period
ranges, the Monday-first month grid, `endOfWeek` and `endOfMonth`, and `STATS_HISTORY_DAYS`, the year Stats
and the challenge screen read), `statsModel.ts` (the KPIs, with `wornShare` shared by the worn KPI and the
closet-share challenge, most worn, color shares, slot
balance, the unused list, `costPerWearByCurrency` and the diary by day), `wearsRepository.ts` (`listWears` in pages of 1000,
at most 20, with each wear's photo time; `deleteWear`, its outfit photo first, the trigger then lowering
the counts; and `attachWearPhoto` and `removeWearPhoto`), `storedWears.ts` (the last fetched
wears in kv `wears.v1.<userId>` with the one unbroken range they cover, read when a fetch fails) and
`useWears.ts` (a range's wears for Stats' year and Diary's month, fetched on focus with the queued
ones added, stored, and served from the stored copy offline; a Diary month that starts more than a day
after the copy's last day is fetched from the day after it (`mergeFetchFrom`), so the merge keeps the
copy's year instead of replacing it with the month, unless the copy ended over a year ago; the recap
reads with `record: 'none'`, which never writes the copy, and `neededFrom` lets a range that looks back
be served by a copy without the days before it).

Stats' "Cost per wear" card (`costPerWearByCurrency`) groups the active priced garments by
currency, the groups with the most priced pieces first, and shows each group's best value (the
lowest cost per wear among worn pieces) and its "forgotten and priced" piece (the most expensive one
never worn); a never-worn piece is never the best value, since its cost per wear is its whole
price. With several currencies each group is headed by its code; amounts are never summed or
compared across them. Each line opens the garment, and the card is hidden with no priced garment.

### The recap

`src/app/recap.tsx`, opened from Stats, sums up one period: the last complete month (the default), the
current month "so far", or a year (the current one "so far" in December, the previous one from January
to November). `recap.ts` computes it on the device from the closet and the wears; there is no AI call and
no server code. `listWears` pages, so a year of more than 1,000 outfits is read whole. Days are local
days. A period with fewer than 5 logged days (`RECAP_MIN_DAYS`) says how many it has, and can't be shared.

Each line is left out when it has no honest value:

- **Outfits and days:** the wears in the period and the distinct days they fall on.
- **What you wore most:** up to three pieces with at least 2 wears in the period, including pieces
  donated or sold since.
- **How many of the pieces you had were worn:** a piece counts if it was in the
  closet on at least one day of the period: added by its last day, and not gone before its first. Stats'
  percentage is of the closet as it is now, so the two can differ; the sentence says "the pieces you had
  in November". No donation date is stored, so a donated or sold piece counts as gone on its row's last
  change (`updated_at`), which donating or selling also sets in the local row (`donatedLocally`). The
  screen still refreshes the closet before counting, for changes made on another phone. A piece worn in
  the period always counts, even if it was added later and logged for a past day. A deleted piece is in
  neither number. The percentage shows 0 or 100 only when it's exact.
- **Rediscovered:** a piece still in the closet, worn in the period after 90 days (`QUIET_DAYS`)
  without a wear. It must have been in the closet for those 90 days, and the account must have been
  logging throughout them: at least 5 logged days, with at least one in each 30. Days nobody logged
  don't show that a piece went unused, and a new account has none to show. The longest known stretch
  wins. Only the 90 days before the period are read, so for a month a longer stretch is measured from there.
- **The month with the most outfits:** only for a year, with outfits in at least two months and no tie.
- **Best cost per wear:** one line per currency, among the pieces worn in the period (the sentence says so) that are still in
  the closet and cost something. It's today's figure, the same as in the garment detail, and stays on the
  screen.

Offline, the history stored by Stats serves the recap if it covers the period's first day, with a note saying up to
which day it counts. It counts as complete when it ends after a finished period (a copy saved on the last
day may miss that evening's outfit), or yesterday or today for a period still running. An incomplete copy
can't be shared, because the image wouldn't carry the note, and doesn't answer Today's card. If it has
fewer than 5 logged days, or doesn't cover the first day, the screen shows the load error, not a count.

"Share" opens `ShareImageSheet` with `RecapShareCard.tsx`: the app's name, the period, and the same
figures, pieces and sentences (`recapText.ts` writes them for both). It draws garment thumbnails only
(`RecapPhoto.tsx`, with a placeholder for a missing one), never diary photos, and shows no price, cost per
wear, brand, size or note. Its text ignores the phone's text size, since other people read it on theirs.
The system doesn't say whether the image was sent, so the screen only says that it was created.

`RecapReadyCard.tsx` offers last month's recap on Today, under the outfit, from the 1st to the 7th and
only if that month has enough days. kv `recapCard.<userId>` holds the last month answered: "No, thanks" or
seeing that recap complete ends the offer, and the next month asks again. Last month's wears are read only while
the card could show, and never change Stats' stored history.

## Challenges (`src/challenges/`)

One personal challenge at a time, in place of a streak: a kind, a goal and a window the user picks. Missing a
day costs nothing, nothing is sent as a notification, and progress is computed on the phone from the closet and
the same year of wears Stats reads, so it costs no AI use. The row lives in `public.challenges`
([`database.md`](database.md#publicchallenges)).

- `challengeKinds.ts`: the catalog (`CHALLENGE_KINDS`, the table's enum in its order) and the `Challenge` shape,
  with no other import, so the repository also loads under the integration tests' plain Node.
- `challengeRules.ts`: every rule, pure, the one module both Stats' tile and the screen call, so their numbers
  can't disagree. The window is `startsOn` to the earlier of `endsOn` and today, local days, both ends included;
  "in the closet" means still in the closet's list (a deleted piece counts nowhere it needs the garment):
  - `log_days`: distinct days with an outfit logged (the recap's `loggedDays`); they needn't be in a row.
    Goal 1 to the window's days (at most 92), half of them suggested.
  - `rewear_forgotten`: distinct pieces worn in the window that were in the closet 90 days before its start
    (the recap's `QUIET_DAYS`) and not worn in those 90 days. Goal 1 to the pieces that qualify at the start
    (at most 30), 5 suggested; unavailable when none does.
  - `distinct_outfits`: distinct combinations (`outfitIdentity`) worn in the window. Goal 2–60, half the days
    suggested.
  - `every_shoe`: distinct shoes worn in the window. Goal 2 to the active shoes (at most 30), all suggested;
    unavailable with fewer than 2.
  - `top_rated_again`: distinct combinations worn in the window that scored 85 or more (`TOP_RATED_SCORE`, the
    rating's "great" band) on an earlier day, at most 169 days before the start (`TOP_RATED_LOOKBACK_DAYS`: with
    the 182-day span and the 14-day summary, Stats' loaded year). Goal 1 to the combinations that did before the
    start (at most 10), 2 suggested; unavailable when none did.
  - `let_go`: donated or sold pieces whose leaving day (`leftClosetOn`, from `garments.left_at`, the recap's too)
    is in the window and that weren't worn in the 6 months before they left (`wasUnusedOn`, the rule of Stats'
    "Unused for 6 months" list). Goal 1 to the active pieces unused for 6 months at the start (at most 20), 3
    suggested; unavailable when none is.
  - `color_variety`: distinct colors (each worn piece's first three) in the window. Goal 2 to the active
    closet's colors (at most 20), 5 suggested; unavailable below 2.
  - `closet_share`: Stats' `wornShare` over the window's wears, a percent of today's active closet. Goal 10–100
    in steps of 10, 30 suggested.

  The windows: "This week" runs from today to the coming Sunday (Monday-first, like the Diary's grid), "This
  month" to the month's last day, and "Custom" starts today to 30 days ahead and lasts at most 92 days. A
  window never starts in the past, so a new challenge starts from zero. `challengeState` reads it as
  `scheduled`, `running`, `paused`, `completed` or `ended`: past its end, an incomplete challenge has ended,
  and a paused one only once 182 days after its start have passed. Resuming moves the end later by the
  whole days it rested (`resumedEnd`), up to 182 days after the start; outfits logged while it rests still
  count. `shownChallenge` keeps a closed one on screen for 14 days after it closed, then the picker returns.
  Past its end, only a rule counted from wears alone (`completesAfterEnd`: outfit days, forgotten pieces, no
  repeats, favorites again) can still complete; the others read today's closet, which may have changed since.
- `challengeRepository.ts`: the newest row, the start (closing a lapsed open one first; a `23505` reloads to
  tell the user's own retried start from another phone's, `'taken'`), pause, resume, end and complete, each
  only while the row is still open, and a write that reaches no row answers the newest one. Pause also needs
  `ends_on` on or after the phone's day, and resume `starts_on` within the 182 days a resume can reach, so a
  screen left open past midnight can't pause or resume a challenge that has ended.
- `challengeStore.ts`: the newest challenge in kv `challenge.v1.<userId>` (`{ challenge }`, null for "none
  yet"), shared through `useSyncExternalStore`, read offline. Sign-out drops it with the display caches.
- `useChallenge.ts`: `useChallenge` reads on focus, keeps the copy and runs the writes; a read that began before
  a write (a module-level counter) never overwrites it. `useChallengeStatus` gives the shown challenge, its state
  and progress, and records the completion once (a module-level set keeps Stats and the screen from both writing
  it), announcing it on iOS; Android hears the tile's and the card's live regions. A failed completion is tried
  again on the next focus or reload (`retry`). A let-go goal reached by a donation waits out the undo window
  (`src/outfits/undoWindow.ts`) before it's recorded, so an Undo inside it records nothing. A challenge past its
  end that reached its goal inside its window completes too, since the app may not have been opened that day.
- `ChallengeKpi.tsx`: Stats' fourth tile, "4/5" with the days left, paused, done or wrapped up, or "try a
  challenge"; a link to the screen whose screen-reader label reads "4 of 5, …".
- `ChallengeCard.tsx`, `ChallengePicker.tsx`, `challengeCopy.ts` and `src/app/challenge.tsx`: the screen. The
  card shows the goal, how the kind counts, a progress bar (a solid `accentText` fill on `track`, a progressbar
  with its label and value) and one calm line per state; Pause and End sit under it as pill buttons, and End
  asks first. The picker lists the eight kinds (an unavailable one disabled, with the reason), the window and
  the goal stepper (one adjustable element, plus 44 pt buttons). The anchored CTA is Start, Resume or "Pick a
  new challenge". The screen keeps one id per pick across retries (so a lost answer's retry finds its own row,
  and "another device" means one), reads the day again when the app comes back to the foreground, starts a window
  on the day of the tap and never on a custom start before it. While the outfits load the card shows no count,
  and a failed read offers a retry. testIDs `challenge-tile`, `challenge-kind-<kind>`, `challenge-card`,
  `challenge-pause` and `challenge-end` serve the Maestro flow. The copy never counts what was missed: a challenge past its end "wrapped up", and "each step
  counted".

## Household (`src/household/`)

Family members share the pieces they choose and borrow them; everything else stays personal
([`architecture.md`](architecture.md#how-household-sharing-works), [`database.md`](database.md#household-mode)).

- **`HouseholdProvider`** (`useHousehold`), mounted inside the per-user `ClosetProvider` (so another account gets
  a new one): `enabled` (the owner's `household` flag, from `public_app_config()`, off until it first answers; a
  later failed read keeps the last answer), `household` (from `household_overview()`: its id, name, the caller's
  role and the members with their household names, oldest first), `status` (`loading`, `ready`, `offline` when
  the last read failed), and `family`, the other members' shared pieces with their thumbnails signed for 10
  minutes (`FAMILY_PHOTO_EXPIRY_S`; the user's own photos get an hour), read only by `refreshFamily()`. The list
  is tied to the household and its members it was read for: leaving, a removal, a member leaving or another
  household drops it and its photo links at once, back to `idle`, and a list that arrives after such a change is
  never shown. Before the household was read once, `refreshFamily()` does nothing, so the list is never called
  empty for want of a household. The flag and the household are read on mount and on foreground or reconnect,
  and the family list then too once something asked for it; the household is read even with the flag off, so a
  member can still see and leave theirs. Outside the provider (tests that don't mount it) `useHousehold()`
  answers the feature off.
- **`householdRepository.ts`**: one function per RPC (`fetchHousehold`, `createHousehold`, `createInvite`,
  `joinHousehold`, `leaveHousehold`, `removeMember`, `borrowGarment`, `returnGarment`), each mapping the
  server's word, `unknown` for any other and `network` for no answer; and `listFamilyGarments(memberIds)`, the
  members' shared, non-donated pieces newest first with `FAMILY_COLUMNS` (photo version, kind, colors, pattern,
  material, seasons, brand, size, status and who has it; never price or notes).
- **`householdModel.ts`**: the types, `parseOverview`, the code helpers (`normalizeCode` upper-cases and drops
  anything but letters and digits, `isCodeShape` checks 8 characters from the alphabet without 0, O, 1, I and L,
  `extractCode` finds the code in a loosely typed one or in the whole invite message pasted from a chat, the last
  `ABCD-2345` shape in it since the message names the household first, `formatCode` shows `ABCD-2345`),
  `isValidName` (trimmed, 1 to 30 for a member and 40 for a household, no control characters, line or paragraph
  separators, or invisible format characters such as bidi overrides and zero-width marks, as the database checks),
  `peersOf` and `nameOf`.
- **Profile's entry** (`HouseholdEntry.tsx`): with the flag off and no household, the "Coming soon" note it was
  (not a control); otherwise a row, "Household" with the household's name and member count or "Share pieces with
  your family", that pushes `/household`.
- **The Household screen** (`src/app/household.tsx`, `useHouseholdSetup.ts`): outside a household, "Start one"
  or "Join with a code" (a segmented control), "Your name in the household" and the household's name or the
  code, with the anchored Create household or Join. The code field takes the whole invite message too (pasted
  from WhatsApp, it finds the code in it). The names and the code's shape are checked on the phone first, so a
  typo never costs one of the hour's 10 tries; each refusal (`invalid_code`, `rate_limited`, `full`,
  `already_member`, `disabled`, offline) has its own line above the button (announced on iOS too), and the form
  stays filled. A household created or joined is announced on both platforms, since the form just gives way to
  the members list. Inside, the
  household's name, the member count and the members (Owner and You tags; a screen reader hears "Ana, Owner,
  You"); the owner's anchored "Invite someone" makes a code, shows it in two halves with "Works once, for 48
  hours" and "Share again", and opens the share sheet with a plain-text message naming the steps
  (`shareInvite.ts`, React Native's `Share`); the owner removes another member after a confirm that says their
  shared pieces go back to private and anything lent between them and the household comes back available.
  "Leave household" confirms with the same, plus who takes over for the owner, or that the household closes when
  alone. The screen reads the household again on focus; its spinner says "Loading your household". A failed read
  shows "Couldn't load your household." with Try again, never the setup form.
- **The Family segment** (`FamilySegment.tsx`, `familyItems.ts`): the Closet tab's fifth segment, there only while
  the flag is on and the household has someone else (`?segment=family` opens it). A `ClosetGrid` of the other
  members' shared pieces; each cell's caption, in place of the wear count, says whose it is ("Bea's"; es "De
  Bea"), and its badge who has it ("With you", "With Cata", "Lent out" for someone outside the app, or the
  status). Nothing here reaches the user's own closet, stats, challenges or suggestions. A tap pushes
  `/family/<id>`. Each time the segment shows it reads the household first, then the list, so a member who was
  removed sees the segment go rather than an empty list. While the first list loads, a labeled spinner and no
  empty text; offline with nothing loaded, only "Couldn't load your family's pieces.".
- **A member's piece** (`src/app/family/[id].tsx`): read-only: the photo (`GarmentPhoto` at the owner's path,
  signed for 10 minutes), its kind, "Bea's · shared with your household", its colors, brand and size, and a note
  when it isn't available (who has it, or its status). The anchored Borrow (available) or Give it back (lent to
  the user) calls the RPC, reads the family again and only then shows what happened above the button
  ("Borrowed. Bea sees that you have it.", "Given back.", or the refusal: "It isn't available anymore." when
  someone took it first), announced on iOS too; the button stays busy until the list is read again, so a second
  tap can't borrow twice. Not in the list, it says the piece isn't shared with the user any more, with the way
  back; opened cold, it waits for the household, then reads the list, and a household or list that couldn't be
  read says "Couldn't load your family's pieces." with Try again.
- **The user's own piece**: the garment detail's "Share with household" switch (only in a household, alone
  included), saved on toggle and reverted on a failure like "Use in suggestions", with the hint that the household
  sees its photo and details, notes and price included; the closet's bulk "Share with household" asks first with
  the same disclosure. A piece a member borrowed says "With Bea. Choose Available when it comes back." under the
  status, and the closet's cell badge says "With Bea". With the flag off, the switch and the bulk actions stay
  for a member, so they can still take a piece out of sharing; nothing is shared while it's off.

## Polls (`src/polls/`)

"Which one do I wear?": the user sends 2 to 4 saved outfits to friends as a link, the friends vote
anonymously in their browser with no account, and the result shows here. The flow end to end is in
[`architecture.md`](architecture.md#how-a-poll-by-link-works), the functions in [`api.md`](api.md#poll-create),
the tables in [`database.md`](database.md#publicpolls) and the defenses in
[`red-team.md`](red-team.md#polls-by-link). It's off until the owner turns on `public_app_config().polls`.

- `pollModel.ts`: a poll as the app reads it (`pollFromRow`, which reads a `polls` row with
  `options:poll_options(position, votes)` into counts in option order, a missing option at 0, and refuses a row
  this version can't show), its state (`pollState`: `open`, `ended` past `expires_at`, or `closed` once its owner
  closed it), `timeLeft` (the last partial minute counted up), `totalVotes`, `leaders` (every option tied at the
  most votes, none before the first) and `removalAt` (7 days after the expiry, `KEEP_DAYS`, when the cleanup
  removes it). `pollChoices` is the saved outfits a poll can show, those with a piece still in the closet; the
  create screen offers those, and the Saved entry counts them. The lengths the create screen offers are
  `POLL_HOURS`, 3, 24 (the default) and 72 hours; what a
  poll may be (the questions, 2 to 4 options, 72 hours at most, the token's shape) comes from
  `supabase/functions/_shared/pollRules.ts`, which the functions share.
- `pollCopy.ts`: the state line ("Open · 5 h 20 min left", "Ended", "Closed early"; es "Abierta · quedan …",
  "Terminada", "Cerrada antes de tiempo"), the spelled-out votes ("1 vote", "N votes") and each option's
  whole-percent share.
- `pollLink.ts`: `pollUrl(token)`, `https://aabv21.github.io/dressing-room-app/poll/#<token>`: the token goes
  in the fragment, so it never reaches a server log or a referrer.
- `pollStore.ts`: the tokens of the polls this phone made, in kv `pollLinks.v1.<userId>` (the newest 50,
  `POLL_LINKS_KEEP`). The server keeps only a hash, so "Share link" works only on the phone that made the poll;
  a value of another shape reads as none.
- `pollRepository.ts`: the user's polls under RLS (`listPolls`, the newest 20; `getPoll`, null once deleted or
  swept), never the token's hash; `closePoll` (only while open; the server stamps the time); `deletePoll` (the
  images first, then the row, so a row left behind still names its images); `uploadPollImages` (option n to
  `{uid}/polls/{pollId}/{n}.webp`, an upsert, so a retry overwrites; `ok`, `refused` for a 4xx from Storage, or
  `network` for no answer or a 5xx); `removePollImages` (best effort); `signPollImages` (an hour);
  and `invokePollCreate`, with its error mapping, a 5xx as `server` ([`api.md`](api.md#how-the-app-maps-errors)).
- `createPoll.ts`: publishing: the images up, then `poll-create` with the question, the option count, the hours
  and the phone's local day, then the token into `pollStore`. A failed upload takes the images back down (a
  refused one is `upload_refused`, "The outfit images couldn't be uploaded. Try again later."), and so does a
  definite refusal. An unclear answer (`network`, or `server` for a 5xx) leaves them, since the poll may exist,
  and the result says `unclear`, so the screen keeps the poll id. A `retry` with that id first asks `getPoll(id)`:
  a poll that exists comes back as made, with no token (its link was in the lost answer); none clears the old
  uploads (all four paths, in case the first try had more options) and goes on with the same id; a read that
  fails stays unclear.
- `pollImage.ts`: an option's image. `react-native-view-shot` captures the card as a PNG (it writes PNG for
  anything but JPEG on iOS), then `expo-image-manipulator` scales its long side to at most 600 px
  (`POLL_IMAGE_MAX`) and encodes WebP, which it does on both platforms. Every temporary file and decoded image is
  released, also on a failure, the PNG too when the manipulator can't open it.
- `sharePollLink.ts`: the system share sheet (React Native's `Share`) with the question and the link; it never
  throws, so a dismissed sheet leaves the poll as it is.
- `usePollsEnabled.ts`: the owner's `polls` flag, read once per mount through `fetchPublicAppConfig`; off until it
  answers and when it fails.
- `PollEntry.tsx`: the card at the top of the Closet tab's Saved segment, shown only while the flag is on: "Your
  polls" and "Ask friends", which waits for 2 saved outfits a poll can show (`pollChoices`) and says so.
- `src/app/polls.tsx`: "Your polls", the newest first, each with its question, state, votes and the day it was
  asked; a poll past its removal date is left out (it only waits for the cleanup). "New poll" is the anchored CTA.
- `src/app/new-poll.tsx`: "Ask your friends", in two steps.
  - The picks: 2 to 4 saved outfits from `pollChoices` (a fifth pick says a poll takes 4 at most), a question from
    five chips and 3, 24 or 72 hours, whose chips read "3 h" and are spoken "3 hours" ("3 horas"). Under the intro,
    `QuotaLine kind="poll" always` says how many of today's 5 are left. The CTA, "Preview", waits for 2 picks.
  - The preview, "What friends will see": every card friends will get, one under another, each `ShareCard` with
    no score ([Outfits](#outfits-srcoutfits)), under "Friends see exactly these cards, with each piece's photo as
    you saved it. Check them before you share." A piece's photo may have kept its background (one from "Several
    from one photo" does by default), so a card can show the user; this is where they see it. Create link lives
    only here and waits until the thumbnails load (or `IMAGE_WAIT_MS`); the back chevron ("Back to the outfits")
    and hardware back return to the picks.

  Create link captures each card in pick order, calls `createPoll`, opens the share sheet with "{question} Vote
  here: {url}" and replaces itself with the poll. While the link is made, leaving is held back
  (`usePreventRemove`; VoiceOver hears "Creating the link. Wait a moment."), and a screen that's gone by the time
  the answer comes (a deep link took over) neither shares nor navigates. Each failure (a capture, the network,
  Storage refusing the images, polls off, today's 5 spent, an image missing, a server error) shows its own message
  and shares nothing. After an unclear one (`network` or `server`) the screen keeps the poll id, so the next
  Create link finds out whether the first try made the poll: if so it opens it without the share sheet (the link
  is gone with the lost answer; that poll can't be shared from the app), otherwise it reuses the id. A definite
  refusal starts a new id next time.
- `src/app/poll/[id].tsx`: one poll: each option's image (signed once per visit) with its votes, a percent bar and
  "Most votes" on the leaders, whose spoken label adds "most votes"; the state line with the time left and the
  vote total; and the removal date. The title is a neutral "Poll" ("Encuesta") until the poll loads, so loading, a
  failed read and a deleted poll ask no question. Only the vote total is a live region (Android); on iOS the total
  is announced once each time it changes. While the poll is open and on screen it reads the counts again every
  15 s (`POLL_REFRESH_MS`), and stops once it's out of focus, ended or closed; a failed refresh keeps the poll on
  screen. Share link, the anchored CTA, shows only
  while the poll is open and only on the phone that made it (another phone says why); Close poll shows only while
  open, and Delete poll always, both asking first. A delete forgets the token and leaves; a failed action says so
  and stays.

The page a link opens is `web/poll/index.html`, published by `pages.yml` with the sign-in check's page and
served at `https://aabv21.github.io/dressing-room-app/poll/#<token>`. It isn't app code, but it speaks to the
same function contract ([`api.md`](api.md#poll-public)):

- One file, with one inline script and one inline style, each pinned in its CSP by hash
  (`src/polls/__tests__/pollPage.test.ts` fails until a changed hash is updated). `noindex, nofollow` and
  `no-referrer`; the DOM is built with `createElement` and `textContent` only.
- The token comes only from the fragment, is checked against the same 22-character shape, and travels only in
  the POST body. The API is the hosted project, or the local stack (`http://127.0.0.1:54421`) only when the page
  itself is served from `http://127.0.0.1` or `http://localhost` ([`local-stack.md`](local-stack.md)). An image
  loads only from a signed Storage path (`/storage/v1/object/sign/garments/…`), re-based onto that API origin.
- One random voter id per poll in `localStorage`, under `dr-poll-voter-` and the first 16 hex characters of the
  token's SHA-256; with storage blocked (a private window), one for the visit only.
- English or Spanish from the browser's languages (the first one it supports, else English), light or dark from
  `prefers-color-scheme`. Counts show only after a vote; on an ended poll a voter sees the final result and
  anyone else only that it ended. Turnstile loads, from `challenges.cloudflare.com`, only when the view of an open poll
  not yet voted on carries a well-formed site key, and a vote waits for its token. Opening another poll's link in the same tab (a fragment
  change) reloads the page. The time left ticks every 30 s, and an open poll reloads once it expires.

Polls cost no AI, but they have a daily limit like the AI kinds: Profile's "Daily uses" lists them
([Quota](#quota-srcquota)), and the create screen always says how many of today's 5 are left and when they're
spent. The data export carries the polls, never the token's hash or the images, and the
import leaves them out ([Account privacy](#account-privacy-srcaccount)).

## Account privacy (`src/account/`)

- `accountClient.ts`: `deleteAccount`, `verifyAccount` (Auth's view of the session token; no
  function call) and `exportData` (a document without its `challenges` or `polls`, an older function's, is
  refused), plus `exportFileName` (`dressing-room-export-YYYY-MM-DD.zip`, or
  `.json` for the export without photos).
- The export file ([`architecture.md`](architecture.md#exporting-and-importing-a-closet)):
  `zipWriter.ts` (`crc32` and `ZipWriter`, stored entries appended as they come), `zipReader.ts`
  (`openArchive`, the import's strict reader, with `ARCHIVE_LIMITS`), `archiveManifest.ts` (format
  version 2, the entry names, `buildManifest`), `exportArchive.ts` (`writeExportArchive`: each download tried twice, a photo let go once appended; the manifest,
  then each photo, four downloads in flight) and `archiveFiles.ts` (the expo-file-system side:
  `writeExportFile` through a `FileHandle`, each photo downloaded to `export-photos/` and deleted once
  appended, nothing left behind on a failure; `openPickedArchive` reads a picked file by range).
- `deletionMarker.ts`: the kv marker `account.deleting.<id>` (`deleting:<ms>` or `reauth:<ms>`) and
  `forgetInterruptedDeletions`.
- `deletionFlow.ts`: `runDeletion` (only from the user's tap) and `confirmPendingDeletion` (the
  provider's check); one run per user at a time. `DELETION_SETTLE_MS` is 10 minutes.
- `forgetAccount.ts`: `forgetAccountOnDevice` cancels the daily reminder, then removes every kv key
  with the user's id as a dot-separated segment, plus `deviceState`'s entries, after refusing that
  user's later kv writes.
  New per-user kv keys must keep the `<name>.<id>[.<more>]` shape to be cleared and refused (the poll links'
  `pollLinks.v1.<id>` does, so a deleted account's tokens leave the phone);
  `queue.purge.<id>` is the one key it keeps. The device-wide `push.deviceSecret`,
  `push.pendingUnregister`, `push.pendingClaim`, `errorReports.pending`, `locale-preference` and
  `appearance-preference` have no user id in the key, so they stay (each queued crash report names its
  account, and a flush drops another account's instead of sending it; the two preferences describe the
  phone, not the account).
- `deviceFiles.ts`: `removeExports` (the JSON and ZIP exports and the export's photo folder),
  `removeImportCopies` (expo-document-picker's `DocumentPicker/` copies) and `forgetDeviceFiles` (both, the
  picker's copies and the cut-out outputs (`removePhotoCaches`, [above](#photo-copies-in-the-cache)), plus
  expo-image's caches).
- The import ([`architecture.md`](architecture.md#exporting-and-importing-a-closet)): `importManifest.ts`
  (`parseManifest`, the manifest read row by row against the columns' rules, reading no `challenges` or `polls`
  section, and `previewCounts`),
  `closetImport.ts` (`runImport`: new ids, the lookup by `source_id`, own id or the file row's source id
  (a round trip), the steps in order, each recorded done, a wear of an outfit already here matched by
  day, a photo it can't read stopping the run, and a report counting what the preview counts: added,
  already there or skipped, saved outfits only), `importStore.ts` (the `ImportStore` interface and
  `supabaseImportStore`, the user's own client; each write ignores a row already there),
  `importState.ts` (the id map in kv `closetImport.<id>`, keyed to the file and cleared when a run
  finishes, so account deletion clears it too) and `useClosetImport.ts` (the screen's flow:
  `expo-document-picker` with a cache copy, the reader, the preview, the run with the upload queue's
  `enqueuePrepared`, the report; one run at a time across screens; the copy is deleted when it ends,
  fails or the screen closes, and a failed run keeps the file for Import again). The `import` screen
  blocks leaving (`usePreventRemove`, its back chevron disabled) while a run goes.
- `usePrivacyActions.ts`: one flow at a time. Export checks the share sheet, replaces earlier exports,
  writes the ZIP with the photos (showing "Saving photos (n of N)") and shares it as
  `public.zip-archive`; when any photo fails it writes the function's JSON instead, shares it as
  `public.json` and says the photo links work for one hour. Delete asks twice, then runs
  `runDeletion`. Profile's Sign out stays disabled while either runs.

### Account deletion on the device

The server side is in [`database.md`](database.md#account-deletion-and-data-export-plan-5).

The app first writes the kv marker `account.deleting.<uid>`, then pauses its upload queue (a stage in
flight finishes), so no photo lands after the function's listing, and sends the session's access
token explicitly. It reports the account deleted only on `{ outcome: 'deleted' }`, or on a 401 for
which Auth's `GET /user` with that same token answers `user_not_found` (a retry after a lost 200).
Any other 401 (an expired token, `session_not_found`, a refresh token that's gone) or no session at
all doesn't prove the account is gone, so the app tells the user to sign in again and delete the
account again (`reauth`), and signs out locally, keeping the queue and the kv entries (the marker
turns `reauth`). Signing in doesn't finish anything by itself: the check below sees the account
still there and removes the marker, and the user taps "Delete account" again.

On a deletion the app clears the queue, signs out locally, clears every kv key under the user's id
(the marker included) and refuses that user's later kv writes for the rest of the process; then it
removes the data exports, clears expo-image's memory and disk caches and empties the
home-screen widget ([above](#home-screen-widget-srcwidget)). Either sign-out happens only
while the stored session is still that user's (or there is none). Any other failure (network, a 500,
a gateway 502/504) may come after the server already deleted the user, so the marker stays: the user
stays signed in, is told the deletion couldn't be confirmed and that photo uploads are paused, and
can tap again.

While the marker exists that user's queue never runs. Any value whose state is `deleting` or `reauth`
counts, whatever its time; a missing or malformed time, or one more than the settle window in the
future, is stamped anew at the next check. A launch, sign-in, return to the foreground or reconnect
with the marker present only asks Auth whether the account still exists: `user_not_found` gets the
same local cleanup and sign-out; the same user, more than 10 minutes after the marker (the function
may still be sweeping storage after the app's 45 s timeout), removes the marker and lets the queue
run; anything else keeps the marker.

A session that ends while the marker says `deleting` (supabase-js signs out by itself once the
account is gone) drops that account's kv data and records `queue.purge.<uid>`. The next upload queue
provider to mount, for whichever user signs in next, clears that account's queued rows and photo
copies and drops the request; a failed clear keeps it. If that same account signs in again first,
its session shows the account still exists, so the request is only dropped.

## Crash reports (`src/lib/errorReport.ts`)

No third-party service: reports go to `report_client_error()` in the app's own Supabase project
([`database.md`](database.md#crash-reports)), and the owner reads them with `pnpm errors`
([`owner-runbook.md`](owner-runbook.md#crash-reports)).

- **What's caught.** The root `ErrorBoundary` (exported by `src/app/_layout.tsx`) catches any screen
  that throws while rendering, reports it once and shows a calm "Something went wrong" with Try again
  (expo-router's `retry`, which renders the route again). It sits outside the layout's providers, so
  it mounts its own `I18nProvider` for the chosen language. `installGlobalErrorHandler()` (run at
  module load) reports every other uncaught JavaScript error, then calls React Native's own handler
  with the same arguments, so a fatal error still ends the app as before. Not caught: native crashes
  and unhandled promise rejections (a `NOTE:` in the file names Sentry as the upgrade).
- **What's sent.** The message and the stack, both scrubbed of email addresses, bearer tokens, JWTs,
  Expo push tokens, `token=`/`key=`/`secret=`/`password=` values, the same keys as JSON fields
  (`"password": "…"`) and any 32+ character hex or base64url run, then cut to 500 and 4000 UTF-16 units
  and made well-formed (NULs removed, a pair the cut split loses its first half, any other lone
  surrogate becomes U+FFFD), since PostgREST refuses either with a 400; the route `usePathname()` last reported; the build's
  version and update id ([below](#updates-and-the-minimum-version)); and the platform with its OS
  version. The server adds the account (none when signed out).
- **Queue first.** Each report is written to the device-wide kv list `errorReports.pending` (the
  newest 10) before it's sent, so a fatal error that ends the process is sent at the next launch:
  the root layout flushes once on mount. Before each entry the flush reads the session
  (`auth.getSession()`) and sends only an entry of that account (or of nobody, signed out), with that
  session's token, or the anon key, pinned as its `Authorization`, so a sign-in or sign-out between
  two sends can't file a report under the wrong account; another account's entries are dropped. A
  report the server refuses for good (a 400, 413 or 422, `PGRST1xx`, `22xxx`) is dropped and the flush
  goes on; anything else (offline, a 401, a server without the RPC yet, a 5xx) keeps it and the rest
  for next time, and so does a session that can't be read. One flush runs at a time.
- **Never in the way.** `reportError` and `flushErrorReports` never reject; a throwing kv write
  means one direct send and nothing kept.

## Updates and the minimum version

- **Over-the-air updates** (`appUpdates.ts`, `UpdateBanner`). `expo-updates` runs with a
  fingerprint runtime version, so an update only reaches builds with the same native code. Native
  checks and downloads at every launch in the background (`ON_LOAD`), and the launch never waits
  ([`native-config.md`](native-config.md#updates)). `useUpdateReady` reads that state
  (`useUpdates().isUpdatePending`), and checks again itself only back in the foreground, at most every
  30 minutes counted from launch and never while the native startup check is still running, so the two
  can't collide; it stops once an update (or a rollback the owner published) is ready. The banner then
  offers Restart (`reloadAsync`) or Later (the update loads at the next launch anyway). A failed check
  shows nothing. Off in dev builds and Expo Go (`updatesSupported()`), where the API rejects.
- **On the error screen.** expo-router renders the root `ErrorBoundary` in place of the whole layout,
  banner included, and a caught render error never triggers native error recovery, so the boundary
  runs the same hook with `checkOnMount` (a check at once) and, once a fix is downloaded, offers
  "Restart to update" beside Try again.
- **The build's version** (`appVersion.ts`). `installedVersion()` is `app.json`'s version in a dev
  build (the native one is whatever the last prebuild wrote) and `expo-application`'s
  `nativeApplicationVersion` in a release build, since an update's config could name a version the
  binary doesn't have. `runningUpdate()` gives the update id and channel, both null in a dev build;
  on the build's own bundle (`isEmbeddedLaunch`, which expo-updates gives an id too) the id is null and
  `embedded` true, so About says "built-in" and crash reports send no update id.
- **The minimum version** (`minVersion.ts`, `UpdateRequired`). At launch the root layout reads
  `min_app_version()` ([`database.md`](database.md#minimum-app-version)); only a clean numeric
  `X.Y.Z` below it (`isBelowMinimum`) replaces the whole app with "Update Dressing Room", whose one
  button opens `EXPO_PUBLIC_UPDATE_URL` (default: the published privacy site, until a store listing
  exists). The app shows as usual while the answer is pending, and a failed, unreadable or
  unparseable check never blocks.

## Other folders

- `src/perf/`: the on-device frame-stats harness (UI-thread frame callback, stats, HUD), shown in
  fixture mode ([`performance-gate.md`](performance-gate.md)).
- `src/test/`: shared Jest helpers and mocks; never imported by app code.
