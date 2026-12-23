package expo.modules.garmentcutout

import kotlin.math.max
import kotlin.math.roundToInt

// The native crop's geometry, free of Android types so the JVM tests run it. Orientations are EXIF's
// values (1 normal … 8 rotate 270°); the mapping matches `exifMatrix` in GarmentCutoutModule.kt.
object CropMath {
  /** A box in fractions of an image: left, top, right and bottom, each 0–1. */
  data class Fractions(val left: Double, val top: Double, val right: Double, val bottom: Double)

  /** Whether the orientation turns the photo a quarter (transpose, 90°, transverse, 270°), trading width and height. */
  fun swapsAxes(orientation: Int): Boolean = orientation in 5..8

  /**
   * The user's box, drawn on the upright photo, as fractions of the stored image the decoder reads: where
   * each display point (u, v) comes from before the EXIF orientation is applied.
   */
  fun storedBox(display: Fractions, orientation: Int): Fractions {
    val a = stored(display.left, display.top, orientation)
    val b = stored(display.right, display.bottom, orientation)
    return Fractions(minOf(a.first, b.first), minOf(a.second, b.second), maxOf(a.first, b.first), maxOf(a.second, b.second))
  }

  private fun stored(u: Double, v: Double, orientation: Int): Pair<Double, Double> = when (orientation) {
    2 -> Pair(1 - u, v)
    3 -> Pair(1 - u, 1 - v)
    4 -> Pair(u, 1 - v)
    5 -> Pair(v, u)
    6 -> Pair(v, 1 - u)
    7 -> Pair(1 - v, 1 - u)
    8 -> Pair(1 - v, u)
    else -> Pair(u, v)
  }

  /** The box in whole pixels of a width × height image ([left, top, right, bottom), right and bottom exclusive), at least 1 px. */
  fun pixelRegion(box: Fractions, width: Int, height: Int): IntArray {
    val left = (box.left * width).roundToInt().coerceIn(0, width - 1)
    val top = (box.top * height).roundToInt().coerceIn(0, height - 1)
    val right = (box.right * width).roundToInt().coerceIn(left + 1, width)
    val bottom = (box.bottom * height).roundToInt().coerceIn(top + 1, height)
    return intArrayOf(left, top, right, bottom)
  }

  /** The largest power-of-two sample that still leaves `longest / sample` at or above `target`: never below the target. */
  fun sampleSizeAtLeast(longest: Int, target: Int): Int {
    var sample = 1
    while (longest / (sample * 2) >= target) sample *= 2
    return sample
  }

  /** Width and height scaled down so the longest side is at most `maxSide` (never up). */
  fun fitWithin(width: Int, height: Int, maxSide: Int): IntArray {
    val longest = max(width, height)
    if (longest <= maxSide) return intArrayOf(width, height)
    val scale = maxSide.toDouble() / longest
    return intArrayOf(max(1, (width * scale).roundToInt()), max(1, (height * scale).roundToInt()))
  }
}
