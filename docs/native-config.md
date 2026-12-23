# Native configuration

`ios/` and `android/` are generated at prebuild (Continuous Native Generation) and gitignored: never
create or edit them by hand. Native behavior lives in `app.json` and its config plugins.

## Permissions

- **Plugin order is load-bearing.** In `app.json`'s `plugins`, `expo-image-picker` must stay
  **before** `expo-camera`. Each permissions-owning plugin's Info.plist mod runs in array order, and
  the later one's non-`false` value wins (`@expo/config-plugins`' `applyPermissions`:
  `infoPlist[key] = permissions[key] || infoPlist[key] || defaultDescription`), so `expo-camera` must
  run last for its real `NSCameraUsageDescription` to stick.
- **Never set `cameraPermission: false` on `expo-image-picker`.** On Android that option also calls
  `withBlockedPermissions(['android.permission.CAMERA'])`, which adds a `tools:node="remove"` manifest
  entry that wins over every other plugin's `uses-permission` at manifest merge, `expo-camera`'s
  included: the built app loses the camera permission. Leave it unset; `expo-camera`'s later mod
  overwrites the picker's default iOS string anyway.
- **Never set `microphonePermission: false` on `expo-image-picker` or `expo-camera`.** Dictation
  (`expo-speech-recognition`) needs the microphone. On Android the picker's `false` calls
  `withBlockedPermissions(['android.permission.RECORD_AUDIO'])`, the same `tools:node="remove"`
  trap as the camera above; on iOS either plugin's `false` deletes `NSMicrophoneUsageDescription`
  in its Info.plist mod, which runs after `expo-speech-recognition` wrote the key into
  `ios.infoPlist`, so plugin order can't save it. Left unset, both keep the string that is already
  there.
- **`expo-speech-recognition`** (a community module; its 58.x line is the SDK 58 release) sits right
  after `expo-camera` with its `microphonePermission` and `speechRecognitionPermission` strings. It
  adds `RECORD_AUDIO` and a `<queries>` entry for the Google app's recognition service on Android.
  The app asks for both permissions only when the user taps a mic.
