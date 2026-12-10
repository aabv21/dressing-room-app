package expo.modules.shareintent

import android.content.Intent
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicReference

/** The module's trust and ordering decisions, kept free of Android objects so a JVM test covers them. */
internal object ShareRules {
  /**
   * A shared stream is read with this app's own permissions, so it must be another app's: a
   * `content://` URI whose authority resolves to a provider of another package. One of this app's own
   * providers (a library's FileProvider) would have it hand its private files to the sender.
   */
  fun sourceAllowed(scheme: String?, authority: String?, providerPackage: String?, ownPackage: String): Boolean =
    scheme == "content" && !authority.isNullOrEmpty() && providerPackage != null && providerPackage != ownPackage

  /** Reopening from Recents redelivers the intent that first started the task: an old share, not a new one. */
  fun isFreshLaunch(flags: Int): Boolean = (flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0

  /** A launch share told apart from any other: its task and a SHA-256 of what it carried, never the content itself. */
  fun launchIdentity(taskId: Int, action: String?, type: String?, text: String?, stream: String?): String {
    val carried = listOf(action, type, text, stream).joinToString("\u0000") { it.orEmpty() }
    val digest = MessageDigest.getInstance("SHA-256").digest(carried.toByteArray())
    return "$taskId:" + digest.joinToString("") { "%02x".format(it) }
  }

  /**
   * A launch share is read once: not from Recents, and not again once consumed, since a process that
   * died and is restored (or reopened from the launcher) gets the same root intent back.
   */
  fun shouldReadLaunch(flags: Int, identity: String, consumed: String?): Boolean = isFreshLaunch(flags) && identity != consumed
}

/** The one pending share: a share delivered to the running app replaces it; the launch share, read later, only fills it when empty. */
internal class PendingShareSlot<T : Any> {
  private val slot = AtomicReference<T?>(null)

  fun offerNew(share: T) = slot.set(share)

  fun offerLaunch(share: T): Boolean = slot.compareAndSet(null, share)

  fun take(): T? = slot.getAndSet(null)
}
