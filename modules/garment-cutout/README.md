# garment-cutout

A local Expo native module, autolinked from `modules/` (no npm package), that removes a garment
photo's background on the device and writes a cropped PNG with alpha to the caches directory, and
(`adjust`, from APK 1.4.0) fixes a photo's light and white balance.

- **iOS 17+:** Vision foreground instance masks. **Android:** ML Kit subject segmentation.
- The source is decoded at most 2048 px on its longest side (EXIF applied) before segmenting, so
  48 MP photos stay within memory.
- The work runs off the module queue other async native calls share: a global queue on iOS, the IO
  dispatcher on Android.
- On Android, `android/src/main/AndroidManifest.xml` asks Play services to download the
  segmentation model at install time; until it's there, `cutOut` requests it again and resolves
  `null`.
- `index.ts` loads the module with `requireOptionalNativeModule`, so a build without it gets `null`.

## `adjust(uri, { warmth, tint, exposure, auto })`

Resolves a new `file://` image in the caches directory's `garment-cutout/`: a PNG when the photo has
alpha (a cut-out keeps its transparent background), else a JPEG at quality 92. Each setting runs from -1
to 1 and is clamped.

- **Decode:** at most 2048 px on the longest side, EXIF applied, like `cutOut`.
- **Auto white balance** (`auto`), the same math on both platforms (`ColorFix.kt`, and its Swift port in
  `GarmentAdjuster.swift`): gray-world over the brightest fifth of a 128 px sample (usually the sheet,
  wall or floor behind a garment), each pixel weighing its alpha times (1 − saturation)², with
  transparent and blown pixels left out. The gains bring that mean to gray, clamped to ×1/1.5–×1.5 per
  channel and scaled down when those pixels look saturated, so a photo of one strong color is only
  nudged. The fixed-size sample gives the editor's small preview the same gains as the full-size save.
- **Android:** the auto gains, then warmth (red ×(1 + 0.2w), blue ×(1 − 0.2w)), tint (green ×(1 − 0.15t);
  positive is magenta) and exposure (×2^(e/2.2), a stop in encoded values), as one `ColorMatrix` scale drawn
  onto a new bitmap; alpha is untouched. On the IO dispatcher.
- **iOS:** the auto gains as `CIColorMatrix` (each gain ^2.2: Core Image works in linear light), then
  `CITemperatureAndTint` (warmth moves the neutral 90 mireds either way from 6500 K, tint 60 either way;
  matched on a gray card to Android's slider ends) and `CIExposureAdjust` (`inputEV` = exposure). On a
  global queue. `GarmentAdjuster.swift` keeps clear of ExpoModulesCore, so it also builds with `swiftc` on
  a Mac, where Core Image runs the same filters.
- **Before APK 1.4.0** the native module has no `adjust`: `index.ts`'s `canAdjust` is false and its
  `adjust` rejects `AdjustUnavailableError`, so the photo editor shows only the crop.
- **Tests:** `ColorFix.kt`'s math runs on the JVM (`android/src/test/`, JUnit 4, never in the APK):
  `cd android && ./gradlew :garment-cutout:testDebugUnitTest` after a prebuild
  ([`docs/testing.md`](../../docs/testing.md#the-color-fixs-jvm-tests-modulesgarment-cutoutandroidsrctest)).

App code calls `cutOut` only through `src/closet/upload/cutout.ts`'s `cutOutGarment`, which never throws
and returns `null` whenever there is no cut-out; the original photo is then kept. It calls `adjust` only
through `src/closet/photoEdit/colorFix.ts`. Native changes need
a rebuild (`pnpm expo run:ios` / `pnpm expo run:android`), not just Fast Refresh. The live checks on
real phones are in [`docs/owner-runbook.md`](../../docs/owner-runbook.md#5-live-checks-on-the-phone).
