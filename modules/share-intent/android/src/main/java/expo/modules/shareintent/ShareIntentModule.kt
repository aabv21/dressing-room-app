package expo.modules.shareintent

import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ProviderInfo
import android.net.Uri
import android.os.Build
import android.os.Parcelable
import android.webkit.MimeTypeMap
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.atomic.AtomicReference
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// A link fits easily; a longer text is a pasted page, not a share to read.
private const val MAX_TEXT_CHARS = 2_000

// A phone photo is a few MB; the upload pipeline resizes to 784 px anyway.
private const val MAX_IMAGE_BYTES = 20L * 1024 * 1024

private sealed class Pending {
  data class Text(val text: String) : Pending()
  data class Image(val uri: Uri, val type: String) : Pending()
}

/** Reads `ACTION_SEND` intents (docs/native-config.md#share-sheet): the one that launched the app, then each new one. */
class ShareIntentModule : Module() {
  private val pending = AtomicReference<Pending?>(null)

  @Volatile
  private var launchIntentRead = false

  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("ShareIntent")

    Events("onShare")

    // A share while the app is open reaches the running (singleTask) activity here.
    OnNewIntent { intent ->
      if (store(intent)) sendEvent("onShare", emptyMap<String, Any?>())
    }

    // Copying a stream can take a moment: the IO dispatcher, not the module queue other calls share.
    AsyncFunction("takePendingShare") Coroutine { ->
      withContext(Dispatchers.Main) { readLaunchIntentOnce() }
      when (val share = pending.getAndSet(null)) {
        null -> null
        is Pending.Text -> mapOf("kind" to "text", "text" to share.text)
        is Pending.Image -> withContext(Dispatchers.IO) { copyToCache(share) }?.let { mapOf("kind" to "image", "uri" to it) }
      }
    }
  }

  private fun readLaunchIntentOnce() {
    if (launchIntentRead) return
    val activity = appContext.currentActivity ?: return
    launchIntentRead = true
    if (!ShareRules.isFreshLaunch(activity.intent?.flags ?: 0)) return
    if (store(activity.intent)) {
      // A recreated activity (rotation, a restored process) would otherwise hand the same share over again.
      activity.intent = Intent(Intent.ACTION_MAIN).setPackage(activity.packageName)
    }
  }

  private fun store(intent: Intent?): Boolean {
    if (intent?.action != Intent.ACTION_SEND) return false
    val type = intent.type ?: return false
    val share = when {
      type == "text/plain" ->
        intent.getStringExtra(Intent.EXTRA_TEXT)?.take(MAX_TEXT_CHARS)?.takeIf { it.isNotBlank() }?.let { Pending.Text(it) }
      type.startsWith("image/") -> streamOf(intent)?.let { Pending.Image(it, type) }
      else -> null
    } ?: return false
    pending.set(share)
    return true
  }

  private fun streamOf(intent: Intent): Uri? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
    } else {
      @Suppress("DEPRECATION")
      intent.getParcelableExtra<Parcelable>(Intent.EXTRA_STREAM) as? Uri
    }

  private fun providerOf(authority: String): ProviderInfo? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      context.packageManager.resolveContentProvider(authority, PackageManager.ComponentInfoFlags.of(0))
    } else {
      @Suppress("DEPRECATION")
      context.packageManager.resolveContentProvider(authority, 0)
    }

  /**
   * The shared image, copied while this app still holds the sender's read grant, and only from another
   * app's `content://` provider (`ShareRules.sourceAllowed`), checked before the stream is touched.
   * Null past the size cap, for a non-image, or on any error.
   */
  private fun copyToCache(share: Pending.Image): String? {
    val uri = share.uri
    val authority = uri.authority
    val provider = authority?.let { providerOf(it) }
    if (!ShareRules.sourceAllowed(uri.scheme, authority, provider?.packageName, context.packageName)) return null
    val resolver = context.contentResolver
    val type = resolver.getType(uri) ?: share.type
    if (!type.startsWith("image/")) return null
    val extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(type) ?: "jpg"
    val target = File(context.cacheDir, "share-${UUID.randomUUID()}.$extension")
    return try {
      val input = resolver.openInputStream(uri) ?: return null
      input.use { source ->
        FileOutputStream(target).use { output ->
          val buffer = ByteArray(64 * 1024)
          var total = 0L
          while (true) {
            val read = source.read(buffer)
            if (read < 0) break
            total += read
            if (total > MAX_IMAGE_BYTES) throw IllegalStateException("shared image over the cap")
            output.write(buffer, 0, read)
          }
        }
      }
      Uri.fromFile(target).toString()
    } catch (error: Exception) {
      target.delete()
      null
    }
  }
}
