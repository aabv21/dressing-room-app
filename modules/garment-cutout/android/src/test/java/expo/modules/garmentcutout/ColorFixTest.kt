package expo.modules.garmentcutout

import kotlin.math.abs
import kotlin.math.pow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// The color fix's math on plain ARGB ints, on the JVM: `adjust` itself needs a device (docs/testing.md).
class ColorFixTest {
  private fun argb(a: Int, r: Int, g: Int, b: Int): Int = (a shl 24) or (r shl 16) or (g shl 8) or b

  /** `count` pixels of each color in turn. */
  private fun image(vararg colors: Int, count: Int = 64): IntArray = IntArray(count * colors.size) { colors[it % colors.size] }

  private fun assertGains(expected: FloatArray, actual: FloatArray, tolerance: Float = 0.01f) {
    for (channel in 0..2) assertEquals("channel $channel", expected[channel], actual[channel], tolerance)
  }

  private val casted = argb(255, 200, 180, 150)

  @Test
  fun aNeutralGrayNeedsNoCorrection() {
    assertGains(floatArrayOf(1f, 1f, 1f), ColorFix.grayWorldGains(image(argb(255, 128, 128, 128))))
  }

  @Test
  fun aWarmCastIsNeutralized() {
    val gains = ColorFix.grayWorldGains(image(casted))
    val red = 200 * gains[0]
    assertEquals(red, 180 * gains[1], red * 0.01f)
    assertEquals(red, 150 * gains[2], red * 0.01f)
  }

  @Test
  fun transparentPixelsAreIgnored() {
    val alone = ColorFix.grayWorldGains(image(casted))
    assertGains(alone, ColorFix.grayWorldGains(image(argb(0, 255, 0, 0), casted)))
  }

  @Test
  fun blownHighlightsAreIgnored() {
    val alone = ColorFix.grayWorldGains(image(casted))
    assertGains(alone, ColorFix.grayWorldGains(image(argb(255, 255, 252, 251), casted)))
  }

  @Test
  fun theBrightestSurfaceSetsTheBalanceNotTheGarment() {
    // A teal shirt on a sheet with a yellow cast, its red channel already at 255: the sheet comes out gray.
    val sheet = argb(255, 255, 245, 170)
    val gains = ColorFix.grayWorldGains(image(argb(255, 95, 168, 145), argb(255, 95, 168, 145), argb(255, 95, 168, 145), sheet, sheet))
    val red = 255 * gains[0]
    assertEquals(red, 245 * gains[1], red * 0.01f)
    assertEquals(red, 170 * gains[2], red * 0.01f)
  }

  @Test
  fun nearNeutralPixelsOutweighASaturatedGarment() {
    val wall = ColorFix.grayWorldGains(image(casted))
    assertGains(wall, ColorFix.grayWorldGains(image(casted, argb(255, 200, 30, 30))), tolerance = 0.03f)
  }

  @Test
  fun aSaturatedGarmentAloneIsOnlyNudged() {
    // No near-neutral surface to read the light from: little confidence, so little change.
    val gains = ColorFix.grayWorldGains(image(argb(255, 200, 30, 30)))
    for (gain in gains) assertEquals(1f, gain, 0.05f)
  }

  @Test
  fun noUsablePixelMeansNoChange() {
    assertGains(floatArrayOf(1f, 1f, 1f), ColorFix.grayWorldGains(image(argb(0, 120, 80, 40))))
    assertGains(floatArrayOf(1f, 1f, 1f), ColorFix.grayWorldGains(image(argb(255, 0, 0, 0))))
    assertGains(floatArrayOf(1f, 1f, 1f), ColorFix.grayWorldGains(IntArray(0)))
  }

  @Test
  fun neutralSettingsChangeNothing() {
    assertGains(floatArrayOf(1f, 1f, 1f), ColorFix.channelGains(0f, 0f, 0f, null), tolerance = 1e-6f)
  }

  @Test
  fun warmthTradesBlueForRed() {
    assertGains(floatArrayOf(1.2f, 1f, 0.8f), ColorFix.channelGains(1f, 0f, 0f, null), tolerance = 1e-6f)
    assertGains(floatArrayOf(0.8f, 1f, 1.2f), ColorFix.channelGains(-1f, 0f, 0f, null), tolerance = 1e-6f)
  }

  @Test
  fun positiveTintTakesGreenOut() {
    assertGains(floatArrayOf(1f, 0.85f, 1f), ColorFix.channelGains(0f, 1f, 0f, null), tolerance = 1e-6f)
    assertGains(floatArrayOf(1f, 1.15f, 1f), ColorFix.channelGains(0f, -1f, 0f, null), tolerance = 1e-6f)
  }

  @Test
  fun exposureIsAStopInEncodedValues() {
    val stop = 2.0.pow(1 / 2.2).toFloat()
    assertGains(floatArrayOf(stop, stop, stop), ColorFix.channelGains(0f, 0f, 1f, null), tolerance = 1e-5f)
    assertGains(floatArrayOf(1 / stop, 1 / stop, 1 / stop), ColorFix.channelGains(0f, 0f, -1f, null), tolerance = 1e-5f)
  }

  @Test
  fun autoGainsComeFirstAndTheSlidersStackOnThem() {
    val auto = floatArrayOf(0.9f, 1f, 1.1f)
    assertGains(auto, ColorFix.channelGains(0f, 0f, 0f, auto), tolerance = 1e-6f)
    assertGains(floatArrayOf(1.08f, 1f, 0.88f), ColorFix.channelGains(1f, 0f, 0f, auto), tolerance = 1e-6f)
  }

  @Test
  fun settingsOutsideTheirRangeAreClamped() {
    val gains = ColorFix.channelGains(5f, -5f, 5f, null)
    val stop = 2.0.pow(1 / 2.2).toFloat()
    assertTrue(abs(gains[0] - 1.2f * stop) < 1e-5f)
    assertTrue(abs(gains[1] - 1.15f * stop) < 1e-5f)
  }
}
