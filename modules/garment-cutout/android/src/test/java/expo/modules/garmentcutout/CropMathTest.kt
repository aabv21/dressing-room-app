package expo.modules.garmentcutout

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

// The native crop's geometry on the JVM: mapping the user's rect (display orientation) onto the stored
// image for each EXIF orientation, the region in whole pixels, and the sample size that keeps the target.
class CropMathTest {
  // x 0.1, y 0.2, width 0.3, height 0.4, as the user drew it on the upright photo.
  private val rect = CropMath.Fractions(0.1, 0.2, 0.4, 0.6)

  private fun assertBox(expected: CropMath.Fractions, actual: CropMath.Fractions) {
    assertEquals("left", expected.left, actual.left, 1e-9)
    assertEquals("top", expected.top, actual.top, 1e-9)
    assertEquals("right", expected.right, actual.right, 1e-9)
    assertEquals("bottom", expected.bottom, actual.bottom, 1e-9)
  }

  @Test
  fun normalKeepsTheRect() = assertBox(rect, CropMath.storedBox(rect, 1))

  @Test
  fun flipHorizontalMirrorsAcross() = assertBox(CropMath.Fractions(0.6, 0.2, 0.9, 0.6), CropMath.storedBox(rect, 2))

  @Test
  fun rotate180TurnsBothAxes() = assertBox(CropMath.Fractions(0.6, 0.4, 0.9, 0.8), CropMath.storedBox(rect, 3))

  @Test
  fun flipVerticalMirrorsDown() = assertBox(CropMath.Fractions(0.1, 0.4, 0.4, 0.8), CropMath.storedBox(rect, 4))

  @Test
  fun transposeSwapsTheAxes() = assertBox(CropMath.Fractions(0.2, 0.1, 0.6, 0.4), CropMath.storedBox(rect, 5))

  @Test
  fun rotate90MapsTheDisplayLeftOntoTheStoredBottom() =
    assertBox(CropMath.Fractions(0.2, 0.6, 0.6, 0.9), CropMath.storedBox(rect, 6))

  @Test
  fun transverseSwapsAndTurns() = assertBox(CropMath.Fractions(0.4, 0.6, 0.8, 0.9), CropMath.storedBox(rect, 7))

  @Test
  fun rotate270MapsTheDisplayTopOntoTheStoredRight() =
    assertBox(CropMath.Fractions(0.4, 0.1, 0.8, 0.4), CropMath.storedBox(rect, 8))

  @Test
  fun anUnknownOrientationIsNormal() = assertBox(rect, CropMath.storedBox(rect, 0))

  @Test
  fun theDisplayTopLeftQuadrantOfARotatedPhotoIsItsStoredBottomLeft() {
    // A phone's portrait shot: stored landscape, tagged "rotate 90° clockwise to display".
    val quadrant = CropMath.Fractions(0.0, 0.0, 0.5, 0.5)
    assertBox(CropMath.Fractions(0.0, 0.5, 0.5, 1.0), CropMath.storedBox(quadrant, 6))
  }

  @Test
  fun aSwapsAxesTellsWhetherWidthAndHeightTrade() {
    for (orientation in 1..8) assertEquals("orientation $orientation", orientation >= 5, CropMath.swapsAxes(orientation))
  }

  @Test
  fun thePixelRegionStaysInsideAndKeepsAPixel() {
    assertArrayEquals(intArrayOf(334, 501, 1001, 751), CropMath.pixelRegion(CropMath.Fractions(0.3333, 0.6667, 1.0, 1.0), 1001, 751))
    assertArrayEquals(intArrayOf(99, 50, 100, 51), CropMath.pixelRegion(CropMath.Fractions(0.9999, 0.5, 1.0, 0.5001), 100, 100))
    assertArrayEquals(intArrayOf(0, 0, 640, 480), CropMath.pixelRegion(CropMath.Fractions(-0.1, -0.1, 1.2, 1.2), 640, 480))
  }

  @Test
  fun theSampleSizeNeverDropsBelowTheTarget() {
    assertEquals(1, CropMath.sampleSizeAtLeast(2000, 2048))
    assertEquals(1, CropMath.sampleSizeAtLeast(4095, 2048))
    assertEquals(2, CropMath.sampleSizeAtLeast(4160, 2048))
    assertEquals(2, CropMath.sampleSizeAtLeast(8160, 2048))
    assertEquals(4, CropMath.sampleSizeAtLeast(8192, 2048))
    assertEquals(8, CropMath.sampleSizeAtLeast(16384, 2048))
  }

  @Test
  fun theScaledSizeFitsTheLongestSideExactly() {
    assertArrayEquals(intArrayOf(2048, 1536), CropMath.fitWithin(2080, 1560, 2048))
    assertArrayEquals(intArrayOf(1536, 2048), CropMath.fitWithin(1560, 2080, 2048))
    assertArrayEquals(intArrayOf(1000, 750), CropMath.fitWithin(1000, 750, 2048))
  }
}
