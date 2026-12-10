# share-intent

A local Expo native module, autolinked from `modules/` (no npm package), that reads what another app
shares to Dressing Room through Android's share sheet. Android only: on iOS it isn't linked.

- `app.json`'s `android.intentFilters` puts the two `SEND` filters (`text/plain`, `image/*`) on
  `MainActivity`; this module only reads the intents.
- `takePendingShare()` answers the pending share once: `{ kind: 'text', text }` (`EXTRA_TEXT`, at most
  2,000 characters), `{ kind: 'image', uri }` (a `file://` copy in the caches directory), or `null`.
  The launch intent is read once and then replaced, so a recreated activity doesn't replay it; a share
  while the app runs arrives through `OnNewIntent` and emits `onShare`.
- An image is copied only from another app's provider: the URI must be `content://` and its authority
  must resolve (`resolveContentProvider`) to a package other than this one, checked before the stream
  is opened, since the app reads it with its own permissions (a `file://` path, or one of its own
  providers such as a library's FileProvider, would hand the sender its private files). Then an
  `image/*` type, at most 20 MB, on the IO dispatcher, while the sender's read grant lasts. Anything
  else answers `null`.
- A launch from Recents (`FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY`) redelivers the intent that started the
  task, so it isn't read as a new share.
- The two decisions live in `ShareRules.kt`, free of Android objects; `ShareRulesTest.kt` covers them
  on the JVM: `./gradlew :share-intent:testDebugUnitTest` from a prebuilt `android/` (Java 17). CI
  doesn't build Android, so run it with any change here.
- `index.ts` loads the module with `requireOptionalNativeModule`, so iOS, Expo Go and an APK built
  before it get `null`.

App code calls it only through `src/share/incomingShare.ts`, which checks the answer again. Native
changes need a new build (`pnpm expo run:android`, or an EAS build), never just an EAS Update. Why a
local module instead of `expo-share-intent`: [`docs/native-config.md`](../../docs/native-config.md#share-sheet).
