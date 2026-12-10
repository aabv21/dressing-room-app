package expo.modules.shareintent

import android.content.Context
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
import java.io.IOException
import java.io.InputStream
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

// A link fits easily; a longer text is a pasted page, not a share to read.
private const val MAX_TEXT_CHARS = 2_000

// A phone photo is a few MB; the upload pipeline resizes to 784 px anyway.
private const val MAX_IMAGE_BYTES = 20L * 1024 * 1024

// A sender that stalls its stream can't hold the module (and the app's next share) any longer than this.
private const val COPY_TIMEOUT_MS = 10_000L

private const val PREFS_NAME = "share-intent"
private const val CONSUMED_LAUNCH_KEY = "consumedLaunch"

private sealed class Pending {
  data class Text(val text: String) : Pending()
  data class Image(val uri: Uri, val type: String) : Pending()
}

/** Reads `ACTION_SEND` intents (docs/native-config.md#share-sheet): the one that launched the app, once, then each new one. */
class ShareIntentModule : Module() {
  private val pending = PendingShareSlot<Pending>()

  @Volatile
  private var launchIntentRead = false

  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("ShareIntent")

    Events("onShare")

    // A share while the app is open reaches the running (singleTask) activity here, and wins over an
    // older launch share not yet read.
    OnNewIntent { intent ->
      shareOf(intent)?.let {
        pending.offerNew(it)
        sendEvent("onShare", emptyMap<String, Any?>())
      }
    }

    // Copying a stream can take a moment: the IO dispatcher, not the module queue other calls share.
    AsyncFunction("takePendingShare") Coroutine { ->
      withContext(Dispatchers.Main) { readLaunchIntentOnce() }
      when (val share = pending.take()) {
        null -> null
        is Pending.Text -> mapOf("kind" to "text", "text" to share.text)
        is Pending.Image -> copyToCache(share)?.let { mapOf("kind" to "image", "uri" to it) }
      }
    }
  }

  private fun readLaunchIntentOnce() {
    if (launchIntentRead) return
    val activity = appContext.currentActivity ?: return
    launchIntentRead = true
    val intent = activity.intent ?: return
    val share = shareOf(intent) ?: return
    val identity = ShareRules.launchIdentity(activity.taskId, intent.action, intent.type, textOf(intent), streamOf(intent)?.toString())
    val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    if (!ShareRules.shouldReadLaunch(intent.flags, identity, prefs.getString(CONSUMED_LAUNCH_KEY, null))) return
    // Written before it's handed over, and at once: a process that dies now reopens on this same intent.
    prefs.edit().putString(CONSUMED_LAUNCH_KEY, identity).commit()
    pending.offerLaunch(share)
    activity.intent = Intent(Intent.ACTION_MAIN).setPackage(activity.packageName)
  }

  // Styled text (a CharSequence with spans) is still text; `getStringExtra` would drop it.
  private fun textOf(intent: Intent): String? = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()

  private fun shareOf(intent: Intent?): Pending? {
    if (intent?.action != Intent.ACTION_SEND) return null
    val type = intent.type ?: return null
    return when {
      type == "text/plain" -> textOf(intent)?.take(MAX_TEXT_CHARS)?.takeIf { it.isNotBlank() }?.let { Pending.Text(it) }
      type.startsWith("image/") -> streamOf(intent)?.let { Pending.Image(it, type) }
      else -> null
    }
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
   * Null past the size cap or the deadline, for a non-image, or on any error; a partial copy is deleted.
   */
  private suspend fun copyToCache(share: Pending.Image): String? = withContext(Dispatchers.IO) {
    val uri = share.uri
    val authority = uri.authority
    val provider = authority?.let { providerOf(it) }
    if (!ShareRules.sourceAllowed(uri.scheme, authority, provider?.packageName, context.packageName)) return@withContext null
    val resolver = context.contentResolver
    val type = resolver.getType(uri) ?: share.type
    if (!type.startsWith("image/")) return@withContext null
    val extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(type) ?: "jpg"
    val target = File(context.cacheDir, "share-${UUID.randomUUID()}.$extension")
    val input = runCatching { resolver.openInputStream(uri) }.getOrNull() ?: return@withContext null
    val copied = coroutineScope {
      // At the deadline the stream is closed too, which ends a read the sender keeps blocked.
      val deadline = launch {
        delay(COPY_TIMEOUT_MS)
        runCatching { input.close() }
      }
      try {
        withTimeoutOrNull(COPY_TIMEOUT_MS) { runInterruptible { copyCapped(input, target) } } == true
      } finally {
        deadline.cancel()
        runCatching { input.close() }
      }
    }
    if (copied) {
      Uri.fromFile(target).toString()
    } else {
      target.delete()
      null
    }
  }

  private fun copyCapped(input: InputStream, target: File): Boolean =
    try {
      FileOutputStream(target).use { output ->
        val buffer = ByteArray(64 * 1024)
        var total = 0L
        while (true) {
          val read = input.read(buffer)
          if (read < 0) break
          total += read
          if (total > MAX_IMAGE_BYTES) return false
          output.write(buffer, 0, read)
        }
      }
      true
    } catch (error: IOException) {
      false
    }
}
