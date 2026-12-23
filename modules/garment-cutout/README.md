# garment-cutout

A local Expo native module, autolinked from `modules/` (no npm package), that removes a garment
photo's background on the device and writes a cropped PNG with alpha to the caches directory, and, from APK
1.4.0, crops a photo (`crop`) and fixes its light and white balance (`adjust`) for the photo editor, and
averages the colors of a few regions of a selfie (`averageColors`) for the color palette.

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

- **Decode:** 2048 px on the longest side, EXIF applied. Unlike `cutOut`'s power-of-two cap, Android samples
  no smaller than 2048 px and then scales exactly, so a 4160 × 3120 photo keeps 2048 px, not 1040.
- **Auto white balance** (`auto`), the same math on both platforms (`ColorFix.kt`, and its Swift port in
  `GarmentAdjuster.swift`): gray-world over the brightest fifth of a 128 px sample (usually the sheet,
  wall or floor behind a garment), each pixel weighing its alpha times (1 − saturation)², with
  transparent and blown pixels left out. The gains bring that mean to gray, clamped to ×1/1.5–×1.5 per
  channel and scaled down when those pixels look saturated, so a photo of one strong color is only
  nudged. The fixed-size sample gives the editor's small preview the same gains as the full-size save.
  "Blown" means all three channels at 250 or more: a white blown to white says nothing about the light,
  but a cast sheet often clips one channel (a yellow cast's red at 255) and is still the best evidence, so
  it counts. The cost: that clipped channel reads lower than the light really is, so its gain comes out a
  little low and the cast is a little under-corrected on it.
- **Android:** the auto gains, then warmth (red ×(1 + 0.2w), blue ×(1 − 0.2w)), tint (green ×(1 − 0.15t);
  positive is magenta) and exposure (×2^(e/2.2), a stop in encoded values), as one `ColorMatrix` scale drawn
  onto a new bitmap; alpha is untouched. On the IO dispatcher.
- **iOS:** the auto gains as `CIColorMatrix` (each gain ^2.2: Core Image works in linear light), then
  `CITemperatureAndTint` (warmth moves the neutral 90 mireds either way from 6500 K, tint 60 either way;
  matched on a gray card to Android's slider ends) and `CIExposureAdjust` (`inputEV` = exposure). On a
  global queue. `GarmentAdjuster.swift` keeps clear of ExpoModulesCore, so it also builds with `swiftc` on
  a Mac, where Core Image runs the same filters.
- **Before APK 1.4.0** the native module has no `adjust`: `index.ts`'s `canAdjust` is false and its
  `adjust` rejects `NativeUnavailableError`, so the photo editor shows only the crop.

## `crop(uri, { x, y, width, height }, maxSide)`

Cuts a box (fractions of the upright photo, EXIF applied) out at most `maxSide` px on its longest side, and
resolves `{ uri, width, height }`: a PNG when the photo has alpha, else a JPEG at quality 92, in the same
folder. Several boxes on one photo can each call it.

- **Android:** `BitmapRegionDecoder` decodes the region alone. `CropMath.kt` maps the box from the upright
  photo onto the stored one for each EXIF orientation, picks the power-of-two sample that keeps the region at
  least `maxSide`, and the result is turned upright and scaled exactly. Memory follows the crop, not the
  photo: on the emulator, a small crop of an 8160 × 6120 photo peaked about 20 MB over the app, where the
  previous Glide decode peaked about 155 MB. A format with no region decoder falls back to the 2048 px
  whole decode, then the same cut. On the IO dispatcher.
- **iOS:** `GarmentCropper.swift` asks ImageIO for the upright photo just large enough for the crop to keep
  `maxSide` px, never past 4096 (ImageIO subsamples a JPEG while it decodes), cuts it, then scales with
  Lanczos. A tight crop of a very large photo keeps fewer pixels than on Android (a fifth of a 50 MP photo:
  about 820 px). On a global queue. `PhotoOutput.swift` (one shared `CIContext`, the bounded decode, the
  write) serves both this and `adjust`, and reads alpha from the file's own properties rather than the
  decoded thumbnail's.
- **Before APK 1.4.0** there's no `crop`: `canCrop` is false, `crop` rejects `NativeUnavailableError`, and the
  editor crops through expo-image-manipulator instead.

## `averageColors(uri, rects)`

Resolves one `{ red, green, blue, pixels }` per rect (fractions of the upright photo, EXIF applied), in order:
the mean of each channel (0–255, encoded sRGB, not linear light) over `pixels` usable pixels. It writes nothing.
JavaScript can't read pixels, so the color palette's selfie (cheeks, eyes, hair) is read here.

- **Usable pixels** (`ColorSample.kt`, and its Swift port in `ColorSampler.swift`): alpha 16 or more, not blown
  (all three channels at 250 or more: a highlight or glare) and not near black (all three below 16: shadow,
  pupils, lashes). A region with none answers `pixels: 0` and channels 0, which the app reads as "no sample".
- **Decode:** at most 512 px on the longest side, EXIF applied, whatever the photo's size, so memory stays about
  1 MB. Each rect becomes whole pixels with `CropMath.pixelRegion`'s rounding (at least 1 px, inside the image).
- **Android:** `decodeCapped` (a power-of-two sample), then `getPixels` over each region. On the IO dispatcher.
- **iOS:** ImageIO's thumbnail decode (`PhotoOutput.decode`), then Core Image renders each region alone into an
  RGBA8 sRGB buffer its own size (the shared context). On a global queue. Core Image's buffer is premultiplied,
  which matches Android only for opaque pixels; a selfie is an opaque JPEG. `ColorSampler.swift` keeps clear of
  ExpoModulesCore, so a Mac builds it with `swiftc` against `PhotoOutput.swift` and `GarmentAdjuster.swift`.
- **Before APK 1.4.0** there's no `averageColors`: `canAverageColors` is false, `averageColors` rejects
  `NativeUnavailableError`, and the palette offers the quiz alone.

## Tests

`ColorFix.kt`'s, `CropMath.kt`'s and `ColorSample.kt`'s math runs on the JVM (`android/src/test/`, JUnit 4, never in the APK):
`cd android && ANDROID_HOME=$HOME/Library/Android/sdk ./gradlew :garment-cutout:testDebugUnitTest` after a
prebuild ([`docs/testing.md`](../../docs/testing.md#the-native-modules-jvm-tests-modulesgarment-cutoutandroidsrctest)).

App code calls `cutOut` only through `src/closet/upload/cutout.ts`'s `cutOutGarment`, which never throws
and returns `null` whenever there is no cut-out; the original photo is then kept. It calls `adjust` only
through `src/closet/photoEdit/colorFix.ts`, `crop` only through `src/closet/photoEdit/nativeCrop.ts`, and
`averageColors` only through `src/palette/colorSampling.ts`. Native changes need
a rebuild (`pnpm expo run:ios` / `pnpm expo run:android`), not just Fast Refresh. The live checks on
real phones are in [`docs/owner-runbook.md`](../../docs/owner-runbook.md#5-live-checks-on-the-phone).