- **Localized usage strings.** `locales/en.json` and `locales/es.json` (from `app.json`'s
  `expo.locales`) hold `NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`,
  `NSLocationWhenInUseUsageDescription`, `NSMicrophoneUsageDescription`,
  `NSSpeechRecognitionUsageDescription`, `NSCalendarsUsageDescription` and
  `NSCalendarsFullAccessUsageDescription` ([Calendar](#calendar)) as `{"ios": {...}}`. `ios.infoPlist.CFBundleAllowMixedLocalizations: true`
  makes iOS pick the translated string instead of the base one. The camera and photo strings name both uses,
  the closet and comparing a piece with it ("Should I buy it?"), and the camera string also names the color
  palette's optional selfie and that it never leaves the phone; `app.json`'s plugin strings repeat
  the English ones (`scripts/__tests__/usage-strings.test.ts`).
- **The color palette's selfie** uses expo-camera's front camera (`facing="front"`) under the same camera
  permission and strings; it adds no permission or plugin.
- **The Diary's outfit photo** takes its shot with expo-image-picker's `launchCameraAsync`, after
  `requestCameraPermissionsAsync`, under the same declarations: Android needs `android.permission.CAMERA`
  granted for that too, since the manifest declares it. The strings don't name the diary yet: changing
  them changes the native fingerprint, so an EAS Update would no longer reach the installed builds. Add
  it with the next native build (the first iOS one).
- **Verify a change** with `pnpm expo prebuild -p ios --clean` (read `ios/<app>/Info.plist` and
  `ios/<app>/Supporting/<locale>.lproj/InfoPlist.strings`) and `pnpm expo prebuild -p android --clean`
  (look for `android.permission.CAMERA` in `android/app/src/main/AndroidManifest.xml`), then delete
  the generated folders.

## Notifications

- `expo-notifications` schedules the daily reminder, a local notification
  ([`app.md`](app.md#the-daily-reminder-srcreminder)), and receives the server's opt-in push notices
  ([`app.md`](app.md#notifications-from-the-app-srcpush)). Its plugin still sets
  `enableRemoteNotifications: false`, so the iOS build has no APNs (`aps-environment`) entitlement:
  a personal-team build can't sign one, so it stays off until the Apple account exists, and until
  then iOS's token fetch fails and Profile says notifications aren't available yet
  ([`owner-runbook.md`](owner-runbook.md#4-eas-project-and-builds)). `icon` (the monochrome
  adaptive-icon layer) and `color` style the Android status-bar icon.
- Android push needs FCM V1: `google-services.json` (public identifiers, safe to commit) under
  `android.googleServicesFile`, added with the file in the owner's Firebase step, never before it
  exists, and the service-account key uploaded with `eas credentials`, never committed. Until then
  `getExpoPushTokenAsync` fails and the app shows the same message.
- iOS needs no usage string for notifications; the system asks when the switch is turned on.
- On Android the library's own manifest adds `POST_NOTIFICATIONS` (Android 13+ asks for it, and
  only once a channel exists, so the app creates its `daily-reminder` channel, or the notices'
  `app-notices` channel, first) and
  `RECEIVE_BOOT_COMPLETED` (scheduled reminders survive a restart).
- No `SCHEDULE_EXACT_ALARM` or `USE_EXACT_ALARM`: the `DAILY` trigger's default `bestEffort`
  delivery may arrive a few minutes late on some phones, which suits a morning reminder, and Google
  Play reserves exact alarms for alarm-clock and calendar apps.
- **Verify** with `pnpm exec expo config --type introspect` (the `_internal.modResults` Info.plist,
  entitlements and manifest), which writes nothing to `ios/` or `android/`; the library's manifest
  entries appear only in a build's merged manifest. Introspection starts from the existing
  `android/` and `ios/` files when they exist, so run it in a copy of the repo without them (with
  `node_modules` linked, calling `./node_modules/.bin/expo` rather than `pnpm exec`) to see what a
  clean prebuild makes. For the same reason a permission change needs a rebuild from a clean
  prebuild (`pnpm expo prebuild --clean`): a `tools:node="remove"` already in an old
  `AndroidManifest.xml` survives a plain `expo run:android`.

## Updates

- `expo-updates` needs no `plugins` entry: prebuild applies its config plugin on its own, from
  `app.json`'s `updates` and `runtimeVersion`.
- `updates.url` is `https://u.expo.dev/<extra.eas.projectId>`; each build gets its channel from its
  `eas.json` profile (`preview` or `production`), so an update published to one channel never reaches
  the other's builds.
- `runtimeVersion` uses `{ "policy": "fingerprint" }` (supported on SDK 58): a hash of everything
  that affects the native side (native modules, config plugins, native `app.json` fields), so an update
  only reaches builds with the same native code, and any native change needs a new build.
- `checkAutomatically: "ON_LOAD"` and `fallbackToCacheTimeout: 0`: the native side checks and
  downloads in the background at every launch, whatever state the JavaScript is in, and never makes
  launch wait; the update runs at the next launch, or at once through Restart. That's what reaches a
  phone stuck on the error screen: expo-router renders the root `ErrorBoundary` in place of the whole
  layout, so the app's own checks there are the error screen's, and a caught render error never
  triggers native error recovery. The app checks again only back in the foreground
  ([`app.md`](app.md#updates-and-the-minimum-version)).
- **Verified** with `expo config --type introspect` in a copy without `ios/` and `android/`: the
  Android manifest gains `expo.modules.updates.EXPO_UPDATE_URL`, `EXPO_RUNTIME_VERSION`,
  `EXPO_UPDATES_CHECK_ON_LAUNCH` (`ALWAYS` for `ON_LOAD`) and `EXPO_UPDATES_LAUNCH_WAIT_MS` (`0`), and
  iOS's `Expo.plist` the same (`EXUpdatesURL`, `EXUpdatesRuntimeVersion` `file:fingerprint`,
  `EXUpdatesCheckOnLaunch`, `EXUpdatesLaunchWaitMs`).
- `expo-application` (the binary's version for the minimum-version check and About) has no config
  plugin.

## Text to speech

`expo-speech` (Listen) has no config plugin and asks for no permission: it uses the voices
installed on the phone. On an iPhone in silent mode it makes no sound.

## Calendar

- **`expo-calendar`** (58.0.8, the SDK 58 version) reads today's events for Today's occasion
  ([`app.md`](app.md#the-calendar-srccalendar)), with the object API (`getCalendars`, `listEvents`,
  `getCalendarPermissions`, `requestCalendarPermissions`; the old `*Async` functions throw unless imported from
  `expo-calendar/legacy`). It isn't in Expo Go: a development build or a release build only.
- **Its plugin** sits after `expo-location` with `calendarPermission` (the English string, repeated from
  `locales/en.json`, `scripts/__tests__/calendar-config.test.ts`) and `remindersPermission: false`. The
  plugin writes `NSCalendarsUsageDescription` and, for iOS 17's full access, `NSCalendarsFullAccessUsageDescription`
  from that one string; `false` deletes both `NSReminders*` keys it would otherwise add with an English default,
  since the app never reads reminders. Its keys overlap no other plugin's, so its place in the list isn't
  load-bearing. `locales/en.json` and `es.json` hold both calendar keys, saying the events never leave the phone.
- **Read only on Android.** The plugin adds `READ_CALENDAR` and `WRITE_CALENDAR`; `app.json`'s
  `android.blockedPermissions` lists `android.permission.WRITE_CALENDAR`, which prebuild writes as a
  `tools:node="remove"` entry that wins at manifest merge. Reading needs `READ_CALENDAR` alone (expo-calendar's
  `getCalendars` and `listEvents` check no permission of their own; the provider does).
- **Why Android asks through `PermissionsAndroid`.** expo-calendar's `getCalendarPermissions` and
  `requestCalendarPermissions` ask for both permissions and report `granted` only when both are
  (expo-modules-core's `PermissionsService`), so with the write one blocked they'd never say granted. The app
  checks and asks `READ_CALENDAR` alone through React Native's `PermissionsAndroid`; iOS keeps expo-calendar's
  calls (full access, `NSCalendarsFullAccessUsageDescription`).
- **A new native build.** The module, the plugin and the blocked permission change the fingerprint, so the
  calendar reaches phones with APK 1.4.0, never an EAS Update to 1.3.0.
- **Verify** with `pnpm expo prebuild -p android --clean` (the main manifest has `READ_CALENDAR` and a
  `WRITE_CALENDAR` with `tools:node="remove"`; after a build, the merged manifest has `READ_CALENDAR` and no
  `WRITE_CALENDAR`) and `pnpm expo prebuild -p ios --clean` (`Info.plist` has both `NSCalendars*` keys and no
  `NSReminders*`; `es.lproj/InfoPlist.strings` has the Spanish string).

## Home-screen widget

- **`expo-widgets`** (58.0.33) and **`@expo/ui`** (58.1.2) draw the Android widget with Glance
  ([`app.md`](app.md#home-screen-widget-srcwidget)). `@expo/ui` is a direct dependency because the layout imports
  its Jetpack Compose components and modifiers; `expo-widgets` depends on the same version, so one copy is linked.
  58.0.33 is the first with Android's `openURL` modifier, which the tap needs. Neither is in Expo Go.
- **Only the plugin's Android half.** `app.json` lists `expo-widgets/plugin/build/android/withAndroidWidgets`,
  not `expo-widgets`: the whole plugin, once `ios.bundleIdentifier` is set, always adds an iOS `ExpoWidgetsTarget`
  extension, an app group entitlement (`group.com.aabv21.dressingroom`) and an EAS app extension, even with no iOS
  widget, and an iOS build would have to provision them. `scripts/__tests__/widget-config.test.ts` fails if that
  path stops resolving in an update or if the whole plugin comes back, and checks, through `expo config --type
  introspect`, that the Android half still adds the receiver.
- **Not linked on iOS.** `package.json`'s `expo.autolinking.ios.exclude` lists `expo-widgets` and `@expo/ui`, so
  iOS gets neither pod, nor `ExpoWidgets.podspec`'s script phases, which run Metro on every iOS build. Nothing on
  iOS loads them: `src/widget/outfitWidgetStore.ts` is the non-Android twin. `expo-modules-autolinking resolve
  --platform apple` lists neither; `--platform android` lists both. The widget-config test pins the list.
- **The receiver is exported**, as an app widget's must be, and takes `APPWIDGET_UPDATE` and the plugin's
  interaction action from any app; the layout has no press target, so another app can only make it redraw
  ([`red-team.md`](red-team.md#the-home-screen-widgets-receiver)).
- **The widget entry**: `OutfitWidget` ("Today's outfit", the name `createWidget` registers), 4×2 cells on Android
  12 and later, 250×110 dp before (and the least a launcher may grant), `resizeMode: "none"`, since its tiles have
  fixed sizes. The layout keeps to 230×108 dp, and a test fails if it outgrows the minimum: a larger `minWidth`
  would make launchers on Android 11 and earlier give it five cells, where (size + 30) / 70 rounds up. Prebuild writes
  `OutfitWidgetProvider.kt`, `res/xml/outfit_widget_info.xml` (`updatePeriodMillis="0"`: Android never asks for an
  update), its strings and the manifest's receiver. The picker's name and description are English only: the
  plugin writes one `values/` string each.
- **Loaded on first use.** The app never imports `expo-widgets` or `@expo/ui` at launch: the store `require`s the
  layout module inside a try the first time it writes, so a missing or mismatched native module (a dev client
  built before the widget) costs the widget, not the launch.
- **Its own JavaScript.** `initialLayout` (`src/widget/OutfitWidget.android.tsx`) is bundled at build time by
  `expo-widgets`' Gradle tasks: `generateExpoWidgetsLayoutRegistry` runs `expo export:embed` on that file (every
  bare import stubbed, relative ones followed, so it imports only `widgetProps.ts` and the theme) and records the
  layout and initial props, so a widget added before the app's first launch still draws; `generateExpoWidgetsBundle`
  bundles the runtime the layout runs on (`@expo/ui`'s components). Both run in a debug build too, from the
  installed packages, not from Metro; the layout the app registers at runtime (`createWidget` on import) then
  replaces the build-time one. Both tasks run the Expo CLI, so run Gradle with `EXPO_NO_DOTENV=1` too.
- **A new native build.** The modules and the plugin change the fingerprint, so the widget reaches phones with
  APK 1.4.0, never an EAS Update to 1.3.0.
- **Verify** with `EXPO_NO_DOTENV=1 pnpm expo prebuild -p android --clean` (the provider, the widget info XML and
  the receiver above) and `EXPO_NO_DOTENV=1 pnpm expo prebuild -p ios --clean --no-install` (no
  `ExpoWidgetsTarget`, no `com.apple.security.application-groups` entitlement), then a debug build with
  `EXPO_NO_DOTENV=1`.

## Sign-in configuration

- `@react-native-google-signin/google-signin`'s plugin sets `iosUrlScheme` to the iOS OAuth client's
  reversed id. A new iOS client means a new scheme and a native rebuild.
- `expo-apple-authentication` provides Sign in with Apple on iOS.
- `expo-web-browser` (58.1.0, the SDK 58 version) opens Auth's Apple page in a Custom Tab for Sign in with Apple
  on Android ([`app.md`](app.md#sign-in-with-apple-on-android)). `pnpm expo install` added its config plugin to
  `app.json`, which does nothing without options; the redirect `dressingroom://auth/apple` needs no intent filter
  beyond the `dressingroom` scheme. It's native, so it changed the fingerprint and reaches phones with APK 1.4.0.
- `react-native-webview` (14.0.1, the SDK 58 version; no config plugin) shows the sign-in check's page
  ([`app.md`](app.md#the-sign-in-check-srcauthcaptcha)). It's native, so it changed the fingerprint:
  the app side of the check reaches phones only with a new build (APK 1.4.0), never an EAS Update to
  1.3.0.

## Share sheet

- **Android.** `app.json`'s `android.intentFilters` adds two `SEND` filters (category `DEFAULT`) to
  `MainActivity`, one for `text/plain` (a link, usually inside a sentence) and one for `image/*`, so
  Dressing Room shows up in other apps' share sheets. Expo's own `withAndroidIntentFilters` renders
  them (no custom config plugin); `scripts/__tests__/share-intent-config.test.ts` pins them.
- **Reading the intent.** `expo-linking`'s initial URL carries only an intent's data URI, never
  `EXTRA_TEXT` or `EXTRA_STREAM`, so the local Android-only module `modules/share-intent`
  ([its README](../modules/share-intent/README.md)) reads them: the launch intent once and each later
  one through `OnNewIntent`, since `MainActivity` is `singleTask`. A `SEND` that started the app stays
  the task's root intent, so after the process dies, reopening from Recents or the launcher hands it
  back: the module stores the consumed launch share's identity (the task id and a SHA-256 of its
  action, type, text and stream) in SharedPreferences and skips a launch intent that matches it, and
  one from Recents (`FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY`) is never read. A share delivered while the
  app runs wins over a launch share not yet read. Shared text is read as a `CharSequence`, so styled
  text isn't dropped, and an image copy has a 10 s deadline. An image is copied
  into the cache while the read grant lasts, and only from another app's `content://` provider: the
  authority is resolved with `resolveContentProvider` first, and one of this app's own providers, an
  unresolvable one or a `file://` path is refused (`ShareRules.kt`, tested on the JVM with
  `./gradlew :share-intent:testDebugUnitTest`). App code reaches it only through
  `src/share/incomingShare.ts` ([`app.md`](app.md#the-share-sheet-srcshare)).
- **Why not `expo-share-intent`.** Its 9.0.0 supports SDK 58 and passes the age gate, but it has one
  maintainer and no provenance, three runtime dependencies, and a config plugin that edits the native
  projects (an iOS share extension target included); one intent read didn't justify that.
- **iOS** has no share extension yet: that needs an extension target, an App Group and the Apple
  account, all parked with the iOS build. On iOS the module isn't linked and the app never sees a share.
- **A new native build.** The filters and the module change the native fingerprint, so an EAS Update
  can't deliver them: the share sheet needs a new APK ([`owner-runbook.md`](owner-runbook.md#4-eas-project-and-builds)).
- **Verified** with `pnpm expo prebuild -p android --clean`: `MainActivity` keeps
  `android:launchMode="singleTask"` and gains both filters; `./gradlew :share-intent:compileDebugKotlin`
  (Java 17) builds the module.

## Fonts

- **The brand face.** `expo-font`'s config plugin embeds two static faces of Plus Jakarta Sans, Bold (700) and
  ExtraBold (800), from `@expo-google-fonts/plus-jakarta-sans`, pinned exactly (0.4.2) because `app.json` names files
  inside it. Only those two of its fourteen files reach the app. Plus Jakarta Sans is by the Plus Jakarta Sans Project
  Authors under the SIL Open Font License 1.1 (the package's `LICENSE_FONT`; its code is MIT). Which text uses it:
  [`app.md`](app.md#shared-ui-srcui).
- **Embedded, not loaded.** Built into the binary, the faces are there at the first frame: no `useFonts`, no splash
  wait and no flash of the system font.
- **One family and two weights on both platforms.** Android: `android.fonts`' object form declares one family,
  `Plus Jakarta Sans`, with a definition per weight; prebuild writes it as an XML font family
  (`res/font/xml_plus_jakarta_sans.xml`) and registers it with `ReactFontManager` in `MainApplication`, so
  `fontWeight` picks the 700 or the 800 file. iOS: `ios.fonts` lists the same two files, iOS reads the family name
  from them ("Plus Jakarta Sans", their typographic family), and React Native picks the face of that family closest to
  `fontWeight` (the PostScript names end in `-Bold` and `-ExtraBold`). So one style, `theme.ts`'s
  `{ fontFamily: 'Plus Jakarta Sans', fontWeight: '800' }`, renders the real ExtraBold on both. A weight with no file
  gets the nearest embedded face, never the system font; `theme.test.ts` keeps the roles and the embedded faces in step.
- **Verified** on Android with `pnpm expo prebuild -p android --clean` and a debug build on an emulator: the XML family
  lists both files, `MainApplication` registers it, and a line set in each role measures its own face's advance
  widths (the ExtraBold line is wider than the Bold one by what the two files predict, so it isn't a thickened Bold).
  Not yet checked on iOS.
- **A new native build.** The plugin changes the native fingerprint: the fonts reach phones with APK 1.4.0, never
  through an EAS Update to 1.3.0.

## Appearance

- **Following the system.** `userInterfaceStyle` is `automatic`. On Android `expo-system-ui` (installed, applied as a
  default plugin) is what reads it: without it the key is ignored. Prebuild writes it as the string
  `expo_system_ui_user_interface_style`, which the module applies as the night mode when the activity starts; on iOS
  it becomes `UIUserInterfaceStyle` `Automatic`. Changing the key needs a new binary, so dark mode reaches phones with
  APK 1.4.0.
- **Profile's choice at run time.** `AppearanceProvider` (`src/ui/appearance.ts`) pins the screens, and
  `Appearance.setColorScheme` overrides the native side: on Android AppCompat's default night mode (Expo's
  `MainActivity` lists `uiMode` in its `configChanges`, so the activity isn't recreated), on iOS the windows'
  `overrideUserInterfaceStyle`. Native dialogs and pickers follow it, and on iOS the keyboard; Android's keyboard is
  another app and follows the system. On the emulator React Native's `useColorScheme` listeners weren't told about
  that override, which is why the provider, not `Appearance`, re-renders the screens; a system change still reaches
  them through `useColorScheme`. `setColorScheme` posts the night mode to the UI thread and returns at once, caching
  what the native side reported before the change, and `expo-system-ui` sets the night mode back to the system's
  each time Android creates the activity; so the provider applies the choice again and re-reads the scheme a few times
  after each change and on each return to the foreground.
- **No white flash.** `expo-splash-screen` has a `dark` variant: the same hanger on the dark screen's first stop
  (`#0f0d15`, `theme.test.ts` keeps both splash colors equal to the palettes' first stops). It follows the phone's
  setting, since it shows before any JavaScript: with Light chosen on a dark phone, the splash is dark for that
  moment. Once JavaScript runs, the root layout sets the root view's background (`expo-system-ui`'s
  `setBackgroundColorAsync`) to the scheme's first stop, so a keyboard or a transition never uncovers white. `app.json`
  sets no root `backgroundColor`, which would be one color for both schemes.
- **Status bar.** The root renders `expo-status-bar` with the icons `auto` would pick, from the app's own scheme
  (`light` on dark, `dark` on light): expo-status-bar's `auto` reads `useColorScheme`, which misses Profile's choice on
  Android. The camera, the photo editor, "Several from one photo" and the selfie keep their own `light`, over their
  dark screens.

## Native dependencies

Add a package with native code with `pnpm expo install <package>` (it resolves the SDK-compatible
version), then rebuild with `pnpm expo run:ios` / `pnpm expo run:android`; Fast Refresh doesn't pick
up native changes. The local modules `modules/garment-cutout` and `modules/share-intent` are
documented in their READMEs ([garment-cutout](../modules/garment-cutout/README.md),
[share-intent](../modules/share-intent/README.md)).

`garment-cutout`'s `crop` and `adjust` (the photo editor's bounded crop and color fix) and `averageColors`
(the color palette's selfie sampling) are native and change the fingerprint, so they need APK 1.4.0, and so
does the camera string's new selfie clause. On an older build's module all three are missing: the editor then
crops in JavaScript, on libraries every build has (`react-native-gesture-handler`, `react-native-reanimated`,
`expo-image-manipulator`), and offers no color fix, and the color palette offers the quiz alone. All three arrive with 1.4.0 anyway: no EAS Update reaches 1.3.0 any more
([`owner-runbook.md`](owner-runbook.md#2-hosted-project)). The module's JVM tests add JUnit 4 as a
`testImplementation` only, so nothing ships with it.
