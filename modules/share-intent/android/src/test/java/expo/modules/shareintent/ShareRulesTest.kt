package expo.modules.shareintent

import android.content.Intent
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

private const val OWN = "com.aabv21.dressingroom"

class ShareRulesTest {
  @Test
  fun anotherAppsProviderMayBeRead() {
    assertTrue(ShareRules.sourceAllowed("content", "com.google.android.apps.photos.contentprovider", "com.google.android.apps.photos", OWN))
    assertTrue(ShareRules.sourceAllowed("content", "media", "com.android.providers.media.module", OWN))
  }

  @Test
  fun thisAppsOwnProviderIsRefused() {
    assertFalse(ShareRules.sourceAllowed("content", "$OWN.ImagePickerFileProvider", OWN, OWN))
    assertFalse(ShareRules.sourceAllowed("content", "$OWN.FileSystemFileProvider", OWN, OWN))
  }

  @Test
  fun anAuthorityThatResolvesToNoProviderIsRefused() {
    assertFalse(ShareRules.sourceAllowed("content", "ghost.provider", null, OWN))
  }

  @Test
  fun aMissingAuthorityIsRefused() {
    assertFalse(ShareRules.sourceAllowed("content", null, "com.example", OWN))
    assertFalse(ShareRules.sourceAllowed("content", "", "com.example", OWN))
  }

  @Test
  fun anythingButContentIsRefused() {
    assertFalse(ShareRules.sourceAllowed("file", null, null, OWN))
    assertFalse(ShareRules.sourceAllowed("file", "", "com.example", OWN))
    assertFalse(ShareRules.sourceAllowed("https", "cdn.example", "com.example", OWN))
    assertFalse(ShareRules.sourceAllowed(null, "media", "com.android.providers.media.module", OWN))
  }

  @Test
  fun aLaunchFromRecentsIsNotANewShare() {
    assertFalse(ShareRules.isFreshLaunch(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY or Intent.FLAG_ACTIVITY_NEW_TASK))
    assertTrue(ShareRules.isFreshLaunch(Intent.FLAG_ACTIVITY_NEW_TASK))
    assertTrue(ShareRules.isFreshLaunch(0))
  }
}
