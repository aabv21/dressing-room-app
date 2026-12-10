package expo.modules.shareintent

import android.content.Intent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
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

  @Test
  fun aLaunchShareHasAStableIdentityPerTaskAndContent() {
    val share = ShareRules.launchIdentity(12, Intent.ACTION_SEND, "text/plain", "https://shop.example/p/1", null)
    assertEquals(share, ShareRules.launchIdentity(12, Intent.ACTION_SEND, "text/plain", "https://shop.example/p/1", null))
    assertNotEquals(share, ShareRules.launchIdentity(13, Intent.ACTION_SEND, "text/plain", "https://shop.example/p/1", null))
    assertNotEquals(share, ShareRules.launchIdentity(12, Intent.ACTION_SEND, "text/plain", "https://shop.example/p/2", null))
    assertNotEquals(
      ShareRules.launchIdentity(12, Intent.ACTION_SEND, "image/png", null, "content://media/1"),
      ShareRules.launchIdentity(12, Intent.ACTION_SEND, "image/png", null, "content://media/2"),
    )
    assertFalse(share.contains("shop.example"))
  }

  @Test
  fun aLaunchShareAlreadyConsumedIsNotReadAgain() {
    val identity = ShareRules.launchIdentity(12, Intent.ACTION_SEND, "text/plain", "https://shop.example/p/1", null)
    assertTrue(ShareRules.shouldReadLaunch(Intent.FLAG_ACTIVITY_NEW_TASK, identity, null))
    assertTrue(ShareRules.shouldReadLaunch(0, identity, "some-older-share"))
    assertFalse(ShareRules.shouldReadLaunch(0, identity, identity))
    assertFalse(ShareRules.shouldReadLaunch(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY, identity, null))
  }

  @Test
  fun aNewerShareWinsOverTheLaunchShareReadLater() {
    val slot = PendingShareSlot<String>()
    slot.offerNew("newer, from onNewIntent")
    assertFalse(slot.offerLaunch("older, the launch intent"))
    assertEquals("newer, from onNewIntent", slot.take())
    assertNull(slot.take())
  }

  @Test
  fun theLaunchShareIsKeptWhenNothingNewerIsPending() {
    val slot = PendingShareSlot<String>()
    assertTrue(slot.offerLaunch("launch"))
    assertEquals("launch", slot.take())
    slot.offerNew("next")
    slot.offerNew("latest")
    assertEquals("latest", slot.take())
  }
}
