package expo.modules.garmentcutout

import org.junit.Assert.assertEquals
import org.junit.Test

// The selfie sampling's mean on plain ARGB ints, on the JVM: `averageColors` itself needs a device (docs/testing.md).
class ColorSampleTest {
  private fun argb(a: Int, r: Int, g: Int, b: Int): Int = (a shl 24) or (r shl 16) or (g shl 8) or b

  private fun assertMean(red: Double, green: Double, blue: Double, pixels: Int, actual: ColorSample.Mean) {
    assertEquals("red", red, actual.red, 1e-9)
    assertEquals("green", green, actual.green, 1e-9)
    assertEquals("blue", blue, actual.blue, 1e-9)
    assertEquals("pixels", pixels, actual.pixels)
  }

  @Test
  fun aSolidColorIsItsOwnMean() {
    assertMean(200.0, 100.0, 50.0, 64, ColorSample.mean(IntArray(64) { argb(255, 200, 100, 50) }))
  }

  @Test
  fun blownPixelsAreLeftOut() {
    val pixels = intArrayOf(argb(255, 255, 255, 255), argb(255, 250, 251, 252), argb(255, 250, 249, 255))
    assertMean(250.0, 249.0, 255.0, 1, ColorSample.mean(pixels))
  }

  @Test
  fun nearBlackPixelsAreLeftOut() {
    val pixels = intArrayOf(argb(255, 0, 0, 0), argb(255, 15, 15, 15), argb(255, 16, 0, 0))
    assertMean(16.0, 0.0, 0.0, 1, ColorSample.mean(pixels))
  }

  @Test
  fun transparentPixelsAreLeftOut() {
    val pixels = intArrayOf(argb(15, 200, 100, 50), argb(16, 100, 50, 25))
    assertMean(100.0, 50.0, 25.0, 1, ColorSample.mean(pixels))
  }

  @Test
  fun nothingUsableIsZeroPixels() {
    val pixels = intArrayOf(argb(255, 255, 255, 255), argb(255, 3, 3, 3), argb(0, 120, 80, 60))
    assertMean(0.0, 0.0, 0.0, 0, ColorSample.mean(pixels))
    assertMean(0.0, 0.0, 0.0, 0, ColorSample.mean(IntArray(0)))
  }

  @Test
  fun theMeanWeighsEachPixel() {
    val pixels = intArrayOf(argb(255, 200, 100, 50), argb(255, 100, 50, 25), argb(255, 100, 50, 25), argb(255, 100, 50, 25))
    assertMean(125.0, 62.5, 31.25, 4, ColorSample.mean(pixels))
  }
}
