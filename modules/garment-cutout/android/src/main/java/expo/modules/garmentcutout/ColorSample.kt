package expo.modules.garmentcutout

// The selfie sampling's math, free of Android types so the JVM tests run it: the mean sRGB-encoded color of
// a region, as `averageColors` reports it. ColorSampler.swift ports the same rules.
object ColorSample {
  const val MIN_ALPHA = 16

  // A highlight or a glare says nothing about skin, hair or eyes: all three channels at 250 or more.
  const val BLOWN = 250

  // Deep shadow, pupils and lashes: all three channels below 16.
  const val NEAR_BLACK = 16

  /** The mean of each channel (0–255, encoded) over `pixels` usable pixels; all zero when none was usable. */
  data class Mean(val red: Double, val green: Double, val blue: Double, val pixels: Int)

  /** The mean of the ARGB pixels that are opaque enough and neither blown nor near black. */
  fun mean(pixels: IntArray): Mean {
    var sumR = 0L
    var sumG = 0L
    var sumB = 0L
    var count = 0
    for (pixel in pixels) {
      val r = (pixel shr 16) and 0xFF
      val g = (pixel shr 8) and 0xFF
      val b = pixel and 0xFF
      if ((pixel ushr 24) < MIN_ALPHA) continue
      if (r >= BLOWN && g >= BLOWN && b >= BLOWN) continue
      if (r < NEAR_BLACK && g < NEAR_BLACK && b < NEAR_BLACK) continue
      sumR += r
      sumG += g
      sumB += b
      count += 1
    }
    if (count == 0) return Mean(0.0, 0.0, 0.0, 0)
    return Mean(sumR.toDouble() / count, sumG.toDouble() / count, sumB.toDouble() / count, count)
  }
}
