package expo.modules.garmentcutout

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapRegionDecoder
import android.graphics.Canvas
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Rect
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.common.moduleinstall.ModuleInstall
import com.google.android.gms.common.moduleinstall.ModuleInstallRequest
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.segmentation.subject.SubjectSegmentation
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenterOptions
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

// A 48 MP photo would need ~192 MB per ARGB bitmap; the upload pipeline resizes to 784 px anyway.
private const val MAX_SOURCE_SIDE = 2048

// The crop box ignores nearly transparent pixels (the mask's soft edge), so a faint halo doesn't
// widen it; the pixels themselves keep their alpha. iOS crops with Vision's instance extent instead.
private const val ALPHA_CROP_THRESHOLD = 16

// The mean color needs few pixels, and a fixed-size sample gives the editor's small preview the same
// auto white balance as the full-size save.
private const val SAMPLE_SIDE = 128
private const val JPEG_QUALITY = 92

// A selfie's regions are averaged, so a few hundred pixels across are plenty: memory stays about 1 MB
// whatever the photo's size.
private const val AVERAGE_DECODE_SIDE = 512

/** A crop in fractions of the upright photo (EXIF orientation applied), each 0–1. */
class CropRectRecord : Record {
  @Field val x: Double = 0.0
  @Field val y: Double = 0.0
  @Field val width: Double = 1.0
  @Field val height: Double = 1.0
}

/** The color fix's settings, each from -1 to 1 (ColorFix.channelGains clamps them). */
class AdjustOptions : Record {
  @Field val warmth: Double = 0.0
  @Field val tint: Double = 0.0
  @Field val exposure: Double = 0.0
  @Field val auto: Boolean = false
}

class GarmentCutoutModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val segmenterOptions
    get() = SubjectSegmenterOptions.Builder().enableForegroundBitmap().build()

  override fun definition() = ModuleDefinition {
    Name("GarmentCutout")

    Function("isAvailable") {
      GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(context) ==
        ConnectionResult.SUCCESS
    }

    // A cut-out takes a second or more and blocks on Play services tasks: it runs on the IO
    // dispatcher, not the module queue other async native calls share.
    AsyncFunction("cutOut") Coroutine { uri: String ->
      withContext(Dispatchers.IO) { cutOut(uri) }
    }

    // Decoding, drawing and encoding a 2048 px photo takes a few hundred ms: the IO dispatcher too.
    AsyncFunction("adjust") Coroutine { uri: String, options: AdjustOptions ->
      withContext(Dispatchers.IO) { adjust(uri, options) }
    }

    AsyncFunction("crop") Coroutine { uri: String, rect: CropRectRecord, maxSide: Int ->
      withContext(Dispatchers.IO) { crop(uri, rect, maxSide) }
    }

    AsyncFunction("averageColors") Coroutine { uri: String, rects: List<CropRectRecord> ->
      withContext(Dispatchers.IO) { averageColors(uri, rects) }
    }
  }

  /**
   * The mean color of each rect (fractions of the upright photo), from a decode of at most
   * AVERAGE_DECODE_SIDE px, leaving out blown, near-black and transparent pixels (ColorSample).
   */
  private fun averageColors(uri: String, rects: List<CropRectRecord>): List<Map<String, Any>> {
    try {
      val bitmap = decodeCapped(Uri.parse(uri), AVERAGE_DECODE_SIDE)
      try {
        return rects.map { rect ->
          val region = CropMath.pixelRegion(
            CropMath.Fractions(rect.x, rect.y, rect.x + rect.width, rect.y + rect.height), bitmap.width, bitmap.height
          )
          val width = region[2] - region[0]
          val height = region[3] - region[1]
          val pixels = IntArray(width * height)
          bitmap.getPixels(pixels, 0, width, region[0], region[1], width, height)
          val mean = ColorSample.mean(pixels)
          mapOf("red" to mean.red, "green" to mean.green, "blue" to mean.blue, "pixels" to mean.pixels)
        }
      } finally {
        bitmap.recycle()
      }
    } catch (e: CodedException) {
      throw e
    } catch (e: Exception) {
      throw AverageColorsFailedException(e)
    }
  }

  /**
   * Cuts `rect` (fractions of the upright photo) out at most `maxSide` px on its longest side. Only the
   * region is decoded, sampled down by a power of two that keeps it at least `maxSide`, so memory follows
   * the crop, not the photo; then it's turned upright and scaled exactly.
   */
  private fun crop(uri: String, rect: CropRectRecord, maxSide: Int): Map<String, Any> {
    try {
      val parsed = Uri.parse(uri)
      val orientation = readOrientation(parsed)
      val (width, height) = readSize(parsed)
      val display = CropMath.Fractions(rect.x, rect.y, rect.x + rect.width, rect.y + rect.height)
      val region = CropMath.pixelRegion(CropMath.storedBox(display, orientation), width, height)
      val sample = CropMath.sampleSizeAtLeast(max(region[2] - region[0], region[3] - region[1]), maxSide)
      val regionBitmap = decodeRegion(parsed, region, sample)
      val upright = if (regionBitmap != null) {
        orient(regionBitmap, orientation)
      } else {
        // A format the region decoder can't read: the whole photo, capped, then the same cut.
        val whole = decodeCapped(parsed, MAX_SOURCE_SIDE, exact = true)
        val cut = CropMath.pixelRegion(display, whole.width, whole.height)
        val piece = Bitmap.createBitmap(whole, cut[0], cut[1], cut[2] - cut[0], cut[3] - cut[1])
        if (piece !== whole) whole.recycle()
        piece
      }
      val fitted = scaleWithin(upright, maxSide)
      try {
        val written = writeImage(fitted, png = fitted.hasAlpha())
        return mapOf("uri" to written, "width" to fitted.width, "height" to fitted.height)
      } finally {
        fitted.recycle()
      }
    } catch (e: CodedException) {
      throw e
    } catch (e: Exception) {
      throw CropFailedException(e)
    }
  }

  // Null when the format has no region decoder (the caller falls back to a capped whole decode).
  private fun decodeRegion(uri: Uri, region: IntArray, sample: Int): Bitmap? {
    val stream = context.contentResolver.openInputStream(uri) ?: throw CodedException("Could not open the image at $uri")
    return stream.use {
      val decoder = try {
        newRegionDecoder(it)
      } catch (e: IOException) {
        null
      } ?: return null
      try {
        val options = BitmapFactory.Options().apply {
          inSampleSize = sample
          inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        decoder.decodeRegion(Rect(region[0], region[1], region[2], region[3]), options)
      } finally {
        decoder.recycle()
      }
    }
  }

  @Suppress("DEPRECATION")
  private fun newRegionDecoder(stream: InputStream): BitmapRegionDecoder? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      BitmapRegionDecoder.newInstance(stream)
    } else {
      BitmapRegionDecoder.newInstance(stream, false)
    }

  private fun adjust(uri: String, options: AdjustOptions): String {
    try {
      // Exact, not a power of two below the cap: a 4160 px photo keeps 2048 px, not 1040.
      val source = decodeCapped(Uri.parse(uri), MAX_SOURCE_SIDE, exact = true)
      try {
        val auto = if (options.auto) sampledGrayWorldGains(source) else null
        val gains = ColorFix.channelGains(options.warmth.toFloat(), options.tint.toFloat(), options.exposure.toFloat(), auto)
        val output = Bitmap.createBitmap(source.width, source.height, Bitmap.Config.ARGB_8888)
        try {
          // The matrix scales red, green and blue and leaves alpha alone, so a cut-out stays transparent.
          val matrix = ColorMatrix().apply { setScale(gains[0], gains[1], gains[2], 1f) }
          val paint = Paint(Paint.FILTER_BITMAP_FLAG).apply { colorFilter = ColorMatrixColorFilter(matrix) }
          Canvas(output).drawBitmap(source, 0f, 0f, paint)
          return writeImage(output, png = source.hasAlpha())
        } finally {
          output.recycle()
        }
      } finally {
        source.recycle()
      }
    } catch (e: CodedException) {
      throw e
    } catch (e: Exception) {
      throw AdjustFailedException(e)
    }
  }

  private fun sampledGrayWorldGains(bitmap: Bitmap): FloatArray {
    val scale = min(1f, SAMPLE_SIDE.toFloat() / max(bitmap.width, bitmap.height))
    val sample = if (scale < 1f) {
      Bitmap.createScaledBitmap(
        bitmap,
        max(1, (bitmap.width * scale).roundToInt()),
        max(1, (bitmap.height * scale).roundToInt()),
        true
      )
    } else {
      bitmap
    }
    try {
      val pixels = IntArray(sample.width * sample.height)
      sample.getPixels(pixels, 0, sample.width, 0, 0, sample.width, sample.height)
      return ColorFix.grayWorldGains(pixels)
    } finally {
      if (sample !== bitmap) sample.recycle()
    }
  }

  private fun cutOut(uri: String): String? {
    val segmenter = SubjectSegmentation.getClient(segmenterOptions)
    try {
      val moduleInstall = ModuleInstall.getClient(context)
      if (!Tasks.await(moduleInstall.areModulesAvailable(segmenter)).areModulesAvailable()) {
        // The manifest's install-time download hasn't finished (or was skipped): ask for it again
        // without waiting, on a client of its own that outlives this call, and keep the original
        // photo this time.
        moduleInstall.installModules(
          ModuleInstallRequest.newBuilder()
            .addApi(SubjectSegmentation.getClient(segmenterOptions))
            .build()
        )
        return null
      }
      val source = decodeCapped(Uri.parse(uri))
      val result = try {
        Tasks.await(segmenter.process(InputImage.fromBitmap(source, 0)))
      } finally {
        source.recycle()
      }
      val foreground = result.foregroundBitmap ?: return null
      val subject = cropToSubject(foreground)
      if (subject !== foreground) foreground.recycle()
      return subject?.let {
        try {
          writeImage(it, png = true)
        } finally {
          it.recycle()
        }
      }
    } catch (e: CodedException) {
      throw e
    } catch (e: Exception) {
      throw CutOutFailedException(e)
    } finally {
      segmenter.close()
    }
  }

  // Decodes at most `maxSide` px on the longest side (never upscaled), EXIF orientation applied, so the
  // bitmap is upright. A power-of-two sample under the cap by default (the cut-out's, whose output is
  // small anyway); `exact` samples to no less than the cap, then scales to it.
  private fun decodeCapped(uri: Uri, maxSide: Int = MAX_SOURCE_SIDE, exact: Boolean = false): Bitmap {
    val resolver = context.contentResolver
    val (width, height) = readSize(uri)
    val longest = maxOf(width, height)

    var sampleSize = 1
    if (exact) {
      sampleSize = CropMath.sampleSizeAtLeast(longest, maxSide)
    } else {
      while (longest / sampleSize > maxSide) sampleSize *= 2
    }
    val options = BitmapFactory.Options().apply {
      inSampleSize = sampleSize
      inPreferredConfig = Bitmap.Config.ARGB_8888
    }
    val decoded = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
      ?: throw CodedException("Could not read the image at $uri")
    return orient(if (exact) scaleWithin(decoded, maxSide) else decoded, readOrientation(uri))
  }

  // The stored size, before EXIF orientation. With inJustDecodeBounds, decodeStream returns null and only
  // fills the options.
  private fun readSize(uri: Uri): Pair<Int, Int> {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    val stream = context.contentResolver.openInputStream(uri) ?: throw CodedException("Could not open the image at $uri")
    stream.use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw CodedException("Could not read the image at $uri")
    return Pair(bounds.outWidth, bounds.outHeight)
  }

  private fun readOrientation(uri: Uri): Int =
    context.contentResolver.openInputStream(uri)?.use {
      ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
    } ?: ExifInterface.ORIENTATION_NORMAL

  // Turns a decoded (stored-orientation) bitmap upright; the input is recycled when a new one is made.
  private fun orient(bitmap: Bitmap, orientation: Int): Bitmap {
    val matrix = exifMatrix(orientation) ?: return bitmap
    val upright = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
    if (upright !== bitmap) bitmap.recycle()
    return upright
  }

  // Scales down to `maxSide` on the longest side (never up); the input is recycled when a new one is made.
  private fun scaleWithin(bitmap: Bitmap, maxSide: Int): Bitmap {
    val (width, height) = CropMath.fitWithin(bitmap.width, bitmap.height, maxSide).let { Pair(it[0], it[1]) }
    if (width == bitmap.width && height == bitmap.height) return bitmap
    val scaled = Bitmap.createScaledBitmap(bitmap, width, height, true)
    if (scaled !== bitmap) bitmap.recycle()
    return scaled
  }

  private fun exifMatrix(orientation: Int): Matrix? = when (orientation) {
    ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> Matrix().apply { setScale(-1f, 1f) }
    ExifInterface.ORIENTATION_ROTATE_180 -> Matrix().apply { setRotate(180f) }
    ExifInterface.ORIENTATION_FLIP_VERTICAL -> Matrix().apply { setScale(1f, -1f) }
    ExifInterface.ORIENTATION_TRANSPOSE -> Matrix().apply { setRotate(90f); postScale(-1f, 1f) }
    ExifInterface.ORIENTATION_ROTATE_90 -> Matrix().apply { setRotate(90f) }
    ExifInterface.ORIENTATION_TRANSVERSE -> Matrix().apply { setRotate(-90f); postScale(-1f, 1f) }
    ExifInterface.ORIENTATION_ROTATE_270 -> Matrix().apply { setRotate(-90f) }
    else -> null
  }

  // foregroundBitmap keeps the source size with a transparent background; crop to the opaque
  // (alpha at least ALPHA_CROP_THRESHOLD) pixels so the PNG matches iOS's croppedToInstancesExtent output. Scans one row at a time to
  // keep memory flat. Null when nothing is opaque.
  private fun cropToSubject(bitmap: Bitmap): Bitmap? {
    val width = bitmap.width
    val height = bitmap.height
    val row = IntArray(width)
    var left = width
    var top = height
    var right = -1
    var bottom = -1
    for (y in 0 until height) {
      bitmap.getPixels(row, 0, width, 0, y, width, 1)
      for (x in 0 until width) {
        if (row[x] ushr 24 >= ALPHA_CROP_THRESHOLD) {
          if (x < left) left = x
          if (x > right) right = x
          if (y < top) top = y
          bottom = y
        }
      }
    }
    if (right < 0) return null
    return Bitmap.createBitmap(bitmap, left, top, right - left + 1, bottom - top + 1)
  }

  // A PNG keeps alpha (a cut-out); an opaque photo is a JPEG, a fraction of the size.
  private fun writeImage(bitmap: Bitmap, png: Boolean): String {
    val directory = File(appContext.cacheDirectory, "garment-cutout").apply { mkdirs() }
    val file = File(directory, "${UUID.randomUUID()}.${if (png) "png" else "jpg"}")
    FileOutputStream(file).use { stream ->
      val written = if (png) {
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, stream)
      } else {
        bitmap.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, stream)
      }
      if (!written) throw CodedException("Could not write the image")
    }
    return Uri.fromFile(file).toString()
  }
}

private class CutOutFailedException(cause: Throwable) :
  CodedException("Garment cut-out failed: ${cause.message}", cause)

private class AdjustFailedException(cause: Throwable) :
  CodedException("Photo color fix failed: ${cause.message}", cause)

private class CropFailedException(cause: Throwable) :
  CodedException("Photo crop failed: ${cause.message}", cause)

private class AverageColorsFailedException(cause: Throwable) :
  CodedException("Color sampling failed: ${cause.message}", cause)
