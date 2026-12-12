package expo.modules.garmentcutout

import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

// The color fix's math, free of Android types so the JVM tests run it: per-channel gains in sRGB-encoded
// values, which `adjust` applies as one ColorMatrix scale. GarmentAdjuster.swift ports the same math.
object ColorFix {
  /** Auto white balance never moves a channel by more than this factor, so a single-color garment is only nudged. */
  const val MAX_GAIN = 1.5f

  // Fully transparent and clipped pixels say nothing about the light: a cut-out's background, a blown highlight.
  private const val MIN_ALPHA = 16
  private const val CLIPPED = 250

  private const val WARMTH = 0.2f
  private const val TINT = 0.15f
  private const val ENCODED_GAMMA = 2.2

  /**
   * Gray-world white balance over ARGB pixels: the gains that make the weighted mean gray. Each pixel
   * weighs its alpha times (1 − saturation)², so near-neutral surfaces carry the cast and a saturated
   * garment barely counts. No usable pixel means no change.
   */
  fun grayWorldGains(pixels: IntArray): FloatArray {
    var sumR = 0.0
    var sumG = 0.0
    var sumB = 0.0
    var sumW = 0.0
    for (pixel in pixels) {
      val a = pixel ushr 24
      val r = (pixel shr 16) and 0xFF
      val g = (pixel shr 8) and 0xFF
      val b = pixel and 0xFF
      val brightest = max(r, max(g, b))
      if (a < MIN_ALPHA || brightest >= CLIPPED) continue
      val saturation = if (brightest == 0) 0.0 else (brightest - min(r, min(g, b))).toDouble() / brightest
      val weight = (a / 255.0) * (1 - saturation) * (1 - saturation)
      sumR += weight * r
      sumG += weight * g
      sumB += weight * b
      sumW += weight
    }
    if (sumW < 1) return floatArrayOf(1f, 1f, 1f)
    val means = doubleArrayOf(sumR / sumW, sumG / sumW, sumB / sumW)
    if (means.any { it < 1 }) return floatArrayOf(1f, 1f, 1f)
    val gray = means.average()
    return FloatArray(3) { channel -> (gray / means[channel]).toFloat().coerceIn(1 / MAX_GAIN, MAX_GAIN) }
  }

  /**
   * The gains for the sliders (each −1…1) on top of `auto` (gray-world gains, or null): warmth trades blue
   * for red, a positive tint takes green out (towards magenta), and exposure is ±1 stop.
   */
  fun channelGains(warmth: Float, tint: Float, exposure: Float, auto: FloatArray?): FloatArray {
    val w = warmth.coerceIn(-1f, 1f)
    val t = tint.coerceIn(-1f, 1f)
    val stop = 2.0.pow(exposure.coerceIn(-1f, 1f) / ENCODED_GAMMA).toFloat()
    val base = auto ?: floatArrayOf(1f, 1f, 1f)
    return floatArrayOf(
      base[0] * (1 + WARMTH * w) * stop,
      base[1] * (1 - TINT * t) * stop,
      base[2] * (1 - WARMTH * w) * stop,
    )
  }
}
