package expo.modules.shareintent

import android.content.Intent

/** The module's two trust decisions, kept free of Android objects so a JVM test covers them. */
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
}
