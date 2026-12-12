package expo.modules.garmentcutout

import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

// The color fix's math, free of Android types so the JVM tests run it: per-channel gains in sRGB-encoded
// values, which `adjust` applies as one ColorMatrix scale. GarmentAdjuster.swift ports the same math.
object ColorFix {
  /** Auto white balance never moves a channel by more than this factor. */
  const val MAX_GAIN = 1.5f

  // Fully transparent and blown pixels say nothing about the light: a cut-out's background, a highlight.
  private const val MIN_ALPHA = 16
  private const val BLOWN = 250

  // The cast is read off the brightest fifth of the photo (usually the sheet, wall or floor behind a
  // garment), where a near-neutral surface is most likely.
  private const val BRIGHT_SHARE = 0.2

  // The mean weight at which the bright pixels look neutral enough to trust fully; below it the
  // correction shrinks, so a photo of one saturated color is only nudged.
  private const val TRUSTED_WEIGHT = 0.3

  private const val WARMTH = 0.2f
  private const val TINT = 0.15f
  private const val ENCODED_GAMMA = 2.2

  /**
   * Gray-world white balance over the brightest ARGB pixels: the gains that make their weighted mean gray.
   * Each pixel weighs its alpha times (1 − saturation)², so near-neutral surfaces carry the cast; the
   * gains are clamped and scaled by how neutral those pixels look. No usable pixel means no change.
   */
  fun grayWorldGains(pixels: IntArray): FloatArray {
    val identity = floatArrayOf(1f, 1f, 1f)
    val usable = pixels.filter { pixel ->
      val r = (pixel shr 16) and 0xFF
      val g = (pixel shr 8) and 0xFF
      val b = pixel and 0xFF
      (pixel ushr 24) >= MIN_ALPHA && !(r >= BLOWN && g >= BLOWN && b >= BLOWN)
    }
    if (usable.isEmpty()) return identity
    val lumas = usable.map(::luma).sorted()
    val threshold = lumas[((lumas.size - 1) * (1 - BRIGHT_SHARE)).toInt()]

    var sumR = 0.0
    var sumG = 0.0
    var sumB = 0.0
    var sumW = 0.0
    var count = 0
    for (pixel in usable) {
      if (luma(pixel) < threshold) continue
      val a = pixel ushr 24
      val r = (pixel shr 16) and 0xFF
      val g = (pixel shr 8) and 0xFF
      val b = pixel and 0xFF
      val brightest = max(r, max(g, b))
      val saturation = if (brightest == 0) 0.0 else (brightest - min(r, min(g, b))).toDouble() / brightest
      val weight = (a / 255.0) * (1 - saturation) * (1 - saturation)
      sumR += weight * r
      sumG += weight * g
      sumB += weight * b
      sumW += weight
      count += 1
    }
    if (count == 0 || sumW <= 0) return identity
    val means = doubleArrayOf(sumR / sumW, sumG / sumW, sumB / sumW)
    if (means.any { it < 1 }) return identity
    val gray = means.average()
    val trust = min(1.0, sumW / count / TRUSTED_WEIGHT)
    return FloatArray(3) { channel ->
      val gain = (gray / means[channel]).coerceIn(1.0 / MAX_GAIN, MAX_GAIN.toDouble())
      (1 + (gain - 1) * trust).toFloat()
    }
  }

  // Rec. 601 luma of the encoded values: which pixels are the bright ones.
  private fun luma(pixel: Int): Int =
    (299 * ((pixel shr 16) and 0xFF) + 587 * ((pixel shr 8) and 0xFF) + 114 * (pixel and 0xFF)) / 1000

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
