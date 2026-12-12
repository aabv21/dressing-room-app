package expo.modules.garmentcutout

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Matrix
import android.graphics.Paint
import android.media.ExifInterface
import android.net.Uri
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
  }

  private fun adjust(uri: String, options: AdjustOptions): String {
    try {
      val source = decodeCapped(Uri.parse(uri))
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

  // Decodes at most MAX_SOURCE_SIDE px on the longest side (power-of-two sampling, never upscaled)
  // and applies the EXIF orientation, so the bitmap is upright.
  private fun decodeCapped(uri: Uri): Bitmap {
    val resolver = context.contentResolver
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    // With inJustDecodeBounds, decodeStream returns null and only fills `bounds`.
    val stream = resolver.openInputStream(uri) ?: throw CodedException("Could not open the image at $uri")
    stream.use { BitmapFactory.decodeStream(it, null, bounds) }
    val longest = maxOf(bounds.outWidth, bounds.outHeight)
    if (longest <= 0) throw CodedException("Could not read the image at $uri")

    var sampleSize = 1
    while (longest / sampleSize > MAX_SOURCE_SIDE) sampleSize *= 2
    val options = BitmapFactory.Options().apply {
      inSampleSize = sampleSize
      inPreferredConfig = Bitmap.Config.ARGB_8888
    }
    val decoded = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
      ?: throw CodedException("Could not read the image at $uri")

    val orientation = resolver.openInputStream(uri)?.use {
      ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
    } ?: ExifInterface.ORIENTATION_NORMAL
    val matrix = exifMatrix(orientation) ?: return decoded
    val upright = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
    if (upright !== decoded) decoded.recycle()
    return upright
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
